// The app's own solver in Node: on a graphics card through Dawn (webgpu package), or on the
// processor through the CPU twin. CHECK=1 turns shader validation on.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { create, globals } = await import(require.resolve('webgpu'));
Object.assign(globalThis, globals);
const instance = globalThis.__gpuInst = create(process.env.CHECK ? [] : ['enable-dawn-features=disable_robustness,skip_validation']);
const F = await import('../../airflow_lab/web/js/studio/flow.js'); export const { openGPU, Flow, KIND, MAT, cellWord, buildForceList, markSmooth, AIR } = F;
export const gpu = await openGPU(instance);
gpu.device.addEventListener?.('uncapturederror', e => { console.error('GPU ERROR', e.error.message); process.exit(1); });
const { cpuFlow } = await import('./cpu.mjs');
export const CpuFlow = cpuFlow(Flow, AIR, KIND, F);
