cd /home/claude/work/lab
TI=0.1 node v_jet.mjs 0.04 6 2>&1 | grep -v maxDyn > o2_jet_10.txt
CS=0.16 node v_drag.mjs cube 16 2>&1 | grep -v maxDyn > o2_drag.txt
CS=0.16 node v_drag.mjs sphere 16 2>&1 | grep -v maxDyn >> o2_drag.txt
CS=0.1 node v_drag.mjs cube 16 2>&1 | grep -v maxDyn >> o2_drag.txt
CS=0.1 node v_drag.mjs sphere 16 2>&1 | grep -v maxDyn >> o2_drag.txt
CS=0.16 node v_drag.mjs plate 16 2>&1 | grep -v maxDyn >> o2_drag.txt
TI=0.07 node v_jet.mjs 0.04 6 2>&1 | grep -v maxDyn > o2_jet_07.txt
