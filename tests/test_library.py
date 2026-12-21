"""The library of ready-made 3D things: download, checks, search and the window's routes."""

import hashlib
import io
import json
import threading
import time
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from airflow_lab import library, updater
from airflow_lab.library import Library, score
from airflow_lab.server import Server
from airflow_lab.webapp import AppContext

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
GROUPS = [["animals", "Animals", "animals animal pet"], ["furniture", "Furniture", "furniture"], ["cars", "Cars and trucks", "cars trucks car vehicle"]]
ROWS = [
    {"id": "pf-cow", "name": "Cow", "group": "animals", "size": [0.9, 1.5, 2.4], "tris": 10, "by": 0, "words": "cattle", "heat": {"watts": 900, "radiant": 0.3}},
    {"id": "pf-cow-parsley", "name": "Cow parsley", "group": "animals", "size": [0.3, 0.6, 0.3], "tris": 10, "by": 0, "words": ""},
    {"id": "sh-couch", "name": "Couch, gray", "group": "furniture", "size": [2.3, 0.9, 1.6], "tris": 10, "by": 1, "words": "sofa"},
    {"id": "sh-table-coral", "name": "Table coral", "group": "animals", "size": [1, 0.3, 1], "tris": 10, "by": 1, "words": ""},
    {"id": "sh-table", "name": "Table, gray", "group": "furniture", "size": [1.6, 0.75, 0.9], "tris": 10, "by": 1, "words": ""},
    {"id": "pf-police-car", "name": "Police car", "group": "cars", "size": [1.9, 1.5, 4.8], "tris": 10, "by": 0, "words": "cop"},
]


