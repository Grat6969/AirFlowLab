import io
import json
import shutil
import subprocess
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from airflow_lab import export, mcp, scenario
from airflow_lab.store import Store

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("AIRFLOWLAB_HOME", str(tmp_path))
    return tmp_path


def test_presets_are_valid():
    ps = scenario.presets()
    assert len(ps) >= 5
    for p in ps:
        s, problems = scenario.normalize(p["scenario"])
        assert problems == [], (p["name"], problems)
        assert s["objects"]


def test_a_measured_spot_is_a_thing_in_the_room():
    s, problems = scenario.normalize({"objects": [{"type": "spot", "x": 1, "z": 1.5, "y": 0.9}]})
    assert not problems and s["objects"][0]["name"] == "Air here" and s["objects"][0]["y"] == 0.9


def test_normalize_reports_problems():
    s, problems = scenario.normalize({"room": {"width": 99, "colour": "red"}, "person": {"posture": "flying"},
                                      "objects": [{"type": "box_fan", "setting": "turbo"}, {"type": "rocket"}]})
    assert s["room"]["width"] == 12
    assert s["person"]["posture"] == "lying"
    assert s["objects"][0]["setting"] == "high"
    text = "\n".join(problems)
    assert "colour" in text and "rocket" in text and "turbo" in text and "posture" in text


def test_store_roundtrip(home):
    st = Store()
    st.save_scenario(scenario.presets()[2]["scenario"])
    assert st.scenario()["name"] == scenario.presets()[2]["name"]
    r = st.save_result({"label": "box fan high", "you": {"wettedness": 0.21, "verdict": "x"}, "scenario": st.scenario()})
    assert st.find("box fan high")["id"] == r["id"]
    assert st.results()[0]["wettedness"] == 0.21
    with pytest.raises(ValueError):
        st.result("../../etc")
    st.delete_result(r["id"])
    assert st.results() == []


def _rpc(messages):
    out = io.StringIO()
    mcp.serve(io.StringIO("\n".join(json.dumps(m) for m in messages) + "\n"), out)
    return {r["id"]: r for r in map(json.loads, out.getvalue().splitlines())}


def test_mcp_tools():
    r = _rpc([
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
        {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_guide", "arguments": {}}},
        {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "load_preset", "arguments": {"name": "ceiling fan"}}},
        {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "get_room", "arguments": {}}},
        {"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "get_result", "arguments": {"id": "nope"}}},
    ])
    names = {t["name"] for t in r[2]["result"]["tools"]}
    assert {"run_simulation", "set_room", "compare_results", "check_simulation"} <= names
    assert "yaw" in r[3]["result"]["content"][0]["text"]
    assert json.loads(r[5]["result"]["content"][0]["text"])["name"] == "Ceiling fan on high"
    assert r[6]["result"]["isError"]


def test_export_markdown():
    st = Store()
    st.save_result({"label": "test run", "you": {"wettedness": 0.3, "verdict": "Slightly clammy", "parts": []}, "scenario": st.scenario()})
    md = export.ask_claude_markdown(st)
    assert "test run" in md and "```json" in md


def test_server_and_jobs(home):
    from airflow_lab.server import Server
    from airflow_lab.webapp import AppContext

    ctx = AppContext()
    ctx.open_window = lambda: None
    srv = Server(ctx, port=0)
    ctx.server = srv
    srv.start()
    base = srv.url.rstrip("/")

    def call(path, body=None, token=srv.token):
        req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"X-Token": token, "Content-Type": "application/json"},
                                     method="POST" if body is not None else "GET")
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=5) as resp:
            return json.loads(resp.read())

    try:
        with pytest.raises(urllib.error.HTTPError):
            call("/api/state", token="wrong")
        st = call("/api/state")
        assert st["scenario"]["objects"]
        job = call("/api/jobs", {"label": "t", "seconds": 10, "quality": "fast"})
        polled = call("/api/poll")
        assert polled["job"]["id"] == job["id"] and polled["job"]["seconds"] == 10
        assert call("/api/poll")["job"] is None
        call(f"/api/jobs/{job['id']}/done", {"result": {"label": "t", "you": {"wettedness": 0.4}, "scenario": st["scenario"]}})
        s = call(f"/api/jobs/{job['id']}")
        assert s["status"] == "done" and s["result"]["you"]["wettedness"] == 0.4
        html = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(base + "/").read().decode()
        assert srv.token in html
    finally:
        srv.stop()


