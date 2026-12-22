// Ready-made clips. Every one is a plain scene (see scene.js) that can be rendered
// as it is or opened and changed. Real sizes, real temperatures, straight face.

const you = (at, extra = {}) => ({ id: 'you', what: 'person', at, ...extra });
const seated = (on, at, turn, extra = {}) => you(at, { on, turn, opts: { pose: 'sit' }, ...extra });

export const IDEAS = [
  // ---------------------------------------------------------------- too big for the room
  { id: 'cow-ac', group: 'Wrong room', scene: {
    title: "There's a cow in the living room", question: 'Can the AC still reach the couch?',
    place: { type: 'room', size: [6, 2.7, 4.5], air: 32, floor: 'wood' },
    things: [{ id: 'ac', what: 'windowac', at: [5.7, 2.2], y: 1.5, turn: 270, opts: { btu: 12000 } }, { id: 'couch', what: 'couch', at: [0.75, 2.2], turn: 90 }, seated('couch', [0.8, 2.2], 90), { id: 'cow', what: 'cow', at: [3.2, 2.2], turn: 0 }, { id: 'tv', what: 'tv', at: [3.1, 0.35] }, { id: 'shelf', what: 'bookshelf', at: [5.1, 0.2] }],
    sides: [{ label: 'No cow', change: { cow: { hide: true } } }, { label: 'One cow' }],
    show: { what: 'heat' }, measure: { what: 'temp', at: 'you', say: 'air at your face', best: 'low' }, time: { run: 60, clip: 12 } } },
  { id: 'semi-couch', group: 'Wrong room', scene: {
    title: 'I parked a semi in the living room', question: 'Does the AC still reach me?',
    place: { type: 'room', size: [11, 5, 9.4], air: 32, floor: 'wood' },
    things: [{ id: 'ac', what: 'minisplit', at: [10.85, 4.9], y: 3.6, turn: 270, opts: { btu: 36000 } }, { id: 'truck', what: 'semi', at: [6, 4.6], turn: 0, opts: { trailer: false } }, { id: 'couch', what: 'couch', at: [1, 4.9], turn: 90 }, seated('couch', [1.05, 4.9], 90), { id: 'tv', what: 'tv', at: [2.4, 0.35] }, { id: 'shelf', what: 'bookshelf', at: [0.8, 0.2] }],
    sides: [{ label: 'No truck', change: { truck: { hide: true } } }, { label: 'Truck' }],
    show: { what: 'heat' }, measure: { what: 'temp', at: 'you', say: 'air at your face', best: 'low' }, time: { run: 90, clip: 12 } } },
  { id: 'balloon-room', group: 'Wrong room', scene: {
    title: 'Hot air balloon in the living room', question: 'How warm is the couch after 15 minutes?',
    place: { type: 'room', size: [20, 22.5, 18], air: 18, floor: 'wood' },
    things: [{ id: 'balloon', what: 'balloon', at: [10, 8.5] }, { id: 'couch', what: 'couch', at: [3, 13.5], turn: 60 }, seated('couch', [3.05, 13.5], 60), { id: 'tv', what: 'tv', at: [6.5, 0.4] }, { id: 'shelf', what: 'bookshelf', at: [2.5, 0.2] }],
    show: { what: 'heat', range: [17, 45], cut: true, camera: { orbit: 24 } }, measure: { what: 'temp', at: 'you', say: 'air at your face' }, result: 'Heat goes up. Your couch: {A}', time: { run: 900, clip: 14 }, note: 'Balloon air 212°F, fabric 140°F, walls insulated' } },
  { id: 'cows-heater', group: 'Wrong room', scene: {
    title: 'How many cows make one space heater?', question: 'Same cold garage, 3 minutes',
    place: { type: 'room', size: [6, 3, 5], air: 5, floor: 'concrete' },
    things: [{ id: 'a', what: 'cow', at: [3, 2.5], turn: 70 }, { id: 'b', what: 'cow', at: [1.5, 1.4], turn: 110, hide: true }, { id: 'c', what: 'cow', at: [4.4, 3.8], turn: 250, hide: true }, { id: 'heater', what: 'heater', at: [1, 2.5], turn: 90, hide: true }],
    sides: [{ label: '1 cow' }, { label: '2 cows', change: { b: { hide: false } } }, { label: '3 cows', change: { b: { hide: false }, c: { hide: false } } }, { label: 'Space heater', change: { a: { hide: true }, heater: { hide: false } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'garage average', best: 'high' }, time: { run: 180, clip: 13 }, note: 'Heat into the air only: about 500 W per cow, 1,500 W for the heater' } },
  { id: 'snowmen-ac', group: 'Wrong room', scene: {
    title: 'How many snowmen make one AC?', question: 'It is 90°F in here',
    place: { type: 'room', size: [5.6, 2.7, 4.4], air: 32.2, floor: 'wood' },
    things: [{ id: 'a', what: 'snowman', at: [2.8, 1.9] }, { id: 'b', what: 'snowman', at: [0.95, 1.2], hide: true }, { id: 'c', what: 'snowman', at: [4.6, 1.2], hide: true }, { id: 'd', what: 'snowman', at: [4.4, 3.4], hide: true }, { id: 'ac', what: 'windowac', at: [5.3, 2.2], y: 1.5, turn: 270, opts: { btu: 5000 }, hide: true }, { id: 'chair', what: 'chair', at: [1.2, 3.3], turn: 60 }, seated('chair', [1.2, 3.3], 60)],
    sides: [{ label: '1 snowman' }, { label: '4 snowmen', change: { b: { hide: false }, c: { hide: false }, d: { hide: false } } }, { label: '5,000 BTU AC', change: { a: { hide: true }, ac: { hide: false } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'room average', best: 'low' }, time: { run: 120, clip: 13 }, note: 'Snow held at 32°F; melting it is not shown' } },
  { id: 'shark-fan', group: 'Wrong room', scene: {
    title: 'I sleep with a fan. And a shark.', question: 'How much breeze do I lose?',
    place: { type: 'room', size: [5, 2.5, 4], air: 26, floor: 'carpet' },
    things: [{ id: 'fan', what: 'pedfan', at: [4.5, 2], turn: 270, opts: { height: 1 } }, { id: 'bed', what: 'bed', at: [1.3, 2], turn: 90 }, you([1.25, 2], { on: 'bed', turn: 90, opts: { pose: 'lie' } }), { id: 'shark', what: 'shark', at: [3.35, 2], y: 0.55, turn: 0, size: 0.6 }, { id: 'shelf', what: 'bookshelf', at: [3.9, 0.2] }],
    sides: [{ label: 'No shark', change: { shark: { hide: true } } }, { label: 'Shark' }],
    show: { what: 'speed' }, measure: { what: 'speed', at: 'you', say: 'breeze on your face', best: 'high', radius: 0.25 }, time: { run: 20, clip: 10 } } },
  { id: 'elephant-fan', group: 'Wrong room', scene: {
    title: 'An elephant is standing under the fan', question: 'Any breeze left for me?',
    place: { type: 'room', size: [7.4, 4.8, 6], air: 27, floor: 'wood' },
    things: [{ id: 'fan', what: 'ceilfan', at: [3.4, 3], opts: { size: 1.8 } }, { id: 'ele', what: 'elephant', at: [3.4, 2.7], turn: 0 }, { id: 'chair', what: 'chair', at: [5.35, 3], turn: 270 }, seated('chair', [5.35, 3], 270), { id: 'shelf', what: 'bookshelf', at: [1.4, 0.2] }, { id: 'tv', what: 'tv', at: [4.6, 0.35] }],
    sides: [{ label: 'No elephant', change: { ele: { hide: true } } }, { label: 'Elephant' }],
    show: { what: 'speed' }, measure: { what: 'speed', at: 'you', say: 'breeze on your face', best: 'high', radius: 0.25 }, time: { run: 30, clip: 11 } } },
  { id: 'ufo-yard', group: 'Wrong room', scene: {
    title: 'A UFO is landing in the backyard', question: 'How windy is it where you stand?',
    place: { type: 'outdoors', size: [16, 11, 14], air: 20, floor: 'grass' },
    things: [{ id: 'ufo', what: 'ufo', at: [0, 0], y: 7, opts: { thrust: 20 } }, you([-4, 0], { turn: 90 }), { id: 'dog', what: 'dog', at: [4.5, 1], turn: 250 }, { id: 'grill', what: 'bbq', at: [3.4, -2.6], opts: { lid: 'closed', watts: 500 }, hide: true }, { id: 'chair', what: 'chair', at: [-3.2, 2.4], turn: 120 }],
    sides: [{ label: '23 ft up' }, { label: '5 ft up', change: { ufo: { y: 1.5 } } }],
    show: { what: 'speed' }, measure: { what: 'speed', at: [-3.6, 0.35, 0], say: 'wind at your shins', best: 'none', radius: 0.3 }, time: { run: 10, clip: 10 } } },
  // ---------------------------------------------------------------- wind tunnel
  { id: 'spherical-cow', group: 'Wind tunnel', scene: {
    title: 'Assume a spherical cow', question: 'Physics class vs a real cow at 60 mph',
    place: { type: 'tunnel', wind: 26.8 }, things: [{ id: 'cow', what: 'cow', at: [0, 0] }, { id: 'ball', what: 'block', at: [0, 0], y: 0.4, opts: { shape: 'ball', w: 1.08, h: 1.08, d: 1.08, color: '#efe9de' }, hide: true }],
    sides: [{ label: 'Real cow' }, { label: 'Spherical cow, same weight', change: { cow: { hide: true }, ball: { hide: false } } }],
    measure: { what: 'drag' }, time: { run: 1.2, clip: 11 } } },
  { id: 'tailgate', group: 'Wind tunnel', scene: {
    title: 'Tailgate up or down?', question: 'Pickup truck at 65 mph',
    place: { type: 'road', wind: 29 }, things: [{ id: 'truck', what: 'pickup', at: [0, 0] }],
    sides: [{ label: 'Up' }, { label: 'Down', change: { truck: { opts: { tailgate: 'down' } } } }, { label: 'Off', change: { truck: { opts: { tailgate: 'off' } } } }, { label: 'Bed cover', change: { truck: { opts: { cover: true } } } }],
    measure: { what: 'dragrel', say: 'drag, tailgate up = 100%' }, time: { run: 1.6, clip: 12 }, note: 'Tunnel tests on real pickups also find only a 1 to 5% difference' } },
  { id: 'furniture-race', group: 'Wind tunnel', scene: {
    title: 'Which furniture is the most aerodynamic?', question: 'All of it at 60 mph',
    place: { type: 'road', wind: 26.8 }, things: [{ id: 'couch', what: 'couch', at: [0, 0], turn: 270 }, { id: 'tub', what: 'bathtub', at: [0, 0], turn: 0, hide: true }, { id: 'fridge', what: 'fridge', at: [0, 0], hide: true, opts: { on: false } }, { id: 'toilet', what: 'toilet', at: [0, 0], hide: true, opts: { lid: 'down', flush: false } }].map(t => ({ ...t, turn: 270, heat: null })),
    sides: [{ label: 'Couch' }, { label: 'Bathtub', change: { couch: { hide: true }, tub: { hide: false } } }, { label: 'Fridge', change: { couch: { hide: true }, fridge: { hide: false } } }, { label: 'Toilet', change: { couch: { hide: true }, toilet: { hide: false } } }],
    measure: { what: 'dragcoef', say: 'drag coefficient' }, time: { run: 0.8, clip: 12 } } },
  { id: 'trex-bus', group: 'Wind tunnel', scene: {
    title: 'T. rex vs school bus', question: 'Who fights more wind at 25 mph?',
    place: { type: 'road', wind: 11.2 }, things: [{ id: 'rex', what: 'trex', at: [0, 0] }, { id: 'bus', what: 'bus', at: [0, 0], hide: true }],
    sides: [{ label: 'T. rex' }, { label: 'School bus', change: { rex: { hide: true }, bus: { hide: false } } }],
    measure: { what: 'drag' }, time: { run: 6, clip: 12 } } },
  { id: 'duck-highway', group: 'Wind tunnel', scene: {
    title: 'Giant rubber duck on the highway', question: 'Less drag forwards or backwards?',
    place: { type: 'road', wind: 29 }, things: [{ id: 'duck', what: 'duck', at: [0, 0], size: 2.5 }],
    sides: [{ label: 'Forwards' }, { label: 'Backwards', change: { duck: { turn: 90 } } }],
    measure: { what: 'drag' }, time: { run: 1.4, clip: 11 } } },
  { id: 'penguin-slide', group: 'Wind tunnel', scene: {
    title: 'Why penguins belly slide', question: '45 mph Antarctic wind, head on',
    place: { type: 'outdoors', wind: 20, air: -20, floor: 'snow' }, things: [{ id: 'p', what: 'penguin', at: [0, 0], turn: 270, heat: null }],
    sides: [{ label: 'Standing' }, { label: 'On its belly', change: { p: { tip: 90, y: 0.22, at: [0.5, 0] } } }],
    show: { what: 'speed' }, measure: { what: 'drag' }, time: { run: 0.7, clip: 11 } } },
  { id: 'storm-hide', group: 'Wind tunnel', scene: {
    title: 'Best thing to hide behind in a storm', question: '45 mph wind',
    place: { type: 'outdoors', wind: 20, floor: 'grass', size: [11, 5, 5.5] }, things: [{ id: 'cow', what: 'cow', at: [-1.6, 0], turn: 0, heat: null }, { id: 'loo', what: 'portapotty', at: [-1.6, 0], turn: 270, hide: true }, { id: 'tree', what: 'xmastree', at: [-1.6, 0], opts: { height: 2.6 }, hide: true }, you([0, 0], { turn: 270, heat: null })],
    sides: [{ label: 'Cow' }, { label: 'Porta-potty', change: { cow: { hide: true }, loo: { hide: false } } }, { label: 'Christmas tree', change: { cow: { hide: true }, tree: { hide: false } } }],
    show: { what: 'speed' }, measure: { what: 'speed', at: 'you', say: 'wind at your face', best: 'low' }, time: { run: 2.5, clip: 11 } } },
  { id: 'statues', group: 'Wind tunnel', scene: {
    title: 'Least aerodynamic things we could find', question: '60 mph, shape only',
    place: { type: 'road', wind: 26.8 }, things: [{ id: 'head', what: 'moai', at: [0, 0], size: 0.65 }, { id: 'donut', what: 'donut', at: [0, 0], hide: true }, { id: 'pine', what: 'pineapple', at: [0, 0], size: 1.1, hide: true }, { id: 'piano', what: 'piano', at: [0, 0], size: 1.5, hide: true }],
    sides: [{ label: 'Stone head' }, { label: 'Giant donut', change: { head: { hide: true }, donut: { hide: false } } }, { label: 'Giant pineapple', change: { head: { hide: true }, pine: { hide: false } } }, { label: 'Piano', change: { head: { hide: true }, piano: { hide: false } } }],
    measure: { what: 'dragcoef', say: 'drag coefficient', best: 'high' }, time: { run: 1, clip: 12 } } },
  // ---------------------------------------------------------------- answers people want
  { id: 'window-fan', group: 'Real answers', scene: {
    title: 'Window fan: blowing in or out?', question: '85°F inside, 65°F outside',
    place: { type: 'room', size: [4.4, 2.5, 3.6], air: 29.4, outside: 18.3, floor: 'wood', openings: [{ wall: 'right', at: 1.8, y: 0.95, w: 0.6, h: 0.6, kind: 'window' }, { wall: 'left', at: 1.8, y: 0.95, w: 0.8, h: 0.9, kind: 'window' }] },
    things: [{ id: 'fan', what: 'boxfan', at: [4.4, 1.8], y: 0.97, turn: 270 }, { id: 'bed', what: 'bed', at: [2.1, 1.2], turn: 0 }, { id: 'desk', what: 'desk', at: [2.2, 3.2], turn: 180 }],
    sides: [{ label: 'Blowing in' }, { label: 'Blowing out', change: { fan: { turn: 90 } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'room average', best: 'low' }, time: { run: 90, clip: 12 } } },
  { id: 'second-window', group: 'Real answers', scene: {
    title: 'Your window fan needs a second window', question: '85°F inside, 65°F outside',
    place: { type: 'room', size: [4.4, 2.5, 3.6], air: 29.4, outside: 18.3, floor: 'wood', openings: [{ wall: 'right', at: 1.8, y: 0.95, w: 0.6, h: 0.6, kind: 'window' }, { wall: 'left', at: 1.8, y: 0.95, w: 0.8, h: 0.9, kind: 'window' }] },
    things: [{ id: 'fan', what: 'boxfan', at: [4.4, 1.8], y: 0.97, turn: 270 }, { id: 'board', what: 'block', at: [0.03, 1.8], y: 0.85, opts: { w: 0.08, h: 1.1, d: 1, color: '#59606e' } }, { id: 'bed', what: 'bed', at: [2.1, 1.2], turn: 0 }, { id: 'desk', what: 'desk', at: [2.2, 3.2], turn: 180 }],
    sides: [{ label: 'Other window shut' }, { label: 'Other window open', change: { board: { hide: true } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'room average', best: 'low' }, time: { run: 90, clip: 12 } } },
  { id: 'truck-windows', group: 'Real answers', scene: {
    title: 'Your truck is 140°F inside', question: 'Which windows cool it fastest?',
    place: { type: 'outdoors', wind: 1.6, air: 35, floor: 'concrete', size: [9.6, 4.2, 5.4] }, things: [{ id: 'truck', what: 'pickup', at: [0, 0], turn: 270, opts: { hollow: true, windows: 'driver', cabin: 60, color: '#dfe3e8' } }],
    sides: [{ label: 'Driver only' }, { label: 'Both fronts', change: { truck: { opts: { windows: 'front' } } } }, { label: 'Opposite corners', change: { truck: { opts: { windows: 'cross' } } } }, { label: 'All four', change: { truck: { opts: { windows: 'all' } } } }],
    show: { what: 'heat', look: 'sheet', range: [35, 60], slice: { axis: 'z', at: 0.42 }, cut: true, camera: { zoom: 1.35 } }, measure: { what: 'temp', at: [-0.5, 1.5, 0.42], radius: 0.2, say: "air at the driver's head", best: 'low' }, time: { run: 45, clip: 12 }, note: 'Parked in a 3.5 mph breeze. Air only: hot seats and sun not included' } },
  { id: 'truck-highway', group: 'Real answers', scene: {
    title: 'Hot truck on the highway', question: 'One window down, or all four?',
    place: { type: 'road', wind: 29, air: 38, size: [11, 4.2, 6] }, things: [{ id: 'truck', what: 'pickup', at: [-0.8, 0], turn: 270, opts: { hollow: true, windows: 'driver', cabin: 60, color: '#dfe3e8' } }],
    sides: [{ label: "Driver's window" }, { label: 'All four', change: { truck: { opts: { windows: 'all' } } } }],
    show: { what: 'heat', look: 'sheet', range: [38, 60], slice: { axis: 'y', at: 1.45 }, cut: true, layout: 'side', camera: { az: 90, el: 82, orbit: 0, zoom: 1.15 } }, measure: { what: 'temp', at: [-0.45, 1.4, 0], radius: 0.25, say: 'air at the back seat', best: 'low' }, time: { run: 3, clip: 12, warm: 0 }, note: 'Windows just opened at 65 mph. Air only: hot seats and sun not included' } },
  { id: 'xmas-radiator', group: 'Real answers', scene: {
    title: 'Christmas tree over the radiator?', question: 'Or across the room',
    place: { type: 'room', size: [4.8, 2.6, 3.4], air: 16, floor: 'parquet' },
    things: [{ id: 'rad', what: 'radiator', at: [0.14, 1.6], turn: 90, heat: { temp: 65 } }, { id: 'pane', what: 'block', label: 'Cold window', at: [0.03, 1.6], y: 0.95, turn: 90, opts: { w: 1.2, h: 1.2, d: 0.05, color: '#9cc3e6' }, heat: { temp: 6 } }, { id: 'tree', what: 'xmastree', at: [0.55, 1.6] }, { id: 'ball', what: 'block', label: 'Red ornament', at: [0.13, 1.68], y: 0.74, size: 0.5, opts: { shape: 'ball', w: 0.18, h: 0.18, d: 0.18, color: '#e5484d' } }, { id: 'dog', what: 'dog', at: [2.3, 2.3], turn: 300 }],
    sides: [{ label: 'Over the radiator' }, { label: 'Across the room', change: { tree: { at: [3.9, 1.6] }, ball: { at: [3.48, 1.68] } } }],
    show: { what: 'heat', camera: { az: 22 } }, measure: { what: 'temp', at: 'ball', say: 'air at the red ornament', best: 'low', radius: 0.08 }, time: { run: 90, clip: 12 }, note: 'Air only. Fire safety rule: keep a tree at least 3 ft from any heat source' } },
  { id: 'xmas-fireplace', group: 'Real answers', scene: {
    title: 'Christmas tree by the fireplace?', question: 'How hot does the top of the tree get',
    place: { type: 'room', size: [5.4, 2.7, 4], air: 21, floor: 'wood' },
    things: [{ id: 'fire', what: 'fireplace', at: [1.6, 0.35], opts: { watts: 5000 } }, { id: 'tree', what: 'xmastree', at: [2.95, 0.95] }, { id: 'couch', what: 'couch', at: [2.2, 3.3], turn: 180 }, { id: 'dog', what: 'dog', at: [1.6, 1.7], turn: 60 }],
    sides: [{ label: 'Right beside it' }, { label: 'Across the room', change: { tree: { at: [4.6, 2.2] } } }],
    show: { what: 'heat', camera: { az: 18 } }, measure: { what: 'temp', at: 'tree', say: 'air at the treetop', best: 'none' }, result: 'The air is not the danger. The glow is', time: { run: 90, clip: 12 }, note: 'Air only. Fire safety rule: keep a tree at least 3 ft from any heat source' } },
  { id: 'radiator-cover', group: 'Real answers', scene: {
    title: 'Do radiator covers waste heat?', question: 'Same radiator, same cold room',
    place: { type: 'room', size: [4, 2.5, 3.2], air: 14, floor: 'wood' },
    things: [{ id: 'rad', what: 'radiator', at: [2, 0.14], heat: { temp: 65 } }, { id: 'cover', what: 'radcover', at: [2, 0.17], opts: { top: 'solid' } }, { id: 'chair', what: 'chair', at: [3.1, 2], turn: 300 }, seated('chair', [3.1, 2], 300)],
    sides: [{ label: 'No cover', change: { cover: { hide: true } } }, { label: 'Solid top' }, { label: 'Slotted top', change: { cover: { opts: { top: 'holes' } } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'room average', best: 'high' }, time: { run: 240, clip: 13 } } },
  { id: 'toilet-lid', group: 'Real answers', scene: {
    title: 'Lid up or lid down?', question: 'What one flush puts in the air',
    place: { type: 'room', size: [2, 2.4, 2.4], air: 21, floor: 'tile' },
    things: [{ id: 'toilet', what: 'toilet', at: [1, 0.45] }, you([1.5, 1.5], { turn: 215 })],
    sides: [{ label: 'Lid up' }, { label: 'Lid down', change: { toilet: { opts: { lid: 'down' } } } }],
    show: { what: 'smoke', range: [0, 0.25], camera: { az: -32, el: 20 } }, measure: { what: 'smoke', at: [1, 1.2, 0.6], radius: 0.3, say: 'of bowl air, 4 ft up', best: 'low' }, time: { run: 20, clip: 11 }, note: 'Real lids still let a little out around the edge' } },
  { id: 'fridge-open', group: 'Real answers', scene: {
    title: 'Can an open fridge cool the kitchen?', question: 'One door, 20 minutes',
    place: { type: 'room', size: [3.6, 2.5, 3], air: 27, floor: 'tile' },
    things: [{ id: 'fridge', what: 'fridge', at: [0.7, 0.55], turn: 0, opts: { door: 'closed' } }, { id: 'table', what: 'table', at: [2.5, 1.7] }, { id: 'chair', what: 'chair', at: [1.5, 1.9], turn: 90 }],
    sides: [{ label: 'Door closed' }, { label: 'Door open', change: { fridge: { opts: { door: 'open' } } } }],
    show: { what: 'heat' }, measure: { what: 'roomtemp', say: 'kitchen average', best: 'low' }, time: { run: 1200, clip: 13 } } },
  { id: 'pc-desk', group: 'Real answers', scene: {
    title: 'PC under the desk or on it?', question: '600 watt gaming rig, door shut',
    place: { type: 'room', size: [3.4, 2.4, 3], air: 22, floor: 'carpet' },
    things: [{ id: 'desk', what: 'desk', at: [1.7, 0.5] }, { id: 'mon', what: 'monitor', at: [1.6, 0.35], on: 'desk' }, { id: 'pc', what: 'pctower', at: [2.2, 0.45], turn: 0, opts: { watts: 600 } }, { id: 'chair', what: 'officechair', at: [1.6, 1.25], turn: 180 }, seated('chair', [1.6, 1.25], 180)],
    sides: [{ label: 'Under the desk' }, { label: 'On the desk', change: { pc: { on: 'desk', at: [2.25, 0.5] } } }],
    show: { what: 'heat', camera: { az: 48 } }, measure: { what: 'temp', at: 'you', say: 'air at your face', best: 'low' }, time: { run: 300, clip: 12 } } },
  // ---------------------------------------------------------------- fire, smoke, steam
  { id: 'cake', group: 'Fire and smoke', scene: {
    title: 'Grandma turned 100', question: 'How hot is it a foot above the cake?',
    place: { type: 'room', size: [3, 2.5, 2.4], air: 21, floor: 'wood' },
    things: [{ id: 'table', what: 'table', at: [1.5, 1.2] }, { id: 'cake', what: 'cake', at: [1.5, 1.2], on: 'table', opts: { candles: 10 } }],
    sides: [{ label: '10 candles' }, { label: '100 candles', change: { cake: { opts: { candles: 100 } } } }],
    show: { what: 'heat' }, measure: { what: 'temp', at: [1.5, 1.24, 1.2], radius: 0.06, say: 'a foot above the cake', best: 'none' }, time: { run: 15, clip: 10 } } },
  { id: 'campfire', group: 'Fire and smoke', scene: {
    title: 'Where to sit at a campfire', question: 'Light breeze from the left',
    place: { type: 'outdoors', wind: 1.2, air: 12, floor: 'grass', size: [8.5, 5, 5] }, things: [{ id: 'fire', what: 'campfire', at: [-0.4, 0], opts: { watts: 12000 } }, { id: 'chair', what: 'chair', at: [-1.8, 0], turn: 90 }, seated('chair', [-1.8, 0], 90)],
    sides: [{ label: 'Upwind' }, { label: 'Downwind', change: { chair: { at: [1.1, 0], turn: 270 }, you: { at: [1.1, 0], turn: 270 } } }, { label: 'Off to the side', change: { chair: { at: [-0.4, 1.5], turn: 180 }, you: { at: [-0.4, 1.5], turn: 180 } } }],
    show: { what: 'smoke', range: [0, 0.12] }, measure: { what: 'smoke', at: 'you', say: 'smoke in your face', best: 'low' }, result: 'Downwind: {B}. The other seats: {A} and {C}', time: { run: 30, clip: 12 } } },
  { id: 'cooling-tower', group: 'Fire and smoke', scene: {
    title: 'Why cooling towers are so tall', question: 'Same warm air in the bottom',
    place: { type: 'outdoors', air: 12, floor: 'concrete', size: [230, 330, 230] }, things: [{ id: 'tower', what: 'coolingtower', at: [0, 0], opts: { height: 45, warm: 35 } }],
    sides: [{ label: '150 ft tower' }, { label: '450 ft tower', change: { tower: { opts: { height: 137 } } } }],
    show: { what: 'smoke', range: [0, 0.8] }, measure: { what: 'speed', at: 'tower', radius: 8, say: 'air coming out the top', best: 'high' }, time: { run: 120, clip: 12 }, note: 'No fans, no water drops: only warm air being lighter than cold air' } },
];
export const IDEA_GROUPS = [...new Set(IDEAS.map(i => i.group))];
