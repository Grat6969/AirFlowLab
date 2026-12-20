// A 3D model from a file: shows it, asks how big it is in real life and which way is up.

import { h, fill, button, seg, slider, dialog, toast } from '../ui.js';
import { lenText } from '../units.js';
import { importModel } from './mesh.js';
import { drawMesh } from './pictures.js';

// Resolves with { name, buf, size, up, mesh }, or null when the person changed their mind. Throws when the file can't be read.
export async function modelDialog(file, { decodeImage, units, taken = [] }) {
  const buf = await file.arrayBuffer(); let name = file.name.replace(/\.[^.]+$/, '').replace(/[^\w .()-]/g, '').trim().slice(0, 36) || 'Model'; for (let n = 2, base = name; taken.includes(name); n++) name = `${base} ${n}`;
  let mesh = await importModel(file.name, buf, { decodeImage }), up = null, size = Math.max(...mesh.size); const pic = h('div', { style: 'text-align:center' }), dims = h('p', { class: 'note' }), show = () => { const c = drawMesh(mesh, 420, 260); c.style.imageRendering = 'auto'; fill(pic, c); tell(); }, tell = () => { const k = size / Math.max(...mesh.size), [w, t, d] = mesh.size.map(v => lenText(v * k, units)); dims.textContent = `That makes it ${t} tall, ${w} wide and ${d} deep.`; };
  return new Promise((done) => {
    let ok = false; const close = dialog(`Add "${name}"`, { onclose: () => { if (!ok) done(null); } }, pic, h('div', { class: 'field' }, h('label', {}, 'Is it standing the right way up?'), seg([['', 'Yes'], ['y', 'Turn it: way 1'], ['z', 'Turn it: way 2']], '', async (v) => { up = v || null; try { mesh = await importModel(file.name, buf, { decodeImage, up }); show(); } catch (e) { toast(e.message); } }, { wrap: true })), slider({ label: 'How big is it in real life? Longest side', value: size, min: 0.05, max: 30, lo: 0.005, hi: 400, kind: 'len', units, curve: 3, ends: ['a mouse', 'a truck'], set: (v) => { size = v; tell(); } }), dims, h('p', { class: 'hint' }, 'The real size matters: air moves differently around a toy truck and a real one. Small holes in scans are closed for you.'), h('div', { class: 'btns' }, button('Never mind', () => close()), button('Add it', async () => { ok = true; close(); done({ name, buf, size, up, mesh: await importModel(file.name, buf, { decodeImage, up, size }) }); }, { look: 'go', pic: 'plus' }))); show();
  });
}
