"""AirflowLab as a tool for Claude Desktop (a local MCP server).

Claude Desktop starts ``python -m airflow_lab mcp`` and talks to it over
stdin/stdout (JSON-RPC 2.0, one message per line: the MCP "stdio"
transport). Claude can read and change the room, run simulations (the app
window does the GPU work and opens itself when needed) and read results, and
make Clip Studio videos.

``install_claude_desktop()`` adds AirflowLab to Claude Desktop's config file
(backing it up first); Help > Let Claude do it has a button for it, on both pages.
"""

from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable, Dict, List, Optional

from . import APP_NAME, __version__
from .paths import web_dir
from .scenario import catalog, normalize, presets
from .store import Store, summary

PROTOCOL = "2025-06-18"
SERVER_NAME = "airflowlab"
MAX_WAIT = 50.0  # seconds one call waits for a simulation before handing back a job id


# -- talking to the running app ----------------------------------------------------------------

def _app_info() -> Optional[dict]:
    from .webapp import read_server_info

    return read_server_info()


def _launch_app() -> None:
    exe = Path(sys.executable)
    if sys.platform == "win32" and exe.name.lower() == "python.exe" and (exe.parent / "pythonw.exe").exists():
        exe = exe.parent / "pythonw.exe"
    flags = 0
    if sys.platform == "win32":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    app_dir = Path(__file__).resolve().parent.parent
    subprocess.Popen([str(exe), "-m", "airflow_lab"], cwd=str(app_dir), creationflags=flags, close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def ensure_app(timeout: float = 30.0) -> dict:
    info = _app_info()
    if info:
        return info
    _launch_app()
    end = time.time() + timeout
    while time.time() < end:
        time.sleep(0.5)
        info = _app_info()
        if info:
            return info
    raise RuntimeError("AirflowLab didn't start. Open it from the Start menu, then try again.")


def _call(info: dict, method: str, path: str, body=None, timeout: float = 20.0, raw: bool = False):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"http://127.0.0.1:{info['port']}{path}", data=data, method=method,
                                 headers={"X-Token": info["token"], "Content-Type": "application/json"})
    try:
        with opener.open(req, timeout=timeout) as resp:
            data = resp.read()
            return data if raw else json.loads(data)
    except urllib.error.HTTPError as exc:
        try:
            msg = json.loads(exc.read()).get("error")
        except Exception:
            msg = str(exc)
        raise RuntimeError(msg) from None


# -- tools -------------------------------------------------------------------------------------

GUIDE = """AirflowLab simulates air and heat in a room in 3D (lattice-Boltzmann CFD with turbulence and buoyancy on the
user's GPU) and works out how much heat leaves the user's body and how sweaty they'd feel.

Units: metres, °C, m/s, watts. Axes: x across the room (left wall x=0 to right wall x=width), z depth (back wall z=0
to front wall z=depth), y up from the floor. yaw is the direction something points or faces: 0 = toward the front
wall (+z), 90 = toward the right wall (+x), 180 = toward the back wall, 270 = toward the left wall. pitch tilts up (+).
For a lying person, yaw is the direction their head points. Free-standing things use x, z (centre of the footprint)
and y (centre height for fans, bottom for furniture/heat sources). Wall items use wall (back|front|left|right) and
along (metres along that wall: x for back/front, z for left/right). Ceiling items use x, z.

Room: width, depth, height, air_temp, wall_temp (also the radiant temperature), humidity (%).
Person (the user, "You"): posture lying|sitting|standing, x, z, yaw, height, activity, clothing, cover (lying only),
cover_parts. Lying people rest on a bed/couch box under them, else the floor; sitting people get a chair unless on a
bed/couch.

Result fields (for "you"): wettedness (share of skin that must be wet to shed heat: <0.2 dry, 0.2-0.35 clammy,
0.35-0.5 sweaty, >0.5 very sweaty, >=1 overheating), metabolic_w (heat made), cooling_capacity_w (most the room can
take away), heat_removed_w, convection_w, radiation_w, breathing_w, sweat_needed_w, sweat_capacity_w,
air_speed_at_skin, air_temp_at_skin, parts (head/torso/arms/legs). Lower wettedness = better.
To know the air at a place, add an object of type spot (x, z, y in metres, name): the result then has "spots" with the
air speed (m/s) and temperature (°C) there, and the user sees them live in the app.

Tips: simulations take about 20 s to a few minutes of wall time depending on quality (fast|balanced|detailed|ultra)
and the user's GPU. Compare setups by running each with a clear label, then compare_results. A run only reflects
the first `seconds` of air movement: 30-60 s is enough for fans; slow natural convection needs longer. The air
starts at air_temp; AC lowers it only near its jet in that time, so to judge an AC that has been running for an
hour, lower air_temp to what the room settles at."""


