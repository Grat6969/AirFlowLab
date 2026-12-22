// What is new, in a few plain lines: shown once after an update, and in Help > Updates.
// Newest first. Keep it to what a person notices; the full list is in CHANGELOG.md.
import { h, button, dialog } from './ui.js';

export const NEWS = [
  ['0.5.0', [
    ['Arrows, emoji, circles and name tags', 'Drag them in the picture. The yellow dot turns them or makes them bigger. They stick to the spot where you put them, also when that thing moves.'],
    ['Particles button', 'Right above the picture, on both pages: how many, how solid, how big.'],
    ['My room: drag things in the 3D picture', 'Fans, furniture, windows, yourself. The yellow dot turns, the arrow lifts.'],
    ['My room: air speed here', 'Add something > Air speed here, then click where you want to know it. It shows the speed and the warmth live, and you can drag it around while the air runs.'],
    ['Huge and tiny things', 'A ladybug, a moon rocket or a dinosaur in the yard: the place and the time now fit whatever you add. Lamps hang from the ceiling, clocks and cabinets go to the wall.'],
    ['Two more ready-made clips', 'A Christmas tree over the radiator or across the room, and a hot truck on the highway with one window down or all four.'],
  ]],
];
const list = (items) => h('ul', { class: 'news' }, items.map(([t, line]) => h('li', {}, h('b', {}, t), h('span', {}, line))));
export const newsPart = () => { const [v, items] = NEWS[0]; return [h('h3', {}, `New in ${v}`), list(items)]; };
export function showNews() { const [v, items] = NEWS[0], close = dialog(`New in version ${v}`, list(items), h('div', { class: 'btns' }, button('OK', () => close(), { look: 'go' }))); }
