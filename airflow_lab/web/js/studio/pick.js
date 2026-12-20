// Step 1, pick: my clips, the ready-made ideas, starting from scratch. On the right, the open
// clip explained in plain words, with the changes people make most one click away.

import { $, h, fill, button, icon, dialog, toast, copyText } from '../ui.js';
import { IDEAS, IDEA_GROUPS } from './ideas.js';
import { promptFor } from './post.js';
import { starOf, inSentence, showsText, compareText, numberText, winnerText, timeLine, paceText, placeText } from './explain.js';

const GROUPS = { 'Wrong room': 'Big things in small rooms', 'Wind tunnel': 'Into the wind', 'Real answers': 'Useful answers', 'Fire and smoke': 'Fire and smoke' };
let group = 'all', allMine = false;

// ---------- starting from scratch ----------
export const PLACES = [['room', 'Room', 'place', 'Four walls, a floor and a ceiling'], ['outdoors', 'Outside', 'air', 'Open air, with wind or without'], ['road', 'On the road', 'run', 'The road and the wind rush past, like driving'], ['tunnel', 'Wind tunnel', 'gauge', 'Only wind, no ground']];
export const blankClip = (type) => ({ title: 'My clip', place: type === 'room' ? { type, size: [5, 2.6, 4], air: 26 } : type === 'outdoors' ? { type, wind: 4.5, size: [14, 6, 10] } : { type, wind: 26.8 }, things: [], sides: [{ label: '' }], measure: { what: 'none' }, ...(type === 'outdoors' ? { show: { what: 'speed' }, time: { run: 12, clip: 12 } } : {}) });
export function startBlank(app) {
  const close = dialog('Start from scratch', { }, h('p', {}, 'Where does it happen?'), h('div', { class: 'cards', style: '--cols:2' }, PLACES.map(([v, t, pic, line]) => h('button', { type: 'button', class: 'card', onclick: async () => { close(); await app.open(app.inMyStyle(blankClip(v)), { name: 'My clip' }); app.step('change', null); } }, h('span', { class: 'card-icon' }, icon(pic, 26)), h('b', {}, t), h('small', {}, line)))));
}
// ---------- a clip written by Claude ----------
export function askClaude(app) {
  const box = h('textarea', { rows: 5, spellcheck: false, placeholder: 'Paste what Claude wrote here', 'aria-label': 'What Claude wrote' }), bad = h('p', { class: 'note warn', hidden: true });
  const use = () => { const m = /\{[\s\S]*\}/.exec(box.value); let raw = null; try { raw = JSON.parse(m ? m[0] : box.value); } catch { /* told below */ } if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { bad.hidden = false; bad.textContent = box.value.trim() ? 'This does not look like a clip. Copy the whole block that Claude wrote, from the first { to the last }.' : 'Paste the block that Claude wrote into the box first.'; return; } close(); app.open(app.inMyStyle(raw), { say: 'This is the clip Claude wrote.' }).then(() => app.step('change', null)); };
  const close = dialog('Let Claude write a clip', h('ol', { class: 'post-steps' },
    h('li', {}, h('b', {}, 'Copy the instructions'), h('p', { class: 'hint' }, 'They tell Claude everything this app can do.'), button('Copy the instructions', () => copyText(promptFor(app.S.scene), 'Copied. Now paste it into a chat with Claude.'), { look: 'go', pic: 'copy' })),
    h('li', {}, h('b', {}, 'Paste them into a chat with Claude'), h('p', { class: 'hint' }, 'Write your idea at the end, for example: a moose blocks the ceiling fan.')),
    h('li', {}, h('b', {}, 'Bring back what Claude wrote'), box, bad, h('div', { class: 'btns' }, button('Open this clip', use, { pic: 'next' })))),
  h('p', { class: 'hint' }, 'With Claude Desktop it also works without copying: Help > Let Claude do it.'));
}

