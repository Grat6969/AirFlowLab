import { gpu, Flow, KIND, MAT, cellWord } from './gpu.mjs';
console.log(gpu.name, 'software', gpu.software, 'maxCells', gpu.maxCells);
// closed box, still air: must stay still; throughput
function box(nx,ny,nz){const c=new Uint32Array(nx*ny*nz);for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){if(i===0||j===0||k===0||i===nx-1||j===ny-1||k===nz-1)c[i+nx*(j+ny*k)]=cellWord(KIND.SOLID,0);}return c;}
{ const nx=96,ny=80,nz=96; const cells=box(nx,ny,nz); const mats=new Float32Array(MAT);
  const fl=new Flow(gpu,{nx,ny,nz,dx:0.04,cells,mats,T0:20},{uChar:1});
  fl.step(20); await fl.done(); const t0=performance.now(); fl.step(100); await fl.done(); const ms=performance.now()-t0;
  const t=await fl.totals(); console.log('still box ke',t.ke,'heat',t.heat,'MLUPS',(fl.n*100/ms/1000).toFixed(1)); fl.destroy(); }
// shear wave decay: measures viscosity. u_x = U sin(2 pi y/L) in a box with moving... use T buoyancy instead: skip walls by tall box centre
