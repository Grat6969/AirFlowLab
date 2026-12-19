// The voxel grid the solver runs on. Cells 0 and n-1 on each axis are the edges
// of the simulated box; cell (i,j,k) covers [(i-1)dx, i dx] and so on.
import { C, KIND } from './flow.js';

export class Grid {
  constructor(size, dx, t0 = 20) {
    this.dx = dx; this.t0 = t0;
    const c = size.map(v => Math.max(4, Math.round(v / dx)));
    [this.nx, this.ny, this.nz] = c.map(v => v + 2);
    this.n = this.nx * this.ny * this.nz;
    this.size = c.map(v => v * dx);
    this.kind = new Uint8Array(this.n);
    this.mat = new Uint16Array(this.n);
    this.owner = new Int16Array(this.n).fill(-1); // which object a solid cell belongs to
    this.matList = [null]; this.surfList = [null];
    this.matFns = []; this.dynamic = false;
  }
  idx(i, j, k) { return i + this.nx * (j + this.ny * k); }
  cellOf(x, y, z) { const d = this.dx; return [Math.floor(x / d) + 1, Math.floor(y / d) + 1, Math.floor(z / d) + 1]; }
  centre(i, j, k) { const d = this.dx; return [(i - 0.5) * d, (j - 0.5) * d, (k - 0.5) * d]; }
  inside(i, j, k) { return i >= 1 && j >= 1 && k >= 1 && i <= this.nx - 2 && j <= this.ny - 2 && k <= this.nz - 2; }

  // a material is a fixed record or a function of time returning one
  addMat(m) { this.matList.push(m); if (typeof m === 'function') this.dynamic = true; return this.matList.length - 1; }

  // what each face of the box is: 'wall' | 'open' | {vel:[..], temp} | 'slip'
  edges(spec) {
    const { nx, ny, nz } = this;
    const faces = [['x0', 0, 0, [-1, 0, 0]], ['x1', 0, nx - 1, [1, 0, 0]], ['y0', 1, 0, [0, -1, 0]], ['y1', 1, ny - 1, [0, 1, 0]], ['z0', 2, 0, [0, 0, -1]], ['z1', 2, nz - 1, [0, 0, 1]]];
    this.kind.forEach((_, i, a) => { void i; void a; });
    const ring = (axis, at, fn) => {
      const r = [[0, nx - 1], [0, ny - 1], [0, nz - 1]]; r[axis] = [at, at];
      for (let k = r[2][0]; k <= r[2][1]; k++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let i = r[0][0]; i <= r[0][1]; i++) fn(this.idx(i, j, k));
    };
    // corners and shared rims default to solid, then each non-wall face claims its own cells
    for (const [, axis, at] of faces) ring(axis, at, (c) => { this.kind[c] = KIND.SOLID; this.mat[c] = 0; this.owner[c] = -2; });
    for (const [name, axis, at, out] of faces) {
      const s = spec[name];
      if (!s || s === 'wall') continue;
      const m = s === 'open' ? this.addMat({ vel: out, normal: true, temp: spec.temp ?? this.t0 }) : this.addMat(s.vel ? s : { vel: out, normal: true, ...s });
      const kind = s !== 'open' && s.vel ? KIND.INLET : KIND.OUTLET;
      ring(axis, at, (c) => {
        // keep rims that belong to a wall solid, so a floor stays a floor right up to the edge
        const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
        const onWall = (ax, v, lo, hi) => ax !== axis && ((v === 0 && (!spec[lo] || spec[lo] === 'wall')) || (v === [nx, ny, nz][ax] - 1 && (!spec[hi] || spec[hi] === 'wall')));
        if (onWall(0, i, 'x0', 'x1') || onWall(1, j, 'y0', 'y1') || onWall(2, k, 'z0', 'z1')) return;
        this.kind[c] = kind; this.mat[c] = m; this.owner[c] = -3;
      });
    }
  }

  // Finish: neighbour masks, warm/cold surfaces, force list.
  // surfOf(owner) -> { temp, h } | { watts } | null ; measure: set of owners to weigh the air's push on
  finish({ surfOf = () => null, measure = new Set() } = {}) {
    const { nx, ny, nz, n, dx } = this;
    const cells = new Uint32Array(2 * n);
    const off = C.map(c => c[0] + nx * (c[1] + ny * c[2]));
    const bitPos = { 1: 1, 2: 0, 3: 3, 4: 2, 5: 5, 6: 4 };
    void bitPos;
    const combos = new Map(), surfs = [null];
    const faceCount = new Map();
    const surfCache = new Map();
    const getSurf = (o) => { if (!surfCache.has(o)) surfCache.set(o, surfOf(o)); return surfCache.get(o); };
    const pending = [];
    const force = [];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = i + nx * (j + ny * k), kd = this.kind[c];
      if (kd === KIND.SOLID) { cells[2 * c] = KIND.SOLID << 18; continue; }
      let mask = 0, touching = null;
      for (let q = 1; q < 19; q++) {
        const x = i - C[q][0], y = j - C[q][1], z = k - C[q][2];
        if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) { mask |= 1 << (q - 1); continue; }
        const nb = c - off[q];
        if (this.kind[nb] !== KIND.SOLID) continue;
        mask |= 1 << (q - 1);
        const o = this.owner[nb];
        if (kd === KIND.FLUID) {
          if (q < 7) { const s = getSurf(o); if (s) { (touching ||= []).push(o); faceCount.set(o, (faceCount.get(o) || 0) + 1); } }
          if (measure.has(o)) {
            const last = force.length && force[force.length - 1].cell === c ? force.filter(e => e.cell === c) : [];
            let e = null; for (let m = force.length - 1; m >= 0 && force[m].cell === c; m--) if (force[m].id === o) { e = force[m]; break; }
            void last;
            if (!e) force.push(e = { cell: c, links: 0, id: o });
            e.links |= 1 << (q - 1);
          }
        }
      }
      cells[2 * c] = mask | (kd << 18);
      cells[2 * c + 1] = this.mat[c];
      if (touching) pending.push([c, touching]);
    }
    // each air cell next to warm or cold things gets one combined record
    for (const [c, os] of pending) {
      const key = os.slice().sort((a, b) => a - b).join(',');
      let id = combos.get(key);
      if (id == null) {
        let faces = 0, hSum = 0, tSum = 0; const flux = [];
        for (const o of os) {
          const s = getSurf(o);
          if (s.temp != null) { const h = s.h ?? 1; faces++; hSum += h; tSum += h * s.temp; }
          if (s.watts != null || s.smoke != null) flux.push(o);
        }
        id = surfs.length;
        surfs.push({ faces: faces ? 1 : 0, h: hSum, temp: faces ? tSum / hSum : null, flux });
        combos.set(key, id);
      }
      cells[2 * c + 1] |= id << 16;
    }
    this.faceCount = faceCount;
    this.cells = cells; this.force = force;
    const dyn = [...surfCache.values()].some(s => s && typeof s.on === 'function');
    if (dyn) this.dynamic = true;
    this.surfs = (t) => surfs.map(s => {
      if (!s) return null;
      let watts = 0, smoke = 0;
      for (const o of s.flux) {
        const r = getSurf(o), on = r.on ? r.on(t) : 1;
        if (r.watts != null) watts += on * r.watts / faceCount.get(o);
        if (r.smoke != null) smoke += on * r.smoke / faceCount.get(o) / (dx * dx * dx);
      }
      return { faces: s.faces, h: s.h, temp: s.temp, watts, smoke };
    });
    this.mats = (t) => this.matList.map(m => (typeof m === 'function' ? m(t) : m));
    return this;
  }
}