const when = (t) => { const d = (Date.now() / 1000 - t) / 86400; return d < 0.02 ? 'just now' : d < 1 && new Date().getDate() === new Date(t * 1000).getDate() ? 'today' : d < 2 ? 'yesterday' : new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
async function removeClip(app, c) {
  const full = await app.api('GET', `/api/studio/clip/${c.id}`).catch(() => null); if (app.S.file.id === c.id) app.S.file = { id: null, name: app.S.file.name }; await app.api('POST', '/api/studio/clip/delete', { id: c.id }); await app.refreshClips();
  toast(`"${c.name}" deleted.`, full ? { action: ['Undo', async () => { const r = await app.api('POST', '/api/studio/clip', { id: c.id, name: full.name, scene: full.scene, ...(full.pic ? { pic: full.pic } : {}) }); if (!app.S.file.id) app.S.file.id = r.id; await app.refreshClips(); }] } : {});
}

export function renderPick(app) {
  const { S } = app, mine = allMine ? S.clips : S.clips.slice(0, 3), ideas = IDEAS.filter(i => group === 'all' || i.group === group);
  fill($('#tab-pick'),
    S.clips.length ? [h('h3', {}, 'My clips'), h('ul', { class: 'mine' }, mine.map(c => h('li', { class: c.id === S.file.id ? 'on' : '', tabIndex: 0, onclick: () => app.openClip(c.id), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) app.openClip(c.id); } }, c.pic ? h('img', { class: 'pic', src: c.pic, alt: '' }) : h('span', { class: 'pic' }, icon('film', 20)), h('span', { class: 'name' }, h('b', { title: c.name }, c.name || 'Untitled'), h('small', {}, when(c.saved))), button('', (e) => { e.stopPropagation(); removeClip(app, c); }, { pic: 'trash', title: `Delete "${c.name}"`, small: true })))), S.clips.length > 3 ? button(allMine ? 'Show fewer' : `Show all ${S.clips.length}`, () => { allMine = !allMine; renderPick(app); }, { look: 'line', small: true, wide: true }) : null] : null,
    h('h3', {}, 'Ready-made clips'), h('div', { class: 'chips' }, [['all', 'All'], ...IDEA_GROUPS.map(g => [g, GROUPS[g] || g])].map(([k, t]) => h('button', { type: 'button', class: group === k ? 'on' : '', 'aria-pressed': group === k, onclick: () => { group = k; renderPick(app); } }, t))),
    h('div', { class: 'ideas' }, ideas.map(i => h('button', { type: 'button', class: 'idea' + (S.ideaId === i.id ? ' on' : ''), onclick: () => app.pickIdea(i) }, h('img', { src: `/static/img/ideas/${i.id}.jpg`, alt: '', loading: 'lazy', onerror: (e) => { e.target.style.visibility = 'hidden'; } }), h('b', {}, i.scene.title)))),
    h('h3', {}, 'Something of your own'), h('div', { class: 'cards', style: '--cols:2' }, h('button', { type: 'button', class: 'card', id: 'btnBlank', onclick: () => startBlank(app) }, h('span', { class: 'card-icon' }, icon('plus', 24)), h('b', {}, 'Start from scratch'), h('small', {}, 'An empty room, a road, a wind tunnel')), h('button', { type: 'button', class: 'card', onclick: () => askClaude(app) }, h('span', { class: 'card-icon' }, icon('chat', 24)), h('b', {}, 'Let Claude write one'), h('small', {}, 'Describe it in your words'))));
  renderAbout(app);
}

// ---------- the open clip, explained ----------
function renderAbout(app) {
  const s = app.S.scene, star = starOf(s), fact = (pic, title, text) => h('div', {}, icon(pic, 22), h('p', { style: 'margin:0' }, h('b', {}, title), h('span', {}, text))), win = winnerText(s);
  fill($('#rtab-about'), h('div', { class: 'about' }, h('h2', {}, s.title || 'Untitled clip'), s.question ? h('p', { class: 'ask' }, s.question) : null,
    h('div', { class: 'facts' }, fact('place', 'Where it happens', placeText(s, true) + '.'), fact('air', 'What you see', showsText(s)), fact('compare', s.sides.length > 1 ? 'What it compares' : 'One picture', s.sides.length > 1 ? compareText(s) + '?' : 'Nothing is compared. You can add that.'), s.measure.what !== 'none' ? fact('gauge', 'The number on it', `${numberText(s)} ${win}`) : null, fact('clock', 'How long', `${timeLine(s)}, ${paceText(s)}.`)),
    h('h3', {}, 'Make it yours in one click'), h('div', {}, star ? button(`Swap the ${inSentence(star)}`, () => { app.step('change', null); app.selectPart(star.id); app.startSwap(star.id); }, { pic: 'swap', wide: true, look: 'start' }) : button('Add something', () => { app.step('change', null); app.S.swap = null; app.addSomething(); }, { pic: 'plus', wide: true, look: 'start' }), button('Change the words', () => app.step('change', 'words'), { pic: 'words', wide: true, look: 'start' }), button(s.place.type === 'room' ? 'Change the room' : 'Change the place and the wind', () => app.step('change', 'place'), { pic: 'place', wide: true, look: 'start' }), button('Change the colors', () => app.step('change', 'air'), { pic: 'style', wide: true, look: 'start' }))));
}
