"""Reads 3D models (GLB, glTF, OBJ) into one simple form, sizes them, thins them out and draws small pictures."""
import base64, ctypes, io, json, math, os, struct
from pathlib import Path
import cv2, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
LIB = ctypes.CDLL(str(Path(__file__).with_name('libshapes.so')))
F = np.ctypeslib.ndpointer(np.float32, flags='C'); I = np.ctypeslib.ndpointer(np.int32, flags='C'); U = np.ctypeslib.ndpointer(np.uint8, flags='C')
LIB.weld.argtypes = [F, ctypes.c_int, ctypes.c_float, I]; LIB.normals.argtypes = [F, ctypes.c_int, I, ctypes.c_int, ctypes.c_float, F]; LIB.draw.argtypes = [F, U, I, ctypes.c_int, F, F, F, ctypes.c_int, ctypes.c_int, F]
MATTE, GLASS, METAL, GLOW = 0, 1, 2, 3
def lin(c): return np.power(np.clip(c, 0, 1), 2.2)
def srgb(c): return np.power(np.clip(c, 0, 1), 1 / 2.2)

class Shape:
    """pos (n,3) metres, col (n,4) r g b finish, idx (m,3)"""
    def __init__(s, pos, col, idx): s.pos = np.ascontiguousarray(pos, np.float32).reshape(-1, 3); s.col = np.ascontiguousarray(col, np.uint8).reshape(-1, 4); s.idx = np.ascontiguousarray(idx, np.int32).reshape(-1, 3)
    @property
    def size(s): return s.pos.max(0) - s.pos.min(0)
    def turn(s, R): s.pos = np.ascontiguousarray(s.pos @ np.asarray(R, np.float32).T, np.float32); return s
    def stand(s, longest=None, size=None):
        """on the floor, centred; longest side or (w, h, d) in metres"""
        lo, hi = s.pos.min(0), s.pos.max(0); d = np.maximum(hi - lo, 1e-9); k = np.ones(3)
        if size is not None: k = np.asarray(size, float) / d
        elif longest: k = np.full(3, longest / d.max())
        s.pos = np.ascontiguousarray((s.pos - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) * k, np.float32); return s

def join(parts):
    parts = [p for p in parts if len(p.idx)];
    if not parts: raise ValueError('no surfaces')
    n = 0; P, C, T = [], [], []
    for p in parts: P.append(p.pos); C.append(p.col); T.append(p.idx + n); n += len(p.pos)
    return Shape(np.concatenate(P), np.concatenate(C), np.concatenate(T))

class Material:
    def __init__(s, rgb=(.77, .78, .82), tex=None, finish=MATTE, st=None): s.rgb = np.asarray(rgb, float)[:3]; s.tex = tex; s.finish = finish; s.st = st  # rgb linear; tex HxWx4 sRGB uint8

