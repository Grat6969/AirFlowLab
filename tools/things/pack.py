"""Makes the one file the app downloads: every thing's shape and picture, the list, and the credits."""
import sys, json, io, re, struct, zlib, zipfile, hashlib, math
from front import unpack
from build import *
from fixes import SPIN, ALSO, GROUP_WORDS
from final import GROUPS
VERSION = 1; BITS = 14; TOP = (1 << BITS) - 1; DEST = Path('/home/claude/lib/dist'); DEST.mkdir(exist_ok=True); DAY = (2026, 12, 20, 0, 0, 0)
SRC = {'polyfork': ('Polyfork', 'https://polyfork.dev'), 'sh3d': ('Sweet Home 3D libraries', 'https://www.sweethome3d.com/free-3d-models/'), 'nasa': ('NASA 3D Resources', 'https://github.com/nasa/NASA-3D-Resources'), 'gso': ('Google Scanned Objects', 'https://research.google/blog/scanned-objects-by-google-research-a-dataset-of-3d-scanned-common-household-items/'), 'market': ('Poimandres market', 'https://github.com/pmndrs/market-assets')}
BY = {'kenney': 'Kenney', 'saravieira': 'Sara Vieira', 'creativetrio': 'Creative Trio'}
def small(pos, col, idx):
    """14 bits a side, neighbours stored as differences, bytes of one kind together: zips a third smaller"""
    lo, hi = pos.min(0), pos.max(0); n, m = len(pos), len(idx); q = np.round((pos - lo) / np.maximum(hi - lo, 1e-9) * TOP).astype(np.int32).T; d = np.diff(q, axis=1, prepend=0); z = np.ascontiguousarray(np.where(d >= 0, 2 * d, -2 * d - 1), '<u2').view(np.uint8).reshape(3, n, 2)
    c = np.diff(col.T.astype(np.int16), axis=1, prepend=0).astype(np.uint8); k = idx.argmax(1); t = np.stack([idx[np.arange(m), (k + 1 + j) % 3] for j in range(3)], 1).astype(np.int64).reshape(-1); top = np.maximum.accumulate(np.concatenate([[-1], t]))[:-1] + 1; w = top - t; w = np.ascontiguousarray(np.where(w >= 0, 2 * w, -2 * w - 1), '<u4').view(np.uint8).reshape(m, 3, 4)
    return b'AFT2' + struct.pack('<II6f', n, m, *lo, *hi) + b''.join(z[a, :, b].tobytes() for a in range(3) for b in (0, 1)) + c.tobytes() + b''.join(w[:, e, b].tobytes() for b in range(2 if n < 32768 else 3) for e in range(3))
def big(raw):
    n, m = struct.unpack('<II', raw[4:12]); b = np.frombuffer(raw, '<f4', 6, 12); u = np.frombuffer(raw, np.uint8); p = 36; z = u[p:p + 6 * n].reshape(3, 2, n).astype(np.int32); p += 6 * n; z = z[:, 0] | z[:, 1] << 8; q = np.cumsum((z >> 1) ^ -(z & 1), axis=1); col = np.cumsum(u[p:p + 4 * n].reshape(4, n), axis=1, dtype=np.uint8).T; p += 4 * n
    nb = 2 if n < 32768 else 3; w = u[p:p + nb * 3 * m].reshape(nb, 3, m).astype(np.int64); w = sum(w[b] << (8 * b) for b in range(nb)).T.reshape(-1); w = (w >> 1) ^ -(w & 1); t = np.empty(len(w), np.int64); top = 0
    for i, v in enumerate(w.tolist()):
        x = top - v; t[i] = x
        if x >= top: top = x + 1
    return b[:3] + q.T / TOP * (b[3:] - b[:3]), col, t.reshape(-1, 3)
STOP = {'and', 'the', 'with', 'of', 'in', 'on', 'a', 'an', 'for', 'to'}
def also(k, n):
    """does the synonym key k appear in the name n as a word (plurals too)?"""
    if k == 'saurus': return k in n
    return re.search(r'(^|[^a-z])' + re.escape(k.strip(', ')) + r'(e?s)?($|[^a-z])', n) is not None
def words(i):
    n = i['name'].lower(); w = [i['title'], i.get('tags') or ''] + [v for k, v in ALSO.items() if also(k, n)]; have = set(re.findall(r'[a-z0-9]+', n)); return ' '.join(dict.fromkeys(q for q in re.findall(r'[a-z0-9]+', ' '.join(w).lower()) if q not in have and len(q) > 1 and q not in STOP))
