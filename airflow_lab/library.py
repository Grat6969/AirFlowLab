"""The library of ready-made 3D things (cars, animals, furniture, food...).

One ZIP, made by tools/things and kept as its own GitHub release, so it is
downloaded once and not again with every update of the app. Shapes and
pictures are read straight out of it.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import List, Optional

from . import REPO, __version__
from .paths import config_dir

log = logging.getLogger(__name__)

PACK = {
    "file": "things-1.zip",
    # pinned to the commit on the "things" branch, so the file can never change under the checksum
    "url": f"https://raw.githubusercontent.com/{REPO}/8d08a68800361a77feaf397751415cc1fb362e2b/things-1.zip",
    "size": 44112351,
    "sha256": "c57795f4053adfb576a25d5773611fc4f0c0414d6d86de44720629e48af61adc",
    "count": 2954,
}
THING_ID = re.compile(r"[a-z]{2}-[a-z0-9-]{1,60}")
BLOCK = 1 << 18
TRIES = 4


class NotHere(KeyError):
    """The library hasn't been downloaded yet."""


class Library:
    def __init__(self, root: Optional[Path] = None, pack: Optional[dict] = None) -> None:
        self.root = root or config_dir() / "studio" / "things"
        self.pack = pack or PACK
        self.got = 0
        self.error = ""
        self._zip: Optional[zipfile.ZipFile] = None
        self._list: Optional[List[dict]] = None
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None

    @property
    def path(self) -> Path:
        return self.root / self.pack["file"]

    # -- getting it --
    def state(self) -> dict:
        ready = self._ready()
        busy = bool(self._thread and self._thread.is_alive())
        return {"state": "ready" if ready else "getting" if busy else "failed" if self.error else "missing",
                "got": self.pack["size"] if ready else self.got, "size": self.pack["size"], "count": self.pack["count"],
                "error": "" if ready or busy else self.error}

    def _ready(self) -> bool:
        try:
            return self.path.stat().st_size == self.pack["size"]
        except OSError:
            return False

    def get(self) -> dict:
        """Start the download, unless it is here or on its way."""
        with self._lock:
            if not self._ready() and not (self._thread and self._thread.is_alive()):
                self.error = ""
                self._thread = threading.Thread(target=self._run, name="Library", daemon=True)
                self._thread.start()
        return self.state()

    def _run(self) -> None:
        for attempt in range(TRIES):
            try:
                self._download()
                self.error = ""
                log.info("The library of things is here")
                return
            except (OSError, ValueError) as exc:  # urllib's errors are OSErrors
                log.warning("Library download, try %d: %s", attempt + 1, exc)
                self.error = self._plain(exc)
                if isinstance(exc, ValueError) or attempt == TRIES - 1:
                    return
                time.sleep(2 + 3 * attempt)

    @staticmethod
    def _plain(exc: Exception) -> str:
        if isinstance(exc, ValueError):
            return str(exc)
        if isinstance(exc, urllib.error.HTTPError):
            return f"GitHub answered {exc.code}."
        if isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError)):
            return "No connection to GitHub."
        return f"It couldn't be saved: {exc}"

    def _download(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        size, part = self.pack["size"], self.path.with_name(self.path.name + ".part")
        have = part.stat().st_size if part.exists() else 0
        if have >= size:
            have = 0
        if shutil.disk_usage(self.root).free < size - have + 50_000_000:
            raise ValueError("The disk is nearly full.")
        headers = {"User-Agent": f"AirflowLab/{__version__}"}
        if have:
            headers["Range"] = f"bytes={have}-"
        with urllib.request.urlopen(urllib.request.Request(self.pack["url"], headers=headers), timeout=30) as resp:
            if have and resp.status != 206:
                have = 0
            self.got = have
            with open(part, "ab" if have else "wb") as out:
                while True:
                    block = resp.read(BLOCK)
                    if not block:
                        break
                    self.got += len(block)
                    if self.got > size:
                        break
                    out.write(block)
        if self.got < size:
            raise ConnectionError("cut off")
        digest = hashlib.sha256()
        with open(part, "rb") as f:
            for block in iter(lambda: f.read(1 << 20), b""):
                digest.update(block)
        if self.got != size or digest.hexdigest() != self.pack["sha256"]:
            part.unlink(missing_ok=True)
            self.got = 0
            raise ValueError("The download didn't arrive in one piece. Try again.")
        os.replace(part, self.path)
        for old in self.root.glob("things-*"):
            if old.name != self.path.name:
                old.unlink(missing_ok=True)

    # -- reading it --
    def _read(self, name: str) -> bytes:
        with self._lock:
            if self._zip is None:
                if not self._ready():
                    raise NotHere("The library isn't on this PC yet.")
                self._zip = zipfile.ZipFile(self.path)
        return self._zip.read(name)  # reading is safe from several threads

    @staticmethod
    def _id(tid: str) -> str:
        if not THING_ID.fullmatch(tid or ""):
            raise ValueError("bad id")
        return tid

    def index(self) -> bytes:
        return self._read("index.json")

    def shape(self, tid: str) -> bytes:
        return self._read("s/" + self._id(tid))

    def picture(self, tid: str) -> bytes:
        return self._read(f"p/{self._id(tid)}.webp")

    def credits(self) -> str:
        return self._read("CREDITS.txt").decode("utf-8")

    # -- finding things (for Claude; the window does the same in js/studio/library.js) --
    def groups(self) -> List[list]:
        return json.loads(self.index())["groups"]

    def things(self) -> List[dict]:
        if self._list is None:
            data = json.loads(self.index())
            groups = {g: (label, words) for g, label, words in data["groups"]}
            self._list = [{**t, "label": groups[t["group"]][0], "gwords": groups[t["group"]][1]} for t in data["things"]]
        return self._list

    def find(self, text: str, limit: int = 40) -> List[dict]:
        words = re.findall(r"[a-z0-9]+", (text or "").lower())
        for loose in (False, True):  # nothing fits every word ("big dog")? then the best fits for some of them
            rated = []
            for n, t in enumerate(self.things()):
                rate = score(words, t["name"], t["words"], t["gwords"], loose)
                if rate:
                    rated.append((-rate, n, t))
            if rated or len(words) < 2:
                break
        return [t for _, _, t in sorted(rated, key=lambda r: r[:2])[:limit]]


def forms(word: str) -> set:
    """The word and what it would be without a plural ending."""
    out = {word}
    if len(word) > 3 and word.endswith("s"):
        out.add(word[:-1])
        if word.endswith("es"):
            out.add(word[:-2])
        if word.endswith("ies"):
            out.add(word[:-3] + "y")
    if word.endswith("men"):
        out.add(word[:-3] + "man")
    return {w for w in out if len(w) > 2} or {word}


def alike(a: str, b: str) -> bool:
    return a == b or bool(forms(a) & forms(b))


def head(name: str) -> str:
    """The word a name is about: "Table coral" is a coral, "Coffee table, gray" a table."""
    part = re.split(r",| with | in | on | of | for | from ", name.lower())[0]
    found = re.findall(r"[a-z0-9]+", part)
    return found[-1] if found else ""


def score(words: List[str], name: str, more: str = "", group: str = "", loose: bool = False) -> float:
    """How well a thing fits the typed words: 0 when one of them fits nowhere.
    The thing's own name counts most (earlier words more), then its other
    names, then its category. Loose: words that fit nowhere are skipped.
    Kept the same as rate() in js/studio/library.js."""
    names, others, kinds, main = re.findall(r"[a-z0-9]+", name.lower()), more.split(), group.split(), head(name)
    total, boost = 0.0, 0.0
    for w in words:
        best = 0.0
        for i, n in enumerate(names):
            if alike(n, w):  # the word it is about counts most; a word describing it ("Dinosaur nest") less
                got = (3.0 if n == w else 2.8) if n == main else 1.6
            elif n.startswith(w):
                got = 1.4 if n == main else 1.2
            else:
                continue
            best = max(best, got - 0.1 * min(i, 5))
        best = max(best, 2.0 if any(alike(o, w) for o in others) else 0.8 if len(w) > 3 and any(o.startswith(w) for o in others) else 0.0)
        if not best and len(w) > 3 and any(w in n for n in names):
            best = 0.4
        if any(alike(k, w) for k in kinds):
            boost = 0.5
            best = best or 0.3
        if not best and not loose:
            return 0.0
        total += best
    if not words:
        return 1.0
    return total + boost - 0.02 * len(names) if total else 0.0
