# AirflowLab

**A 3D airflow and body-heat simulator for your room, running on your graphics card.** Put in your
room, your bed or desk, and your fans, vents, AC and windows, and AirflowLab shows how the air
moves, where it's hot, and how much heat it pulls off *you*: how sweaty you'd be with each setup.
Claude can drive it too: set up rooms, run simulations and compare the results for you.

**[Download AirflowLab for Windows](https://github.com/Grat6969/AirFlowLab/releases/latest/download/AirflowLabSetup.exe)**:
run the installer and start AirflowLab from the Start menu. Nothing else to install.

## What it does

- **3D air simulation in real time** on your GPU: fans, ceiling fans, window fans, window/portable/mini-split
  AC, ceiling and floor vents, open windows and doors, furniture, heat sources (your PC, monitors, other people).
- **Your body as a real heat source**: lying in bed (with a sheet, blanket or comforter), sitting at a desk
  or standing. Each body part loses heat to the air around it based on how fast that air is moving.
- **The sweat number**: *skin wettedness*, the share of your skin that has to be wet to shed your heat.
  Under 0.2 feels dry, 0.35 and up feels sweaty, and 1.0 means the room can't take your heat away at all.
  It also shows the heat budget: what you make, what leaves by air, walls, breath and sweat, and the most
  the setup could take.
- **Measure & save, then compare**: every setup runs from still air for the same time, so results are fair.
  Tick a few and press Compare to see the driest first.
- **Floor plan editor**: drag things around, drag the dot to turn them. Everything also has exact number fields.
- **Views**: air speed or temperature, on movable slices through the room, with particles that follow the flow.
  Save any view as a picture.

## Let Claude run it

On the **Claude** tab, press **Add AirflowLab to Claude Desktop**, then quit Claude Desktop fully (tray icon >
Quit) and open it again. Claude gets these tools:

| Tool | What it does |
|---|---|
| `get_guide` | How the room is described (axes, every object type and setting) and how to read results |
| `get_room` / `set_room` | Read or replace the room open in the app |
| `list_presets` / `load_preset` | Ready-made rooms |
| `run_simulation` | Runs a room on your GPU (opens the app if needed) and returns the heat balance |
| `check_simulation` | Keeps waiting on a long run |
| `list_results` / `get_result` / `compare_results` | Saved results, driest first |

Then ask something like: *"Use AirflowLab. I sweat in bed at night. Try a box fan at the foot of the bed, a
ceiling fan and a pedestal fan oscillating, and tell me which keeps me driest."*

No Claude Desktop? **Save "Ask Claude" file** writes your room and recent results into one Markdown file
to drop into any Claude chat. Claude can send back an edited room as JSON; paste it on the Claude tab.

## How the simulation works

- **Air**: lattice Boltzmann method (D3Q19) with a regularized collision and a Smagorinsky large-eddy
  turbulence model. Buoyancy (Boussinesq) and fans enter as forces (Guo forcing); vents and AC outlets are
  velocity inlets; open windows and doors are pressure openings to the outside or the hallway.
- **Heat**: finite-volume advection and diffusion carried by the simulated air (second-order upwind with a
  minmod limiter, so no false hot or cold spots), with turbulent diffusion from the same eddy viscosity.
  Walls and ceiling are held at the wall temperature; furniture is insulating.
- **Your body**: skin temperature from your activity (Gagge); convection from the local simulated air speed at
  each body part (ISO 7730: h = max(2.38 ΔT^0.25, 12.1 √v)); radiation to the walls; clothing and bedding
  insulation (clo); breathing losses; sweat evaporation limit from humidity (Lewis relation). Body heat
  goes back into the air, so you make your own warm plume. Skin pressed against the mattress can't lose
  heat, just like in real life.
- **Grid**: 6, 4, 3 or 2 cm cells (Fast / Balanced / Detailed / Ultra). Balanced is a good default; Ultra on a
  16 GB card handles a big bedroom.

Limits worth knowing: the air starts still at the room temperature you enter, so a 40-second run shows how a
fan or vent moves air around you, not how an AC cools the whole room over an hour. To judge an AC that's been
running, set the room temperature to what the room settles at. Fan blades are modelled as a region that
pushes air at the fan's speed, not as spinning blades.

## Install

1. Download **[AirflowLabSetup.exe](https://github.com/Grat6969/AirFlowLab/releases/latest/download/AirflowLabSetup.exe)**
   and run it. It installs to your own user folder (no admin needed) and adds a Start menu shortcut.
2. If Windows says "Windows protected your PC", click **More info**, then **Run anyway** (the installer
   isn't signed).
3. Start **AirflowLab**. It opens in its own window (Microsoft Edge in app mode, which comes with Windows).

Needs Windows 10 or 11 and a graphics card with WebGPU support in Edge (any recent AMD, NVIDIA or Intel card
with a current driver). If the window says WebGPU isn't available, update Edge and your graphics driver;
`edge://gpu` shows whether WebGPU is on.

Rooms and results are saved in `%APPDATA%\AirflowLab`. Updates: **About > Check for updates**.

## For developers

Pure Python standard library on the app side (`airflow_lab/`), plain ES modules and WGSL in `airflow_lab/web/`.

```
python -m airflow_lab            # open the app
python -m airflow_lab mcp        # the Claude Desktop tool (stdin/stdout)
python -m pytest                 # tests
```

Releases: bump `__version__` in `airflow_lab/__init__.py`; the Release workflow builds the installer and the
portable zip with their own Python and publishes them.