def _types_summary() -> dict:
    cat = catalog()
    return {name: {"label": t["label"], "mount": t["mount"], "defaults": t["defaults"],
                   **({"speeds_m_s": t["speeds"]} if "speeds" in t else {}),
                   **({"kinds": t["kinds"]} if "kinds" in t else {})}
            for name, t in cat["types"].items()}


def tool_guide(store: Store, args: dict) -> str:
    cat = catalog()
    return GUIDE + "\n\nObject types and their settings (with defaults):\n" + json.dumps(_types_summary(), indent=1) + \
        "\n\nPerson options:\n" + json.dumps({k: v.get("options", v.get("default")) for k, v in cat["person"].items()}) + \
        "\nField limits:\n" + json.dumps(cat["field_info"])


def tool_get_room(store: Store, args: dict) -> str:
    return json.dumps(store.scenario(), indent=1)


def tool_set_room(store: Store, args: dict) -> str:
    scen = args.get("scenario")
    if isinstance(scen, str):
        scen = json.loads(scen)
    norm, problems = normalize(scen)
    saved = store.save_scenario(norm)
    msg = "Saved. The app window shows the new room."
    if problems:
        msg += "\nThings I changed or ignored:\n- " + "\n- ".join(problems)
    return msg + "\n\n" + json.dumps(saved, indent=1)


def tool_presets(store: Store, args: dict) -> str:
    return "\n".join(f"- {p['name']}: {p['description']}" for p in presets())


def tool_load_preset(store: Store, args: dict) -> str:
    name = (args.get("name") or "").strip().lower()
    for p in presets():
        if p["name"].lower() == name or name and name in p["name"].lower():
            saved = store.save_scenario(p["scenario"])
            return f"Loaded '{p['name']}'.\n\n" + json.dumps(saved, indent=1)
    raise ValueError("no such preset; call list_presets")


def _result_text(r: dict) -> str:
    y = r.get("you") or {}
    keep = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in y.items() if k != "parts"}
    keep["parts"] = [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in p.items()} for p in y.get("parts") or []]
    out = {"id": r.get("id"), "label": r.get("label"), "you": keep, "others": r.get("others"), "room": r.get("room"), "spots": r.get("spots") or [],
           "sim": {k: r.get(k) for k in ("sim_seconds", "averaged_seconds", "quality", "cell_size", "cells", "gpu", "wall_seconds")},
           "warnings": r.get("warnings")}
    return json.dumps(out, indent=1, default=str)


def _wait(info: dict, jid: str, wait: float) -> str:
    end = time.time() + min(max(wait, 0), MAX_WAIT)
    st: dict = {}
    while True:
        st = _call(info, "GET", f"/api/jobs/{jid}")
        if st["status"] in ("done", "error") or time.time() >= end:
            break
        time.sleep(1.0)
    if st["status"] == "done" and st.get("result"):
        return "Finished.\n" + _result_text(st["result"])
    if st["status"] == "error":
        return f"The simulation failed: {st.get('error')}"
    return (f"Still running ({st.get('progress', 0) * 100:.0f}%: {st.get('message')}). "
            f"Call check_simulation with job_id {jid} to keep waiting.")


