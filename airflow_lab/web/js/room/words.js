// My room in plain words: what each thing is called, what each setting means, and how the air feels.

export const TYPES = {  // [name, one line, icon, group]
  box_fan: ['Box fan', 'A square fan on the floor or a chair', 'fan', 'fans'],
  pedestal_fan: ['Fan on a stand', 'Stands on a pole and can turn side to side', 'fan', 'fans'],
  desk_fan: ['Desk or clip fan', 'A small fan on a desk or a shelf', 'fan', 'fans'],
  tower_fan: ['Tower fan', 'Tall and thin, blows from a slot', 'fan', 'fans'],
  ceiling_fan: ['Ceiling fan', 'Hangs from the middle of the ceiling', 'fan', 'fans'],
  window_fan: ['Fan in a window', 'Blows outside air in, or room air out', 'window', 'fans'],
  window_ac: ['Window AC', 'Sits in a window and blows cold air', 'air', 'cold'],
  minisplit: ['Wall AC', 'A mini-split unit high on a wall', 'air', 'cold'],
  portable_ac: ['Portable AC', 'Stands on the floor, hose to the window', 'air', 'cold'],
  ceiling_vent: ['AC vent in the ceiling', 'Central air coming from above', 'air', 'cold'],
  floor_vent: ['AC vent in the floor', 'Central air from the floor or low on a wall', 'air', 'cold'],
  window: ['Open window', 'Lets outside air in', 'window', 'openings'],
  door: ['Door', 'Open or closed, to a hallway', 'door', 'openings'],
  heat_source: ['Something warm', 'A gaming PC, TV, lamp or heater', 'flame', 'warm'],
  box: ['Furniture', 'Bed, desk, dresser, couch', 'bed', 'furniture'],
  person: ['Another person', 'Someone else in the room', 'person', 'people'],
  spot: ['Air speed here', 'How fast and how warm the air is at one spot. Put it anywhere', 'target', 'measure'],
};
export const GROUPS = [['fans', 'Fans'], ['cold', 'Air conditioning'], ['openings', 'Windows and doors'], ['warm', 'Things that give off heat'], ['furniture', 'Furniture'], ['people', 'People'], ['measure', 'Measure the air']];
export const typeName = (o) => TYPES[o.type]?.[0] || o.type;
export const thingName = (o) => (o.type === 'box' ? (o.name && o.name !== 'Furniture' ? o.name : KINDS[o.kind] || 'Furniture') : o.name || typeName(o));

export const WALLS = [['back', 'Back wall'], ['right', 'Right wall'], ['front', 'Front wall'], ['left', 'Left wall']];
export const WALL_YAW = { back: 180, right: 90, front: 0, left: 270 };  // pointing toward that wall
export const KINDS = { bed: 'Bed', desk: 'Desk', dresser: 'Dresser', couch: 'Couch', wardrobe: 'Wardrobe', nightstand: 'Nightstand', other: 'Something else' };
export const POSTURES = [['lying', 'Lying down', 'bed'], ['sitting', 'Sitting', 'person'], ['standing', 'Standing', 'person']];
export const ACTIVITIES = [['sleeping', 'Sleeping'], ['resting', 'Lying awake'], ['sitting', 'Sitting still'], ['gaming', 'Gaming'], ['standing', 'Standing'], ['light_work', 'Moving around']];
export const CLOTHES = [['none', 'Nothing'], ['underwear', 'Underwear'], ['light', 'Light', 'Shorts and a T-shirt'], ['normal', 'Normal', 'Pants and long sleeves']];
export const COVERS = [['none', 'No covers'], ['sheet', 'A sheet'], ['blanket', 'A blanket'], ['comforter', 'A thick comforter']];
export const COVER_PARTS = [['legs', 'Legs only'], ['torso_legs', 'Up to the chest'], ['all_but_head', 'All but the head']];
export const SETTINGS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
export const QUALITY = [['fast', 'Quick', 'Rough, fast to work out'], ['balanced', 'Normal', 'Good for most rooms'], ['detailed', 'Fine', 'Slower, more exact'], ['ultra', 'Finest', 'Slowest, for small details']];
export const HUMIDITY = [[35, 'Dry'], [50, 'Normal'], [65, 'Humid'], [80, 'Very humid']];
export const WATTS = [[60, 'Laptop'], [120, 'TV'], [350, 'Gaming PC'], [1500, 'Space heater']];
export const PART_NAMES = { head: 'Head', torso: 'Body', arms: 'Arms', legs: 'Legs' };

// how a breeze feels on the skin (m/s at the skin)
export function feel(v) {
  if (!(v >= 0.1)) return ['Still air', 'you will not feel it', 0];
  if (v < 0.25) return ['Faint breeze', 'you may just notice it', 1];
  if (v < 0.6) return ['Light breeze', 'you feel it, pleasantly', 2];
  if (v < 1.2) return ['Clear breeze', 'clearly felt, cools you well', 3];
  return ['Strong wind', 'strong, may feel like too much', 4];
}
// the comfort levels from comfort.js, in two words and a color (never alarming red)
export const LEVELS = [['Too cool', '#7fb4ff'], ['Dry and comfortable', '#4fd69a'], ['A little clammy', '#c6e06a'], ['Sweaty', '#ffc766'], ['Very sweaty', '#ff9f5a'], ['Too hot', '#ff8d8d']];
export const levelOf = (you) => LEVELS[Math.max(0, Math.min(5, Math.round(you?.level ?? 1)))];
