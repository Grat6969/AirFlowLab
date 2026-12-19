// Work out the D3Q19 third-order Hermite terms numerically rather than trusting memory:
// find functions of c so that adding w*phi_k*a_k sets third moment k to a_k and leaves lower moments alone.
const C=[[0,0,0],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,1,0],[-1,-1,0],[1,-1,0],[-1,1,0],[1,0,1],[-1,0,-1],[1,0,-1],[-1,0,1],[0,1,1],[0,-1,-1],[0,1,-1],[0,-1,1]];
const W=C.map(c=>{const s=c.reduce((a,b)=>a+Math.abs(b),0);return [1/3,1/18,1/36][s]});
const cs=1/3;
const H={xxy:c=>c[0]*c[0]*c[1]-cs*c[1],xyy:c=>c[0]*c[1]*c[1]-cs*c[0],xxz:c=>c[0]*c[0]*c[2]-cs*c[2],xzz:c=>c[0]*c[2]*c[2]-cs*c[0],yyz:c=>c[1]*c[1]*c[2]-cs*c[2],yzz:c=>c[1]*c[2]*c[2]-cs*c[1]};
const K=Object.keys(H);
const G=K.map(a=>K.map(b=>C.reduce((s,c,q)=>s+W[q]*H[a](c)*H[b](c),0)));
console.log('gram'); console.table(G.map(r=>r.map(v=>+v.toFixed(5))));
// orthogonality to lower orders
const low={one:c=>1,x:c=>c[0],y:c=>c[1],z:c=>c[2],xx:c=>c[0]*c[0]-cs,xy:c=>c[0]*c[1]};
for(const a of K) console.log(a,Object.entries(low).map(([k,f])=>k+':'+C.reduce((s,c,q)=>s+W[q]*H[a](c)*f(c),0).toFixed(6)).join(' '));
// inverse of gram gives coefficient functions
function inv(M){const n=M.length;const A=M.map((r,i)=>[...r,...r.map((_,j)=>i===j?1:0)]);for(let i=0;i<n;i++){let p=i;for(let r=i;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;[A[i],A[p]]=[A[p],A[i]];const d=A[i][i];for(let j=0;j<2*n;j++)A[i][j]/=d;for(let r=0;r<n;r++)if(r!==i){const f=A[r][i];for(let j=0;j<2*n;j++)A[r][j]-=f*A[i][j];}}return A.map(r=>r.slice(n));}
const I=inv(G); console.log('inverse'); console.table(I.map(r=>r.map(v=>+v.toFixed(4))));