def tool_run(store: Store, args: dict) -> str:
    info = ensure_app()
    body = {k: args[k] for k in ("scenario", "label", "seconds", "quality", "average") if args.get(k) is not None}
    if isinstance(body.get("scenario"), str):
        body["scenario"] = json.loads(body["scenario"])
    job = _call(info, "POST", "/api/jobs", body)
    pre = ""
    if job.get("problems"):
        pre = "Things I changed or ignored in the room:\n- " + "\n- ".join(job["problems"]) + "\n"
    return pre + _wait(info, job["id"], float(args.get("wait") or MAX_WAIT))


def tool_check(store: Store, args: dict) -> str:
    info = _app_info()
    if not info:
        raise RuntimeError("AirflowLab isn't running, so that job is gone. Run it again.")
    return _wait(info, str(args.get("job_id")), float(args.get("wait") or MAX_WAIT))


def tool_list_results(store: Store, args: dict) -> str:
    rows = store.results()[: int(args.get("limit") or 20)]
    if not rows:
        return "No results yet."
    return json.dumps([{k: (round(v, 3) if isinstance(v, float) else v) for k, v in s.items()} for s in rows], indent=1)


def tool_get_result(store: Store, args: dict) -> str:
    return _result_text(store.find(str(args.get("id") or args.get("label") or "")))


def tool_compare(store: Store, args: dict) -> str:
    keys = args.get("results") or []
    rows = []
    for k in keys:
        r = store.find(str(k))
        y = r.get("you") or {}
        rows.append({"label": r.get("label"), "id": r.get("id"), "wettedness": y.get("wettedness"),
                     "verdict": y.get("verdict"), "heat_removed_w": y.get("heat_removed_w"),
                     "cooling_capacity_w": y.get("cooling_capacity_w"), "convection_w": y.get("convection_w"),
                     "sweat_capacity_w": y.get("sweat_capacity_w"), "air_speed_at_skin": y.get("air_speed_at_skin"),
                     "air_temp_at_skin": y.get("air_temp_at_skin")})
    rows.sort(key=lambda r: r["wettedness"] if r["wettedness"] is not None else 99)
    return "Best (driest) first:\n" + json.dumps([{k: (round(v, 3) if isinstance(v, float) else v) for k, v in r.items()} for r in rows], indent=1)


# -- Clip Studio -------------------------------------------------------------------------------
# clip_guide.txt and clip_ideas.json are written from the studio's own code by
# tests/make_clip_files.mjs, so this text always matches the app.

def _ideas() -> List[dict]:
    return json.loads((web_dir() / "clip_ideas.json").read_text(encoding="utf-8"))


def tool_clip_guide(store: Store, args: dict) -> str:
    return (web_dir() / "clip_guide.txt").read_text(encoding="utf-8")


def tool_clip_ideas(store: Store, args: dict) -> str:
    key = str(args.get("id") or "").strip().lower()
    if key:
        for i in _ideas():
            if i["id"] == key:
                return json.dumps(i["scene"], indent=1)
        raise ValueError("no such idea; call list_clip_ideas without an id")
    return "\n".join(f"- {i['id']} ({i['group']}): {i['scene']['title']} {i['scene'].get('question', '')}".rstrip() for i in _ideas())


def _clip_answer(info: dict, jid: str, wait: float):
    end = time.time() + min(max(wait, 0), MAX_WAIT)
    while True:
        st = _call(info, "GET", f"/api/jobs/{jid}")
        if st["status"] in ("done", "error") or time.time() >= end:
            break
        time.sleep(1.0)
    if st["status"] == "error":
        return f"The video wasn't made: {st.get('error')}"
    if st["status"] != "done":
        return (f"Still working ({st.get('progress', 0) * 100:.0f}%: {st.get('message')}). "
                f"Call check_clip with job_id {jid} to keep waiting.")
    clip = st.get("clip") or {}
    out = [{"type": "text", "text": "The video is saved.\n" + _clip_text(info, clip)}]
    try:
        jpg = _call(info, "GET", f"/api/studio/video/{clip.get('video')}/media?kind=jpg", raw=True)
        out.append({"type": "image", "data": base64.b64encode(jpg).decode("ascii"), "mimeType": "image/jpeg"})
    except Exception:  # the cover is a nicety
        pass
    return out


