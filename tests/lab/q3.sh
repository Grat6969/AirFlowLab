cd /home/claude/work/lab; export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/lvp_icd.json CURVED=1
for L in 0.5 0.72; do for w in cube sphere plate; do LIMIT=$L node v_drag.mjs $w 16; done; LIMIT=$L TC=4 node v_ahmed.mjs 25 16; done 2>&1 | grep -v maxDyn > o3_drag.txt