def paint(pos, idx, uv, mat, vcol=None, big=None, budget=6000, tol=20):
    """Bake material and photo into colours at the corners, splitting triangles where the photo has detail."""
    idx = np.asarray(idx, np.int64).reshape(-1, 3)
    if mat.tex is None or uv is None:
        c = np.broadcast_to(mat.rgb, (len(pos), 3)); c = c * vcol[:, :3] if vcol is not None else c; col = np.empty((len(pos), 4), np.uint8); col[:, :3] = np.round(255 * srgb(c)); col[:, 3] = mat.finish; return Shape(pos, col, idx)
    tex = mat.tex; big = big or float((pos.max(0) - pos.min(0)).max()) or 1.0; uv = np.asarray(uv, np.float64)
    if mat.st is not None: uv = uv @ np.asarray(mat.st[0]).T + mat.st[1]
    h, w = tex.shape[:2]; a, b, c = (pos[idx[:, k]] for k in range(3)); area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1).sum(); ua, ub, uc = (uv[idx[:, k]] * [w, h] for k in range(3)); d1, d2 = ub - ua, uc - ua; apx = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
    step = big / 70; px = math.sqrt(apx / area) * step if area > 0 else 1
    if px > 2: f = max(1 / px * 1.2, 4 / min(h, w)); tex = cv2.resize(tex, (max(2, round(w * f)), max(2, round(h * f))), interpolation=cv2.INTER_AREA) if f < 1 else tex
    h, w = tex.shape[:2]; T = tex[..., :3].astype(np.float32)
    def look(q):
        x = (q[:, 0] % 1.0) * w - 0.5; y = (q[:, 1] % 1.0) * h - 0.5; x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]; x1 = (x0 + 1) % w; y1 = (y0 + 1) % h; x0 %= w; y0 %= h
        return (T[y0, x0] * (1 - fx) + T[y0, x1] * fx) * (1 - fy) + (T[y1, x0] * (1 - fx) + T[y1, x1] * fx) * fy
    P = pos[idx].astype(np.float64); Q = uv[idx]; V = None if vcol is None else vcol[idx][..., :3]; done_P, done_Q, done_V = [], [], []
    for level in range(6):  # triangles whose middle looks different from what the corners say get split in four
        total = sum(map(len, done_P)) + len(P); K = look(Q.reshape(-1, 2)).reshape(-1, 3, 3); mids = [(0, 1), (1, 2), (2, 0)]; err = np.zeros(len(P)); edge = np.max([np.linalg.norm(P[:, i] - P[:, j], axis=1) for i, j in mids], axis=0)
        for i, j in mids: err = np.maximum(err, np.abs(look((Q[:, i] + Q[:, j]) / 2) - (K[:, i] + K[:, j]) / 2).max(1))
        err = np.maximum(err, np.abs(look(Q.mean(1)) - K.mean(1)).max(1)); go = (err > tol) & (edge > step)
        if edge.size: go |= (edge > 12 * step) & (np.ptp(T.reshape(-1, 3), axis=0).max() > 2 * tol) & (level < 3)
        room = (budget - total) // 3
        if room <= 0 or not go.any(): break
        if go.sum() > room: score = np.where(go, err * edge * edge, -1); keep = np.argsort(-score)[:room]; go = np.zeros(len(P), bool); go[keep] = True
        done_P.append(P[~go]); done_Q.append(Q[~go]); S, R = P[go], Q[go]; mp = [(S[:, i] + S[:, j]) / 2 for i, j in mids]; mq = [(R[:, i] + R[:, j]) / 2 for i, j in mids]
        P = np.concatenate([np.stack(t, 1) for t in ((S[:, 0], mp[0], mp[2]), (mp[0], S[:, 1], mp[1]), (mp[2], mp[1], S[:, 2]), (mp[0], mp[1], mp[2]))]); Q = np.concatenate([np.stack(t, 1) for t in ((R[:, 0], mq[0], mq[2]), (mq[0], R[:, 1], mq[1]), (mq[2], mq[1], R[:, 2]), (mq[0], mq[1], mq[2]))])
        if V is not None: done_V.append(V[~go]); Z = V[go]; mv = [(Z[:, i] + Z[:, j]) / 2 for i, j in mids]; V = np.concatenate([np.stack(t, 1) for t in ((Z[:, 0], mv[0], mv[2]), (mv[0], Z[:, 1], mv[1]), (mv[2], mv[1], Z[:, 2]), (mv[0], mv[1], mv[2]))])
    P = np.concatenate(done_P + [P]).reshape(-1, 3); Q = np.concatenate(done_Q + [Q]).reshape(-1, 2); c = lin(look(Q) / 255) * mat.rgb
    if V is not None: c = c * np.concatenate(done_V + [V]).reshape(-1, 3)
    col = np.empty((len(P), 4), np.uint8); col[:, :3] = np.round(255 * srgb(c)); col[:, 3] = mat.finish; return Shape(P, col, np.arange(len(P)))

