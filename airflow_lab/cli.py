"""Command line: with no arguments opens the app; `mcp` serves the Claude tool."""

from __future__ import annotations

import argparse
import sys

from . import APP_NAME, __version__


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="airflow_lab", description=f"{APP_NAME}: 3D airflow and body-heat simulator")
    p.add_argument("--version", action="version", version=f"{APP_NAME} {__version__}")
    p.add_argument("--no-window", action="store_true", help="start the server without opening the window")
    p.add_argument("--port", type=int, default=None, help="port for the local server (default 47815)")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("mcp", help="run as a tool for Claude Desktop (stdin/stdout)")
    sub.add_parser("install-claude", help="add AirflowLab to Claude Desktop")
    args = p.parse_args(argv)
    if args.cmd == "mcp":
        from .mcp import serve

        return serve()
    if args.cmd == "install-claude":
        from .mcp import install_claude_desktop

        print(install_claude_desktop())
        return 0
    from .webapp import main as gui

    return gui(open_on_start=not args.no_window, port=args.port)


if __name__ == "__main__":
    sys.exit(main())
