"""The "Ask Claude" file: the room and recent results in one Markdown file
to drop into any Claude chat."""

from __future__ import annotations

import json
import time

from . import __version__
from .store import Store, summary


def _fmt_result(r: dict) -> str:
    y = r.get("you") or {}
    lines = [f"### {r.get('label') or 'Run'}  ({time.strftime('%Y-%m-%d %H:%M', time.localtime(r.get('created') or 0))})"]
    if y:
        lines += [
            f"- Verdict: {y.get('verdict')}",
            f"- Skin wettedness: {y.get('wettedness', 0):.2f} (under 0.2 dry, 0.35+ sweaty, 1.0+ overheating)",
            f"- Heat you make: {y.get('metabolic_w', 0):.0f} W; the room can take away up to {y.get('cooling_capacity_w', 0):.0f} W",
            f"- Taken away: convection {y.get('convection_w', 0):.0f} W, radiation {y.get('radiation_w', 0):.0f} W, "
            f"breathing {y.get('breathing_w', 0):.0f} W, sweat {y.get('sweat_evaporated_w', 0):.0f} W (sweat needed {y.get('sweat_needed_w', 0):.0f} W, max possible {y.get('sweat_capacity_w', 0):.0f} W)",
            f"- Air at your skin: {y.get('air_speed_at_skin', 0):.2f} m/s, {y.get('air_temp_at_skin', 0):.1f} °C",
        ]
        for p in y.get("parts") or []:
            lines.append(f"  - {p['name']}: {p.get('speed', 0):.2f} m/s, {p.get('airTemp', 0):.1f} °C, exposed {p.get('exposed', 0):.2f} of {p.get('area', 0):.2f} m²")
    room = r.get("room") or {}
    if room:
        lines.append(f"- Room: mean {room.get('mean_temp', 0):.1f} °C, mean air speed {room.get('mean_speed', 0):.2f} m/s, fastest {room.get('max_speed', 0):.1f} m/s")
    lines.append("")
    lines.append("<details><summary>Room setup for this run</summary>\n\n```json\n" + json.dumps(r.get("scenario"), indent=1) + "\n```\n</details>\n")
    return "\n".join(lines)


def ask_claude_markdown(store: Store, max_results: int = 8) -> str:
    scen = store.scenario()
    out = [
        "# AirflowLab: my room and simulation results",
        "",
        f"Made by AirflowLab {__version__}. I sweat a lot and want to find the setup that pulls the most heat away from my body.",
        "Please look at the room and the results below and suggest what to try next: which fan, vent or AC placement, "
        "direction and setting should keep me driest. If you suggest a change, give it as an edited copy of the room JSON "
        "so I can paste it back into AirflowLab (Room > Paste JSON).",
        "",
        "How to read the numbers: skin wettedness is the share of my skin that has to be wet with sweat to shed my heat. "
        "Under 0.2 feels dry, 0.2-0.35 clammy, 0.35-0.5 sweaty, over 0.5 very sweaty, and 1.0 or more means the room can't "
        "take the heat away at all. Results come from a 3D airflow simulation (lattice Boltzmann with turbulence and "
        "buoyancy) and standard thermal-comfort physics (ISO 7730 convection, Gagge sweat model).",
        "",
        "Coordinates: x across the room (left to right), z depth (back wall z=0), y up, metres. yaw 0 points at the front wall, 90 at the right wall.",
        "",
        "## Current room",
        "",
        "```json",
        json.dumps(scen, indent=1),
        "```",
        "",
        "## Recent results (newest first)",
        "",
    ]
    results = store.results()[:max_results]
    if not results:
        out.append("No simulations yet.")
    for s in results:
        try:
            out.append(_fmt_result(store.result(s["id"])))
        except (KeyError, ValueError, OSError):
            continue
    return "\n".join(out) + "\n"