def _clip_text(info: dict, clip: dict) -> str:
    keep = {k: clip.get(k) for k in ("title", "sides", "values", "result", "notes", "report", "seconds") if clip.get(k)}
    try:
        v = _call(info, "GET", f"/api/studio/video/{clip.get('video')}")
        keep.update({k: v.get(k) for k in ("mp4", "caption", "pinned") if v.get(k)})
    except Exception:
        pass
    return json.dumps(keep, indent=1, default=str, ensure_ascii=False)


def tool_make_clip(store: Store, args: dict):
    info = ensure_app()
    scene = args.get("scene")
    if isinstance(scene, str):
        scene = json.loads(scene)
    if not isinstance(scene, dict):
        raise ValueError("send the clip as a JSON object in `scene`; call clip_guide for the format")
    job = _call(info, "POST", "/api/jobs", {"scene": scene, **{k: args[k] for k in ("detail", "format") if args.get(k)}})
    return _clip_answer(info, job["id"], float(args.get("wait") or MAX_WAIT))


def tool_check_clip(store: Store, args: dict):
    info = _app_info()
    if not info:
        raise RuntimeError("AirflowLab isn't running, so that clip is gone. Make it again.")
    return _clip_answer(info, str(args.get("job_id")), float(args.get("wait") or MAX_WAIT))


def tool_find_things(store: Store, args: dict) -> str:
    """Search the library of ready-made 3D things; starts its one-time download when it isn't here."""
    from .library import Library

    lib = Library()
    if lib.state()["state"] != "ready":
        st = _call(ensure_app(), "POST", "/api/library/get", {})
        if st["state"] != "ready":
            done = f"{st['got'] / 1e6:.0f} of {st['size'] / 1e6:.0f} MB" if st["state"] == "getting" else st.get("error") or "not started"
            return (f"The library of {st['count']:,} ready-made 3D things is downloading once ({done}). "
                    "Call find_things again in a minute. Meanwhile the built-in things in clip_guide work.")
    text, limit = str(args.get("text") or "").strip(), min(int(args.get("limit") or 20), 60)
    if not text:
        return "Categories: " + ", ".join(label for _, label, _ in lib.groups()) + ". Search with a word, like cow, couch or school bus."
    rows = lib.find(text, limit)
    if not rows:
        return f"Nothing in the library matches '{text}'. Try a simpler word, or a built-in thing from clip_guide."
    out = []
    for t in rows:
        item = {"what": "model:@" + t["id"], "name": t["name"], "category": t["label"], "size_m": t["size"]}
        if t.get("y"):
            item["y"] = t["y"]
        if t.get("heat"):
            item["heat"] = t["heat"]
        out.append(item)
    return ("Put one in a clip's things like a built-in thing: {\"what\": <what>, \"at\": [x, z]} plus "
            "\"y\" and \"heat\" when given (people and animals give off body heat). Sizes are real, in metres (width, height, "
            "length; it faces +z), so keep \"size\": 1. Credits for the video are added on their own.\n" + json.dumps(out, indent=1))


