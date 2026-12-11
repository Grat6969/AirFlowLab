"""Saved files: the room being edited and every finished simulation."""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import List, Optional

from .paths import config_dir
from .scenario import default_scenario, normalize

SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


def _write(path: Path, data) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
    os.replace(tmp, path)


class Store:
    def __init__(self, root: Optional[Path] = None) -> None:
        self.root = root or config_dir()
        self.results_dir = self.root / "results"
        self.results_dir.mkdir(parents=True, exist_ok=True)
        self.scenario_path = self.root / "scenario.json"

    # -- the room being edited --
    def scenario(self) -> dict:
        try:
            return normalize(json.loads(self.scenario_path.read_text(encoding="utf-8")))[0]
        except (OSError, ValueError):
            return default_scenario()

    def save_scenario(self, s: dict) -> dict:
        s, _ = normalize(s)
        _write(self.scenario_path, s)
        return s

    # -- results --
    def save_result(self, r: dict) -> dict:
        if not isinstance(r, dict):
            raise ValueError("result must be an object")
        rid = str(r.get("id") or "")
        if not SAFE_ID.fullmatch(rid):
            rid = "r" + str(int(time.time() * 1000))
            r["id"] = rid
        r.setdefault("created", time.time())
        _write(self.results_dir / f"{rid}.json", r)
        return summary(r)

    def result(self, rid: str) -> dict:
        if not SAFE_ID.fullmatch(rid or ""):
            raise ValueError("bad result id")
        path = self.results_dir / f"{rid}.json"
        if not path.exists():
            raise KeyError(f"no result {rid}")
        return json.loads(path.read_text(encoding="utf-8"))

    def find(self, key: str) -> dict:
        """A result by id, or the newest whose label matches (case-insensitive)."""
        try:
            return self.result(key)
        except (KeyError, ValueError):
            pass
        k = (key or "").strip().lower()
        for s in self.results():
            if (s.get("label") or "").lower() == k:
                return self.result(s["id"])
        for s in self.results():
            if k and k in (s.get("label") or "").lower():
                return self.result(s["id"])
        raise KeyError(f"no result called {key!r}")

    def delete_result(self, rid: str) -> None:
        if not SAFE_ID.fullmatch(rid or ""):
            raise ValueError("bad result id")
        try:
            (self.results_dir / f"{rid}.json").unlink()
        except FileNotFoundError:
            pass

    def results(self) -> List[dict]:
        out = []
        for p in self.results_dir.glob("*.json"):
            try:
                out.append(summary(json.loads(p.read_text(encoding="utf-8"))))
            except (OSError, ValueError):
                continue
        out.sort(key=lambda s: s.get("created") or 0, reverse=True)
        return out


def summary(r: dict) -> dict:
    you = r.get("you") or {}
    return {
        "id": r.get("id"), "label": r.get("label"), "created": r.get("created"),
        "scenario_name": (r.get("scenario") or {}).get("name"),
        "wettedness": you.get("wettedness"), "level": you.get("level"), "verdict": you.get("verdict"),
        "heat_removed_w": you.get("heat_removed_w"), "cooling_capacity_w": you.get("cooling_capacity_w"),
        "metabolic_w": you.get("metabolic_w"), "air_speed_at_skin": you.get("air_speed_at_skin"),
        "air_temp_at_skin": you.get("air_temp_at_skin"), "sim_seconds": r.get("sim_seconds"),
    }
