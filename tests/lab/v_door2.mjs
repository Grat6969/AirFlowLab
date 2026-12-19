import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
// Same door test, but with a strip of outdoors simulated beyond a real wall.
const dx=+(process.argv[2]||0.06), pad=+(process.argv[3]||1.2), uC=1.8, dt=0.08*dx/uC, Tout=0, W=0.9, H=2, RX=3, wall=2*dx;
const g=new Grid([pad+wall+RX,2.7,3],dx,20); const {nx,ny,nz}=g; const gl=9.81*dt*dt/dx; const b=gl*(Tout-20)/(Tout+273.15);
const O=(a,s)=>{const v={4:Tout,6:3*b,7:H/2/dx+0.5}; v[a]=s; v[3]=-s*[1,nx,nx*ny][a]; return g.mat(v);}; const ox=O(0,-1), oy=O(1,1), oz0=O(2,-1), oz1=O(2,1);
const T=new Float32Array(g.n).fill(20);
g.each((i,j,k,c)=>{ const [x,y,z]=g.pos(i,j,k); if(x<pad){ T[c]=Tout; if(j>0){ const ex=i===0, ey=j===ny-1, ez=k===0||k===nz-1; if(ex+ey+ez===1) g.cells[c]=cellWord(KIND.OPEN, ex?ox:ey?oy:k===0?oz0:oz1); } } else if(x<pad+wall){ if(!(y>0&&y<H&&Math.abs(z-1.5)<W/2&&j>0)) g.cells[c]=cellWord(KIND.SOLID,0); } else if(y>2.4) g.cells[c]=cellWord(KIND.SOLID,0); });
const gr=g.build(); gr.T=T; const fl=new Flow(gpu,gr,{uChar:uC}); const law=(0.4+0.0045*20)/3*W*Math.sqrt(9.81*20/283)*H**1.5;
// room heat only
const cells=[]; g.each((i,j,k,c)=>{ if(g.pos(i,j,k)[0]>pad+wall&&((g.cells[c]>>>18)&3)===0) cells.push(c); }); const p=fl.makeProbe(new Uint32Array(cells)); let prev=0,pt=0;
await run(fl,15,async()=>{const d=await p(); let s=0; for(let e=0;e<cells.length;e++) s+=d[8*e+4]-20; const q=-(s-prev)/(fl.time-pt)*dx**3/20; console.log(`t=${fl.time.toFixed(1)} exchange ${q.toFixed(3)} (law ${law.toFixed(3)}) room ${(20+s/cells.length).toFixed(1)} C`); prev=s; pt=fl.time;},3);
process.exit(0);
