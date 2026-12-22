// The CPU twin behind the same interface as Flow. Build it first:
//   ispc flow_cpu.ispc -o flow_ispc.o --target=host --pic -O3 --opt=fast-math
//   gcc -O3 -march=native -ffast-math -fopenmp -fPIC -shared flow_cpu.c flow_ispc.o -o flow_cpu.so -lm
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const koffi = createRequire(process.env.NODE_TOOLS || import.meta.url)('koffi');
const lib = koffi.load(process.env.FLOW_CPU || path.join(here, 'flow_cpu.so'));
const fp = 'float *', up = 'uint32_t *', ip = 'int *';
const C = {
  prep: lib.func('prep', 'int', [up, 'int', 'int', 'int', ip]), init: lib.func('init', 'void', ['void *', fp, fp]),
  run: lib.func('run', 'void', ['void *', fp, fp, fp, fp, fp, fp, fp, fp, up, fp, up, ip, 'int', ip, 'int', 'int']),
  totals: lib.func('totals', 'void', ['void *', fp, fp, fp, up, 'double *']), force: lib.func('force', 'void', ['void *', fp, up, fp, fp, fp, up, up, 'int', 'int', 'double *']),
  weave: lib.func('weave', 'void', [fp, fp, fp, 'int']), weave4: lib.func('weave4', 'void', [fp, fp, 'int']),
};
export function cpuFlow(Flow, AIR, KIND, { rhythm, breathe }) {
  return class CpuFlow {
    constructor(gpu, grid, opts = {}, air = null) {
      this.twin = true; this.air = air; this.grid = grid; const { nx, ny, nz, dx } = grid, n = this.n = nx * ny * nz, dt = this.dt = opts.dt || (opts.uLb || 0.08) * dx / opts.uChar, cs = opts.cs ?? 0.16; this.velScale = dx / dt; this.scEvery = opts.scEvery || 2; this.T0 = grid.T0 ?? 20; this.hK = dt * this.scEvery / (AIR.rho * AIR.cp * dx); this.fix = [0, 0]; this.tick = 0;
      this.params = { nx, ny, nz, n, tau0: 0.5 + 3 * Math.max((opts.nu ?? AIR.nu) * dt / (dx * dx), 1e-6), smag: 18 * Math.SQRT2 * cs * cs, buoy: (opts.gravity ?? AIR.g) * dt * dt / dx, tRef: this.T0, alpha0: (opts.alpha ?? AIR.alpha) * dt / (dx * dx), invPrt: 1 / (opts.prt || 0.6), uMax: 0.3, sc: this.scEvery, hK: this.hK, velScale: this.velScale, tMin: opts.tMin ?? -60, tMax: opts.tMax ?? 1500, stir: opts.stir ?? 0.4, slip: opts.slip ?? 1 };
      this.tickSteps = Math.max(8, Math.round((opts.stirTime || 0.05) / dt)); this.beat = rhythm(dt, this.tickSteps, air);
      this.F = [new Float32Array(19 * n), new Float32Array(19 * n)]; this.T = [new Float32Array(n), new Float32Array(n)]; this.S = [new Float32Array(n), new Float32Array(n)]; this.v = new Float32Array(4 * n); this.p = new Float32Array(n); this.sp = new Int32Array(n); this.state = new Int32Array(3); this.nrm = grid.nrm || new Uint32Array(n); this.pb = Buffer.alloc(96);
      this.setCells(grid.cells); this.mat = new Float32Array(grid.mats); this.prepare(); this.writeParams(); this.mirror = null; this.gpu = gpu; this.reset();
    }
    get sa() { return 0; } get steps() { return this.state[2]; } get time() { return this.state[2] * this.dt; }
    setCells(c) { this.c = new Uint32Array(c); if (this.mirror) this.gpu.device.queue.writeBuffer(this.cells, 0, this.c); } setMats(m) { this.mat = new Float32Array(m); }
    prepare() { const g = this.grid; this.nsp = C.prep(this.c, g.nx, g.ny, g.nz, this.sp); }
    writeParams() { const p = this.params, b = this.pb; [p.nx, p.ny, p.nz, p.n].forEach((v, k) => b.writeInt32LE(v, 4 * k)); [p.tau0, p.smag, p.buoy, p.tRef, p.alpha0, p.invPrt, p.uMax, p.sc, p.hK, p.velScale, p.tMin, p.tMax, ...this.fix].forEach((v, k) => b.writeFloatLE(v, 16 + 4 * k)); b.writeUInt32LE(this.tick, 72); b.writeFloatLE(p.stir, 76); b.writeFloatLE(p.slip, 80); }
    reset() { const g = this.grid, n = this.n; for (const f of this.F) f.fill(0); this.v.fill(0); this.p.fill(0); for (const t of this.T) { if (g.T) t.set(g.T); else t.fill(this.T0); } for (const s of this.S) { if (g.S) s.set(g.S); else s.fill(0); } this.state.fill(0); this.tick = 0; this.fix = [0, 0]; this.writeParams(); for (const v of this.air?.vents || []) { v.back = null; v.help = 0; v.push.thrust = 0; v.got = undefined; }
      if (g.u0) { const fn = typeof g.u0 === 'function' ? g.u0 : () => g.u0, inv = 1 / this.velScale; let c = 0; for (let k = 0; k < g.nz; k++) for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, c++) { if (((this.c[c] >>> 18) & 3) === KIND.SOLID || g.still?.[c]) continue; const u = fn(i, j, k); for (let a = 0; a < 3; a++) this.v[a * n + c] = u[a] * inv; } C.init(this.pb, this.F[0], this.v); } }
    // the same events at the same steps as the graphics card version
    step(count) { while (count > 0) { const i = this.steps, t = i * this.dt, w = this.beat.at(i), m = Math.min(count, this.beat.next(i) - i);
      if (w.fix) this.balance(); if (w.sniff) for (const v of this.air.vents) breathe(v, this.look(v.probe), t); if (w.air || w.sniff) this.setMats(this.air.at(t)); if (w.tick) this.tick = Math.floor(i / this.tickSteps); if (w.tick || w.fix) this.writeParams();
      C.run(this.pb, this.F[0], this.F[1], this.T[0], this.S[0], this.T[1], this.S[1], this.v, this.p, this.c, this.mat, this.nrm, this.sp, this.nsp, this.state, m, this.scEvery); count -= m; } this.stale = true; }
    async done() {}
    // graphics-card copies of the fields, for the renderer
    get vel() { this.share(); return this.gv; } get s() { this.share(); return this.gs; } get prs() { this.share(); return this.gp; } get cells() { this.share(); return this.gc; }
    share() { if (this.mirror) return; this.mirror = true; const d = this.gpu.device, U = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mk = (b) => d.createBuffer({ size: b, usage: U }); this.gv = mk(this.n * 16); const q = mk(this.n * 8); this.gs = [q, q]; this.gp = mk(this.n * 4); this.gc = mk(this.n * 4); d.queue.writeBuffer(this.gc, 0, this.c); this.sync(); }
    sync() { if (!this.mirror) return; const d = this.gpu.device, n = this.n, b = this.state[1]; this.tmp ||= new Float32Array(4 * n); C.weave4(this.v, this.tmp, n); d.queue.writeBuffer(this.gv, 0, this.tmp); C.weave(this.T[b], this.S[b], this.tmp, n); d.queue.writeBuffer(this.gs[0], 0, this.tmp, 0, 2 * n); d.queue.writeBuffer(this.gp, 0, this.p); }
    makeProbe(list) { const L = Uint32Array.from(list); return async () => this.look(L); }
    look(L) { const n = this.n, o = new Float32Array(L.length * 8), b = this.state[1], s = this.velScale; for (let k = 0; k < L.length; k++) { const i = L[k]; o[8 * k] = this.v[i] * s; o[8 * k + 1] = this.v[n + i] * s; o[8 * k + 2] = this.v[2 * n + i] * s; o[8 * k + 3] = this.p[i]; o[8 * k + 4] = this.T[b][i]; o[8 * k + 5] = this.S[b][i]; o[8 * k + 6] = this.v[3 * n + i]; } return o; }
    sum() { const o = new Float64Array(7), b = this.state[1]; C.totals(this.pb, this.T[b], this.S[b], this.v, this.c, o); return { heat: o[0], smoke: o[1], cells: o[2], ke: o[3], absHeat: o[4], gainHeat: o[5], gainSmoke: o[6] }; }
    async totals() { return this.sum(); }
    balance() { const t = this.sum(), lim = (v) => Math.max(-0.01, Math.min(0.01, v)); this.fix = [t.absHeat > 1e-6 ? lim(this.scEvery * t.gainHeat / t.absHeat) : 0, t.smoke > 1e-9 ? lim(this.scEvery * t.gainSmoke / t.smoke) : 0]; }
    async ventsNow() { return (this.air?.vents || []).map(v => ({ T: v.back?.T ?? this.T0, S: v.back?.S ?? 0, p: v.back?.p ?? 0, got: v.got ?? -1, help: v.help })); }
    async forces() { return Flow.prototype.forces.call(this); }
    async forcesNow() { const g = this.grid; if (!g.forceList?.length) return []; const k = AIR.rho * g.dx ** 4 / this.dt ** 2; return g.bodies.map(b => { const o = new Float64Array(3); C.force(this.pb, this.F[this.state[0]], this.c, this.mat, this.v, this.p, this.nrm, g.forceList, b.start, b.end, o); return [...o].map(v => v * k); }); }
    destroy() { for (const b of [this.gv, this.gs?.[0], this.gp, this.gc]) b?.destroy(); }
  };
}
