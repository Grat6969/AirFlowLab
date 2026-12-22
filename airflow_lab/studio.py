"""Clip Studio's files: saved clips, imported 3D models, finished videos, and
a short-lived link to fetch one video on a phone over the home network."""

from __future__ import annotations

import html
import json
import logging
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, List, Optional

from .paths import config_dir
from .store import SAFE_ID, _write

log = logging.getLogger(__name__)

MAX_FILE = 2 * 1024 * 1024 * 1024  # one video or model
SHARE_SECONDS = 20 * 60
MODEL_KINDS = (".stl", ".obj", ".ply", ".glb")
KINDS = {"mp4": "video/mp4", "jpg": "image/jpeg"}
SETTINGS = {"handle": str, "tags": str, "units": str, "format": str, "fps": (int, float), "rate": (int, float), "live": (int, float), "big": (int, float),
            "music": (int, float), "voice": (int, float), "wind": (int, float), "chime": (int, float),
            "more": str, "seen": str, "last": str, "page": str, "mine": (int, float), "dots": (int, float),
            "checked": (int, float), "latest": str, "ver": str, "hide": str, "roomseen": str, "roomstep": str, "roomdots": (int, float), "roomsolid": (int, float)}  # ver: the version that ran last, to tell what is new after an update; roomdots/roomsolid: how many particles My room shows and how solid they are; checked/latest/hide: the daily look for updates and the day its banner was closed; roomseen/roomstep: the same as seen and the step, for My room; more: which "More options" are open; seen: what was explained once; last: the clip to open next time; mine: use the saved style on new clips
MAX_STYLE = 20_000  # characters of "My style"
MAX_PICTURE = 80_000  # characters of a clip's small picture
MAX_LOGO = 5_000_000  # bytes


def videos_dir() -> Path:
    """Videos\\AirflowLab (wherever Windows keeps the Videos folder)."""
    override = os.environ.get("AIRFLOWLAB_VIDEOS")
    if override:
        return Path(override)
    base = Path.home() / "Videos"
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class GUID(ctypes.Structure):
                _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]

            videos = GUID(0x18989B1D, 0x99B5, 0x455B, (ctypes.c_ubyte * 8)(0x84, 0x1C, 0xAB, 0x7C, 0x74, 0xE4, 0xDD, 0xFC))
            out = ctypes.c_wchar_p()
            if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(videos), 0, None, ctypes.byref(out)) == 0 and out.value:
                base = Path(out.value)
                ctypes.windll.ole32.CoTaskMemFree(out)
        except Exception:  # an odd profile: the usual place is fine
            log.exception("Could not look up the Videos folder")
    return base / "AirflowLab"


def file_name(title: str) -> str:
    """A title as a Windows file name."""
    name = re.sub(r"[^\w .,()'-]+", " ", title or "", flags=re.UNICODE)
    name = re.sub(r"\s+", " ", name).strip(" .")[:70].strip(" .")
    if re.fullmatch(r"(?i)con|prn|aux|nul|com\d|lpt\d", name):
        name += " clip"
    return name or "Clip"


