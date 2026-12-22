// My room's welcome, tour and answers.

import { h, button, icon, dialog, copyText, toast } from '../ui.js';
import { tour } from '../tour.js';
import { helpWindow } from '../help.js';
import { setupBedroom } from './setup.js';

// ---------- the first time ----------
export function welcome(app) {
  const step = (n, pic, t, line) => h('div', { class: 'welcome-step' }, h('span', { class: 'card-icon' }, icon(pic, 26)), h('b', {}, `${n}. ${t}`), h('small', {}, line));
  const close = dialog('See how the air in your room feels', { wide: true, onclose: () => app.saw('welcome') },
    h('p', { style: 'font-size:15px' }, 'Build your bedroom, add your fan or AC, and see how the air moves and how it feels on your skin. The air is really worked out by your graphics card.'),
    h('div', { class: 'welcome-steps' }, step(1, 'place', 'Your room', 'Size, bed, fans, windows. Drag things where they go.'), step(2, 'person', 'How it feels', 'Dry or sweaty, and whether you feel the fan.'), step(3, 'target', 'Best spot for a fan', 'The app tries spots around you and tells you the best one.')),
    h('div', { class: 'note' }, 'Not sure what to do? Press the yellow button. Yellow is always the next step.'),
    h('div', { class: 'btns' }, h('a', { href: '/studio', class: 'link', style: 'margin-right:auto' }, 'I came to make videos: Clip Studio'), button('I will look around myself', () => close(), { look: 'line' }), button('Set up my bedroom', () => { close(); setupBedroom(app); }, { look: 'go' })));
}
export function tourRoom(app) {
  app.step('room'); return tour([
    { el: '#steps', title: 'Three steps', text: 'Your room, how it feels, the best spot for a fan. Jump back and forth whenever you like.' },
    { el: '#left', title: 'Your room', text: 'The size of the room, you, and ready-made rooms. Set up my bedroom builds it from a few questions.' },
    { el: '#plan', title: 'The plan', text: 'Your room from above, back wall at the top. Drag things to move them, drag the white dot to turn them.' },
    { el: '#things', title: 'What is in the room', text: 'Add something, or click a thing to change it: how strong, where it points, how big.' },
    { el: '#view', title: 'The air', text: 'The colors show how fast the air moves (or how warm it is). Drag a thing to move it, drag the background to look from another side.' },
    { el: '#btnDots', title: 'Particles', text: 'How many there are, and how solid they look.' },
    { el: '#runLine', title: 'The yellow button', text: 'Yellow is always the next step. Pause and Start over are next to it.' },
    { el: '.tools', title: 'Made a mistake?', text: 'Undo takes back one change after the other. Switch between °F and °C here. Help can show you around again.' },
  ], { last: 'Start' });
}

// ---------- questions ----------
export function openHelp(app, tab = '') {
  const S = app.S, point = (stops) => () => tour(stops);
  const room = () => {
    const box = h('textarea', { class: 'json-box', rows: 6, spellcheck: false, placeholder: 'Paste a room here, then press Use this room' });
    return [h('p', { class: 'hint' }, 'Copy the room as text to paste into any chat, or paste back a room Claude changed.'), h('div', { class: 'btns' },
      button('Copy the room', () => { const t = JSON.stringify(S.scen, null, 1); box.value = t; copyText(t, 'Copied the room'); }, { pic: 'copy' }),
      button('Use this room', () => { const t = box.value.trim().replace(/^```(json)?|```$/g, ''); if (!t) { toast('Paste a room into the box first.'); return; } try { app.setRoom(JSON.parse(t), 'Opened the pasted room.'); } catch (e) { toast(`That is not a room the app can read: ${e.message}`); } }, { pic: 'upload' })), box];
  };
  const w = helpWindow(app.api2, { gpu: S.gpu?.name || '', tour: () => tourRoom(app), claude: { exportable: true, room },
    asks: [
      ['Set up my own bedroom?', 'Your room > Set up my bedroom. Five questions, then drag things where they really are.', () => { w.close(); setupBedroom(app); }],
      ['Find out where to put the fan?', 'Step 3, Best spot for a fan. It tries spots around you and tells you which keeps you driest.', () => { w.close(); app.step('spot'); }],
      ['Move something?', 'Drag it, in the picture or on the plan. In the picture the yellow dot turns it and the arrow lifts it; windows slide along the walls. Hold Alt to place it exactly.', null],
      ['Know how fast the air is at one spot?', 'Add something > Air speed here. It hangs on the mouse: click where you want to know it. Drag it later as you like, the air goes on.', () => { w.close(); app.add('spot'); }],
      ['Show more or fewer particles?', 'Press Particles above the picture: how many, and how solid.', point([{ el: '#btnDots', title: 'Particles', text: 'How many there are, and how solid they look.' }])],
      ['Will I feel the fan?', 'Step 2, How it feels. After about 15 seconds of air it says, for your head, body, arms and legs.', () => { w.close(); app.step('feel'); }],
      ['Add a fan and point it at me?', 'Press Add something on the right and pick a fan. It already blows at you. Click it to change how strong it is, or press Aim at me after moving it.', () => { w.close(); app.select(null); setTimeout(point([{ el: '#btnAddRoomThing', title: 'Add something', text: 'Pick a fan here.' }]), 60); }],
      ['Put a window in?', 'Add something > Open window. Click it to choose the wall, how far it is open and how warm it is outside.', null],
      ['Compare two setups?', 'Step 2: save a test, change something, save another test. Tick both under Saved tests and press Compare.', () => { w.close(); app.step('feel'); }],
      ['Undo a mistake?', 'Undo at the top right takes back one change after the other, Redo does it again. Opening a ready-made room can be undone too.', null],
      ['Use feet or meters?', 'The °F and °C switch at the top right: °F uses feet, inches and mph, °C uses meters and km/h.', point([{ el: '#unitsBox', title: 'Units', text: '°F: feet and mph. °C: meters and km/h.' }])],
      ['Use the keyboard?', 'Arrow keys move the selected thing, Shift makes bigger steps, Delete takes it out, Esc lets go of it. Space pauses the air. Ctrl+Z undo, Ctrl+Y redo.', null]],
    words: [['Sweat level', 'How much of your skin has to stay wet to get rid of your body heat (skin wettedness). Below 0.2 feels dry, above 0.5 you are soaked, 1 means the room cannot take your heat away.'],
      ['Breeze', 'How fast the air moves at your skin. Still air: under 0.2 mph. Light breeze: about 0.6 to 1.3 mph. Strong: over 2.7 mph.'],
      ['Fair test', 'The air starts from still and runs the same time for each setup, then the last part is averaged. Only then two setups can be compared.'],
      ['Colored layer', 'A flat slice through the air, colored by how fast (or how warm) the air is there. Move it up and down with its slider.'],
      ['Particles', 'Little bits that drift with the air, so you can see where it goes.'],
      ['Detail', 'How small the blocks are that the air is worked out in. Finer is more exact and slower.']] });
  if (tab) w.find(tab);
  return w;
}

