cd /home/claude/work/lab; export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/lvp_icd.json CURVED=1
TS=3 TC=3 PNG=/tmp/ah24 node v_ahmed.mjs 25 24 2>&1 | grep --line-buffered -v maxDyn > o4_a24.txt
STIR=0.4 node v_plume.mjs 0.04 25 2>&1 | grep --line-buffered -v maxDyn > o4_plume.txt
for t in 0.1 0.05; do TI=$t STIR=0.4 node v_jet.mjs 0.04 6 2>&1 | grep --line-buffered -v maxDyn > o4_jet_$t.txt; done
node v_door2.mjs 0.06 1.2 2>&1 | grep --line-buffered -v maxDyn > o4_door.txt
