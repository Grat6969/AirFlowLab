// Node + Dawn + lavapipe: run the app's own GPU code here.
import { createRequire } from 'node:module';
const require = createRequire('/home/claude/work/package.json');
const { create, globals } = await import(require.resolve('webgpu'));
Object.assign(globalThis, globals);
const inst = globalThis.__gpuInst = create(process.env.CHECK ? ['backend=vulkan'] : ['backend=vulkan','enable-dawn-features=disable_robustness,skip_validation']);
export const { openGPU, Flow, KIND, MAT, cellWord, buildForceList, AIR } = await import('/home/claude/repo/a/airflow_lab/web/js/studio/flow.js');
export const gpu = await openGPU(inst);
gpu.device.addEventListener?.('uncapturederror', e => { console.error('GPU ERROR', e.error.message); process.exit(1); });
