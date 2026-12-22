// Sizes, temperatures, speeds and times the way people say and type them.
// Everything inside the app is metric; only what is shown and typed changes.

const IN = 39.3701, MPH = 2.23694;
const trim = (v, d) => String(+v.toFixed(d));

// 1.83 -> "6 ft", 0.35 -> "1 ft 2 in", 0.2 -> "8 in"
export function ftIn(m) {
  const all = Math.abs(m) * IN, sign = m < 0 ? '-' : '';
  if (all < 0.95) return all < 0.005 ? '0 in' : `${sign}${trim(all, all < 0.1 ? 2 : 1)} in`;
  if (all >= 1200) return `${sign}${Math.round(all / 12).toLocaleString('en-US')} ft`;
  const t = Math.round(all), f = Math.floor(t / 12), i = t - 12 * f;
  return sign + (f && i ? `${f} ft ${i} in` : f ? `${f} ft` : `${i} in`);
}
export const lenText = (m, units = 'us') => (units === 'us' ? ftIn(m) : Math.abs(m) < 1 ? `${trim(m * 100, Math.abs(m) < 0.1 ? 1 : 0)} cm` : `${trim(m, 2)} m`);
export const tempText = (c, units = 'us', d = 0) => `${(units === 'us' ? c * 1.8 + 32 : c).toFixed(d).replace(/^-0(\.0+)?$/, '0$1')}°${units === 'us' ? 'F' : 'C'}`;
export const speedText = (v, units = 'us') => { const s = units === 'us' ? v * MPH : v * 3.6; return `${s < 9.95 ? trim(s, 1) : Math.round(s)} ${units === 'us' ? 'mph' : 'km/h'}`; };
export const degText = (d) => `${Math.round(d)}°`;
// 75 -> "1 min 15 s", 3600 -> "1 hour"
export function timeText(s) {
  if (s < 0.1) return `${+s.toPrecision(2)} s`; if (s < 1) return `${trim(s, 2)} s`; if (s < 10) return `${trim(s, 1)} s`; if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) { const m = Math.floor(s / 60 + 1e-6), r = Math.round(s - 60 * m); return m < 10 && r ? `${m} min ${r} s` : `${Math.round(s / 60)} min`; }
  const h = s / 3600; return `${trim(h, 1)} hour${Math.abs(h - 1) < 0.05 ? '' : 's'}`;
}

const number = (t) => { const m = /^\s*([+-]?)\s*(?:(\d+)\s+(\d+)\s*\/\s*(\d+)|(\d+)\s*\/\s*(\d+)|(\d*[.,]?\d+|\d+[.,]))\s*$/.exec(t); if (!m) return null; const v = m[2] ? +m[2] + m[3] / m[4] : m[5] ? m[5] / m[6] : parseFloat(m[7].replace(',', '.')); return Number.isFinite(v) ? (m[1] === '-' ? -v : v) : null; };
// "6'2\"", "6 ft 2 in", "6 2", "74 in", "1.8 m", "180cm", or a bare number in feet (or meters). Metres, or null when it isn't a length.
export function parseLen(text, units = 'us') {
  const t = String(text ?? '').toLowerCase().replace(/[’′]/g, "'").replace(/[”″]|''/g, '"').replace(/\s*(feet|foot|ft)(?![a-z])\.?/g, "'").replace(/\s*(inches|inch|in)(?![a-z])\.?/g, '"').trim(); if (!t) return null;
  let m = /^(.+?)\s*(mm|cm|km|meters?|metres?|m)$/.exec(t); if (m) { const v = number(m[1]); return v === null ? null : v * ({ mm: 0.001, cm: 0.01, km: 1000 }[m[2]] || 1); }
  m = /^([^']*)'\s*([^"]*)"?$/.exec(t); if (m) { const f = number(m[1]), i = m[2].trim() ? number(m[2]) : 0; return f === null || i === null ? null : (Math.abs(f) * 12 + i) / IN * (f < 0 ? -1 : 1); }
  m = /^([^"]+)"$/.exec(t); if (m) { const i = number(m[1]); return i === null ? null : i / IN; }
  m = /^(\d+)\s+(\d+(?:\.\d+)?)$/.exec(t); if (m && units === 'us' && +m[2] < 12) return (+m[1] * 12 + +m[2]) / IN;
  const v = number(t); return v === null ? null : units === 'us' ? v * 12 / IN : v;
}
// a number with anything after it: "85", "85°F", "30 c", "20 mph", "60%"
export const parseNum = (text) => { const m = /^\s*([+-]?[\d.,]+(?:\s+\d+\/\d+)?)/.exec(String(text ?? '').replace(/(\d),(?=\d{3}\b)/g, '$1')); return m ? number(m[1]) : null; };
export function parseTemp(text, units = 'us') { const v = parseNum(text); if (v === null) return null; const f = /\d\s*°?\s*f\b/i.test(text) || (units === 'us' && !/\d\s*°?\s*c\b/i.test(text)); return f ? (v - 32) / 1.8 : v; }
export function parseSpeed(text, units = 'us') { const v = parseNum(text); if (v === null) return null; return /km/i.test(text) ? v / 3.6 : /m\s*\/\s*s/i.test(text) ? v : /mph/i.test(text) || units === 'us' ? v / MPH : v / 3.6; }
// "90", "90 s", "1:30", "2 min", "1 min 30 s", "1.5 hours"
export function parseTime(text) {
  const t = String(text ?? '').toLowerCase().trim(); let m = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(t); if (m) return m[3] !== undefined ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  let s = 0, hit = false; for (const q of t.matchAll(/([\d.,]+)\s*(hours|hour|h|minutes|minute|min|m|seconds|second|sec|s)?/g)) { const v = number(q[1]); if (v === null) return null; hit = true; s += v * (/^h/.test(q[2] || '') ? 3600 : /^m/.test(q[2] || '') ? 60 : 1); } return hit ? s : null;
}