# ---------- readers ----------
def picture(data):
    im = Image.open(io.BytesIO(data) if isinstance(data, (bytes, bytearray)) else data); return np.asarray(im.convert('RGBA'))
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4, MAT2=4, MAT3=9, MAT4=16)
def read_gltf(path, skip=None, budget=6000, only=None, pose=None, opaque=False, washed=False):
    path = Path(path); raw = path.read_bytes(); blob = None
    if raw[:4] == b'glTF':
        o = 12
        while o < len(raw):
            n, t = struct.unpack_from('<I4s', raw, o)
            if t == b'JSON': J = json.loads(raw[o + 8:o + 8 + n])
            elif t == b'BIN\0': blob = raw[o + 8:o + 8 + n]
            o += 8 + n
    else: J = json.loads(raw)
    if 'EXT_meshopt_compression' in J.get('extensionsRequired', []): raise ValueError('compressed')
    def uri(u): return base64.b64decode(u.split(',', 1)[1]) if u.startswith('data:') else (path.parent / __import__('urllib.parse').parse.unquote(u)).read_bytes()
    bufs = [uri(b['uri']) if 'uri' in b else blob for b in J.get('buffers', [])]
    def acc(i):
        a = J['accessors'][i]; dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]; out = np.zeros((a['count'], n), dt)
        if 'bufferView' in a:
            v = J['bufferViews'][a['bufferView']]; st = v.get('byteStride') or n * dt.itemsize; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); b = bufs[v['buffer']]
            out = np.frombuffer(b, dt, a['count'] * n, o).reshape(-1, n) if st == n * dt.itemsize else np.stack([np.frombuffer(b, dt, n, o + k * st) for k in range(a['count'])])
        if 'sparse' in a:
            s = a['sparse']; out = out.copy(); iv, vv = J['bufferViews'][s['indices']['bufferView']], J['bufferViews'][s['values']['bufferView']]; ix = np.frombuffer(bufs[iv['buffer']], CT[s['indices']['componentType']], s['count'], iv.get('byteOffset', 0) + s['indices'].get('byteOffset', 0)); out[ix] = np.frombuffer(bufs[vv['buffer']], dt, s['count'] * n, vv.get('byteOffset', 0) + s['values'].get('byteOffset', 0)).reshape(-1, n)
        return out.astype(np.float64) / np.iinfo(dt).max if a.get('normalized') else out
    pics = {}
    def tex(t):
        if t is None: return None
        q = J['textures'][t['index']]; i = q.get('source', (q.get('extensions', {}).get('EXT_texture_webp') or {}).get('source'))
        if i is None: return None
        if i not in pics:
            im = J['images'][i]
            try: pics[i] = picture(uri(im['uri']) if 'uri' in im else bytes(bufs[J['bufferViews'][im['bufferView']]['buffer']][J['bufferViews'][im['bufferView']].get('byteOffset', 0):][:J['bufferViews'][im['bufferView']]['byteLength']]))
            except Exception: pics[i] = None
        return pics[i]
    mats = []
    for m in J.get('materials', []):
        p = m.get('pbrMetallicRoughness', {}); x = m.get('extensions', {}); sg = x.get('KHR_materials_pbrSpecularGlossiness'); f = (sg or {}).get('diffuseFactor') or p.get('baseColorFactor', [1, 1, 1, 1]); t = (sg or {}).get('diffuseTexture') or p.get('baseColorTexture'); T = tex(t); e = np.asarray(m.get('emissiveFactor', [0, 0, 0]), float) * x.get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1); fin = MATTE; rgb = f[:3]
        if washed and T is None: rgb = [max(0, v) ** 2.2 for v in rgb]  # colours were saved without the curve they need
        if opaque: x = {k: v for k, v in x.items() if 'transmission' not in k}; rgb = [1, 1, 1] if T is not None else [min(1, 1.35 * v) for v in rgb]
        if (m.get('alphaMode') == 'BLEND' and f[3] < 0.8) or x.get('KHR_materials_transmission', {}).get('transmissionFactor', 0) > 0.4: fin = GLASS
        elif e.max() > 0.35 and m.get('emissiveTexture') is None: fin = GLOW; rgb = np.clip(e / max(1, e.max()), 0, 1) if np.max(f[:3]) < 0.05 or T is None else rgb
        elif p.get('metallicFactor', 1 if p and 'metallicRoughnessTexture' not in p and not sg else 0) > 0.6 and 'metallicRoughnessTexture' not in p and 'metallicFactor' in p: fin = METAL
        st = None; tt = (t or {}).get('extensions', {}).get('KHR_texture_transform')
        if tt: r = tt.get('rotation', 0); sx, sy = tt.get('scale', [1, 1]); st = (np.array([[math.cos(r) * sx, math.sin(r) * sy], [-math.sin(r) * sx, math.cos(r) * sy]]), np.asarray(tt.get('offset', [0, 0]), float))
        mats.append(Material(rgb, T, fin, st)); mats[-1].name = m.get('name', ''); mats[-1].set = (t or {}).get('texCoord', 0); mats[-1].hide = m.get('alphaMode') == 'BLEND' and f[3] < 0.02
    def local(n):
        if 'matrix' in n: return np.array(n['matrix'], float).reshape(4, 4).T
        x, y, z, w = n.get('rotation', [0, 0, 0, 1]); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]); M = np.eye(4); M[:3, :3] = R * np.array(n.get('scale', [1, 1, 1])); M[:3, 3] = n.get('translation', [0, 0, 0]); return M
    if pose:  # stand the way the first moment of this movement shows it
        an = next((q for q in J.get('animations', []) if pose.lower() in q.get('name', '').lower()), None)
        if an:
            for ch in an['channels']:
                sm = an['samplers'][ch['sampler']]; i = ch['target'].get('node'); p = ch['target']['path']
                if i is None or p == 'weights': continue
                v = acc(sm['output']).astype(float); v = v[1 if sm.get('interpolation') == 'CUBICSPLINE' else 0]; n = J['nodes'][i]
                if 'matrix' in n: M = np.array(n.pop('matrix'), float).reshape(4, 4).T; n['translation'] = M[:3, 3].tolist()
                n[p] = v.tolist()
    out = []; plain = Material((1, 1, 1)); plain.set = 0; plain.hide = False
    world = {}; todo = [(i, np.eye(4)) for i in (J['scenes'][J.get('scene', 0)]['nodes'] if J.get('scenes') else range(len(J['nodes'])))]; order = []
    while todo:
        i, M = todo.pop(); n = J['nodes'][i]; W = M @ local(n); world[i] = W; order.append(i); todo += [(c, W) for c in n.get('children', [])]
    for i in order:
        n = J['nodes'][i]
        if 'mesh' not in n or (skip and skip(n.get('name', ''))) or (only and not only(n.get('name', ''))): continue
        W = world[i]; sk = J['skins'][n['skin']] if 'skin' in n else None
        for p in J['meshes'][n['mesh']]['primitives']:
            if p.get('mode', 4) not in (4, 5, 6) or 'POSITION' not in p['attributes']: continue
            at = p['attributes']; md = p.get('mode', 4); dr = p.get('extensions', {}).get('KHR_draco_mesh_compression')
            if dr:
                import DracoPy
                v = J['bufferViews'][dr['bufferView']]; D = DracoPy.decode(bytes(bufs[v['buffer']][v.get('byteOffset', 0):][:v['byteLength']])); ix = np.asarray(D.faces, np.int64).reshape(-1); md = 4
                def acc2(name):
                    q = D.get_attribute_by_unique_id(dr['attributes'][name])['data']; a = J['accessors'][at[name]]; q = np.asarray(q).reshape(-1, NC[a['type']]); return q.astype(np.float64) / np.iinfo(q.dtype).max if a.get('normalized') and q.dtype.kind in 'iu' else q.astype(np.float64)
            else: acc2 = lambda name: acc(at[name]); ix = acc(p['indices']).reshape(-1).astype(np.int64) if 'indices' in p else None
            pos = acc2('POSITION').astype(np.float64)
            if ix is None: ix = np.arange(len(pos))
            if md == 5: a = np.arange(len(ix) - 2); ix = np.stack([ix[a], np.where(a % 2, ix[a + 2], ix[a + 1]), np.where(a % 2, ix[a + 1], ix[a + 2])], 1)
            elif md == 6: ix = np.stack([np.full(len(ix) - 2, ix[0]), ix[1:-1], ix[2:]], 1)
            else: ix = ix[:len(ix) // 3 * 3].reshape(-1, 3)
            if sk and 'JOINTS_0' in at:  # standing the way the file shows it, not the way it was modelled
                jn = acc2('JOINTS_0').astype(int); wt = acc2('WEIGHTS_0').astype(float); wt /= np.maximum(wt.sum(1, keepdims=True), 1e-9); B = acc(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1) if 'inverseBindMatrices' in sk else np.tile(np.eye(4), (len(sk['joints']), 1, 1)); G = np.stack([world.get(j, np.eye(4)) @ B[k] for k, j in enumerate(sk['joints'])]); h = np.c_[pos, np.ones(len(pos))]; pos = np.einsum('nk,nkij,nj->ni', wt, G[jn], h)[:, :3]; flip = False
            else: pos = pos @ W[:3, :3].T + W[:3, 3]; flip = np.linalg.det(W[:3, :3]) < 0
            if flip: ix = ix[:, ::-1]
            mt = mats[p['material']] if 'material' in p else plain
            if mt.hide: continue
            uv = acc2(f'TEXCOORD_{mt.set}').astype(float) if f'TEXCOORD_{mt.set}' in at else None; vc = None
            if 'COLOR_0' in at: vc = acc2('COLOR_0').astype(float)
            out.append((pos, ix, uv, mt, vc))
    if not out: raise ValueError('no surfaces')
    return bake(out, budget)
def bake(parts, budget):
    lo = np.min([p[0][np.unique(p[1])].min(0) for p in parts if len(p[1])], 0); hi = np.max([p[0][np.unique(p[1])].max(0) for p in parts if len(p[1])], 0); big = float((hi - lo).max()); n = sum(len(p[1]) for p in parts); ar = [np.linalg.norm(np.cross(p[0][p[1][:, 1]] - p[0][p[1][:, 0]], p[0][p[1][:, 2]] - p[0][p[1][:, 0]]), axis=1).sum() if p[3].tex is not None else 0 for p in parts]; tot = sum(ar) or 1
    return join([paint(p[0], p[1], p[2], p[3], p[4], big, max(len(p[1]), int(len(p[1]) + max(0, budget - n) * a / tot)) if a else 0) for p, a in zip(parts, ar) if len(p[1])])

def read_mtl(path, mats, names=None):
    cur = None
    for l in open(path, encoding='latin-1'):
        f = l.split(None, 1)
        if len(f) < 2: continue
        k, v = f[0], f[1].strip()
        if k == 'newmtl': cur = mats.setdefault(v, Material()); cur.name = v; cur.alpha = 1; cur.ke = 0
        elif cur is None: continue
        elif k == 'Kd': cur.rgb = lin(np.array(v.split()[:3], float))
        elif k == 'Ke': cur.ke = max(map(float, v.split()[:3]))
        elif k == 'd': cur.alpha = float(v.split()[-1])
        elif k == 'Tr' and cur.alpha == 1: cur.alpha = 1 - float(v.split()[-1])
        elif k == 'map_Kd':
            q = Path(path).parent / v.split()[-1] if not (Path(path).parent / v).exists() else Path(path).parent / v
            if q.exists():
                try: cur.tex = picture(q); cur.rgb = np.ones(3)
                except Exception: pass
    for m in mats.values():
        if getattr(m, 'alpha', 1) < 0.75: m.finish = GLASS
def read_obj(path, budget=6000, skip=None):
    path = Path(path); V, T, groups, mats, cur, name = [], [], {}, {}, None, ''
    for l in open(path, encoding='latin-1'):
        if l.startswith('v '): V.append(l.split()[1:4])
        elif l.startswith('vt '): T.append(l.split()[1:3])
        elif l.startswith('f '):
            f = [q.split('/') for q in l.split()[1:]]; a = [(int(q[0]) - 1 if int(q[0]) > 0 else len(V) + int(q[0]), (int(q[1]) - 1 if int(q[1]) > 0 else len(T) + int(q[1])) if len(q) > 1 and q[1] else -1) for q in f]; g = groups.setdefault(cur, [])
            for i in range(1, len(a) - 1): g.append((a[0], a[i], a[i + 1]))
        elif l.startswith('usemtl'): cur = l.split(None, 1)[1].strip() if len(l.split(None, 1)) > 1 else None
        elif l.startswith('mtllib'):
            for nm in {l.split(None, 1)[1].strip(), *l.split()[1:]}:
                if (path.parent / nm).exists(): read_mtl(path.parent / nm, mats)
    V = np.array(V, float); T = np.array([(float(a), 1 - float(b)) for a, b in T]) if T else None; out = []; missing = set()
    for k, g in groups.items():
        if skip and skip(k or ''): continue
        a = np.array(g); key, inv = np.unique(a.reshape(-1, 2), axis=0, return_inverse=True); m = mats.get(k)
        if m is None: missing.add(k); m = Material(NAMED.get((k or '').lower(), (.55, .55, .56)), None, GLASS if 'glass' in (k or '').lower() else MATTE)
        out.append((V[key[:, 0]], inv.reshape(-1, 3), T[key[:, 1]] if T is not None and (key[:, 1] >= 0).all() else None, m, None))
    if not out: raise ValueError('no surfaces')
    s = bake(out, budget); s.missing = missing; return s
NAMED = {k: lin(np.array(v) / 255) for k, v in dict(black=(20, 20, 22), white=(235, 235, 235), flwhite=(235, 235, 235), grey=(128, 128, 128), dkgrey=(70, 70, 74), ltgrey=(190, 190, 190), flltgrey=(190, 190, 190), red=(190, 30, 30), blue=(40, 60, 180), green=(40, 140, 60), yellow=(225, 200, 40), brown=(110, 75, 45), dkbrown=(70, 48, 30), wood=(150, 105, 65), chrome=(200, 205, 212), silver=(195, 198, 205), gold=(212, 175, 55), brass=(190, 160, 80), glass=(200, 225, 235)).items()}

# ---------- fewer triangles ----------
def tidy(s):
    """same place and colour: one corner; no empty triangles"""
    big = float(s.size.max()) or 1; w = np.empty(len(s.pos), np.int32); LIB.weld(s.pos, len(s.pos), big * 2e-5, w); key = np.c_[w, s.col.view(np.uint32).reshape(-1, 1).astype(np.int64)]; _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); idx = inv.reshape(-1)[s.idx]; p = s.pos[w[first]]; a, b, c = (w[first][idx[:, k]] for k in range(3)); ok = (a != b) & (b != c) & (a != c); idx = idx[ok]; u, inv = np.unique(idx, return_inverse=True); return Shape(p[u], s.col[first][u], inv.reshape(-1, 3))
