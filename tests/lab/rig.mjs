// Small helpers to build test domains by hand.
import { gpu, Flow as GpuFlow, KIND, MAT, cellWord, buildForceList, AIR } from './gpu.mjs'; import { CpuFlow } from './cpuflow.mjs'; import { markSmooth } from '/home/claude/repo/a/airflow_lab/web/js/studio/flow.js';
export const Flow = process.env.GPU ? GpuFlow : CpuFlow;
export { gpu, KIND, MAT, cellWord, AIR };
export class Grid {
  constructor(L, dx, T0=20){ this.dx=dx; this.nx=Math.round(L[0]/dx)+2; this.ny=Math.round(L[1]/dx)+2; this.nz=Math.round(L[2]/dx)+2; this.T0=T0; this.n=this.nx*this.ny*this.nz;
    this.cells=new Uint32Array(this.n); this.solidOf=new Uint16Array(this.n); this.m=[new Float32Array(MAT)]; this.nBodies=0;
    this.each((i,j,k,c)=>{ if(i===0||j===0||k===0||i===this.nx-1||j===this.ny-1||k===this.nz-1) this.cells[c]=cellWord(KIND.SOLID,0); }); }
  each(f){ const {nx,ny,nz}=this; for(let k=0,c=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++,c++) f(i,j,k,c); }
  pos(i,j,k){ const d=this.dx; return [(i-.5)*d,(j-.5)*d,(k-.5)*d]; }
  mat(v){ const a=new Float32Array(MAT); for(const [k,x] of Object.entries(v)) a[k]=x; this.m.push(a); return this.m.length-1; }
  fill(test, kind, mat=0, body=0){ let cnt=0; this.each((i,j,k,c)=>{ if(test(...this.pos(i,j,k),i,j,k)){ this.cells[c]=cellWord(kind,mat); this.solidOf[c]=kind===KIND.SOLID?body:0; cnt++; } }); if(body>this.nBodies) this.nBodies=body; return cnt; }
  build(){ let nrm=null; if(!process.env.ROUGH) nrm=markSmooth(this.nx,this.ny,this.nz,this.cells,{limit:+(process.env.LIMIT||0.72),body:process.env.CURVED&&this.nBodies?(c)=>this.solidOf[c]>0:null}).nrm; const mats=new Float32Array(MAT*this.m.length); this.m.forEach((a,k)=>mats.set(a,k*MAT)); const g={nx:this.nx,ny:this.ny,nz:this.nz,dx:this.dx,cells:this.cells,mats,T0:this.T0,u0:this.u0,nrm};
    if(this.nBodies){ const r=buildForceList(this.nx,this.ny,this.nz,this.cells,this.solidOf,this.nBodies); g.forceList=r.list; g.bodies=r.bodies; } return g; }
}
export async function run(fl, seconds, each, every=0.5){ // steps in gentle batches
  const t1=fl.time+seconds; let next=fl.time+every; const batch=Math.max(1,Math.round(1.5e7/fl.n));
  while(fl.time<t1-1e-9){ const left=Math.ceil((Math.min(t1,next)-fl.time)/fl.dt-1e-6); fl.step(Math.min(batch,Math.max(left,1))); await fl.done(); if(!process.env.NOFIX && (fl.lastBal=(fl.lastBal||0)+1)%Math.max(1,Math.round(60/batch))===0) await fl.balance(); if(fl.time>=next-fl.dt*0.5){ next+=every; if(each) await each(fl); } }
}
// wind tunnel along +x: inlet, outlet with sponge, slip side walls (they move with the wind)
export function tunnel(L, dx, U, dt){ const g=new Grid(L,dx); g.u0=[U,0,0]; const u=U*dt/dx; const {nx,ny,nz}=g;
  const inl=g.mat({0:u,3:1}), side=g.mat({12:u}), outm=g.mat({0:1,3:-1,4:20}), spg=g.mat({15:0.02}), spgs=g.mat({12:u,15:0.02});
  g.each((i,j,k,c)=>{ const edge=j===0||k===0||j===ny-1||k===nz-1; if(i===0&&!edge) g.cells[c]=cellWord(KIND.INLET,inl); else if(i===nx-1&&!edge) g.cells[c]=cellWord(KIND.OUTLET,outm);
    else if(!edge&&i>0&&i<nx-1){ const nearSide=j===1||k===1||j===ny-2||k===nz-2; const sp=i>nx-2-Math.round(nx*0.08); if(nearSide) g.cells[c]=cellWord(KIND.FLUID,sp?spgs:side); else if(sp) g.cells[c]=cellWord(KIND.FLUID,spg); } });
  return g; }
