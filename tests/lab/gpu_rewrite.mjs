// Node + Dawn + llvmpipe: runs the app's real GPU code here.
import { create, globals } from '/home/claude/work/node_modules/webgpu/index.js';
Object.assign(globalThis, globals);
import { openDevice } from '/home/claude/repo/a/airflow_lab/web/js/studio/flow.js';
export async function gpu() {
  const g = globalThis.__dawn = create(["adapter=llvmpipe"]);
  const a = globalThis.__adapter = await g.requestAdapter();
  const o = await openDevice(a);
  o.device.addEventListener?.('uncapturederror', (e) => console.error('GPU ERROR', e.error.message));
  return o;
}
