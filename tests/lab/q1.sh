export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/lvp_icd.json
while pgrep -f v_jet.mjs >/dev/null; do sleep 2; done
STIR=0.4 node v_plume.mjs 0.04 16 2>&1 | grep -v maxDyn > out_p04_s04.txt
node v_drag.mjs cube 16 2>&1 | grep -v maxDyn > out_cube16.txt
CS=0.1 node v_drag.mjs cube 16 2>&1 | grep -v maxDyn > out_cube16_cs1.txt
CS=0.1 node v_drag.mjs sphere 16 2>&1 | grep -v maxDyn > out_sph16_cs1.txt