def make_pack(tmp_path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("index.json", json.dumps({"version": 1, "groups": GROUPS, "sources": {}, "credits": [{"src": "polyfork", "by": "Polyfork", "lic": "CC BY 4.0"}, {"src": "sh3d", "by": "Scopia", "lic": "CC BY 3.0"}], "things": ROWS}))
        for r in ROWS:
            z.writestr("s/" + r["id"], b"AFT2" + r["id"].encode())
            z.writestr(f"p/{r['id']}.webp", b"RIFF" + r["id"].encode())
        z.writestr("CREDITS.txt", "Polyfork, Scopia")
    data = buf.getvalue()
    return data, {"file": "things-9.zip", "url": "", "size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "count": len(ROWS)}


@pytest.fixture
def web(tmp_path):
    """A small web server that hands out the pack, can cut the first try short and can serve from the middle."""
    data, pack = make_pack(tmp_path)
    seen = {"requests": [], "cut": 0, "body": data}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            body, start = seen["body"], 0
            rng = self.headers.get("Range")
            seen["requests"].append(rng)
            if rng:
                start = int(rng.split("=")[1].rstrip("-"))
                self.send_response(206)
            else:
                self.send_response(200)
            part = body[start:]
            self.send_header("Content-Length", str(len(part)))
            self.end_headers()
            if seen["cut"]:
                seen["cut"] -= 1
                self.wfile.write(part[: len(part) // 3])
                self.wfile.flush()
                self.connection.close()
                return
            self.wfile.write(part)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    pack["url"] = f"http://127.0.0.1:{srv.server_address[1]}/things-9.zip"
    yield pack, seen
    srv.shutdown()


def wait(lib, timeout=10):
    end = time.time() + timeout
    while lib.state()["state"] == "getting" and time.time() < end:
        time.sleep(0.05)
    return lib.state()


@pytest.fixture(autouse=True)
def no_proxy_and_quick_retries(monkeypatch):
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setattr(library.time, "sleep", lambda s: None)


def test_download_check_and_read(tmp_path, web):
    pack, seen = web
    lib = Library(tmp_path / "things", pack)
    assert lib.state()["state"] == "missing"
    with pytest.raises(KeyError):
        lib.index()
    assert lib.get()["state"] in ("getting", "ready")
    st = wait(lib)
    assert st["state"] == "ready" and st["got"] == pack["size"], st
    assert json.loads(lib.index())["things"][0]["name"] == "Cow"
    assert lib.shape("pf-cow") == b"AFT2pf-cow" and lib.picture("sh-couch") == b"RIFFsh-couch"
    with pytest.raises(ValueError):
        lib.shape("../index.json")
    with pytest.raises(KeyError):
        lib.shape("pf-nothing")
    n = len(seen["requests"])
    lib.get()  # here already: no new download
    assert len(seen["requests"]) == n


def test_cut_off_download_carries_on_where_it_stopped(tmp_path, web):
    pack, seen = web
    seen["cut"] = 1
    lib = Library(tmp_path / "things", pack)
    lib.get()
    st = wait(lib)
    assert st["state"] == "ready", st
    assert seen["requests"][0] is None and seen["requests"][1].startswith("bytes=")


def test_damaged_download_is_thrown_away(tmp_path, web):
    pack, seen = web
    seen["body"] = seen["body"][:-1] + bytes([seen["body"][-1] ^ 1])
    lib = Library(tmp_path / "things", pack)
    lib.get()
    st = wait(lib)
    assert st["state"] == "failed" and "one piece" in st["error"]
    assert not list((tmp_path / "things").glob("*.part"))


def test_no_connection_says_so(tmp_path):
    _, pack = make_pack(tmp_path)
    pack["url"] = "http://127.0.0.1:9/things.zip"
    lib = Library(tmp_path / "things", pack)
    lib.get()
    st = wait(lib)
    assert st["state"] == "failed" and st["error"]


def test_search_ranks_names_first():
    words = lambda t: t.split()
    assert score(words("cow"), "Cow") > score(words("cow"), "Cow parsley") > 0
    assert score(words("table"), "Table, gray") > score(words("table"), "Table coral")
    assert score(words("sofa"), "Couch, gray", "sofa") > 0
    assert score(words("cows"), "Cow") > 0 and score(words("snowmen"), "Snowman, white") > 0
    assert score(words("cow truck"), "Cow") == 0
    assert score(words("car"), "Police car", "", "cars trucks car") > score(words("car"), "Cattle car", "", "planes trains")
    dinos = "dinosaurs dinosaur dino prehistoric"
    assert score(words("dinosaur"), "T. rex", "tyrannosaurus rex dinosaur", dinos) > score(words("dinosaur"), "Dinosaur nest", "", dinos) > 0


def test_find(tmp_path, web):
    pack, _ = web
    lib = Library(tmp_path / "things", pack)
    lib.get()
    wait(lib)
    assert [t["name"] for t in lib.find("cow")][:2] == ["Cow", "Cow parsley"]
    assert [t["name"] for t in lib.find("table")][0] == "Table, gray"
    assert lib.find("couch")[0]["label"] == "Furniture"
    assert lib.find("zebra") == []


def test_routes(tmp_path, web, monkeypatch):
    pack, _ = web
    monkeypatch.setenv("AIRFLOWLAB_HOME", str(tmp_path / "home"))
    ctx = AppContext()
    ctx.library = Library(tmp_path / "things", pack)
    srv = Server(ctx, port=0)
    ctx.server = srv
    srv.start()
    try:
        def get(path, method="GET"):
            req = urllib.request.Request(srv.url.rstrip("/") + path, method=method, data=b"{}" if method == "POST" else None,
                                         headers={"X-Token": srv.token, "Content-Type": "application/json"})
            try:
                with opener.open(req, timeout=10) as r:
                    return r.status, r.headers.get("Content-Type"), r.read()
            except urllib.error.HTTPError as e:
                return e.code, None, e.read()

        assert json.loads(get("/api/library/state")[2])["state"] == "missing"
        assert get("/api/library/index")[0] == 404
        get("/api/library/get", "POST")
        wait(ctx.library)
        status, ctype, body = get("/api/library/index")
        assert status == 200 and json.loads(body)["things"][2]["id"] == "sh-couch"
        status, ctype, body = get("/api/library/picture/sh-couch")
        assert status == 200 and ctype == "image/webp" and body == b"RIFFsh-couch"
        assert get("/api/library/shape/pf-cow")[2] == b"AFT2pf-cow"
        assert get("/api/library/shape/pf-none")[0] == 404
        req = urllib.request.Request(srv.url.rstrip("/") + "/api/library/index")  # no token: refused
        with pytest.raises(urllib.error.HTTPError):
            opener.open(req, timeout=10)
    finally:
        srv.stop()


def test_pack_details_are_filled_in():
    assert library.PACK["size"] > 1_000_000 and len(library.PACK["sha256"]) == 64 and library.PACK["count"] > 1000
    assert library.PACK["url"].endswith("/" + library.PACK["file"])


def test_updater_skips_releases_that_are_not_the_app(monkeypatch):
    answers = {
        "/releases/latest": {"tag_name": "things-1"},
        "/releases?per_page=50": [{"tag_name": "things-1"}, {"tag_name": "v0.4.0"}, {"tag_name": "v0.10.1", "prerelease": True}, {"tag_name": "v0.3.1"}],
    }
    monkeypatch.setattr(updater, "_download", lambda url, timeout=60: json.dumps(next(v for k, v in answers.items() if url.endswith(k))).encode())
    up = updater.Updater()
    assert up._latest_version() == "0.4.0" and up.tag == "v0.4.0"
    answers["/releases/latest"] = {"tag_name": "v0.4.1"}
    assert up._latest_version() == "0.4.1"


def aft2(pos, col, tris):
    """The packer's format written out plainly (tools/things/pack.py does the same with numpy)."""
    import struct

    n, m = len(pos), len(tris)
    lo = [min(p[a] for p in pos) for a in range(3)]
    hi = [max(p[a] for p in pos) for a in range(3)]
    q = [[round((p[a] - lo[a]) / ((hi[a] - lo[a]) or 1e-9) * 16383) for p in pos] for a in range(3)]
    zz = lambda d: 2 * d if d >= 0 else -2 * d - 1  # noqa: E731
    out = bytearray(b"AFT2" + struct.pack("<II6f", n, m, *lo, *hi))
    for a in range(3):
        z = [zz(q[a][v] - (q[a][v - 1] if v else 0)) for v in range(n)]
        out += bytes(x & 255 for x in z) + bytes(x >> 8 for x in z)
    for c in range(4):
        out += bytes((col[v][c] - (col[v - 1][c] if v else 0)) & 255 for v in range(n))
    rot = [t[t.index(max(t)) + 1:] + t[:t.index(max(t)) + 1] for t in tris]  # largest corner last
    top, w = 0, []
    for x in (i for t in rot for i in t):
        w.append(zz(top - x))
        top = max(top, x + 1)
    for b in range(2 if n < 32768 else 3):
        for e in range(3):
            out += bytes((w[3 * t + e] >> (8 * b)) & 255 for t in range(m))
    return bytes(out), rot


@pytest.mark.skipif(not __import__("shutil").which("node"), reason="node not installed")
def test_window_reads_library_shapes(tmp_path):
    """The app's unpackThing (mesh.js) gives back the shape, colours and finish that were packed."""
    import subprocess
    from pathlib import Path

    pos = [[-0.5, 0, -1], [0.5, 0, -1], [0.5, 1.2, -1], [-0.5, 1.2, -1], [-0.5, 0, 1], [0.5, 0, 1], [0.5, 1.2, 1], [-0.5, 1.2, 1]]
    col = [[200, 30, 30, 0], [30, 200, 30, 1], [30, 30, 200, 2], [250, 250, 250, 3], [0, 0, 0, 0], [255, 255, 0, 2], [9, 99, 199, 1], [128, 128, 128, 0]]
    tris = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]]
    raw, rot = aft2(pos, col, tris)
    (tmp_path / "cube.bin").write_bytes(raw)
    mesh = Path(__file__).resolve().parent.parent / "airflow_lab" / "web" / "js" / "studio" / "mesh.js"
    js = (f"import {{ unpackThing }} from {json.dumps(mesh.as_uri())}; import fs from 'node:fs';"
          f"const b = fs.readFileSync({json.dumps(str(tmp_path / 'cube.bin'))}); const m = unpackThing(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));"
          "const c = []; for (let i = 0; i < m.idx.length; i++) { const v = m.idx[i]; c.push([...m.pos.slice(3 * v, 3 * v + 3), ...m.col.slice(4 * v, 4 * v + 4)]); }"
          "console.log(JSON.stringify({ corners: c, size: m.size, parts: m.parts.length }));")
    got = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True, timeout=60).stdout)
    assert got["parts"] == 1 and got["size"] == pytest.approx([1, 1.2, 2], abs=1e-6)
    corners = [c for t in rot for c in t]
    assert len(got["corners"]) == len(corners)
    for g, v in zip(got["corners"], corners):
        want = [pos[v][0], pos[v][1], pos[v][2]]  # already centred, feet on the floor
        assert g[:3] == pytest.approx(want, abs=1e-4) and g[3:] == col[v]
