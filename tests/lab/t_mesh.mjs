import { Builder, clay, fillInside, fillSheet, fillSolid, bounds } from '/home/claude/repo/a/airflow_lab/web/js/studio/mesh.js';
const g={nx:102,ny:102,nz:102,dx:0.02};
const vol=(mesh,f=fillInside,only)=>{ const s=new Set(); for(const p of mesh.parts) if(!only||p.role===only) f(mesh,p.start,p.count,g,c=>s.add(c)); return s.size*g.dx**3; };
const T=(name,mesh,want,f)=>{ const v=vol(mesh,f); console.log(name.padEnd(12),v.toFixed(4),'want',want.toFixed(4),((v/want-1)*100).toFixed(1)+'%', 'tris',mesh.idx.length/3); };
const c=[1,1,1];
T('box',new Builder().boxC(1,1,1,1,.6,.8).done(),.48); T('rbox',new Builder().rbox(1,.7,1,1,.6,.8,.1).done(),.48*0.97);
T('ball',new Builder().ball(1,1,1,.5).done(),4/3*Math.PI*.125); T('cyl',new Builder().cyl(1,.5,1,.4,1).done(),Math.PI*.16);
T('torus',new Builder().torus(1,1,1,.6,.2).done(),2*Math.PI**2*.6*.04); T('rod',new Builder().rod([.4,.4,.4],[1.6,1.5,1.4],.2).done(),Math.PI*.04*Math.hypot(1.2,1.1,1));
T('prism',new Builder().prism([[.5,.5],[1.5,.5],[1.5,1],[1,1],[1,1.5],[.5,1.5]],1,.5).done(),.75*.5);
T('mirror',new Builder().at(1,0,1,b=>b.mirrorX(q=>q.boxC(.4,1,0,.3,.5,.5))).done(),.15);
const cl=clay([{a:[1,1,1],r:.5,c:'#ffffff'}],{res:60}); T('clay ball',cl,4/3*Math.PI*.125); T('flood ball',cl,4/3*Math.PI*.125,fillSolid);
// overlap must merge, not cancel
const ov=new Builder().boxC(.9,1,1,.6,.5,.5).boxC(1.1,1,1,.6,.5,.5).done(); T('overlap',ov,.8*.25);
const sh=new Builder().as('shell',b=>b.sheet([.5,.5,.5],[1.5,.7,.5],[1.5,.7,1.5],[.5,.5,1.5])).done(); console.log('sheet cells', new Set((()=>{const a=[];fillSheet(sh,0,sh.idx.length,g,c=>a.push(c));return a;})()).size,'want about',50*50);
T('hull',new Builder().at(1,0,1,b=>b.hull([[-.5,.5],[.5,.5],[.5,1],[0,1.3],[-.5,1]],()=>.3)).done(),(.5+.15)*.6);