SCEN_SCHEMA = {"type": "object", "description": "A full room: {name, room:{...}, person:{...}, objects:[...], sim:{quality}}. Call get_guide for every field."}
TOOLS: Dict[str, dict] = {
    "get_guide": {"fn": tool_guide, "read": True,
                  "description": "How AirflowLab works: coordinates, every object type and setting, and how to read results. Call this first.",
                  "schema": {"type": "object", "properties": {}}},
    "get_room": {"fn": tool_get_room, "read": True, "description": "The room currently open in AirflowLab, as JSON.",
                 "schema": {"type": "object", "properties": {}}},
    "set_room": {"fn": tool_set_room, "read": False,
                 "description": "Replace the room in AirflowLab (the window updates). Send the whole room; values are checked and clamped.",
                 "schema": {"type": "object", "properties": {"scenario": SCEN_SCHEMA}, "required": ["scenario"]}},
    "list_presets": {"fn": tool_presets, "read": True, "description": "Ready-made rooms (bedroom with box fan, ceiling fan, window AC...).",
                     "schema": {"type": "object", "properties": {}}},
    "load_preset": {"fn": tool_load_preset, "read": False, "description": "Open a ready-made room by name.",
                    "schema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}},
    "run_simulation": {
        "fn": tool_run, "read": False,
        "description": "Run the 3D airflow simulation on the user's GPU and return how much heat leaves their body and how sweaty "
                       "they'd be. Uses the given room (or the open one). Opens the app if needed. Waits up to 50 s; if it isn't "
                       "done, call check_simulation with the job id.",
        "schema": {"type": "object", "properties": {
            "scenario": SCEN_SCHEMA,
            "label": {"type": "string", "description": "Short name for this run, e.g. 'box fan at foot of bed, high'"},
            "seconds": {"type": "number", "description": "Simulated seconds of airflow (default 40, 5-600)"},
            "average": {"type": "number", "description": "Average results over the last this-many seconds (default 1/3 of the run, at most 15)"},
            "quality": {"type": "string", "enum": ["fast", "balanced", "detailed", "ultra"]},
            "wait": {"type": "number", "description": "Seconds to wait here for it (max 50)"},
        }}},
    "check_simulation": {"fn": tool_check, "read": True, "description": "Wait for (and get) a simulation started by run_simulation.",
                         "schema": {"type": "object", "properties": {"job_id": {"type": "string"}, "wait": {"type": "number"}}, "required": ["job_id"]}},
    "list_results": {"fn": tool_list_results, "read": True, "description": "Saved simulation results, newest first, with the key numbers.",
                     "schema": {"type": "object", "properties": {"limit": {"type": "integer"}}}},
    "get_result": {"fn": tool_get_result, "read": True, "description": "One saved result in full (by id or label), including its per-body-part breakdown.",
                   "schema": {"type": "object", "properties": {"id": {"type": "string", "description": "Result id or label"}}, "required": ["id"]}},
    "compare_results": {"fn": tool_compare, "read": True, "description": "Side-by-side key numbers for several results, driest first.",
                        "schema": {"type": "object", "properties": {"results": {"type": "array", "items": {"type": "string"}, "description": "Result ids or labels"}}, "required": ["results"]}},
    "clip_guide": {"fn": tool_clip_guide, "read": True,
                   "description": "Clip Studio (short comparison videos from a real 3D airflow simulation, for TikTok, Reels and Shorts): the clip "
                                  "format, every thing that can be placed, and the rules. Call this before make_clip.",
                   "schema": {"type": "object", "properties": {}}},
    "list_clip_ideas": {"fn": tool_clip_ideas, "read": True,
                        "description": "Ready-made clips. With an id, the whole clip as JSON: a good starting point to change.",
                        "schema": {"type": "object", "properties": {"id": {"type": "string"}}}},
    "make_clip": {
        "fn": tool_make_clip, "read": False,
        "description": "Simulate a clip on the user's GPU and save it as a video file in their Videos folder. Opens the app if needed. Returns the "
                       "measured numbers, the caption and a picture of the last frame. Try detail 'draft' first to check the set, then leave detail "
                       "out: it picks what the clip needs. Waits up to 50 s; if it isn't done, call check_clip.",
        "schema": {"type": "object", "properties": {
            "scene": {"type": "object", "description": "The clip: {title, question, place, things, sides, show, measure, time, ...}. Call clip_guide."},
            "detail": {"type": "string", "enum": ["auto", "draft", "good", "best", "max"]},
            "format": {"type": "string", "enum": ["vertical", "portrait", "square", "wide"]},
            "wait": {"type": "number", "description": "Seconds to wait here for it (max 50)"},
        }, "required": ["scene"]}},
    "find_things": {"fn": tool_find_things, "read": True,
                    "description": "Search AirflowLab's library of about 3,000 ready-made 3D things at real size (animals, people, cars, planes, "
                                   "furniture, food, toys...) to put in a clip. Returns what to write in the clip for each match.",
                    "schema": {"type": "object", "properties": {"text": {"type": "string", "description": "What to look for, like 'cow' or 'school bus'"},
                                                              "limit": {"type": "number", "description": "Most matches to return (default 20)"}}}},
    "check_clip": {"fn": tool_check_clip, "read": True, "description": "Wait for (and get) a clip started by make_clip.",
                   "schema": {"type": "object", "properties": {"job_id": {"type": "string"}, "wait": {"type": "number"}}, "required": ["job_id"]}},
}


# -- JSON-RPC over stdio -----------------------------------------------------------------------

def handle(message: dict, store_factory: Callable[[], Store] = Store) -> Optional[dict]:
    method, mid = message.get("method"), message.get("id")
    if mid is None:
        return None

    def ok(result):
        return {"jsonrpc": "2.0", "id": mid, "result": result}

    def err(code, text):
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": text}}

    if method == "initialize":
        asked = (message.get("params") or {}).get("protocolVersion")
        return ok({"protocolVersion": asked or PROTOCOL, "capabilities": {"tools": {}},
                   "serverInfo": {"name": SERVER_NAME, "title": APP_NAME, "version": __version__},
                   "instructions": "AirflowLab: 3D airflow and body-heat simulation of the user's room on their GPU. "
                                   "Call get_guide first, then get_room. To compare cooling ideas, run_simulation each "
                                   "with a label and use compare_results; lower wettedness = less sweaty. It also makes "
                                   "short airflow videos for social media: clip_guide, then make_clip."})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": [{"name": name, "description": t["description"], "inputSchema": t["schema"],
                              "annotations": {"readOnlyHint": t["read"]}} for name, t in TOOLS.items()]})
    if method == "tools/call":
        params = message.get("params") or {}
        tool = TOOLS.get(params.get("name"))
        if not tool:
            return err(-32602, f"unknown tool {params.get('name')!r}")
        try:
            got = tool["fn"](store_factory(), params.get("arguments") or {})
            return ok({"content": got if isinstance(got, list) else [{"type": "text", "text": got}], "isError": False})
        except Exception as exc:
            return ok({"content": [{"type": "text", "text": f"AirflowLab couldn't do that: {exc}"}], "isError": True})
    return err(-32601, f"method not found: {method}")