def _read(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("not an object")
    return data


class Studio:
    def __init__(self, root: Optional[Path] = None, videos: Optional[Path] = None) -> None:
        self.root = root or config_dir() / "studio"
        self._videos = videos
        for name in ("clips", "videos", "models"):
            (self.root / name).mkdir(parents=True, exist_ok=True)
        self.shares: Dict[str, dict] = {}
        self._share_server: Optional[ThreadingHTTPServer] = None
        self._lock = threading.Lock()

    @property
    def folder(self) -> Path:
        path = self._videos or videos_dir()
        path.mkdir(parents=True, exist_ok=True)
        return path

    def state(self) -> dict:
        return {"settings": self.settings(), "clips": self.clips(), "videos": self.videos(), "models": self.models(),
                "folder": str(self._videos or videos_dir()), "logo": (self.root / "logo.png").exists()}

    # -- settings --
    def settings(self) -> dict:
        try:
            return _read(self.root / "settings.json")
        except (OSError, ValueError):
            return {}

    def save_settings(self, given) -> dict:
        out = self.settings()
        for key, kind in SETTINGS.items():
            value = (given or {}).get(key)
            if isinstance(value, kind) and not isinstance(value, bool):
                out[key] = value[:300] if isinstance(value, str) else value
        if "style" in (given or {}):  # the look saved with "My style"; None forgets it
            style = given["style"]
            if style is None:
                out.pop("style", None)
            elif isinstance(style, dict) and len(json.dumps(style)) <= MAX_STYLE:
                out["style"] = style
        _write(self.root / "settings.json", out)
        return out

    # -- clips being worked on --
    def _clip_path(self, cid: str) -> Path:
        if not SAFE_ID.fullmatch(cid or ""):
            raise ValueError("bad clip id")
        return self.root / "clips" / f"{cid}.json"

    def clips(self) -> List[dict]:
        out = []
        for path in (self.root / "clips").glob("*.json"):
            try:
                c = _read(path)
            except (OSError, ValueError):
                continue
            out.append({"id": path.stem, "name": c.get("name") or "Untitled", "saved": c.get("saved") or 0, "pic": c.get("pic") or ""})
        return sorted(out, key=lambda c: c["saved"], reverse=True)

    def save_clip(self, given) -> dict:
        scene = (given or {}).get("scene")
        if not isinstance(scene, dict):
            raise ValueError("no clip to save")
        cid = str(given.get("id") or "")
        if not SAFE_ID.fullmatch(cid):
            cid = "c" + str(int(time.time() * 1000)) + secrets.token_hex(2)
        name = str(given.get("name") or scene.get("title") or "Untitled")[:120]
        pic = given.get("pic")
        if not (isinstance(pic, str) and pic.startswith("data:image/jpeg;base64,") and len(pic) <= MAX_PICTURE):
            try:  # no new picture: keep the one it had
                pic = _read(self._clip_path(cid)).get("pic")
            except (OSError, ValueError):
                pic = None
        _write(self._clip_path(cid), {"name": name, "saved": time.time(), "scene": scene, **({"pic": pic} if pic else {})})
        if given.get("last"):  # the window is closing: open this one next time
            self.save_settings({"last": cid})
        return {"id": cid, "name": name}

    def clip(self, cid: str) -> dict:
        try:
            return _read(self._clip_path(cid))
        except OSError:
            raise KeyError("that clip is gone") from None

    def delete_clip(self, cid: str) -> None:
        self._clip_path(cid).unlink(missing_ok=True)

    # -- the channel's logo --
    def save_logo(self, stream, length: int) -> dict:
        if not 8 < length <= MAX_LOGO:
            raise ValueError("that picture is too big")
        self._receive(self.root / "logo.png", stream, length)
        return {"ok": True}

    def logo(self) -> bytes:
        try:
            return (self.root / "logo.png").read_bytes()
        except OSError:
            raise KeyError("no logo yet") from None

    # -- 3D models --
    def models(self) -> dict:
        out = {}
        for path in sorted((self.root / "models").glob("*.json")):
            try:
                m = _read(path)
                if (self.root / "models" / m["stored"]).is_file():
                    out[m["name"]] = {"file": m["file"], "size": m.get("size"), "up": m.get("up") or None}
            except (OSError, ValueError, KeyError):
                continue
        return out

    def _model(self, name: str) -> dict:
        for path in (self.root / "models").glob("*.json"):
            try:
                m = _read(path)
            except (OSError, ValueError):
                continue
            if m.get("name") == name:
                m["path"] = path
                return m
        raise KeyError(f"no 3D model called {name}")

    def save_model(self, name: str, file: str, size: str, up: str, stream, length: int) -> dict:
        name = re.sub(r"[^\w .()-]+", "", name or "").strip()[:40]
        kind = Path(file or "").suffix.lower()
        if not name or kind not in MODEL_KINDS:
            raise ValueError("use an STL, OBJ, PLY or GLB file")
        try:
            old = self._model(name)
            old["path"].unlink(missing_ok=True)
            (self.root / "models" / str(old.get("stored"))).unlink(missing_ok=True)
        except KeyError:
            pass
        mid = "m" + str(int(time.time() * 1000)) + secrets.token_hex(2)
        self._receive(self.root / "models" / (mid + kind), stream, length)
        _write(self.root / "models" / f"{mid}.json", {"name": name, "file": file_name(Path(file).stem) + kind, "stored": mid + kind,
                                                      "size": float(size or 0) or None, "up": up if up in ("y", "z") else None})
        return {"name": name}

    def model_bytes(self, name: str) -> bytes:
        return (self.root / "models" / self._model(name)["stored"]).read_bytes()

    # -- finished videos --
    def _video_path(self, vid: str) -> Path:
        if not SAFE_ID.fullmatch(vid or ""):
            raise ValueError("bad video id")
        return self.root / "videos" / f"{vid}.json"

    def video(self, vid: str) -> dict:
        try:
            return _read(self._video_path(vid))
        except OSError:
            raise KeyError("that video is gone") from None

    def videos(self) -> List[dict]:
        out = []
        for path in (self.root / "videos").glob("*.json"):
            try:
                v = _read(path)
            except (OSError, ValueError):
                continue
            mp4 = Path(str(v.get("mp4") or ""))
            if not v.get("mp4") or not mp4.is_file():
                continue  # still being written, or the file was moved or deleted
            out.append({"id": path.stem, "title": v.get("title") or "Clip", "created": v.get("created") or 0, "seconds": v.get("seconds") or 0,
                        "size": mp4.stat().st_size, "result": v.get("result") or "", "path": str(mp4), "cover": bool(v.get("jpg")) and Path(str(v["jpg"])).is_file()})
        return sorted(out, key=lambda v: v["created"], reverse=True)

    def new_video(self, meta) -> dict:
        if not isinstance(meta, dict):
            raise ValueError("no details")
        vid = "v" + str(int(time.time() * 1000)) + secrets.token_hex(2)
        meta = {k: v for k, v in meta.items() if k not in ("mp4", "jpg", "id", "created")}
        base = file_name(str(meta.get("name") or meta.get("title") or "Clip"))
        with self._lock:
            name, n = base, 2
            while (self.folder / f"{name}.mp4").exists():
                name, n = f"{base} {n}", n + 1
            (self.folder / f"{name}.mp4").touch()  # keeps the name ours
        _write(self._video_path(vid), {**meta, "created": time.time(), "file": name})
        return {"id": vid}

    def put_file(self, vid: str, kind: str, stream, length: int) -> dict:
        v = self.video(vid)
        if kind not in KINDS:
            raise ValueError("unknown kind of file")
        target = self.folder / (v["file"] + (".mp4" if kind == "mp4" else " cover.jpg"))
        self._receive(target, stream, length)
        v[kind] = str(target)
        _write(self._video_path(vid), v)
        return {"path": str(target)}

    def words(self, vid: str, given) -> dict:
        v = self.video(vid)
        for key in ("caption", "pinned"):
            if isinstance((given or {}).get(key), str):
                v[key] = given[key][:5000]
        _write(self._video_path(vid), v)
        return {"ok": True}

    def media(self, vid: str, kind: str) -> Path:
        v = self.video(vid)
        path = Path(str(v.get(kind) or ""))
        if kind not in KINDS or not v.get(kind) or not path.is_file():
            raise KeyError("that file is gone")
        return path

    def delete_video(self, vid: str) -> dict:
        v = self.video(vid)
        for kind in KINDS:
            if v.get(kind):
                Path(v[kind]).unlink(missing_ok=True)
        self._video_path(vid).unlink(missing_ok=True)
        return {"ok": True}

    def reveal(self, vid: str) -> dict:
        path = self.media(vid, "mp4")
        if sys.platform == "win32":
            subprocess.Popen(f'explorer.exe /select,"{path}"')
        return {"path": str(path)}

    @staticmethod
    def _receive(target: Path, stream, length: int) -> None:
        if not 0 < length <= MAX_FILE:
            raise ValueError("empty or far too big")
        target.parent.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(target.parent).free < length + 50_000_000:
            raise ValueError("the disk is nearly full")
        tmp = target.with_name(target.name + ".part")
        left = length
        with open(tmp, "wb") as out:
            while left:
                block = stream.read(min(left, 1 << 20))
                if not block:
                    break
                out.write(block)
                left -= len(block)
        if left:
            tmp.unlink(missing_ok=True)
            raise ValueError("the file was cut off")
        os.replace(tmp, target)

    # -- to a phone --
    def share(self, vid: str) -> dict:
        """A link that works on this network for 20 minutes and shows one video."""
        path = self.media(vid, "mp4")
        v = self.video(vid)
        with self._lock:
            now = time.time()
            self.shares = {k: s for k, s in self.shares.items() if s["until"] > now}
            key = secrets.token_urlsafe(9).replace("-", "a").replace("_", "b")
            self.shares[key] = {"path": path, "title": v.get("title") or "Clip", "caption": v.get("caption") or "", "until": now + SHARE_SECONDS}
            if not self._share_server:
                self._share_server = self._start_share()
            port = self._share_server.server_address[1]
        return {"url": f"http://{local_address()}:{port}/{key}", "minutes": SHARE_SECONDS // 60}

    def _start_share(self) -> ThreadingHTTPServer:
        studio = self

        class Handler(BaseHTTPRequestHandler):
            server_version = "AirflowLab"
            protocol_version = "HTTP/1.1"
            timeout = 60

            def log_message(self, fmt, *args):
                log.debug("share: " + fmt, *args)

            def do_GET(self):
                bits = self.path.split("?")[0].strip("/").split("/")
                item = studio.shares.get(bits[0])
                if not item or item["until"] < time.time() or len(bits) > 2:
                    return self._page(404, "<h1>This link has run out</h1><p>Make a new one in Clip Studio.</p>")
                if len(bits) == 1:
                    title, cap = html.escape(item["title"]), html.escape(item["caption"])
                    name = html.escape(file_name(item["title"]).replace(" ", "-"), quote=True)
                    return self._page(200, f"<h1>{title}</h1><video controls playsinline src=\"{bits[0]}/video.mp4\"></video>"
                                           f"<a class=b download=\"{name}.mp4\" href=\"{bits[0]}/save.mp4\">Download the video</a>"
                                           f"<p>iPhone: after downloading, open it from Files or the arrow in the address bar, then Share &gt; Save Video.</p>"
                                           f"<h2>Caption</h2><textarea readonly rows=7 onclick=\"this.select()\">{cap}</textarea>")
                if bits[1] not in ("video.mp4", "save.mp4"):
                    return self._page(404, "<h1>Nothing here</h1>")
                extra = {"Content-Disposition": f'attachment; filename="{file_name(item["title"]).encode("ascii", "ignore").decode().strip() or "clip"}.mp4"'} if bits[1] == "save.mp4" else {}
                send_file(self, item["path"], "video/mp4", extra)

            do_HEAD = do_GET

            def _page(self, status, body):
                data = ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>AirflowLab</title>"
                        "<style>body{font:17px system-ui;margin:0;padding:18px;background:#0f1218;color:#e6eaf0}h1{font-size:21px}h2{font-size:16px}video{width:100%;max-height:60vh;border-radius:12px;background:#000}"
                        ".b{display:block;background:#1f4f86;color:#fff;text-align:center;padding:14px;border-radius:10px;margin:14px 0;text-decoration:none;font-weight:600}textarea{width:100%;box-sizing:border-box;font:15px system-ui;background:#161b23;color:inherit;border:1px solid #2a3240;border-radius:8px;padding:8px}</style>" + body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)

        server = ThreadingHTTPServer(("0.0.0.0", 0), Handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, name="Share", daemon=True).start()

        def close_when_idle():
            while True:
                time.sleep(30)
                with self._lock:
                    if any(s["until"] > time.time() for s in self.shares.values()):
                        continue
                    self._share_server = None
                server.shutdown()
                server.server_close()
                return

        threading.Thread(target=close_when_idle, daemon=True).start()
        return server


def local_address() -> str:
    """This PC's address on the home network (nothing is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def send_file(handler: BaseHTTPRequestHandler, path: Path, ctype: str, extra: Optional[dict] = None) -> None:
    """Send a file, or the part of it a video player asks for."""
    size = path.stat().st_size
    start, end, status = 0, size - 1, 200
    m = re.fullmatch(r"bytes=(\d*)-(\d*)", handler.headers.get("Range") or "")
    if m and (m.group(1) or m.group(2)) and size:
        if m.group(1):
            start, end = int(m.group(1)), min(int(m.group(2) or size - 1), size - 1)
        else:
            start = max(0, size - int(m.group(2)))
        if start > end:
            handler.send_response(416)
            handler.send_header("Content-Range", f"bytes */{size}")
            handler.send_header("Content-Length", "0")
            handler.end_headers()
            return
        status = 206
    handler.send_response(status)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(end - start + 1))
    handler.send_header("Accept-Ranges", "bytes")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.send_header("Cache-Control", "no-store")
    if status == 206:
        handler.send_header("Content-Range", f"bytes {start}-{end}/{size}")
    for k, v in (extra or {}).items():
        handler.send_header(k, v)
    handler.end_headers()
    if handler.command == "HEAD":
        return
    with open(path, "rb") as f:
        f.seek(start)
        left = end - start + 1
        while left:
            block = f.read(min(left, 1 << 18))
            if not block:
                return
            handler.wfile.write(block)
            left -= len(block)
