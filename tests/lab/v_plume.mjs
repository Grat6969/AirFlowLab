import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
// Heat plume from a 1 kW source in the open: measured plumes (Shabbir & George 1994; Heskestad) follow
// dT = 9.1-9.4 (T/(g cp^2 rho^2))^(1/3) Q^(2/3) z^(-5/3),  w = 3.4 (g Q/(rho cp T z))^(1/3)
const dx=+(process.argv[2]||0.05), Q=1000, S=0.3, uC=2, dt=0.08*dx/uC;
const g=new Grid([3,3.4,3],dx);
const {nx,ny,nz}=g; const out={};
const O=(a,s)=>{const v={4:20}; v[a]=s; v[3]=-s*[1,nx,nx*ny][a]; return g.mat(v);};
const m=[[O(0,-1),O(0,1)],[null,O(1,1)],[O(2,-1),O(2,1)]];
g.each((i,j,k,c)=>{ const ex=i===0?0:i===nx-1?1:-1, ey=j===ny-1?1:-1, ez=k===0?0:k===nz-1?1:-1; if(j===0) return; const n=(ex>=0)+(ey>=0)+(ez>=0); if(n!==1) return; g.cells[c]=cellWord(KIND.OPEN, ex>=0?m[0][ex]:ey>=0?m[1][1]:m[2][ez]); });
const inS=(x,y,z)=>Math.abs(x-1.5)<S/2&&y<0.1&&Math.abs(z-1.5)<S/2; let cnt=0; g.each((i,j,k)=>{ if(j>0&&inS(...g.pos(i,j,k))) cnt++; });
const q=Q/cnt*dt/(AIR.rho*AIR.cp*dx**3); const mm=g.mat({6:q}); g.fill((x,y,z)=>y>0&&inS(x,y,z),KIND.FLUID,mm);
const fl=new Flow(gpu,g.build(),{uChar:uC,cs:+(process.env.CS||0.16),stir:+(process.env.STIR??0.5)});
const hs=[1,1.5,2,2.5]; const list=[]; const R=0.6; // average field over time, then take the peak (the plume wanders)
for(const h of hs){ const j=Math.round(h/dx+.5); for(let k=1;k<nz-1;k++)for(let i=1;i<nx-1;i++){const [x,,z]=g.pos(i,j,k); if(Math.hypot(x-1.5,z-1.5)<R) list.push([i+nx*(j+ny*k),h]);} }
const probe=fl.makeProbe(new Uint32Array(list.map(l=>l[0]))); const acc=new Float64Array(list.length*2); let nAcc=0;
await run(fl,12); await run(fl,+(process.argv[3]||30),async()=>{const d=await probe(); for(let e=0;e<list.length;e++){acc[2*e]+=d[8*e+1];acc[2*e+1]+=d[8*e+4]-20;} nAcc++;},0.1);
for(const h of hs){ let W=0,T=0; list.forEach((l,e)=>{ if(l[1]===h){ W=Math.max(W,acc[2*e]/nAcc); T=Math.max(T,acc[2*e+1]/nAcc);} }); const z=h+0.26-0.05; const Tt=9.2*Math.cbrt(293/(9.81*1.006**2*1.2**2))*z**(-5/3), Wt=3.4*Math.cbrt(9.81/(1.2*1.006*293)/z);
  console.log(`z=${h} m  w ${W.toFixed(2)} (measured law ${Wt.toFixed(2)})  dT ${T.toFixed(1)} (law ${Tt.toFixed(1)})`); }
process.exit(0);