def serve(stdin=None, stdout=None) -> int:
    if stdin is None and stdout is None:
        for stream, kw in ((sys.stdin, {}), (sys.stdout, {"newline": "\n"})):
            try:
                stream.reconfigure(encoding="utf-8", **kw)
            except (AttributeError, ValueError):
                pass
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}}
        else:
            reply = handle(message) if isinstance(message, dict) else None
        if reply is not None:
            stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            stdout.flush()
    return 0


# -- adding AirflowLab to Claude Desktop ------------------------------------------------------
def claude_config_path() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / ".config")
    return Path(base) / "Claude" / "claude_desktop_config.json"


def claude_config_paths() -> List[Path]:
    """Where Claude Desktop may keep its settings. The normal installer uses
    %APPDATA%\\Claude; the Microsoft Store version keeps a private copy under
    %LOCALAPPDATA%\\Packages\\Claude_*\\LocalCache\\Roaming\\Claude and never reads
    the normal one. Folders that exist come first."""
    paths = [claude_config_path()]
    local = os.environ.get("LOCALAPPDATA")
    if local:
        try:
            for pkg in sorted(Path(local, "Packages").glob("Claude_*")):
                paths.append(pkg / "LocalCache" / "Roaming" / "Claude" / "claude_desktop_config.json")
        except OSError:
            pass
    existing = [p for p in paths if p.parent.is_dir()]
    return existing or paths[:1]


def server_command() -> dict:
    """How Claude Desktop should start this server: this Python (console
    version, so stdin/stdout work), with the app's folder on PYTHONPATH.
    Only the keys Claude Desktop documents (command, args, env)."""
    exe = Path(sys.executable)
    if exe.name.lower() == "pythonw.exe" and (exe.parent / "python.exe").exists():
        exe = exe.parent / "python.exe"
    app_dir = Path(__file__).resolve().parent.parent
    return {"command": str(exe), "args": ["-m", "airflow_lab", "mcp"],
            "env": {"PYTHONPATH": str(app_dir), "PYTHONIOENCODING": "utf-8"}}


