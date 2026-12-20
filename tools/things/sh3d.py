"""The free Sweet Home 3D furniture libraries: names, sizes in cm and categories come with them."""
import re, collections, json, sys
from build import *
import build
ROOT = Path('/home/claude/lib/src/sh3d'); LIC = {'Scopia': 'CC BY 3.0', 'KatorLegaz': 'CC BY 3.0', 'BlendSwap-CC-0': 'CC0', 'BlendSwap-CC-BY': 'CC BY 3.0', 'Reallusion': 'CC BY 3.0'}
def catalog():
    out = []
    for d in LIC:
        t = (ROOT / d / 'PluginFurnitureCatalog.properties').read_text('latin-1'); it = collections.defaultdict(dict)
        for m in re.finditer(r'^(\w+)#(\d+)=(.*)$', t, re.M): it[int(m[2])][m[1]] = re.sub(r'\\u([0-9a-fA-F]{4})', lambda q: chr(int(q[1], 16)), m[3]).strip()
        for n, v in sorted(it.items()): out.append(dict(v, lib=d, n=n))
    return out
def read(j):
    p = Path(j['path']); s = read_obj(p) if p.suffix.lower() == '.obj' else read_gltf(p)
    if j.get('rot'): R = np.array([float(q) for q in j['rot'].split()]).reshape(3, 3); s.turn(R)
    return s
build.READ['sh3d'] = read
def jobs():
    out = []
    for v in catalog():
        f = ROOT / v['lib'] / v['model'].lstrip('/'); key = 'sh-' + re.sub(r'[^a-z0-9]+', '-', (v['lib'][:2] + v['lib'][-2:] + '-' + Path(v['model']).stem).lower()).strip('-')
        out.append(dict(key=key, read='sh3d', path=str(f), rot=v.get('modelRotation'), name=v['name'], group=v['category'], size=[float(v[k]) / 100 for k in ('width', 'height', 'depth')], y=float(v.get('elevation', 0)) / 100, by=v.get('creator', ''), lic=LIC[v['lib']], lib=v['lib'], tags=v.get('tags', ''), tris=7000))
    seen = {}
    for j in out: seen[j['key']] = seen.get(j['key'], 0) + 1; j['key'] += '' if seen[j['key']] == 1 else f"-{seen[j['key']]}"
    return out
if __name__ == '__main__':
    J = jobs(); print(len(J), collections.Counter(Path(j['path']).suffix for j in J), 'missing files', [j['path'] for j in J if not Path(j['path']).exists()][:5]); print('rotated', sum(1 for j in J if j['rot'])); done = run(J, 'sh3d')
    from dense import dense; dense([j for j in J if 'err' not in done[j['key']]], done, 'sh')
