"""Google's scanned household items, CC BY 4.0. Files are z-up in metres."""
from build import *
import build, math, re
R = Path('/home/claude/lib/src/git/gso/models'); SPIN = {}
def read(j):
    p = Path(j['path']); V, T, f = [], [], []
    for l in open(p / 'model.obj'):
        if l.startswith('v '): V.append(l.split()[1:4])
        elif l.startswith('vt '): T.append(l.split()[1:3])
        elif l.startswith('f '): a = [tuple(int(q) - 1 for q in s.split('/')[:2]) for s in l.split()[1:]]; f += [(a[0], a[i], a[i + 1]) for i in range(1, len(a) - 1)]
    V = np.array(V, float)[:, [0, 2, 1]] * [1, 1, -1]; T = np.array(T, float); T[:, 1] = 1 - T[:, 1]; a = np.array(f); key, inv = np.unique(a.reshape(-1, 2), axis=0, return_inverse=True); tex = picture(p / 'texture.png'); s = paint(V[key[:, 0]], inv.reshape(-1, 3), T[key[:, 1]], Material((1, 1, 1), tex), big=float(np.ptp(V, axis=0).max()), budget=len(f), tol=1e9)
    if j.get('spin'): c, d = math.cos(math.radians(j['spin'])), math.sin(math.radians(j['spin'])); s.turn([[c, 0, d], [0, 1, 0], [-d, 0, c]])
    return s
build.READ['gso'] = read
def jobs():
    out, seen = [], set()
    for l in open(Path(__file__).parent / 'gso_pick.txt', encoding='utf8'):
        i, n, g, m = l.rstrip('\n').split('|')
        if i in seen or not (R / i / 'model.obj').exists() or not (R / i / 'texture.png').exists(): continue
        seen.add(i); out.append(dict(key='gs-' + re.sub(r'[^a-z0-9]+', '-', i.lower()).strip('-')[:44], read='gso', path=str(R / i), name=n, group=g, longest=float(m) if m else None, spin=SPIN.get(i, 0), tris=8000 if m else 5000, by='Google Research', lic='CC BY 4.0'))
    return out
if __name__ == '__main__':
    J = jobs(); done = run(J, 'gso'); sheet([(cv2.imread(str(OUT / 'png' / (j['key'] + '.png')), cv2.IMREAD_UNCHANGED)[..., [2, 1, 0, 3]], j['name'] + '\n' + ' '.join(f"{v:.2f}" for v in done[j['key']]['size'])) for j in J if 'err' not in done[j['key']]], '/tmp/look/gso.jpg', cols=14, px=130)
