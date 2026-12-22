import base64
import io
import json
import shutil
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from airflow_lab import mcp, studio as studio_mod
from airflow_lab.server import Server
from airflow_lab.store import Store
from airflow_lab.studio import Studio, file_name
from airflow_lab.webapp import AppContext

ROOT = Path(__file__).resolve().parent.parent
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
node = pytest.mark.skipif(not shutil.which("node"), reason="node not installed")


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("AIRFLOWLAB_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("AIRFLOWLAB_VIDEOS", str(tmp_path / "Videos"))
    return tmp_path


@pytest.fixture
def app():
    ctx = AppContext()
    ctx.opened = []
    ctx.open_window = lambda page="": ctx.opened.append(page)
    srv = Server(ctx, port=0)
    ctx.server = srv
    srv.start()

    def call(path, body=None, raw=None, headers=None, want="json"):
        data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(srv.url.rstrip("/") + path, data=data, method="POST" if data is not None else "GET",
                                     headers={"X-Token": srv.token, "Content-Type": "application/octet-stream" if raw is not None else "application/json", **(headers or {})})
        with opener.open(req, timeout=10) as resp:
            got = resp.read()
            return json.loads(got) if want == "json" else (resp.status, dict(resp.headers), got)

    ctx.call = call
    yield ctx
    srv.stop()


def test_file_names():
    assert file_name("What's in the AC? 32°C / 90°F") == "What's in the AC 32 C 90 F"
    assert file_name("con") == "con clip"
    assert file_name("???") == "Clip"
    assert len(file_name("x" * 300)) <= 70


def test_clips_and_settings(app):
    r = app.call("/api/studio/clip", {"name": "Cow", "scene": {"title": "Cow"}})
    assert app.call("/api/studio/state")["clips"][0]["name"] == "Cow"
    assert app.call(f"/api/studio/clip/{r['id']}")["scene"]["title"] == "Cow"
    same = app.call("/api/studio/clip", {"id": r["id"], "name": "Cow 2", "scene": {"title": "Cow"}})
    assert same["id"] == r["id"] and len(app.call("/api/studio/state")["clips"]) == 1
    app.call("/api/studio/clip/delete", {"id": r["id"]})
    assert app.call("/api/studio/state")["clips"] == []
    s = app.call("/api/studio/settings", {"handle": "@lab", "fps": 60, "nonsense": 1})
    assert s == {"handle": "@lab", "fps": 60}
    with pytest.raises(urllib.error.HTTPError):
        app.call("/api/studio/clip/..%2F..%2Fsettings")


def test_settings_both_pages_keep(app):
    s = app.call("/api/studio/settings", {"units": "us", "page": "room", "roomstep": "feel", "roomseen": "welcome,setup", "checked": 1.7e12, "latest": "0.4.0", "hide": "2026-12-20", "mine": 1, "ver": "0.5.0", "roomdots": 1200, "roomsolid": 0.8,
                                          "style": {"font": "impact", "caps": True}, "seen": "studio"})
    assert s["style"] == {"font": "impact", "caps": True} and s["roomstep"] == "feel" and s["latest"] == "0.4.0" and s["hide"] == "2026-12-20" and s["ver"] == "0.5.0" and s["roomdots"] == 1200 and s["roomsolid"] == 0.8
    assert app.call("/api/studio/settings", {"units": "metric"})["roomseen"] == "welcome,setup"  # a part leaves the rest alone
    assert "style" not in app.call("/api/studio/settings", {"style": None})  # None forgets the saved look
    assert "style" not in app.call("/api/studio/settings", {"style": {"x": "y" * 30000}})  # too big: not kept
    from airflow_lab.webapp import last_page

    assert last_page(app.studio) == ""  # My room was used last
    app.call("/api/studio/settings", {"page": "studio"})
    assert last_page(app.studio) == "studio"


def test_clip_picture_and_logo(app):
    r = app.call("/api/studio/clip", {"name": "Cow", "scene": {"title": "Cow"}, "pic": "data:image/jpeg;base64,AAAA"})
    assert app.call("/api/studio/state")["clips"][0]["pic"].startswith("data:image/jpeg")
    assert app.call("/api/studio/state")["logo"] is False
    png = bytes.fromhex("89504e470d0a1a0a") + b"\0" * 40
    app.call("/api/studio/logo", raw=png)
    assert app.call("/api/studio/state")["logo"] is True
    status, headers, got = app.call("/api/studio/logo", want="raw")
    assert status == 200 and got == png and headers["Content-Type"] == "image/png"
    assert r["id"]


def test_video_files(app, home):
    vid = app.call("/api/studio/video/new", {"title": "Cow vs AC", "seconds": 12, "caption": "hi"})["id"]
    again = app.call("/api/studio/video/new", {"title": "Cow vs AC"})["id"]
    assert app.call("/api/studio/state")["videos"] == []  # nothing there until the file is in
    film = bytes(range(256)) * 40
    app.call(f"/api/studio/video/{vid}/file?kind=mp4", raw=film)
    app.call(f"/api/studio/video/{vid}/file?kind=jpg", raw=b"jpeg")
    app.call(f"/api/studio/video/{again}/file?kind=mp4", raw=b"second")
    folder = home / "Videos"
    assert (folder / "Cow vs AC.mp4").read_bytes() == film and (folder / "Cow vs AC 2.mp4").read_bytes() == b"second"
    assert [v["title"] for v in app.call("/api/studio/state")["videos"]] == ["Cow vs AC", "Cow vs AC"]
    status, head, body = app.call(f"/api/studio/video/{vid}/media?kind=mp4", headers={"Range": "bytes=100-199"}, want="raw")
    assert status == 206 and body == film[100:200] and head["Content-Range"] == f"bytes 100-199/{len(film)}"
    app.call(f"/api/studio/video/{vid}/words", {"caption": "new words"})
    assert app.call(f"/api/studio/video/{vid}")["caption"] == "new words"
    app.call(f"/api/studio/video/{vid}/delete", {})
    assert not (folder / "Cow vs AC.mp4").exists() and (folder / "Cow vs AC 2.mp4").exists()


def test_share_link(app, monkeypatch):
    monkeypatch.setattr(studio_mod, "local_address", lambda: "127.0.0.1")
    vid = app.call("/api/studio/video/new", {"title": "A <b> clip", "caption": "cap"})["id"]
    app.call(f"/api/studio/video/{vid}/file?kind=mp4", raw=b"0123456789")
    url = app.call(f"/api/studio/video/{vid}/share", {})["url"]
    page = opener.open(url, timeout=5).read().decode()
    assert "A &lt;b&gt; clip" in page and "cap" in page
    assert opener.open(url + "/video.mp4", timeout=5).read() == b"0123456789"
    for bad in (url[:-1] + ("a" if url[-1] != "a" else "b"), url + "/../../etc/passwd"):
        with pytest.raises(urllib.error.HTTPError):
            opener.open(bad, timeout=5)
    for s in app.studio.shares.values():
        s["until"] = 0
    with pytest.raises(urllib.error.HTTPError):
        opener.open(url, timeout=5)


def test_models(app):
    app.call("/api/studio/model?name=Moose&file=moose.stl&size=2.1&up=z", raw=b"solid")
    assert app.call("/api/studio/state")["models"] == {"Moose": {"file": "moose.stl", "size": 2.1, "up": "z"}}
    assert app.call("/api/studio/model/Moose", want="raw")[2] == b"solid"
    with pytest.raises(urllib.error.HTTPError):
        app.call("/api/studio/model?name=x&file=virus.exe&size=1&up=y", raw=b"x")


def test_claude_makes_a_clip(app, monkeypatch):
    job = app.call("/api/jobs", {"scene": {"title": "Moose"}, "detail": "draft"})
    assert app.opened == ["studio"]
    assert app.call("/api/poll")["job"] is None  # the room page leaves it alone
    got = app.call("/api/poll?page=studio")["job"]
    assert got["id"] == job["id"] and got["scene"]["title"] == "Moose" and got["detail"] == "draft"
    vid = app.call("/api/studio/video/new", {"title": "Moose", "caption": "c"})["id"]
    app.call(f"/api/studio/video/{vid}/file?kind=mp4", raw=b"film")
    app.call(f"/api/studio/video/{vid}/file?kind=jpg", raw=b"picture")
    app.call(f"/api/jobs/{job['id']}/done", {"clip": {"video": vid, "title": "Moose", "values": ["81°F"]}})
    info = {"port": app.server.port, "token": app.server.token}
    monkeypatch.setattr(mcp, "_app_info", lambda: info)
    reply = mcp.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "check_clip", "arguments": {"job_id": job["id"]}}}, Store)
    text, image = reply["result"]["content"]
    assert "81°F" in text["text"] and "Moose.mp4" in text["text"]
    assert base64.b64decode(image["data"]) == b"picture" and image["mimeType"] == "image/jpeg"
    with pytest.raises(urllib.error.HTTPError):
        app.call("/api/jobs", {"scene": {"title": "x"}, "detail": "ultra"})


