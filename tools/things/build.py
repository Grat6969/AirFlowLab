"""Turns every chosen model into the app's own small form, with a picture. Results are kept in lib/out so a rerun only does what changed."""
import sys, json, os, struct, zlib, time, hashlib, traceback
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from shapes import *
OUT = Path('/home/claude/lib/out'); (OUT / 'bin').mkdir(parents=True, exist_ok=True); (OUT / 'png').mkdir(exist_ok=True)
def pack(s):
    lo, hi = s.pos.min(0), s.pos.max(0); d = np.maximum(hi - lo, 1e-9); q = np.round((s.pos - lo) / d * 65535).astype('<u2'); n, m = len(s.pos), len(s.idx)
    return b'AFT1' + struct.pack('<II6f', n, m, *lo, *hi) + q.T.tobytes() + s.col.T.tobytes() + s.idx.reshape(-1).astype('<u2' if n < 65536 else '<u4').tobytes()
def one(job):
    key = job['key']
    try:
        s = job['read'](job) if callable(job['read']) else READ[job['read']](job); s = thin(s, job.get('tris', 5000)); s.stand(longest=job.get('longest'), size=job.get('size')); raw = pack(s); t = thumb(s, az=job.get('az', -32), el=job.get('el', 18)); (OUT / 'bin' / (key + '.bin')).write_bytes(raw); cv2.imwrite(str(OUT / 'png' / (key + '.png')), t[..., [2, 1, 0, 3]]); return key, dict(size=[round(float(v), 4) for v in s.size], tris=len(s.idx), verts=len(s.pos), bytes=len(zlib.compress(raw, 6)))
    except Exception as e: return key, dict(err=f'{type(e).__name__}: {e}'[:160], at=traceback.format_exc().splitlines()[-3].strip()[:120])
def poly(j):
    s = read_gltf(j['path'], pose='Idle'); return s.turn(j['turn']) if 'turn' in j else s
READ = dict(poly=poly)
def run(jobs, name, procs=2):
    t = time.time(); done = {}
    with ProcessPoolExecutor(procs) as ex:
        for k, r in ex.map(one, jobs, chunksize=8): done[k] = r
    json.dump(done, open(OUT / f'{name}.json', 'w')); bad = {k: v for k, v in done.items() if 'err' in v}; print(name, len(done), 'in', round(time.time() - t), 's; failed', len(bad), list(bad.items())[:6]); ok = [v for v in done.values() if 'err' not in v]; print('  compressed', round(sum(v['bytes'] for v in ok) / 1e6, 1), 'MB, median', int(np.median([v['bytes'] for v in ok])), 'bytes'); return done
def sheets(jobs, done, name, per=126, cols=14):
    items = [(j, cv2.imread(str(OUT / 'png' / (j['key'] + '.png')), cv2.IMREAD_UNCHANGED)[..., [2, 1, 0, 3]]) for j in jobs if 'err' not in done[j['key']]]
    for k in range(0, len(items), per): sheet([(t, f"{j['name']}\n{max(done[j['key']]['size']):.2f} m") for j, t in items[k:k + per]], f'/tmp/look/{name}_{k // per}.jpg', cols=cols, px=132)
    return -(-len(items) // per)
if __name__ == '__main__':
    import poly_rules; rows = {r[1]: r[0] for r in json.load(open('/home/claude/lib/polyfork.json'))}; jobs = []
    for i in poly_rules.items(): jobs.append(dict(key='pf-' + i['id'], read='poly', path=f"/home/claude/lib/src/npm/pengcut-models-{rows[i['id']]}/package/glb/{i['id']}.glb", name=i['name'], group=i['group'], longest=i['longest'], tris=6000))
    done = run(jobs, 'poly'); import collections; by = collections.defaultdict(list)
    for j in jobs: by[j['group']].append(j)
    for g, l in by.items(): print(g, len(l), 'sheets', sheets(l, done, 'pf_' + g))
