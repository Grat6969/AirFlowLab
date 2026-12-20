"""In-app updates from GitHub releases.

Asks GitHub for the newest release, downloads that version's code as a ZIP,
swaps it in (rolling back if anything fails) and restarts the app. Rooms and
results live in %APPDATA%\\AirflowLab and are never touched.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath
from typing import Callable, List, Optional

from . import REPO, __version__

log = logging.getLogger(__name__)

PACKAGE = "airflow_lab"
# Files earlier versions shipped by mistake; removed when updating. (Other
# files in the app folder are never deleted: they could be yours.)
STALE_FILES: tuple = ()
APP_TAG = re.compile(r"v?\d+\.\d+\.\d+")


def parse_version(text: str) -> tuple:
    return tuple(int(p) for p in re.findall(r"\d+", text or "")[:4]) or (0,)


def app_dir() -> Path:
    return Path(__file__).resolve().parent.parent


def _download(url: str, timeout: float = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": f"AirflowLab/{__version__}"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


class Updater:
    def __init__(self, root: Optional[Path] = None) -> None:
        self.root = root or app_dir()
        self.last_check: dict = {}
        self.tag: Optional[str] = None

    @property
    def zip_url(self) -> str:
        return f"https://github.com/{REPO}/archive/refs/tags/{self.tag}.zip"

    def can_update(self) -> tuple:
        if getattr(sys, "frozen", False):
            return False, "This is the standalone .exe; rebuild it from the updated code to update."
        if not (self.root / PACKAGE / "__init__.py").exists():
            return False, "Can't find the app's own files."
        if not os.access(self.root, os.W_OK):
            return False, f"No permission to write to {self.root}."
        return True, ""

    def check(self) -> dict:
        ok, reason = self.can_update()
        result = {
            "current": __version__, "latest": None, "available": False, "notes": [],
            "checked": time.time(), "error": None, "can_update": ok, "reason": reason,
        }
        try:
            result["latest"] = self._latest_version()
            result["available"] = parse_version(result["latest"]) > parse_version(__version__)
        except Exception as exc:
            result["error"] = f"Couldn't check for updates: {exc}"
        self.last_check = result
        return result

    def _latest_version(self) -> str:
        """Version of the newest GitHub release of the app (its tag, like v0.2.0).
        Other releases, like the 3D library's things-1, are never the app."""
        rel = json.loads(_download(f"https://api.github.com/repos/{REPO}/releases/latest", 20))
        tag = rel.get("tag_name") or ""
        if not APP_TAG.fullmatch(tag):
            listed = json.loads(_download(f"https://api.github.com/repos/{REPO}/releases?per_page=50", 20))
            tags = [r.get("tag_name") or "" for r in listed if not r.get("draft") and not r.get("prerelease")]
            tags = [t for t in tags if APP_TAG.fullmatch(t)]
            if not tags:
                raise RuntimeError("GitHub lists no app version")
            tag = max(tags, key=parse_version)
        self.tag = tag
        return self.tag.lstrip("v")

    def apply(self, progress: Callable[[str], None] = lambda msg: None, data: Optional[bytes] = None) -> None:
        """Download and install the latest code. Raises on failure, leaving
        the current copy in place."""
        ok, reason = self.can_update()
        if not ok:
            raise RuntimeError(reason)
        if not self.tag:
            self._latest_version()
        progress("Downloading the latest version...")
        data = data if data is not None else _download(self.zip_url, 120)
        progress("Installing...")
        with tempfile.TemporaryDirectory(prefix="airflowlab-update-") as tmp:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                for name in zf.namelist():  # refuse paths that could escape the folder
                    if name.startswith("/") or "\\" in name or ":" in name or ".." in PurePosixPath(name).parts:
                        raise RuntimeError(f"Unsafe path in download: {name}")
                zf.extractall(tmp)
            tops = [p for p in Path(tmp).iterdir() if p.is_dir()]
            if len(tops) != 1 or not (tops[0] / PACKAGE / "__init__.py").exists():
                raise RuntimeError("The download doesn't look like this app.")
            self._install(tops[0])
        progress("Installed.")

    def _install(self, src: Path) -> None:
        root = self.root
        package, backup = root / PACKAGE, root / f"{PACKAGE}.old"
        old_requirements = (root / "requirements.txt").read_bytes() if (root / "requirements.txt").exists() else b""
        if backup.exists():
            shutil.rmtree(backup, ignore_errors=True)
        package.rename(backup)
        try:
            for item in src.iterdir():
                target = root / item.name
                if item.is_dir():
                    shutil.copytree(item, target, dirs_exist_ok=True)
                else:
                    shutil.copy2(item, target)
        except Exception:
            shutil.rmtree(package, ignore_errors=True)
            backup.rename(package)
            raise
        shutil.rmtree(backup, ignore_errors=True)
        for name in STALE_FILES:
            try:
                (root / name).unlink()
            except OSError:
                pass
        for cache in package.rglob("__pycache__"):  # not the bundled Python's
            shutil.rmtree(cache, ignore_errors=True)
        new_requirements = (root / "requirements.txt").read_bytes() if (root / "requirements.txt").exists() else b""
        if new_requirements != old_requirements:
            self._install_requirements()

    def _install_requirements(self) -> None:
        try:
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
                 "-r", str(self.root / "requirements.txt")],
                cwd=self.root, timeout=600, capture_output=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except Exception as exc:
            log.warning("Could not install Python packages: %s", exc)

    def restart(self, args: List[str]) -> None:
        """Start a fresh copy of the app; the caller then exits."""
        flags = 0
        if sys.platform == "win32":
            flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([sys.executable, "-m", PACKAGE] + args, cwd=self.root, creationflags=flags, close_fds=True)
