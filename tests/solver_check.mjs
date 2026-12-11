// Runs the solver headless (SwiftShader WebGPU) on small rooms: node tests/solver_check.mjs
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(process.argv[2] || '.');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
const port = srv.address().port;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--no-sandbox'] });
const p = await b.newPage();
p.on('console', m => console.log(m.text()));
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto(`http://127.0.0.1:${port}/tests/solver_check.html`);
await p.waitForFunction(() => window.ready);
const scen = JSON.parse(process.env.SCEN || '{}');
await p.evaluate(([s, dx, steps, every]) => window.run(s, dx, steps, every), [scen, +(process.env.DX || 0.1), +(process.env.STEPS || 400), +(process.env.EVERY || 100)]);
await b.close(); srv.close();
