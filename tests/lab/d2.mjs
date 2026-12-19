import { gpu, Flow, KIND, Grid, run, AIR, cellWord } from './rig.mjs';
// duct with a small pressure drop: should accelerate at dp/(rho L)
const dx=0.1,uC=1.8; const g=new Grid([3,1.5,1.5],dx,20); const {nx,ny,nz}=g;
const a=g.mat({0:-1,3:1,4:20,6:1e-9,7:-3e6}), b=g.mat({0:1,3:-1,4:20,6:1e-9,7:3e6}); // r = +3e-3 left, -3e-3 right
g.each((i,j,k,c)=>{ const e=j===0||k===0||j===ny-1||k===nz-1; if(e) return; if(i===0) g.cells[c]=cellWord(KIND.OUTLET,a); if(i===nx-1) g.cells[c]=cellWord(KIND.OUTLET,b); });
const fl=new Flow(gpu,g.build(),{uChar:uC}); const list=[]; for(let i=0;i<nx;i+=1) list.push(i+nx*(8+ny*8)); const p=fl.makeProbe(new Uint32Array(list));
for(const s of [1,2,3,5,10,20,50,100,200,400]){ while(fl.steps<s) fl.step(1); const d=await p(); const u=[...list.keys()].map(e=>d[8*e]/fl.velScale), r=[...list.keys()].map(e=>d[8*e+3]);
 console.log('step',fl.steps,'u(1e-3)',[0,1,2,3,8,16,24,29,30,31].map(i=>(u[i]*1e3).toFixed(2)).join(' '),' r(1e-3)',[0,1,2,3,8,16,24,29,30,31].map(i=>(r[i]*1e3).toFixed(2)).join(' ')); }
console.log('ideal accel per step 1e-3:', (6e-3/3/30*1e3).toFixed(4));
process.exit(0);
