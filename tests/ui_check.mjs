// Opens the real app headless (SwiftShader WebGPU), screenshots it, runs a short job:
//   node tests/ui_check.mjs <port> <outdir>
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const port = process.argv[2] || '47999', out = process.argv[3] || '/tmp';
const info = JSON.parse(fs.readFileSync((process.env.AIRFLOWLAB_HOME || '/tmp/afl') + '/server.json', 'utf8'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1560, height: 940 } });
const errs = [];
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
await p.goto(`http://127.0.0.1:${port}/`);
await p.waitForTimeout(+(process.env.WAIT || 15000));
await p.screenshot({ path: `${out}/ui_live.png` });
const st = await p.evaluate(() => { const S = window.__airflow; return { t: S.solver?.time, steps: S.solver?.steps, batch: S.batch, live: S.live?.you?.wettedness, warn: S.warnings }; });
console.log('state', JSON.stringify(st));
if (process.env.JOB) {
  const r = await (await fetch(`http://127.0.0.1:${port}/api/jobs`, { method: 'POST', headers: { 'X-Token': info.token, 'Content-Type': 'application/json' }, body: process.env.JOB })).json();
  console.log('job', JSON.stringify(r));
  for (let k = 0; k < 120; k++) {
    await p.waitForTimeout(3000);
    const s = await (await fetch(`http://127.0.0.1:${port}/api/jobs/${r.id}`, { headers: { 'X-Token': info.token } })).json();
    console.log('status', s.status, (s.progress * 100).toFixed(0) + '%', s.message || '', s.error || '');
    if (s.status === 'done' || s.status === 'error') { if (s.result) console.log('result', JSON.stringify({ you: { w: s.result.you.wettedness, v: s.result.you.verdict, conv: s.result.you.convection_w }, room: s.result.room, wall: s.result.wall_seconds })); break; }
  }
  await p.screenshot({ path: `${out}/ui_job.png` });
}
console.log(errs.slice(0, 20).join('\n'));
await b.close();
