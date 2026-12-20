# Accuracy tests

Clip Studio's solver (`airflow_lab/web/js/studio/flow.js`) run without a browser on cases that have been measured.

```
npm install          # webgpu (Dawn), koffi, canvas, sharp
./build.sh           # the CPU twin: needs ispc and gcc
node twin.mjs        # graphics-card solver against the CPU twin: same air, heat and smoke
node drag.mjs cube   # cube | sphere | plate, then cells across (16). U=27 sets the wind in m/s
node carbody.mjs 25  # Ahmed car body, slant in degrees, cells across
node plume.mjs       # warm air over a 1 kW source against the plume laws
node jet.mjs         # round jet into still air
node door.mjs        # warm and cold air trading places through a doorway
node device.mjs pedfan   # any fan, AC, heater or PC: speed, flow, push and heat balance
node flush.mjs       # toilet plume against the laser measurements of Crimaldi et al. (2022)
node leak.mjs        # a thin sheet (balloon fabric) must not let air through its corners
node devices_twin.mjs    # ACs, heaters, PCs, a flush: the card's own feedback against the CPU twin
node particles.mjs       # particles show in every look, at coarse and fine detail, and follow the opacity slider
```

Tests use the CPU twin unless `GPU=1` is set. Without a graphics card they take a few minutes each.

After changing the solver, put the new numbers in `airflow_lab/web/js/studio/checks.js` (the Help tab) and the README.

`node idea.mjs cow-ac out` renders a ready-made clip, `node clip.mjs scene.json out` renders any clip, and
`node ideas.mjs 110000 300000` runs every ready-made clip and redraws the pictures on the Ideas tab.

Measurements used: cube 1.05, plate 1.17 and sphere 0.47 (Hoerner, *Fluid-Dynamic Drag*); sphere 0.07 to 0.5 (NASA Glenn);
car body 0.285 at 25 degrees (Ahmed et al. 1984); plume laws (Shabbir and George 1994); jet decay (Hussein, Capp and George 1994);
doorway exchange (Kiel and Wilson 1986, and the orifice law with Cd 0.6); fan labels under EU 206/2012 (IEC 60879);
window AC airflow and the share of cooling that dries the air (Booten and Winkler, NREL).