def _install_one(path: Path) -> dict:
    config: dict = {}
    if path.exists():
        try:
            config = json.loads(path.read_text(encoding="utf-8-sig") or "{}")
        except ValueError:
            raise ValueError(f"Claude Desktop's config file isn't valid JSON, so I left it alone: {path}") from None
        if not isinstance(config, dict):
            raise ValueError(f"Unexpected content in {path}; left it alone.")
        shutil.copy2(path, path.with_suffix(".json.bak"))
    servers = config.setdefault("mcpServers", {})
    if not isinstance(servers, dict):
        raise ValueError("Claude Desktop's config has an unexpected mcpServers entry; left it alone.")
    servers[SERVER_NAME] = server_command()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(config, indent=2), encoding="utf-8")
    os.replace(tmp, path)
    return {"path": str(path), "server": servers[SERVER_NAME]}


def install_claude_desktop(path: Optional[Path] = None) -> dict:
    """Add (or update) AirflowLab in Claude Desktop's config: every copy it
    may read (see claude_config_paths). Old files are kept as .bak. Claude
    Desktop must be quit fully (tray icon > Quit) and opened again."""
    paths = [path] if path else claude_config_paths()
    done = [_install_one(p) for p in paths]
    return {"path": done[0]["path"], "paths": [d["path"] for d in done], "server": done[0]["server"], "time": time.time()}


def _log_tail(folder: Path, lines: int = 25) -> List[str]:
    """The end of Claude Desktop's log about this server, if it has one."""
    out: List[str] = []
    for name in (f"mcp-server-{SERVER_NAME}.log", "mcp.log"):
        try:
            text = (folder / "logs" / name).read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        if name == "mcp.log":
            text = [l for l in text if SERVER_NAME in l]
        out += [f"[{name}] {l}" for l in text[-lines:]]
    return out[-lines:]


def claude_desktop_status(path: Optional[Path] = None) -> dict:
    paths = [path] if path else claude_config_paths()
    configs = []
    for p in paths:
        installed = False
        try:
            installed = SERVER_NAME in (json.loads(p.read_text(encoding="utf-8-sig")).get("mcpServers") or {})
        except (OSError, ValueError, AttributeError):
            pass
        configs.append({"path": str(p), "installed": installed, "store": "Packages" in p.parts,
                        "folderExists": p.parent.is_dir()})
    first = configs[0]
    return {"path": first["path"], "installed": all(c["installed"] for c in configs), "claudeFound": any(c["folderExists"] for c in configs),
            "configs": configs, "log": _log_tail(Path(first["path"]).parent), "command": server_command()}


def self_test(timeout: float = 25) -> dict:
    """Start the server the way Claude Desktop would and ask it for its tools."""
    import subprocess

    cmd = server_command()
    env = dict(os.environ, **cmd["env"])
    messages = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": PROTOCOL}},
                {"jsonrpc": "2.0", "method": "notifications/initialized"},
                {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}]
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.run([cmd["command"], *cmd["args"]], input="\n".join(json.dumps(m) for m in messages) + "\n",
                              capture_output=True, text=True, encoding="utf-8", env=env, timeout=timeout,
                              cwd=cmd["env"]["PYTHONPATH"], creationflags=flags)
    except FileNotFoundError:
        return {"ok": False, "error": f"Python wasn't found at {cmd['command']}"}
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "The server didn't answer within 25 seconds"}
    tools = 0
    for line in proc.stdout.splitlines():
        try:
            msg = json.loads(line)
        except ValueError:
            return {"ok": False, "error": f"Unexpected output (it must be JSON only): {line[:200]}"}
        if msg.get("id") == 2:
            tools = len((msg.get("result") or {}).get("tools") or [])
    if tools:
        return {"ok": True, "tools": tools}
    err = (proc.stderr or "").strip().splitlines()[-8:]
    return {"ok": False, "error": "\n".join(err) or f"No answer (exit code {proc.returncode})"}
