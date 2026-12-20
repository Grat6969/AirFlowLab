"""Small local web server for the app window (and for the Claude tool).

Listens on 127.0.0.1 only. Every API call needs the random token baked
into the page at launch (the Claude tool reads it from server.json in the
settings folder), and the Host header must be our own address, so web sites
open in your browser can't drive the app.
"""

from __future__ import annotations

import hmac
import json
import logging
import mimetypes
import re
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__
from .paths import web_dir

log = logging.getLogger(__name__)

APP_ID = "airflowlab"
STATIC_NAME = re.compile(r"(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*")
MAX_BODY = 32 * 1024 * 1024
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json; charset=utf-8",
    ".md": "text/markdown; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".jpg": "image/jpeg",
    ".txt": "text/plain; charset=utf-8",
}


class Raw:
    def __init__(self, body: bytes, ctype: str, headers: Optional[dict] = None) -> None:
        self.body, self.ctype, self.headers = body, ctype, headers or {}


class FileOut:
    """A route's answer that is a file on disk, sent in pieces."""

    def __init__(self, path, ctype: str) -> None:
        self.path, self.ctype = path, ctype


class HttpError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


Route = Tuple[str, "re.Pattern[str]", Callable]


class Server:
    def __init__(self, ctx, port: int = 0, host: str = "127.0.0.1") -> None:
        self.ctx = ctx
        self.token = secrets.token_urlsafe(24)
        self.routes: List[Route] = []
        self.raw: set = set()  # routes that read their own (large, binary) body
        self._add_routes()
        handler = self._handler_class()
        try:
            self.httpd = ThreadingHTTPServer((host, port), handler)
        except OSError:
            self.httpd = ThreadingHTTPServer((host, 0), handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}/"

    def start(self) -> None:
        threading.Thread(target=self.httpd.serve_forever, name="WebServer", daemon=True).start()
        log.info("Serving on %s", self.url)

    def stop(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def route(self, method: str, pattern: str, raw: bool = False):
        def register(fn):
            self.routes.append((method, re.compile(f"^{pattern}$"), fn))
            if raw:
                self.raw.add(fn)
            return fn
        return register

    def _add_routes(self) -> None:
        ctx = self.ctx
        r = self.route

        @r("GET", "/api/state")
        def state(req, m, q, body):
            return ctx.state()

        @r("GET", "/api/poll")
        def poll(req, m, q, body):
            return ctx.poll((q.get("page") or ["room"])[0])

        @r("POST", "/api/scenario")
        def save_scenario(req, m, q, body):
            return ctx.save_scenario((body or {}).get("scenario"))

        @r("GET", "/api/presets")
        def presets(req, m, q, body):
            return ctx.presets()

        @r("GET", "/api/results")
        def results(req, m, q, body):
            return ctx.store.results()

        @r("GET", "/api/result")
        def result(req, m, q, body):
            return ctx.store.result((q.get("id") or [""])[0])

        @r("POST", "/api/results")
        def save_result(req, m, q, body):
            return ctx.store.save_result(body)

        @r("POST", "/api/results/delete")
        def delete_result(req, m, q, body):
            ctx.store.delete_result((body or {}).get("id", ""))
            return {"ok": True}

        @r("POST", "/api/jobs")
        def new_job(req, m, q, body):
            return ctx.queue_job(body or {})

        @r("GET", r"/api/jobs/([A-Za-z0-9_-]+)")
        def job(req, m, q, body):
            return ctx.job_status(m.group(1))

        @r("POST", r"/api/jobs/([A-Za-z0-9_-]+)/progress")
        def job_progress(req, m, q, body):
            return ctx.job_progress(m.group(1), body or {})

        @r("POST", r"/api/jobs/([A-Za-z0-9_-]+)/done")
        def job_done(req, m, q, body):
            return ctx.job_done(m.group(1), body or {})

        @r("GET", "/api/export")
        def export(req, m, q, body):
            from .export import ask_claude_markdown

            text = ask_claude_markdown(ctx.store)
            return Raw(text.encode("utf-8"), "text/markdown; charset=utf-8",
                       {"Content-Disposition": 'attachment; filename="AirflowLab for Claude.md"'})

        @r("GET", "/api/claude-desktop")
        def cd_status(req, m, q, body):
            from .mcp import claude_desktop_status

            return claude_desktop_status()

        @r("POST", "/api/claude-desktop/install")
        def cd_install(req, m, q, body):
            from .mcp import install_claude_desktop, self_test

            done = install_claude_desktop()
            done["test"] = self_test()
            return done

        @r("GET", "/api/update/check")
        def update_check(req, m, q, body):
            return ctx.updater.check()

        @r("POST", "/api/quit")
        def quit_app(req, m, q, body):  # a newer copy is taking over
            return ctx.quit_soon()

        @r("POST", "/api/update/apply")
        def update_apply(req, m, q, body):
            return ctx.apply_update()

        self._add_studio_routes()
        self._add_library_routes()

        @r("POST", "/api/log")
        def page_log(req, m, q, body):
            log.warning("page: %s", str((body or {}).get("message"))[:2000])
            return {"ok": True}

    def _add_studio_routes(self) -> None:
        studio, r = self.ctx.studio, self.route

        def arg(q, name):
            return (q.get(name) or [""])[0]

        def size(req) -> int:
            try:
                return int(req.headers.get("Content-Length") or 0)
            except ValueError:
                raise HttpError(400, "bad Content-Length") from None

        r("GET", "/api/studio/state")(lambda req, m, q, body: studio.state())
        r("GET", "/api/studio/settings")(lambda req, m, q, body: studio.settings())
        r("POST", "/api/studio/settings")(lambda req, m, q, body: studio.save_settings(body))
        r("POST", "/api/studio/clip")(lambda req, m, q, body: studio.save_clip(body))
        r("GET", r"/api/studio/clip/([A-Za-z0-9_-]+)")(lambda req, m, q, body: studio.clip(m.group(1)))

        @r("POST", "/api/studio/clip/delete")
        def delete_clip(req, m, q, body):
            studio.delete_clip(str((body or {}).get("id") or ""))
            return {"ok": True}

        @r("POST", "/api/studio/logo", raw=True)
        def new_logo(req, m, q, body):
            return studio.save_logo(req.rfile, size(req))

        r("GET", "/api/studio/logo")(lambda req, m, q, body: Raw(studio.logo(), "image/png", {"Cache-Control": "no-store"}))

        @r("POST", "/api/studio/model", raw=True)
        def new_model(req, m, q, body):
            return studio.save_model(arg(q, "name"), arg(q, "file"), arg(q, "size"), arg(q, "up"), req.rfile, size(req))

        @r("GET", r"/api/studio/model/([^/]+)")
        def model(req, m, q, body):
            return Raw(studio.model_bytes(m.group(1)), "application/octet-stream")

        vid = r"/api/studio/video/([A-Za-z0-9_-]+)"
        r("POST", "/api/studio/video/new")(lambda req, m, q, body: studio.new_video(body))
        r("GET", vid)(lambda req, m, q, body: studio.video(m.group(1)))
        r("POST", vid + "/words")(lambda req, m, q, body: studio.words(m.group(1), body))
        r("POST", vid + "/reveal")(lambda req, m, q, body: studio.reveal(m.group(1)))
        r("POST", vid + "/share")(lambda req, m, q, body: studio.share(m.group(1)))
        r("POST", vid + "/delete")(lambda req, m, q, body: studio.delete_video(m.group(1)))

        @r("POST", vid + "/file", raw=True)
        def put_file(req, m, q, body):
            return studio.put_file(m.group(1), arg(q, "kind"), req.rfile, size(req))

        @r("GET", vid + "/media")
        def media(req, m, q, body):
            from .studio import KINDS

            return FileOut(studio.media(m.group(1), arg(q, "kind")), KINDS.get(arg(q, "kind"), ""))

    def _add_library_routes(self) -> None:
        """The library of ready-made 3D things (see library.py)."""
        lib, r = self.ctx.library, self.route
        r("GET", "/api/library/state")(lambda req, m, q, body: lib.state())
        r("POST", "/api/library/get")(lambda req, m, q, body: lib.get())
        r("GET", "/api/library/index")(lambda req, m, q, body: Raw(lib.index(), "application/json; charset=utf-8", {"Cache-Control": "no-store"}))
        r("GET", r"/api/library/shape/([a-z0-9-]+)")(lambda req, m, q, body: Raw(lib.shape(m.group(1)), "application/octet-stream", {"Cache-Control": "no-cache"}))
        r("GET", r"/api/library/picture/([a-z0-9-]+)")(lambda req, m, q, body: Raw(lib.picture(m.group(1)), "image/webp", {"Cache-Control": "private, max-age=604800"}))
        r("GET", "/api/library/credits")(lambda req, m, q, body: Raw(lib.credits().encode("utf-8"), "text/plain; charset=utf-8"))

    def _handler_class(self):
        server = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            server_version = "AirflowLab"

            def log_message(self, fmt, *args):
                log.debug("http: " + fmt, *args)

            def _send(self, status: int, body: bytes, ctype: str, extra: Optional[dict] = None) -> None:
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Referrer-Policy", "no-referrer")
                for k, v in (extra or {}).items():
                    self.send_header(k, v)
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(body)

            def _json(self, status: int, obj) -> None:
                body = json.dumps(obj, default=str, separators=(",", ":")).encode()
                self._send(status, body, "application/json; charset=utf-8", {"Cache-Control": "no-store"})

            def _host_ok(self) -> bool:
                host = (self.headers.get("Host") or "").lower()
                return host in (f"127.0.0.1:{server.port}", f"localhost:{server.port}")

            def _token_ok(self, query: dict) -> bool:
                given = self.headers.get("X-Token") or (query.get("token") or [""])[0]
                return bool(given) and hmac.compare_digest(given.encode("utf-8", "replace"), server.token.encode())

            def do_GET(self):
                self._dispatch("GET")

            def do_HEAD(self):
                self._dispatch("GET")

            def do_POST(self):
                self._dispatch("POST")

            def _dispatch(self, method: str) -> None:
                try:
                    if not self._host_ok():
                        raise HttpError(403, "bad host")
                    url = urlparse(self.path)
                    path, query = unquote(url.path), parse_qs(url.query)
                    if path == "/api/hello":  # no token: windows ask it while AirflowLab restarts after an update
                        if (query.get("from") or [""])[0] == "page" and hasattr(server.ctx, "saw_page"):
                            server.ctx.saw_page()
                        return self._json(200, {"app": APP_ID, "version": __version__})
                    if path.startswith("/api/"):
                        if not self._token_ok(query):
                            raise HttpError(403, "bad token")
                        return self._api(method, path, query)
                    if method != "GET":
                        raise HttpError(405, "method not allowed")
                    return self._static(path)
                except HttpError as exc:
                    self.close_connection = True
                    self._json(exc.status, {"error": exc.message})
                except (BrokenPipeError, ConnectionResetError):
                    pass
                except Exception as exc:
                    log.exception("Request failed: %s %s", method, self.path)
                    try:
                        self._json(500, {"error": str(exc)})
                    except Exception:
                        pass

            def _read_json(self):
                try:
                    length = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    raise HttpError(400, "bad Content-Length") from None
                if length < 0:
                    raise HttpError(400, "bad Content-Length")
                if length > MAX_BODY:
                    raise HttpError(413, "request too large")
                if not length:
                    return None
                if "application/json" not in (self.headers.get("Content-Type") or ""):
                    raise HttpError(415, "send JSON")
                try:
                    return json.loads(self.rfile.read(length))
                except ValueError:
                    raise HttpError(400, "bad JSON") from None

            def _api(self, method: str, path: str, query: dict) -> None:
                for route_method, pattern, fn in server.routes:
                    m = pattern.match(path)
                    if m and route_method == method:
                        raw = fn in server.raw
                        body = self._read_json() if method == "POST" and not raw else None
                        try:
                            result = fn(self, m, query, body)
                        except KeyError as exc:
                            raise HttpError(404, str(exc).strip("'\"")) from None
                        except ValueError as exc:
                            raise HttpError(400, str(exc)) from None
                        if isinstance(result, FileOut):
                            from .studio import send_file

                            return send_file(self, result.path, result.ctype)
                        if isinstance(result, Raw):
                            return self._send(200, result.body, result.ctype, result.headers)
                        return self._json(200, result)
                raise HttpError(404, "no such API")

            def _static(self, path: str) -> None:
                wd = web_dir()
                if path in ("/", "/index.html", "/studio"):
                    html = (wd / ("studio.html" if path == "/studio" else "index.html")).read_text(encoding="utf-8")
                    html = html.replace("{{TOKEN}}", server.token).replace("{{VERSION}}", __version__)
                    return self._send(200, html.encode(), "text/html; charset=utf-8", {
                        "Cache-Control": "no-store",
                        "Content-Security-Policy": (
                            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                            "script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'"
                        ),
                    })
                if not path.startswith("/static/"):
                    raise HttpError(404, "not found")
                name = path[len("/static/"):]
                if not STATIC_NAME.fullmatch(name):
                    raise HttpError(404, "not found")
                target = wd.joinpath(*name.split("/"))
                if wd not in target.resolve().parents or not target.is_file():
                    raise HttpError(404, "not found")
                ctype = CONTENT_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                self._send(200, target.read_bytes(), ctype, {"Cache-Control": "no-cache"})

        return Handler


def hello(port: int, timeout: float = 1.0) -> Optional[dict]:
    """The AirflowLab instance listening on ``port``, if any."""
    import urllib.request

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"http://127.0.0.1:{port}/api/hello", timeout=timeout) as resp:
            info = json.loads(resp.read())
        return info if info.get("app") == APP_ID else None
    except Exception:
        return None
