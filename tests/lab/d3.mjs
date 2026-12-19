import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
const dx=0.1, uC=1.8, dt=0.08*dx/uC, Tout=+(process.argv[2]??20), W=0.9, H=2;
const g=new Grid([4,2.4,3],dx,20); const {nx,ny,nz}=g; const gl=9.81*dt*dt/dx; const b=gl*(-20)/(273.15);
const m=g.mat({0:-1,3:1,4:Tout,6:3*b,7:H/2/dx+0.5});
g.each((i,j,k,c)=>{ const [x,y,z]=g.pos(i,j,k); if(i===0&&j>0&&y<H&&Math.abs(z-1.5)<W/2) g.cells[c]=cellWord(KIND.OPEN,m); });
const fl=new Flow(gpu,g.build(),{uChar:uC}); const kz=Math.round(1.5/dx+.5);
const list=[]; for(const i of [0,1,2,10]) for(let j=1;j<=21;j+=2) list.push(i+nx*(j+ny*kz)); const probe=fl.makeProbe(new Uint32Array(list));
for(const T of [0.2,1,4]){ await run(fl,T-fl.time); const d=await probe(); console.log('t',fl.time.toFixed(1)); [0,1,2,10].forEach((i,a)=>{ console.log(' i='+i, Array.from({length:11},(_,j)=>{const e=8*(a*11+j); return d[e].toFixed(2)+'/'+d[e+4].toFixed(0)+'/'+(d[e+3]*1000).toFixed(1);}).join('  ')); }); }
process.exit(0);
