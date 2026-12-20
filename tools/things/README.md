# The library of ready-made 3D things

These scripts make `things-N.zip`, the file Clip Studio downloads once (see `airflow_lab/library.py`). It is kept on the `things` branch, one file per version, and the app downloads it by commit, so a file it knows can never change under its checksum.

From free collections: Polyfork (npm `pengcut-models-*`, CC BY 4.0), the Sweet Home 3D furniture libraries (Ubuntu package `sweethome3d-furniture`; CC BY 3.0 and CC0, not the "nonfree" package), NASA 3D Resources (GitHub), Google Scanned Objects (GitHub `kevinzakka/mujoco_scanned_objects`, CC BY 4.0) and the Poimandres market (GitHub `pmndrs/market-assets`, CC0).

1. `gcc -O3 -march=native -shared -fPIC shapes.c -o libshapes.so` (welding, normals, drawing pictures). Python needs numpy, opencv-python, pillow, DracoPy and meshoptimizer.
2. Convert each collection: `python poly_rules.py` (checks the Polyfork list), `python build.py`, `python sh3d.py`, `python nasa.py`, `python gso.py`, `python market.py`. Each writes simplified shapes and pictures to the folder set by `OUT` in build.py (the source folders are set at the top of each script), plus sheets of pictures to look over.
3. `python final.py` gives everything its plain US name, category, warmth (people, animals, TVs, fridges...) and credit, and leaves out what doesn't belong (fixes.py holds the hand-made corrections; front.py draws everything from the front to catch things facing the wrong way).
4. `python pack.py` writes `things-N.zip`: `index.json` (names, categories, real sizes in metres, search words, credits), `s/<id>` shapes and `p/<id>.webp` pictures, plus `CREDITS.txt`.

A shape (`AFT2`): 4 bytes `AFT2`, u32 corners, u32 triangles, 6 floats (box low and high), then the corners on a 14-bit grid inside the box as zig-zag differences (all x, all y, all z; low bytes then high bytes), the colours r, g, b and finish (0 matte, 1 glass, 2 metal, 3 glow) as byte differences, and each triangle's corners as zig-zag distances back from the newest corner, largest corner last (2 bytes each, 3 when there are 32,768 corners or more). Things face +z with their feet at y = 0. `unpackThing` in `web/js/studio/mesh.js` reads it.

To publish a new version: build `things-N+1.zip`, add it to the `things` branch, and set `PACK` in `airflow_lab/library.py` to its commit, size and SHA-256. Never replace a file the app already knows.
