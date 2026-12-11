// Body heat balance: how much heat the room pulls off a person, and how
// sweaty that leaves them. Standard thermal-comfort physics:
//   convection  h_c = max(2.38 |dT|^0.25, 12.1 sqrt(v))      (ISO 7730)
//   radiation   h_r = 4.7 W/m2K to walls at the wall temperature
//   clothing    R_cl = 0.155 clo m2K/W, f_cl = 1 + 0.31 clo
//   sweat       E_max = (p_skin - p_air) / (R_e,cl + 1 / (f_cl * 16.5 h_c))
//   breathing   C_res + E_res = 0.0014 M (34 - t_a) + 0.0173 M (5.87 - p_a)
//   skin wettedness w = E_needed / E_max  (Gagge): how sweaty you feel.

import { PARTS } from './scenario.js';

export const psat = (t) => 0.6108 * Math.exp(17.27 * t / (t + 237.3)); // kPa
const HR = 4.7, LR = 16.5;

export function personClo(person, cat, part) {
  let clo = cat.clothing_clo[person.clothing || 'light']?.[part] ?? 0;
  let icl = 0.38;
  if (person.posture === 'lying' && person.cover && person.cover !== 'none') {
    const covered = { legs: ['legs'], torso_legs: ['legs', 'torso'], all_but_head: ['legs', 'torso', 'arms'] }[person.cover_parts || 'legs'] || ['legs'];
    if (covered.includes(part)) { clo += cat.cover_clo[person.cover] || 0; icl = 0.22; }
  }
  return { clo, icl };
}

export function metabolic(person, cat) {
  return (cat.activity_met[person.activity] ?? 1.0) * 58.2; // W/m2
}

export function skinTemp(M) { return Math.min(35.5, Math.max(33, 35.7 - 0.0275 * M)); }

// Per body, per part: clothing resistance, clothing area factor, skin area
// per voxel face, skin temperature. Read by the heat solver.
export function bodyParams(grid, cat) {
  const arr = new Float32Array(64);
  grid.bodies.forEach((b, bi) => {
    const M = metabolic(b.person, cat), tsk = skinTemp(M);
    b.parts.forEach((p, pi) => {
      const { clo } = personClo(b.person, cat, PARTS[pi]);
      const o = (bi * 4 + pi) * 4;
      arr[o] = 0.155 * clo; arr[o + 1] = 1 + 0.31 * clo; arr[o + 2] = p.areaPerFace; arr[o + 3] = tsk;
    });
  });
  return arr;
}

// Turn averaged near-skin air (speed, temperature per part) into a heat balance.
export function heatBalance(body, partAir, room, cat) {
  const person = body.person;
  const M = metabolic(person, cat);
  const tsk = skinTemp(M);
  const AD = body.parts.reduce((a, p) => a + p.area, 0);
  const pa = room.humidity / 100 * psat(room.air_temp);
  const psk = psat(tsk);
  const tr = room.wall_temp;
  let C = 0, R = 0, Emax = 0, exposedArea = 0, contactArea = 0;
  const parts = body.parts.map((p, i) => {
    const air = partAir[i];
    const expFrac = p.faces ? p.exposed / p.faces : 0;
    const Aexp = p.area * expFrac;
    exposedArea += Aexp; contactArea += p.area - Aexp;
    if (!air || !Aexp) return { name: p.name, area: p.area, exposed: Aexp, speed: 0, airTemp: room.air_temp, conv: 0, rad: 0, evapMax: 0 };
    const { clo, icl } = personClo(person, cat, p.name);
    const Rcl = 0.155 * clo, fcl = 1 + 0.31 * clo;
    const v = air.speed, ta = air.temp;
    const hc = Math.max(2.38 * Math.pow(Math.max(Math.abs(tsk - ta), 0.01), 0.25), 12.1 * Math.sqrt(v));
    const h = hc + HR;
    const To = (hc * ta + HR * tr) / h;
    const qdry = (tsk - To) / (Rcl + 1 / (fcl * h));
    const conv = qdry * hc / h * Aexp, rad = qdry * HR / h * Aexp;
    const Recl = clo > 0 ? Rcl / (LR * icl) : 0;
    const emax = Math.max(0, (psk - pa) / (Recl + 1 / (fcl * LR * hc))) * Aexp;
    C += conv; R += rad; Emax += emax;
    return { name: p.name, area: p.area, exposed: Aexp, speed: v, airTemp: ta, hc, conv, rad, evapMax: emax };
  });
  const Mtot = M * AD;
  const nearT = parts.reduce((a, p) => a + p.airTemp * p.exposed, 0) / Math.max(exposedArea, 1e-6);
  const Res = (0.0014 * M * (34 - nearT) + 0.0173 * M * (5.87 - pa)) * AD;
  const Ereq = Mtot - C - R - Res;
  const { w, level, verdict } = classify(Ereq, Emax);
  const Esweat = Math.max(0, Math.min(Ereq, Emax));
  const sweatLitresPerHour = Esweat / 2430 * 3600 / 1000; // latent heat 2430 kJ/kg, ~1 kg per litre
  const speedSkin = parts.reduce((a, p) => a + p.speed * p.exposed, 0) / Math.max(exposedArea, 1e-6);
  return {
    metabolic_w: Mtot, convection_w: C, radiation_w: R, breathing_w: Res, sweat_needed_w: Ereq, sweat_capacity_w: Emax,
    sweat_evaporated_w: Esweat, heat_removed_w: C + R + Res + Esweat, cooling_capacity_w: C + R + Res + Emax,
    wettedness: w, level, verdict, sweat_l_per_hour: sweatLitresPerHour, skin_temp: tsk,
    air_speed_at_skin: speedSkin, air_temp_at_skin: nearT, skin_area: AD, exposed_area: exposedArea, contact_area: contactArea,
    parts,
  };
}