from meshoptimizer.simplifier import lib as MO
_p, _z, _f, _u = ctypes.c_void_p, ctypes.c_size_t, ctypes.c_float, ctypes.c_uint
MO.meshopt_simplifyWithAttributes.argtypes = [_p, _p, _z, _p, _z, _z, _p, _z, _p, _z, _p, _z, _f, _u, _p]; MO.meshopt_simplifyWithAttributes.restype = _z
MO.meshopt_simplifySloppy.restype = _z
SLOPPY_LOCK = False
def simplify(out, ix, pos, at, want, err):  # option 8: drop parts too small to see
    w = np.full(at.shape[1], 0.35, np.float32); return MO.meshopt_simplifyWithAttributes(out.ctypes.data, ix.ctypes.data, len(ix), pos.ctypes.data, len(pos), 12, at.ctypes.data, at.shape[1] * 4, w.ctypes.data, at.shape[1], None, want, err, 8, None)
def sloppy(out, ix, pos, want, err):
    MO.meshopt_simplifySloppy.argtypes = [_p, _p, _z, _p, _z, _z] + ([_p] if SLOPPY_LOCK else []) + [_z, _f, _p]; return MO.meshopt_simplifySloppy(out.ctypes.data, ix.ctypes.data, len(ix), pos.ctypes.data, len(pos), 12, *([None] if SLOPPY_LOCK else []), want, err, None)
