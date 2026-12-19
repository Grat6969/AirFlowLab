import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
// Warm room (20 C) with an open door to 0 C air. Measured exchange (Kiel & Wilson 1989): Q = (0.4+0.0045 dT)/3 W sqrt(g dT/T) H^1.5
const dx=+(process.argv[2]||0.05), uC=1.8, dt=0.08*dx/uC, Tout=0, W=0.9, H=2;
const g=new Grid([4,2.4,3],dx,20); const {nx,ny,nz}=g; const gl=9.81*dt*dt/dx; const b=gl*(Tout-20)/(Tout+273.15);
const m=g.mat({0:-1,3:1,4:Tout,6:3*b,7:H/2/dx+0.5});
g.each((i,j,k,c)=>{ const [x,y,z]=g.pos(i,j,k); if(i===0&&j>0&&y<H&&Math.abs(z-1.5)<W/2) g.cells[c]=cellWord(KIND.OPEN,m); });
const fl=new Flow(gpu,g.build(),{uChar:uC}); const c=AIR.rho*AIR.cp*dx**3; let prev=0,pt=0; const law=(0.4+0.0045*20)/3*W*Math.sqrt(9.81*20/283)*H**1.5;
await run(fl,24,async()=>{const t=await fl.totals(); const q=-(t.heat-prev)/(fl.time-pt)*dx**3/20; console.log(`t=${fl.time.toFixed(1)} exchange ${q.toFixed(3)} m3/s (measured law ${law.toFixed(3)}) room ${(20+t.heat/t.cells).toFixed(1)} C`); prev=t.heat; pt=fl.time;},3);
process.exit(0);