export function classify(Ereq, Emax) {
  const w = Emax > 0 ? Math.max(0.06, Ereq / Emax) : (Ereq > 0 ? 9 : 0.06);
  let verdict, level;
  if (Ereq < -15) { level = 0; verdict = 'Too cool: the room pulls away more heat than you make.'; }
  else if (w < 0.2) { level = 1; verdict = 'Dry and comfortable: sweat dries as fast as it forms.'; }
  else if (w < 0.35) { level = 2; verdict = 'Slightly clammy: some skin stays damp.'; }
  else if (w < 0.5) { level = 3; verdict = 'Sweaty: noticeably damp and uncomfortable.'; }
  else if (w < 1) { level = 4; verdict = 'Very sweaty: much of your skin is wet.'; }
  else { level = 5; verdict = 'The room can\'t take your heat away fast enough: you will keep getting hotter.'; }
  return { w, level, verdict };
}

// Time-average of several heat balances (heat flows average; wettedness
// comes from the averaged flows).
export function averageBalances(list) {
  if (!list.length) return null;
  const out = {};
  const keys = Object.keys(list[0]).filter(k => typeof list[0][k] === 'number');
  for (const k of keys) out[k] = list.reduce((a, b) => a + b[k], 0) / list.length;
  out.parts = list[0].parts.map((p, i) => {
    const q = { name: p.name };
    for (const k of Object.keys(p)) if (typeof p[k] === 'number') q[k] = list.reduce((a, b) => a + (b.parts[i][k] || 0), 0) / list.length;
    return q;
  });
  const c = classify(out.sweat_needed_w, out.sweat_capacity_w);
  out.wettedness = c.w; out.level = c.level; out.verdict = c.verdict;
  out.sweat_evaporated_w = Math.max(0, Math.min(out.sweat_needed_w, out.sweat_capacity_w));
  out.heat_removed_w = out.convection_w + out.radiation_w + out.breathing_w + out.sweat_evaporated_w;
  out.sweat_l_per_hour = out.sweat_evaporated_w / 2430 * 3600 / 1000;
  return out;
}

// Average the samples of one body into per-part air conditions.
export function partAirFrom(data, slice, grid, bodyIndex) {
  const acc = [0, 1, 2, 3].map(() => ({ w: 0, v: 0, t: 0, W: 0 }));
  const near = grid.bodies[bodyIndex].near;
  for (let k = slice[0]; k < slice[1]; k++) {
    const cell = near[k - slice[0]];
    const info = grid.bodyInfo[cell];
    const part = (info & 15) - 1, faces = (info >> 4) & 15;
    const a = acc[part]; if (!a) continue;
    a.w += faces; a.v += faces * data[4 * k]; a.t += faces * data[4 * k + 1]; a.W += data[4 * k + 2];
  }
  return acc.map(a => a.w ? { speed: a.v / a.w, temp: a.t / a.w, watts: a.W } : null);
}