def test_claude_clip_guide():
    def ask(name, **args):
        r = mcp.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}, Store)["result"]
        return r["content"][0]["text"], r["isError"]

    assert "semi" in ask("clip_guide")[0]
    assert "cow-ac" in ask("list_clip_ideas")[0]
    assert json.loads(ask("list_clip_ideas", id="cow-ac")[0])["title"]
    assert ask("list_clip_ideas", id="nope")[1]


def test_studio_page(app):
    page = app.call("/studio", want="raw")
    assert page[0] == 200 and app.server.token in page[2].decode()
    for path in ("js/studio/app.js", "js/vendor/mp4-muxer.mjs", "fonts/rubik-latin-700-normal.woff2", "css/studio.css"):
        assert app.call("/static/" + path, want="raw")[0] == 200


@node
def test_studio_js():
    js = ROOT / "airflow_lab" / "web" / "js"
    for f in [*js.glob("studio/*.js"), *js.glob("vendor/*.mjs")]:
        out = subprocess.run(["node", "--input-type=module", "--check"], input=f.read_text(encoding="utf-8"), capture_output=True, text=True, encoding="utf-8")
        assert out.returncode == 0, (f.name, out.stderr)


@node
def test_clip_files_match_the_code():
    out = subprocess.run(["node", str(ROOT / "tests" / "make_clip_files.mjs"), "--check"], capture_output=True, text=True, encoding="utf-8")
    assert out.returncode == 0, out.stderr


@node
def test_scenes():
    out = subprocess.run(["node", str(ROOT / "tests" / "studio_scenes.mjs")], capture_output=True, text=True, encoding="utf-8", timeout=600)
    assert out.returncode == 0, out.stdout[-3000:] + out.stderr[-3000:]


def test_old_studio_folder_is_fine(tmp_path):
    s = Studio(tmp_path / "s", tmp_path / "v")
    (tmp_path / "s" / "clips" / "broken.json").write_text("{", encoding="utf-8")
    assert s.clips() == [] and s.videos() == []
    void = io.BytesIO(b"abc")
    with pytest.raises(ValueError):
        s._receive(tmp_path / "v" / "x.mp4", void, 10)
    assert not (tmp_path / "v" / "x.mp4").exists()