def group_words(g, label): return ' '.join(dict.fromkeys(q for q in re.findall(r'[a-z0-9]+', (label + ' ' + GROUP_WORDS.get(g, '')).lower()) if q not in STOP))
def make(i):
    pos, col, idx = unpack((OUT / 'bin' / (i['key'] + '.bin')).read_bytes()); pos = pos.astype(np.float64); s = SPIN.get(i['name'])
    if s == 'long': p = pos[:, [0, 2]] - pos[:, [0, 2]].mean(0); v = np.linalg.eigh(p.T @ p)[1][:, 1]; v = v if v[1] > 0 else -v; s = -math.degrees(math.atan2(v[0], v[1]))
    if s: c, d = math.cos(math.radians(s)), math.sin(math.radians(s)); pos = pos @ np.array([[c, 0, d], [0, 1, 0], [-d, 0, c]]).T; lo, hi = pos.min(0), pos.max(0); pos -= [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]
    raw = small(pos, col, idx.astype(np.int64)); p2, c2, t2 = big(raw); k = idx.argmax(1); same = np.stack([idx[np.arange(len(idx)), (k + 1 + j) % 3] for j in range(3)], 1); assert (c2 == col).all() and (t2 == same).all() and np.abs(p2 - pos).max() <= np.ptp(pos, axis=0).max() / TOP, i['key']
    t = thumb(Shape(p2.astype(np.float32), c2, t2.astype(np.int32))); f = io.BytesIO(); Image.fromarray(t).save(f, 'WEBP', quality=82, alpha_quality=85, method=6); return raw, f.getvalue(), [round(float(v), 4) for v in np.ptp(pos, axis=0)]
def main():
    I = json.load(open(OUT / 'final.json')); I.sort(key=lambda i: ([g for g, _ in GROUPS].index(i['group']), i['name'].lower())); credits, rows, tot = [], [], [0, 0]; f = DEST / 'things.zip.part'
    with ProcessPoolExecutor(2) as ex, zipfile.ZipFile(f, 'w') as z:
        def put(name, data, how=zipfile.ZIP_DEFLATED): z.writestr(zipfile.ZipInfo(name, DAY), data, how, 9)
        for i, (raw, pic, size) in zip(I, ex.map(make, I, chunksize=8)):
            c = [i['src'], BY.get(i['by'], i['by']) or SRC[i['src']][0], i['lic']]
            if c not in credits: credits.append(c)
            row = dict(id=i['key'], name=i['name'], group=i['group'], size=size, tris=i['tris'], by=credits.index(c), words=words(i))
            if i.get('y'): row['y'] = i['y']
            if i['heat']: row['heat'] = i['heat']
            rows.append(row); put(f"s/{i['key']}", raw); put(f"p/{i['key']}.webp", pic, zipfile.ZIP_STORED); tot[0] += len(zlib.compress(raw, 9)); tot[1] += len(pic)
        index = dict(version=VERSION, groups=[[g, t, group_words(g, t)] for g, t in GROUPS], sources=SRC, credits=[dict(src=s, by=b, lic=l) for s, b, l in credits], things=rows); put('index.json', json.dumps(index, ensure_ascii=False, separators=(',', ':')))
        put('CREDITS.txt', 'The things in this file were simplified and repacked for AirflowLab from these free collections.\n\n' + '\n'.join(f"{SRC[s][0]} ({SRC[s][1]})\n" + '\n'.join(f"  {b}: {l}" for q, b, l in credits if q == s) + '\n' for s in SRC) + '\nCC BY 4.0: https://creativecommons.org/licenses/by/4.0/\nCC BY 3.0: https://creativecommons.org/licenses/by/3.0/\nCC0: https://creativecommons.org/publicdomain/zero/1.0/\nNASA material is not copyrighted; NASA does not endorse this app.\n')
    data = f.read_bytes(); g = DEST / f'things-{VERSION}.zip'; f.replace(g); print(len(rows), 'things; shapes', round(tot[0] / 1e6, 1), 'MB, pictures', round(tot[1] / 1e6, 1), 'MB, file', round(len(data) / 1e6, 1), 'MB, sha256', hashlib.sha256(data).hexdigest()); json.dump(dict(size=len(data), sha256=hashlib.sha256(data).hexdigest(), count=len(rows)), open(DEST / 'things.json', 'w')); (DEST / 'index.json').write_text(json.dumps(index, ensure_ascii=False))
if __name__ == '__main__': main()