def test_newer_copy_takes_over_only_from_older():
    from airflow_lab.webapp import is_older

    assert is_older({"version": "0.2.9"}, "0.3.0")
    assert is_older({"version": "0.3.0"}, "0.3.1")
    assert is_older({"version": "0.9.0"}, "0.10.0")  # compared as numbers
    assert is_older({}, "0.3.1")  # a copy that doesn't say counts as old
    assert not is_older({"version": "0.3.1"}, "0.3.1")
    assert not is_older({"version": "0.4.0"}, "0.3.1")
    assert not is_older({"version": "1.0.0"}, "0.12.4")
    assert not is_older(None, "0.3.1")


def test_older_copy_quits_when_asked(home):
    from airflow_lab.server import Server, hello
    from airflow_lab.webapp import AppContext, stop_running

    ctx = AppContext()
    srv = Server(ctx, port=0)
    ctx.server = srv
    srv.start()
    threading.Thread(target=lambda: (ctx.quit.wait(10), srv.stop()), daemon=True).start()  # what main() does
    assert hello(srv.port)
    assert not stop_running({"port": srv.port, "token": "wrong", "pid": 0}, wait=1)  # a wrong token is refused...
    assert not ctx.quit.is_set()
    assert stop_running({"port": srv.port, "token": srv.token, "pid": 0}, wait=8)  # ...the right one makes it quit
    assert ctx.quit.is_set() and not hello(srv.port)


def test_after_update_the_old_window_comes_back(home):
    from airflow_lab.server import Server
    from airflow_lab.webapp import AppContext

    ctx = AppContext()
    opened = []
    ctx.open_window = lambda page="": opened.append(page)
    ctx.open_unless_page(wait=0.3)  # nobody came back: open one
    assert opened == [""]
    srv = Server(ctx, port=0)
    ctx.server = srv
    srv.start()
    try:
        urllib.request.build_opener(urllib.request.ProxyHandler({})).open(srv.url + "api/hello?from=page", timeout=5).read()
        assert ctx.page_hello > 0
        ctx.open_unless_page(wait=0.3)  # a window asked: no second window
        assert opened == [""]
    finally:
        srv.stop()


def test_too_old_to_quit_is_ended(home):
    """A copy without /api/quit is ended by the process id it wrote to server.json."""
    import sys

    from airflow_lab.server import hello
    from airflow_lab.webapp import stop_running

    old = subprocess.Popen([sys.executable, "-c", (
        "import json, http.server\n"
        "from airflow_lab.server import APP_ID\n"
        "class H(http.server.BaseHTTPRequestHandler):\n"
        "    def log_message(self, *a): pass\n"
        "    def do_GET(self):\n"
        "        b = json.dumps({'app': APP_ID, 'version': '0.1.0'}).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b)\n"
        "    def do_POST(self): self.send_response(404); self.end_headers()\n"
        "s = http.server.HTTPServer(('127.0.0.1', 0), H); print(s.server_address[1], flush=True); s.serve_forever()\n")],
        cwd=ROOT, stdout=subprocess.PIPE, text=True)
    try:
        port = int(old.stdout.readline())
        assert hello(port)
        assert stop_running({"port": port, "token": "x", "pid": old.pid}, wait=10)
        assert old.wait(5) is not None and not hello(port)
    finally:
        if old.poll() is None:
            old.kill()


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_js_syntax():
    for f in (ROOT / "airflow_lab" / "web" / "js").glob("*.js"):
        out = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True)
        assert out.returncode == 0, (f.name, out.stderr)
