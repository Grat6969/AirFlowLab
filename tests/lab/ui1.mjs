
export default async({p,base,shot})=>{ await p.goto(base+'studio'); await p.waitForFunction(()=>window.studio?.E?.sides,{timeout:60000}); await p.waitForTimeout(800); await shot('studio'); console.log(await p.evaluate(()=>({status:document.querySelector('#status').textContent,gpu:document.querySelector('#gpuInfo').textContent,w:document.querySelector('#view').width,h:document.querySelector('#view').height})));
 await p.click('[data-tab=build]'); await p.waitForTimeout(200); await shot('build'); };
