#!/bin/bash
# Builds the CPU twin of the solver (needs ispc and gcc). Run once, and after any change to flow_cpu.*
cd "$(dirname "$0")" && ispc flow_cpu.ispc -o flow_ispc.o --target=host --pic -O3 --opt=fast-math &&
  gcc -O3 -march=native -ffast-math -fopenmp -fPIC -shared flow_cpu.c flow_ispc.o -o flow_cpu.so -lm && rm flow_ispc.o && echo built
