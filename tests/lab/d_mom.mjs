import { gpu, Flow, KIND, Grid, run, AIR, tunnel } from './rig.mjs';
// momentum budget: force by link exchange against the flux through planes up- and downstream
const D=1,N=10,dx=D/N,U=10,uC=16,dt=0.08*dx/uC,L=[7,4,4]; const g=tunnel(L,dx,U,dt); const cx=2.5,cy=2,cz=2; g.fill((x,y,z)=>Math.max(Math.abs(x-cx),Math.abs(y-cy),Math.abs(z-cz))<D/2,KIND.SOLID,0,1);
const b=g.build(); const fl=new Flow(gpu,b,{uChar:uC,slip:+(process.env.SLIP??1)});
const C=[[0,0,0],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,1,0],[-1,-1,0],[1,-1,0],[-1,1,0],[1,0,1],[-1,0,-1],[1,0,-1],[-1,0,1],[0,1,1],[0,-1,-1],[0,1,-1],[0,-1,1]];
const n=fl.n,nx=b.nx,ny=b.ny,nz=b.nz; const P1=8,P2=nx-12;
const flux=(p)=>{ const f=fl.F[fl.state[0]]; let s=0; for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++){ const c=p+nx*(j+ny*k); for(let q=1;q<19;q++){ if(C[q][0]===1) s+=f[q*n+c]; if(C[q][0]===-1) s+=f[q*n+c+1]; } } return s; };
const inside=()=>{ let s=0; for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=P1+1;i<=P2;i++){ const c=i+nx*(j+ny*k); if(((fl.c[c]>>>18)&3)===1) continue; s+=fl.v[c]*(1+fl.p[c]); } return s; };
await run(fl,8*D/U); let sF=0,m=0,sA=0,sB=0; const u2=(U*dt/dx)**2, q=0.5*u2*N*N; const i0=inside(), t0=fl.steps;
for(let k=0;k<400;k++){ fl.step(5); const [F]=await fl.forces(); sF+=F[0]/(0.5*1.2*U*U); sA+=flux(P1)/q; sB+=flux(P2)/q; m++; }
const i1=inside(); console.log('slip',process.env.SLIP??1,'Cd links',(sF/m).toFixed(3),' flux in-out',((sA-sB)/m).toFixed(3),' storage',((i1-i0)/(fl.steps-t0)/q).toFixed(3),' balance',((sA-sB)/m-(i1-i0)/(fl.steps-t0)/q).toFixed(3));
process.exit(0);
