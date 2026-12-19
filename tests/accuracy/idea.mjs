// node idea.mjs id out frames cells [format] [scale] : render frames of a library clip
import { render, CpuFlow, Flow } from './clip.mjs'; import { IDEAS } from '../../airflow_lab/web/js/studio/ideas.js';
const [,,id,out,fr,ce,fo,sc]=process.argv; const I=IDEAS.find(i=>i.id===id); const s=JSON.parse(JSON.stringify(I.scene)); if(process.env.RUN) s.time.run=+process.env.RUN; if(process.env.SHOW) Object.assign(s.show||={},JSON.parse(process.env.SHOW)); if(process.env.PATCH) { const p=JSON.parse(process.env.PATCH); for(const k in p) s[k]=typeof p[k]==='object'&&!Array.isArray(p[k])?{...s[k],...p[k]}:p[k]; }
await render(s,out,{frames:fr||'all',cells:ce?+ce:null,format:fo||'vertical',scale:sc?+sc:0.6,handle:process.env.HANDLE||'',flow:process.env.GPU?Flow:CpuFlow}); process.exit(0);
