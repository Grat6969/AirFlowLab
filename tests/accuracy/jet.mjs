import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
// Round jet into still air: measured decay U/U0 = 6.0 D/(x - x0) (Hussein, Capp & George 1994: 5.8-5.9 with x0 = 4D; older data 6.2-6.5, x0 ~ 0)
const dx=+(process.argv[2]||0.04), D=0.24, U=5, uC=U*1.15, dt=0.08*dx/uC; const L=[5,2.4,2.4]; const g=new Grid(L,dx); const {nx,ny,nz}=g;
const O=(a,s)=>{const v={4:20}; v[a]=s; v[3]=-s*[1,nx,nx*ny][a]; return g.mat(v);}; const o=[[O(0,-1),O(0,1)],[O(1,-1),O(1,1)],[O(2,-1),O(2,1)]]; const jet=g.mat({0:U*dt/dx,3:1,4:20,7:+(process.env.TI??0.05)});
g.each((i,j,k,c)=>{ const e=[[i,nx],[j,ny],[k,nz]].map(([v,n])=>v===0?0:v===n-1?1:-1); const n=e.filter(v=>v>=0).length; if(n!==1) return; const a=e.findIndex(v=>v>=0); const [,y,z]=g.pos(i,j,k);
  if(a===0&&e[0]===0){ g.cells[c]=Math.hypot(y-1.2,z-1.2)<D/2?cellWord(KIND.INLET,jet):cellWord(KIND.SOLID,0); } else g.cells[c]=cellWord(KIND.OPEN,o[a][e[a]]); });
const fl=new Flow(gpu,g.build(),{uChar:uC,cs:+(process.env.CS||0.16),stir:+(process.env.STIR??0.4)});
const xs=[8,10,12,15,18].map(m=>m*D); const list=[]; for(const x of xs){ const i=Math.round(x/dx+.5); for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++){const [,y,z]=g.pos(i,j,k); if(Math.hypot(y-1.2,z-1.2)<0.45) list.push([i+nx*(j+ny*k),x]);} }
const p=fl.makeProbe(new Uint32Array(list.map(l=>l[0]))); const acc=new Float64Array(list.length); let n=0;
await run(fl,4); await run(fl,+(process.argv[3]||6),async()=>{const d=await p(); for(let e=0;e<list.length;e++) acc[e]+=d[8*e]; n++;},0.05);
for(const x of xs){ let W=0; list.forEach((l,e)=>{ if(l[1]===x) W=Math.max(W,acc[e]/n); }); console.log(`x=${(x/D).toFixed(0)}D  U ${W.toFixed(2)} m/s  law ${(6.1*U*D/x).toFixed(2)} (x0=0) to ${(5.85*U*D/(x-4*D)).toFixed(2)} (x0=4D)`); }
process.exit(0);
