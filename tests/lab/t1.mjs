import { gpu, Flow, KIND, Grid, run, AIR } from './rig.mjs';
// 1) viscosity: shear wave decay, resolved (no eddy viscosity)
{ const dx=0.01,N=48; const g=new Grid([0.08,N*dx,0.08],dx); const nu=1e-3; const L=N*dx; const U=0.5;
  // moving side walls would be needed for x,z; use a long thin column with slip: emulate by reading centre early
  const k=Math.PI/L; g.u0=(i,j,l)=>[0,0,0]; 
}
// 2) energy: insulated room with a 1000 W heater block region
{ const dx=0.05; const g=new Grid([3,2.4,2.4],dx); const vol=0.3*0.3*0.3; const fl0={}; const uC=1.5; const dt=0.08*dx/uC; const Q=1000;
  let cnt=0; g.each((i,j,k)=>{const [x,y,z]=g.pos(i,j,k); if(Math.abs(x-1.5)<.15&&y>0.1&&y<0.4&&Math.abs(z-1.2)<.15) cnt++;});
  const q=Q/cnt*dt/(AIR.rho*AIR.cp*dx**3); const m=g.mat({6:q}); g.fill((x,y,z)=>Math.abs(x-1.5)<.15&&y>0.1&&y<0.4&&Math.abs(z-1.2)<.15,KIND.FLUID,m);
  const fl=new Flow(gpu,g.build(),{uChar:uC}); const t0=performance.now(); await run(fl,20); const t=await fl.totals();
  const J=t.heat*AIR.rho*AIR.cp*dx**3; console.log('energy in air',J.toFixed(0),'J; expected',(Q*fl.time).toFixed(0),'err %',((J/(Q*fl.time)-1)*100).toFixed(2),'ke',t.ke.toExponential(2),'MLUPS',(fl.n*fl.steps/(performance.now()-t0)/1000).toFixed(1)); fl.destroy(); }
