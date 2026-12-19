import { gpu, Flow, KIND, Grid, run, AIR, tunnel } from './rig.mjs';
// Drag coefficients in a wind tunnel: node drag.mjs cube|sphere|plate cellsAcross
const what=process.argv[2]||'cube', N=+(process.argv[3]||16), D=1, dx=D/N, U=+(process.env.U||(what==='sphere'?1.5:10)), uC=U*1.6, dt=0.08*dx/uC; const L=[+(process.env.LX||9),+(process.env.LY||6),+(process.env.LY||6)];
const g=tunnel(L,dx,U,dt); const cx=3, cy=L[1]/2, cz=L[2]/2; const T={cube:(x,y,z)=>Math.max(Math.abs(x-cx),Math.abs(y-cy),Math.abs(z-cz))<D/2, sphere:(x,y,z)=>Math.hypot(x-cx,y-cy,z-cz)<D/2, plate:(x,y,z)=>Math.abs(x-cx)<dx*0.99&&Math.max(Math.abs(y-cy),Math.abs(z-cz))<D/2}[what];
const cnt=g.fill(T,KIND.SOLID,0,1); const fl=new Flow(gpu,g.build(),{uChar:uC,cs:+(process.env.CS||0.16),slip:+(process.env.SLIP??1)});
let front=0; { const seen=new Set(); g.each((i,j,k,c)=>{ if(g.solidOf[c]) seen.add(j*10000+k); }); front=seen.size*dx*dx; }
const q=0.5*AIR.rho*U*U*front; let s=0,n=0,sy=0; const tc=D/U; const t0=performance.now();
await run(fl,tc*8); await run(fl,tc*(+process.env.TC||16),async()=>{const [F]=await fl.forces(); s+=F[0]; sy+=Math.hypot(F[1],F[2]); n++;},tc*0.1);
const block=front/(L[1]*L[2]); const cd=s/n/q; console.log(`${what} N=${N} CS=${process.env.CS||0.16} cells ${(fl.n/1e6).toFixed(2)}M Cd=${cd.toFixed(3)} blockage ${(block*100).toFixed(1)}% corrected ${(cd/(1+2.0*block)).toFixed(3)}  (measured: cube 1.05, sphere 0.47, plate 1.17)  side ${(sy/n/q).toFixed(3)} ${(performance.now()-t0)/1000|0}s`);
process.exit(0);
