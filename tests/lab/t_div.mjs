import { gpu } from './gpu.mjs';
import { Flow, KIND, C, OPP, toTemp, rhoAt, CP } from '/home/claude/repo/a/airflow_lab/web/js/studio/flow.js';
import { Grid } from '/home/claude/repo/a/airflow_lab/web/js/studio/grid.js';
const G = await gpu();
const g = new Grid([4, 2.5, 3], 0.1, 20);
g.edges({});
for (let k=1;k<g.nz-1;k++) for (let j=1;j<g.ny-1;j++) for (let i=1;i<g.nx-1;i++) { const [x,y,z]=g.centre(i,j,k); if (Math.abs(x-2)<0.2 && y<0.4 && Math.abs(z-1.5)<0.2) { const c=g.idx(i,j,k); g.kind[c]=KIND.SOLID; g.owner[c]=1; } }
g.finish({ surfOf: (o) => o===1 ? { watts: 1000 } : null });
const f = new Flow(G, g, { uChar: 1.2 });
f.step(1600); await f.wait();
const n=g.n;
const rd = async (buf, bytes) => f.read('dbg'+bytes, (enc, rb) => enc.copyBufferToBuffer(buf,0,rb,0,bytes), bytes);
const F = await rd(f.f[f.cf], 19*n*4), M = await rd(f.mac, 16*n), S = await rd(f.s[f.cs], 8*n);
const w=[1/3,...Array(6).fill(1/18),...Array(12).fill(1/36)];
// post-collision moments
const J=new Float64Array(3*n), PI=new Float64Array(3*n), R=new Float64Array(n);
for (let c=0;c<n;c++) if (g.kind[c]===0) for (let q=0;q<19;q++){ const v=F[q*n+c]; R[c]+=v; for(let a=0;a<3;a++){ J[3*c+a]+=v*C[q][a]; PI[3*c+a]+=v*C[q][a]**2; } }
const st=[1,g.nx,g.nx*g.ny];
let tot={avg:0,exactish:0}, parts={nearSolidAvg:0, interiorAvg:0, nearHeaterAvg:0, nearEx:0, intEx:0}, abs={avg:0,ex:0,link:0}; let heat=0;
for (let c=0;c<n;c++) if (g.kind[c]===0) {
  let dA=0,dE=0; let near=(g.cells[2*c]&0x3ffff)!==0, nh=(g.cells[2*c+1]>>>16)!==0;
  for (let a=0;a<3;a++) for (const sg of [1,-1]) { const j=c+sg*st[a]; if (g.kind[j]===1) continue;
    const ua=0.5*(M[4*c+a]+M[4*j+a])*sg; dA+=ua;
    const ue=0.5*(J[3*c+a]+J[3*j+a])*sg + 0.5*(PI[3*c+a]-PI[3*j+a]); dE+=ue; }
  // exact link balance
  let L=0; for (let q=1;q<19;q++){ const nb=c-(C[q][0]+g.nx*(C[q][1]+g.ny*C[q][2])); const inn = g.kind[nb]===1? F[OPP[q]*n+c]:F[q*n+nb]; L+=F[q*n+c]-inn; }
  const th=S[2*c]; tot.avg+=th*dA; tot.exactish+=th*dE; abs.avg+=Math.abs(dA); abs.ex+=Math.abs(dE); abs.link+=Math.abs(L);
  if (nh) parts.nearHeaterAvg+=th*dA; else if (near) parts.nearSolidAvg+=th*dA; else parts.interiorAvg+=th*dA;
  if (near) parts.nearEx+=th*dE; else parts.intEx+=th*dE; heat+=th;
}
const per = 1000*f.dt/(rhoAt(20)*CP*g.dx**3); // excess injected per LBM step
console.log('per step heat', per.toExponential(3)); for (const [k,v] of Object.entries({...tot,...parts})) console.log(k.padEnd(16), (v/per*100).toFixed(1)+'% of the heater'); console.log(abs);
process.exit(0);
