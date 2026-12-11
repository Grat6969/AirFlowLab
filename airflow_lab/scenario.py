"""Room scenarios: the shared catalog, defaults, checks and ready-made presets.

The browser side (web/js/scenario.js) does the full job; this keeps what
Claude sends through the MCP tool sane before it reaches the app, and gives
clear errors instead of silently ignoring mistakes."""

from __future__ import annotations

import copy
import json
from functools import lru_cache
from typing import Any, Dict, List, Tuple

from .paths import web_dir


@lru_cache(maxsize=1)
def catalog() -> dict:
    return json.loads((web_dir() / "catalog.json").read_text(encoding="utf-8"))


def _num(v: Any, default: float) -> float:
    if isinstance(v, bool):
        return default
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v)
        except ValueError:
            return default
    return default


def normalize(s: Any) -> Tuple[dict, List[str]]:
    """Fill in defaults and clamp values. Returns (scenario, problems): the
    problems are things that were ignored or changed, for Claude to read."""
    cat = catalog()
    problems: List[str] = []
    if not isinstance(s, dict):
        raise ValueError("scenario must be a JSON object")
    out: Dict[str, Any] = {"name": str(s.get("name") or "My room")[:80], "room": {}, "person": {}, "objects": [], "sim": {}}
    room = s.get("room") or {}
    for key, f in cat["room"].items():
        v = _num(room.get(key), f["default"])
        c = min(f["max"], max(f["min"], v))
        if key in room and c != v:
            problems.append(f"room.{key} {v} is outside {f['min']}..{f['max']}; used {c}")
        out["room"][key] = c
    for key in room:
        if key not in cat["room"]:
            problems.append(f"room.{key} is not a setting; ignored")
    person = s.get("person") or {}
    for key, f in cat["person"].items():
        v = person.get(key, f["default"])
        if "options" in f:
            if v not in f["options"]:
                if key in person:
                    problems.append(f"person.{key} must be one of {f['options']}; used {f['default']}")
                v = f["default"]
        else:
            v = _num(v, f["default"])
        out["person"][key] = v
    out["person"]["x"] = min(out["room"]["width"] - 0.2, max(0.2, out["person"]["x"]))
    out["person"]["z"] = min(out["room"]["depth"] - 0.2, max(0.2, out["person"]["z"]))
    quality = (s.get("sim") or {}).get("quality", cat["sim"]["quality"]["default"])
    out["sim"]["quality"] = quality if quality in cat["sim"]["quality"]["options"] else cat["sim"]["quality"]["default"]
    objects = s.get("objects") or []
    if not isinstance(objects, list):
        raise ValueError("objects must be a list")
    for n, o in enumerate(objects):
        if not isinstance(o, dict) or o.get("type") not in cat["types"]:
            problems.append(f"objects[{n}] has unknown type {o.get('type') if isinstance(o, dict) else o!r}; known: {sorted(cat['types'])}")
            continue
        t = cat["types"][o["type"]]
        item: Dict[str, Any] = {"id": str(o.get("id") or f"o{n + 1}"), "type": o["type"]}
        for key, d in t["defaults"].items():
            v = o.get(key, d)
            if isinstance(d, bool):
                v = v if isinstance(v, bool) else d
            elif isinstance(d, (int, float)):
                v = _num(v, d)
                info = cat["field_info"].get(key, {})
                lo, hi = info.get("min"), info.get("max")
                if lo is not None and v < lo:
                    v = lo
                if hi is not None and v > hi and key != "yaw":
                    v = hi
            else:
                opts = cat["field_info"].get(key, {}).get("options") or (t.get("kinds") if key == "kind" else None)
                if opts and v not in opts:
                    problems.append(f"objects[{n}].{key} {v!r} must be one of {opts}; used {d}")
                    v = d
                v = str(v)
            item[key] = v
        if "speeds" in t:
            sp = o.get("speed")
            item["speed"] = None if sp in (None, "") else min(8.0, max(0.0, _num(sp, 0)))
        if "yaw" in item:
            item["yaw"] = item["yaw"] % 360
        item.setdefault("name", str(o.get("name") or t["label"]))
        for key in o:
            if key not in item and key not in ("name",):
                problems.append(f"objects[{n}] ({o['type']}): {key} is not a setting; ignored")
        out["objects"].append(item)
    return out, problems


