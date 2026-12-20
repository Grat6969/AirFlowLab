// Writes airflow_lab/web/clip_guide.txt and clip_ideas.json from the studio's own code,
// for the Claude Desktop tool. Run after changing things.js, post.js or ideas.js:
//   node tests/make_clip_files.mjs          (add --check to only compare, as the tests do)
import fs from 'node:fs';
const web = new URL('../airflow_lab/web/', import.meta.url);
const { GUIDE, catalogText } = await import(new URL('js/studio/post.js', web));
const { IDEAS } = await import(new URL('js/studio/ideas.js', web));
const { checkScene } = await import(new URL('js/studio/scene.js', web));
const guide = `Clip Studio makes short comparison videos from a real 3D airflow simulation run on the user's graphics card.\n\n${GUIDE}\n\nThings that can be placed (with their settings and defaults):\n${catalogText()}\n\nMore things: find_things searches a library of about 3,000 ready-made 3D things at their real size (animals, people, vehicles, furniture, food...). Put what it returns into things like any other thing: {"what": "model:@<id>", "at": [x, z]}, with its "y" and "heat" when it gives them (its name comes with it).\n\nHow to work: list_clip_ideas shows finished examples. Look up real sizes, powers and temperatures before writing a clip. Make a draft first and look at the picture: are the things where they should be, is the measured spot in the air? Then make it at "good" or "best". Report the measured numbers as they are, including when nothing much changed.\n`;
const ideas = JSON.stringify(IDEAS.map(({ id, group, scene }) => ({ id, group, scene })), null, 1) + '\n';
let bad = 0; for (const i of IDEAS) { const { notes } = checkScene(i.scene); if (notes.length) { console.error(i.id, notes); bad++; } }
for (const [name, text] of [['clip_guide.txt', guide], ['clip_ideas.json', ideas]]) { const f = new URL(name, web); if (process.argv.includes('--check')) { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') !== text) { console.error(`${name} is out of date: run node tests/make_clip_files.mjs`); bad++; } } else fs.writeFileSync(f, text); }
process.exit(bad ? 1 : 0);
