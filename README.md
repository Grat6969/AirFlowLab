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

## Clip Studio: videos for TikTok, Reels and Shorts

Press **Clip Studio** at the top. It makes short comparison videos out of the same kind of simulation: is the AC still
any use with a cow in the living room, how much breeze does a shark block, which furniture is the most aerodynamic.

1. **Ideas**: 27 ready-made clips. Open one, change anything, or start with an empty room, a yard, a road or a wind tunnel.
2. **Things**: 68 real-size objects (semi, school bus, hot air balloon, T. rex, UFO, fridge, toilet, fans, ACs, fires),
   plus your own 3D models (STL, OBJ, PLY, GLB, including phone scans). Drag anything right in the picture: things, people,
   windows, doors and the point where the air is measured. The yellow dot turns, the arrow lifts. **Live air** shows what it does while you move it.
3. **Compare** up to four versions side by side. Change one thing per side.
4. **Show** the air of the whole room (colored haze and up to 50,000 particles) or one sheet cut through it.
5. **Draft preview**, then **Double-check the numbers**: it works them out twice, rough and fine, and says whether the result holds.
6. **Make the video**: 1080 x 1920 (or 4:5, square, 16:9), 30 or 60 fps, H.264, with the title, timer, color scale, numbers and
   result on it. Everything important stays clear of the buttons the apps draw on top. Queue several and walk away.
7. **Post**: a caption with hashtags, a first comment that lists the setup and what was left out, the upload pages, or a QR code
   to get the video on your phone. **Part 2** starts the follow-up.

Videos are saved in `Videos\AirflowLab`. They are yours to post.

### How far to trust a clip

Real sizes, real watts, real fan speeds and full 3D air for every clip. The result card uses an average, not a lucky moment, and it says
"too close to call" when the gap is smaller than the noise. The same solver, run on cases that were measured in labs:

| Test | Lab | Here |
|---|---|---|
| Drag of a cube | 1.05 | 1.03 |
| Drag of a flat square plate | 1.17 | 1.02 |
| Drag of a 1 m ball at 60 mph | 0.07 to 0.5, depending on speed and roughness | 0.21 |
| Drag of a smooth car-like body (Ahmed body, 25° back) | 0.29 | 0.54 (reads high) |
| Air 1.5 m above a 1 kW heater | 0.86 m/s and 10.3°C warmer | 0.73 m/s and 10.3°C warmer |
| Jet of air, 12 widths from its nozzle | 2.5 to 3.7 m/s | 2.4 m/s |
| Air trading places through an open door, 20°C apart | 0.35 to 0.42 m³/s | 0.41 to 0.46 m³/s |
| 40 cm pedestal fan on high, 1.2 m away | 2.1 to 3.3 m/s (fan labels) | 2.9 m/s |
| Heat a 12,000 BTU/h window AC takes out of a closed room in 16 s | 39.1 kJ (what was set) | 38.8 kJ |

So trust which side wins and the rough size of the gap. Don't trust the last digit, and don't read car-like drag as the real car's number.
Heat that radiates from fires and heaters isn't in the air temperature, and water drops, dust and melting aren't simulated.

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
| `clip_guide` / `list_clip_ideas` | How a Clip Studio clip is described, and the ready-made ones |
| `make_clip` / `check_clip` | Makes a video in Clip Studio and shows Claude the result card |

Then ask something like: *"Use AirflowLab. I sweat in bed at night. Try a box fan at the foot of the bed, a
ceiling fan and a pedestal fan oscillating, and tell me which keeps me driest."* Or: *"Make me an AirflowLab clip about a
moose blocking a ceiling fan."*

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