def _bedroom(**room) -> dict:
    r = {"width": 3.6, "depth": 4.0, "height": 2.45, "air_temp": 28, "wall_temp": 28.5, "humidity": 60}
    r.update(room)
    return {
        "name": "Bedroom",
        "room": r,
        "person": {"posture": "lying", "x": 1.4, "z": 1.1, "yaw": 180, "height": 1.78, "activity": "sleeping",
                   "clothing": "underwear", "cover": "sheet", "cover_parts": "legs"},
        "objects": [
            {"id": "bed", "type": "box", "kind": "bed", "x": 1.4, "z": 1.15, "y": 0, "yaw": 0, "width": 1.55, "depth": 2.05, "height": 0.6, "name": "Bed"},
            {"id": "nightstand", "type": "box", "kind": "nightstand", "x": 0.3, "z": 0.3, "y": 0, "width": 0.45, "depth": 0.4, "height": 0.6, "name": "Nightstand"},
            {"id": "dresser", "type": "box", "kind": "dresser", "x": 3.3, "z": 2.4, "y": 0, "yaw": 90, "width": 1.2, "depth": 0.5, "height": 0.9, "name": "Dresser"},
            {"id": "door", "type": "door", "wall": "front", "along": 3.0, "width": 0.85, "height": 2.0, "open": False, "hallway_temp": 26, "name": "Door"},
        ],
        "sim": {"quality": "balanced"},
    }


def presets() -> List[dict]:
    base = _bedroom()
    out = []

    def add(name: str, desc: str, objects: List[dict], **changes) -> None:
        s = copy.deepcopy(base)
        s["name"] = name
        s["objects"] += objects
        for k, v in changes.items():
            s[k].update(v)
        out.append({"name": name, "description": desc, "scenario": s})

    add("Hot bedroom, nothing on", "28 °C bedroom, door shut, no fan: the baseline to beat.", [])
    add("Box fan at the foot of the bed", "Box fan on the floor blowing along the bed.",
        [{"id": "fan", "type": "box_fan", "x": 1.4, "z": 3.4, "y": 0.62, "yaw": 180, "pitch": 5, "setting": "high", "name": "Box fan"}])
    add("Ceiling fan on high", "Ceiling fan over the bed, blowing down.",
        [{"id": "cfan", "type": "ceiling_fan", "x": 1.5, "z": 1.5, "drop": 0.35, "diameter": 1.3, "setting": "high", "name": "Ceiling fan"}])
    add("Oscillating pedestal fan", "Pedestal fan beside the bed, sweeping.",
        [{"id": "pfan", "type": "pedestal_fan", "x": 3.0, "z": 1.0, "y": 1.0, "yaw": 270, "pitch": -15, "setting": "medium", "oscillate": True, "osc_angle": 80, "name": "Pedestal fan"}])
    add("Window fan pulling in night air", "Window fan blowing 22 °C outside air in, door open a crack.",
        [{"id": "wfan", "type": "window_fan", "wall": "left", "along": 2.6, "y": 1.3, "size": 0.45, "mode": "intake", "setting": "high", "outdoor_temp": 22, "name": "Window fan"}])
    add("Window AC", "Window AC on the right wall.",
        [{"id": "ac", "type": "window_ac", "wall": "right", "along": 1.2, "y": 1.2, "width": 0.5, "temp": 15, "setting": "medium", "louver": 15, "name": "Window AC"}])
    gaming = copy.deepcopy(base)
    gaming["name"] = "Gaming at the desk"
    gaming["person"].update({"posture": "sitting", "x": 2.9, "z": 3.1, "yaw": 0, "activity": "gaming", "clothing": "light", "cover": "none"})
    gaming["objects"] = [o for o in gaming["objects"] if o["id"] != "dresser"] + [
        {"id": "desk", "type": "box", "kind": "desk", "x": 2.9, "z": 3.62, "y": 0, "width": 1.4, "depth": 0.7, "height": 0.74, "name": "Desk"},
        {"id": "pc", "type": "heat_source", "x": 3.45, "z": 3.62, "y": 0.0, "width": 0.24, "depth": 0.48, "height": 0.48, "power": 450, "name": "Gaming PC"},
        {"id": "monitors", "type": "heat_source", "x": 2.9, "z": 3.85, "y": 0.78, "width": 1.2, "depth": 0.1, "height": 0.4, "power": 70, "name": "Monitors"},
    ]
    out.append({"name": gaming["name"], "description": "Sitting at the desk with a 450 W gaming PC under it.", "scenario": gaming})
    return out


def default_scenario() -> dict:
    return normalize(presets()[1]["scenario"])[0]
