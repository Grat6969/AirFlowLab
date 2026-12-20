"""The running app: local server, the window, a queue of simulation jobs
from Claude, and shutting down once nothing needs it."""

from __future__ import annotations

import json
import logging
import os
import sys
import threading
import time
from logging.handlers import RotatingFileHandler
from typing import Dict, Optional

from . import APP_NAME, __version__
from .paths import config_dir
from .scenario import normalize, presets
from .server import Server, hello
from .store import Store, summary
from .library import Library
from .studio import Studio
from .updater import Updater, parse_version
from .window import open_window

log = logging.getLogger(__name__)

PREFERRED_PORT = 47815
RESTARTED = "AIRFLOWLAB_AFTER_UPDATE"  # tells the restarted copy that the old window will come back by itself
PAGE_TIMEOUT = 8.0  # seconds without a poll before the window counts as closed
IDLE_EXIT = 240.0  # quit this long after the window closes, when no job waits
JOB_FIELDS = {"room": ("id", "scenario", "seconds", "average", "label", "quality"), "studio": ("id", "scene", "detail", "format", "label")}


def setup_logging() -> None:
    path = config_dir() / "airflowlab.log"
    handler = RotatingFileHandler(path, maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(logging.INFO)


def server_info_path():
    return config_dir() / "server.json"


def read_server_info() -> Optional[dict]:
    try:
        info = json.loads(server_info_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(info, dict) or not hello(int(info.get("port") or 0)):
        return None
    return info


def is_older(info: Optional[dict], mine: str = __version__) -> bool:
    """Is the running copy described by ``info`` (server.json) an older version than this one?"""
    return info is not None and parse_version(str(info.get("version") or "")) < parse_version(mine)


def port_free(port: int) -> bool:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            if os.name != "nt":  # as the server binds (closed connections still waiting don't count)
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def stop_running(info: dict, wait: float = 12.0) -> bool:
    """Make an older running copy quit (politely first, then by its process id) and wait until its port is free."""
    import signal
    import urllib.request

    port, pid = int(info.get("port") or 0), int(info.get("pid") or 0)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:  # newer copies understand this; older ones are ended by their process id below
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/quit", data=b"{}", method="POST",
                                     headers={"X-Token": str(info.get("token") or ""), "Content-Type": "application/json"})
        with opener.open(req, timeout=3) as resp:
            asked = bool(json.loads(resp.read()).get("ok"))
    except Exception:
        asked = False
    for attempt in range(2):
        if not asked or attempt:
            if pid and pid != os.getpid():
                try:
                    os.kill(pid, signal.SIGTERM)
                except OSError as exc:
                    log.info("Could not end the old copy (pid %s): %s", pid, exc)
        end, gone = time.time() + wait / 2, 0.0
        while time.time() < end:
            if not hello(port, timeout=0.5):
                gone = gone or time.time()
                if not port or port_free(port) or time.time() - gone > 3:  # quiet and free (or quiet long enough)
                    return True
            time.sleep(0.25)
    return False


class AppContext:
    def __init__(self) -> None:
        self.store = Store()
        self.studio = Studio()
        self.library = Library()
        self.updater = Updater()
        self.jobs: Dict[str, dict] = {}
        self.lock = threading.Lock()
        self.last_page = 0.0
        self.last_seen = {"room": 0.0, "studio": 0.0}
        self.last_activity = time.time()
        self.started = time.time()
        self.server: Optional[Server] = None
        self.quit = threading.Event()
        self._window_opened_at = 0.0
        self.restart_after = False
        self.page_hello = 0.0  # when a window last asked /api/hello while waiting for the new version

    # -- state for the page --
    def state(self) -> dict:
        return {
            "version": __version__, "app": APP_NAME, "scenario": self.store.scenario(),
            "scenarioRev": self._scenario_rev(), "results": self.store.results(),
        }

    def _scenario_rev(self) -> float:
        try:
            return self.store.scenario_path.stat().st_mtime
        except OSError:
            return 0.0

    def presets(self) -> list:
        return [{"name": p["name"], "description": p["description"], "scenario": normalize(p["scenario"])[0]} for p in presets()]

    def save_scenario(self, s) -> dict:
        saved = self.store.save_scenario(s)
        return {"scenario": saved, "scenarioRev": self._scenario_rev()}

    def poll(self, page: str = "room") -> dict:
        """The window asks every second: is there a job, did the room change?"""
        page = "studio" if page == "studio" else "room"
        self.last_page = self.last_seen[page] = time.time()
        job = None
        with self.lock:
            for j in self.jobs.values():
                if j["status"] == "queued" and j["page"] == page:
                    j["status"] = "running"
                    j["started"] = time.time()
                    job = {k: j.get(k) for k in JOB_FIELDS[page]}
                    break
        return {"job": job, "scenarioRev": self._scenario_rev()}

    # -- jobs from Claude --
    def queue_job(self, body: dict) -> dict:
        self.last_activity = time.time()
        if body.get("scene") is not None:
            return self._queue_clip(body)
        scen = body.get("scenario")
        problems = []
        if scen is None:
            scen = self.store.scenario()
        else:
            scen, problems = normalize(scen)
        seconds = float(body.get("seconds") or 40)
        seconds = min(600.0, max(5.0, seconds))
        average = float(body.get("average") or min(15.0, seconds / 3))
        quality = body.get("quality") or scen["sim"]["quality"]
        if quality not in ("fast", "balanced", "detailed", "ultra"):
            raise ValueError("quality must be fast, balanced, detailed or ultra")
        jid = "j" + str(int(time.time() * 1000)) + os.urandom(2).hex()
        with self.lock:
            self.jobs[jid] = {
                "id": jid, "page": "room", "status": "queued", "scenario": scen, "seconds": seconds, "average": min(average, seconds),
                "label": str(body.get("label") or scen.get("name") or "Run")[:80], "quality": quality,
                "created": time.time(), "progress": 0.0, "message": "Waiting for the app window", "problems": problems,
            }
        if time.time() - self.last_seen["room"] > PAGE_TIMEOUT:
            self.open_window()
        return {"id": jid, "status": "queued", "problems": problems}

    def _queue_clip(self, body: dict) -> dict:
        """A Clip Studio video for the studio window to make."""
        scene = body["scene"]
        if not isinstance(scene, dict):
            raise ValueError("scene must be an object")
        detail, shape = body.get("detail"), body.get("format")
        if detail not in (None, "auto", "draft", "good", "best", "max"):
            raise ValueError("detail must be auto, draft, good, best or max")
        if shape not in (None, "vertical", "portrait", "square", "wide"):
            raise ValueError("format must be vertical, portrait, square or wide")
        jid = "j" + str(int(time.time() * 1000)) + os.urandom(2).hex()
        with self.lock:
            self.jobs[jid] = {
                "id": jid, "page": "studio", "status": "queued", "scene": scene, "detail": detail, "format": shape,
                "label": str(scene.get("title") or "Clip")[:80], "created": time.time(), "progress": 0.0,
                "message": "Waiting for the Clip Studio window", "problems": [],
            }
        if time.time() - self.last_seen["studio"] > PAGE_TIMEOUT:
            self.open_window("studio")
        return {"id": jid, "status": "queued", "problems": []}

    def job_status(self, jid: str) -> dict:
        self.last_activity = time.time()
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                raise KeyError(f"no job {jid}")
            out = {k: j.get(k) for k in ("id", "status", "progress", "message", "label", "error", "problems", "result_id", "clip")}
            page = j["page"]
        if out["status"] == "queued" and time.time() - self.last_seen[page] > PAGE_TIMEOUT and time.time() - self._window_opened_at > 30:
            self.open_window("studio" if page == "studio" else "")
        if out.get("result_id"):
            out["result"] = self.store.result(out["result_id"])
        return out

    def job_progress(self, jid: str, body: dict) -> dict:
        self.last_page = time.time()
        with self.lock:
            j = self.jobs.get(jid)
            if j:
                self.last_seen[j["page"]] = self.last_page
                j["progress"] = float(body.get("progress") or 0)
                j["message"] = str(body.get("message") or "")[:200]
        return {"ok": bool(j)}

    def job_done(self, jid: str, body: dict) -> dict:
        self.last_page = time.time()
        rid = None
        if body.get("result"):
            res = body["result"]
            res["job"] = jid
            rid = self.store.save_result(res)["id"]
        with self.lock:
            j = self.jobs.get(jid)
            if j:
                j["clip"] = body.get("clip") if isinstance(body.get("clip"), dict) else None
                j["status"] = "done" if rid or j["clip"] else "error"
                j["error"] = body.get("error")
                j["result_id"] = rid
                j["progress"] = 1.0
        return {"ok": True, "result_id": rid}

    def busy(self) -> bool:
        with self.lock:
            return any(j["status"] in ("queued", "running") for j in self.jobs.values())

    # -- window / lifecycle --
    def open_window(self, page: str = "") -> None:
        if self.server:
            self._window_opened_at = time.time()
            how = open_window(self.server.url + page)
            log.info("Opened the window (%s)", how)

    def saw_page(self) -> None:
        self.page_hello = time.time()

    def open_unless_page(self, wait: float = 10.0) -> None:
        """After an update the old window reloads itself into this copy; open one only if none comes back."""
        end = time.time() + wait
        while time.time() < end:
            if self.last_page or self.page_hello:
                return
            time.sleep(0.25)
        self.open_window(last_page(self.studio))

    def quit_soon(self) -> dict:
        """A newer copy is taking over: answer, then quit."""
        def later():
            time.sleep(0.3)
            self.quit.set()

        threading.Thread(target=later, daemon=True).start()
        return {"ok": True}

    def apply_update(self) -> dict:
        self.updater.apply()
        self.restart_after = True

        def later():
            time.sleep(1.0)  # let this answer reach the window first
            self.quit.set()

        threading.Thread(target=later, daemon=True).start()
        return {"ok": True, "message": "Updated. Restarting..."}

    def watchdog(self) -> None:
        while not self.quit.wait(5):
            now = time.time()
            page_gone = now - self.last_page > IDLE_EXIT if self.last_page else now - self.started > IDLE_EXIT
            if page_gone and not self.busy() and now - self.last_activity > IDLE_EXIT:
                log.info("Window closed and nothing waiting: quitting")
                self.quit.set()


def last_page(studio: Studio) -> str:
    """The page to open: the one that was used last."""
    return "studio" if studio.settings().get("page") == "studio" else ""


def main(open_on_start: bool = True, port: Optional[int] = None) -> int:
    setup_logging()
    after_update = os.environ.pop(RESTARTED, "") == "1"  # set by the copy that just installed an update
    running = read_server_info()
    if running and is_older(running):  # e.g. a new version was installed while the old one still ran
        log.info("Version %s is running; this is %s: taking over", running.get("version"), __version__)
        if not stop_running(running):
            log.warning("The old copy did not quit in time; starting anyway")
        running = None
    if running:
        if open_on_start:
            open_window(running["url"] + last_page(Studio()))
        return 0
    ctx = AppContext()
    server = Server(ctx, port=port if port is not None else PREFERRED_PORT)
    ctx.server = server
    server.start()
    info = {"port": server.port, "token": server.token, "url": server.url, "pid": os.getpid(), "version": __version__}
    tmp = server_info_path().with_suffix(".tmp")
    tmp.write_text(json.dumps(info), encoding="utf-8")
    os.replace(tmp, server_info_path())
    if open_on_start and after_update:
        threading.Thread(target=ctx.open_unless_page, daemon=True).start()
    elif open_on_start:
        ctx.open_window(last_page(ctx.studio))
    threading.Thread(target=ctx.watchdog, daemon=True).start()
    try:
        ctx.quit.wait()
    except KeyboardInterrupt:
        pass
    try:
        if json.loads(server_info_path().read_text(encoding="utf-8")).get("pid") == os.getpid():
            server_info_path().unlink()
    except (OSError, ValueError):
        pass
    server.stop()
    if ctx.restart_after:
        os.environ[RESTARTED] = "1"
        ctx.updater.restart([])
    return 0


if __name__ == "__main__":
    sys.exit(main())