def thin(s, most, error=0.02):
    s = tidy(s)
    if len(s.idx) <= most: return s
    big = float(s.size.max()); pos = np.ascontiguousarray(s.pos / big, np.float32); at = np.ascontiguousarray(s.col[:, :3] / 255, np.float32); ix = np.ascontiguousarray(s.idx.reshape(-1), np.uint32)
    for e in (error, 0.05, 0.12):
        out = np.zeros_like(ix); n = simplify(out, ix, pos, at, most * 3, e)
        if n <= most * 3 * 1.15: break
    if n > most * 3 * 1.6 or n < 60: out = np.zeros_like(ix); n = sloppy(out, ix, pos, most * 3, 0.08)
    if n < 12: return s
    q = out[:n].astype(np.int64); u, inv = np.unique(q, return_inverse=True); return Shape(s.pos[u], s.col[u], inv.reshape(-1, 3))

# ---------- pictures ----------
def thumb(s, px=192, az=-32, el=18, ss=3, shadow=True):
    W = px * ss; pos = s.pos; c = (pos.max(0) + pos.min(0)) / 2; a, e = math.radians(az), math.radians(el); d = np.array([math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)]); r = np.cross([0, 1, 0], d); r /= np.linalg.norm(r); u = np.cross(d, r); q = pos - c; R = float(np.linalg.norm(q, axis=1).max()) or 1; D = 4.2 * R; x, y, z = q @ r, q @ u, D - q @ d; mx, my = (x / z), (y / z); cx, cy = (mx.max() + mx.min()) / 2, (my.max() + my.min()) / 2; f = 1.80 / max(np.ptp(mx), np.ptp(my), 1e-9)
    V = np.eye(4); V[0, :3], V[1, :3], V[2, :3] = r, u, d; V[:3, 3] = [-r @ c, -u @ c, -d @ c - D]; n, fa = D - 1.5 * R, D + 1.5 * R; P = np.array([[f, 0, f * cx, 0], [0, f, f * cy, 0], [0, 0, -(fa + n) / (fa - n), -2 * fa * n / (fa - n)], [0, 0, -1, 0]]); vp = np.ascontiguousarray(P @ V, np.float32); eye = np.ascontiguousarray(c + D * d, np.float32)
    nor = np.empty(len(s.idx) * 9, np.float32); LIB.normals(s.pos, len(s.pos), s.idx, len(s.idx), float(s.size.max()) * 2e-5, nor); out = np.empty((W, W, 4), np.float32); LIB.draw(s.pos, s.col, s.idx, len(s.idx), nor, vp.reshape(-1), eye, W, W, out.reshape(-1))
    im = cv2.resize(out, (px, px), interpolation=cv2.INTER_AREA); a = im[..., 3:4]; rgb = im[..., :3] / np.maximum(a, 1e-4); rgb = rgb * 1.25; rgb = np.where(rgb > 0.75, 0.75 + (1 - np.exp(-(rgb - 0.75) * 3)) * 0.25, rgb); return np.dstack([np.round(255 * srgb(rgb)), np.round(255 * a[..., 0])]).clip(0, 255).astype(np.uint8)
def sheet(items, path, cols=14, px=150, bg=(38, 42, 52)):
    """items: [(rgba, label)]"""
    from PIL import ImageDraw, ImageFont
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 10); rows = -(-len(items) // cols); im = Image.new('RGB', (cols * px, rows * (px + 26)), bg); g = ImageDraw.Draw(im)
    for k, (t, l) in enumerate(items):
        x, y = k % cols * px, k // cols * (px + 26); q = Image.fromarray(t).resize((px - 8, px - 8), Image.LANCZOS); im.paste(q, (x + 4, y + 2), q)
        for j, w in enumerate(l.split('\n')[:2]): g.text((x + 4, y + px - 5 + 12 * j), w[:25], fill=(225, 228, 235) if not j else (150, 160, 175), font=font)
    im.save(path, quality=86)
