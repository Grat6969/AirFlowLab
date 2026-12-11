"""Where AirflowLab keeps your rooms and results."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from . import APP_NAME


def config_dir() -> Path:
    override = os.environ.get("AIRFLOWLAB_HOME")
    if override:
        base = Path(override)
    elif sys.platform == "win32":
        base = Path(os.environ.get("APPDATA") or Path.home()) / APP_NAME
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "airflowlab"
    base.mkdir(parents=True, exist_ok=True)
    return base


def web_dir() -> Path:
    return Path(__file__).resolve().parent / "web"
