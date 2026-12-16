"""tree_lods.json + tree_lods.bin : LOD1/LOD2 geometry for Tree_01..05 (vertex clustering of the original GLBs).
Only geometry is stored; the client re-uses the LOD0 materials/textures. Run from tools/: SRC=.. python3 gen_tree_lods.py"""
import os, json, struct
import numpy as np
SRC = os.environ.get('SRC', '..')
FRAC = {1: (1 / 11.0, 1 / 34.0), 2: (1 / 6.5, 1 / 15.0)}   # (foliage, bark) cluster cell size relative to the tree's largest dimension
TREE_K = [1.0, 1.0, 1.0, 0.6, 0.6]                          # small models keep more detail


def read_glb(p):
    b = open(p, 'rb').read(); off = 12; J = BIN = None
    while off < len(b):
        l, t = struct.unpack('<II', b[off:off + 8])
        if t == 0x4E4F534A: J = json.loads(b[off + 8:off + 8 + l])
        elif t == 0x004E4942: BIN = b[off + 8:off + 8 + l]
        off += 8 + l
    return J, BIN


def acc(J, B, i):
    a = J['accessors'][i]; bv = J['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]; dt = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(B, dtype=dt, count=a['count'] * n, offset=off).reshape(-1, n).astype(np.float64 if dt == '<f4' else np.int64)


def simplify(pos, nor, uv, col, idx, cell):
    key = np.floor((pos - pos.min(0)) / cell).astype(np.int64)
    k = key[:, 0] * 1_000_003 + key[:, 1] * 1009 + key[:, 2]
    uniq, inv = np.unique(k, return_inverse=True); n = len(uniq)
    cnt = np.bincount(inv, minlength=n).astype(float)[:, None]
    def avg(a):
        out = np.zeros((n, a.shape[1])); np.add.at(out, inv, a); return out / cnt
    P, Nn, U, C = avg(pos), avg(nor), avg(uv), avg(col)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
    tri = inv[idx.reshape(-1, 3)]
    keep = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri = tri[keep]
    # drop duplicate triangles (same vertex set)
    s = np.sort(tri, axis=1); _, first = np.unique(s, axis=0, return_index=True); tri = tri[np.sort(first)]
    used = np.unique(tri); remap = -np.ones(n, np.int64); remap[used] = np.arange(len(used))
    return P[used], Nn[used], U[used], C[used], remap[tri].reshape(-1)


manifest = dict(v=1, trees=[]); blob = bytearray(); report = []
def put(arr, dt):
    global blob
    while len(blob) % 4: blob += b'\0'
    off = len(blob); blob += np.ascontiguousarray(arr.astype(dt)).tobytes(); return off
for t in range(1, 6):
    J, B = read_glb(f'{SRC}/Tree_0{t}.glb')
    prims = J['meshes'][0]['primitives']; entry = {}
    dims = []
    for pr in prims: p = acc(J, B, pr['attributes']['POSITION']); dims.append(p.max(0) - p.min(0))
    big = float(np.max(dims))
    base_tris = sum(len(acc(J, B, pr['indices'])) // 3 for pr in prims)
    row = [t, base_tris]
    for l, f in FRAC.items():
        parts = []; tris = 0
        for pi, pr in enumerate(prims):
            pos = acc(J, B, pr['attributes']['POSITION']); nor = acc(J, B, pr['attributes']['NORMAL']); uv = acc(J, B, pr['attributes']['TEXCOORD_0'])
            col = acc(J, B, pr['attributes']['COLOR_0']); idx = acc(J, B, pr['indices']).reshape(-1)
            P, Nn, U, C, I = simplify(pos, nor, uv, col, idx, big * f[0 if pi == 1 else 1] * TREE_K[t - 1])
            parts.append(dict(nv=len(P), ni=len(I), pos=put(P, '<f4'), nor=put(Nn, '<f4'), uv=put(U, '<f4'), col=put(C, '<f4'), idx=put(I, '<u2')))
            tris += len(I) // 3
        entry[str(l)] = parts; row.append(tris)
    manifest['trees'].append(entry); report.append(row)
while len(blob) % 4: blob += b'\0'
json.dump(manifest, open(f'{SRC}/tree_lods.json', 'w'), separators=(',', ':')); open(f'{SRC}/tree_lods.bin', 'wb').write(bytes(blob))
print('tree  LOD0 tris  LOD1 tris  LOD2 tris'); [print(f'{r[0]:>4} {r[1]:>10} {r[2]:>10} {r[3]:>10}   ({100*r[2]/r[1]:.0f}% / {100*r[3]/r[1]:.0f}%)') for r in report]
print('tree_lods.bin', len(blob) // 1024, 'KB')

# ---- visual check: front silhouettes, LOD0 | LOD1 | LOD2 ----
from PIL import Image, ImageDraw
def tris_of(parts_pos, parts_idx, parts_nor):
    out = []
    for P, I, Nn in zip(parts_pos, parts_idx, parts_nor):
        T = I.reshape(-1, 3)
        for tri in T: out.append((P[tri], Nn[tri].mean(0)))
    return out
img = Image.new('RGB', (3 * 300, 5 * 330), (190, 215, 235)); d = ImageDraw.Draw(img)
for t in range(1, 6):
    J, B = read_glb(f'{SRC}/Tree_0{t}.glb'); prims = J['meshes'][0]['primitives']
    sets = [[(acc(J, B, pr['attributes']['POSITION']), acc(J, B, pr['indices']).reshape(-1), acc(J, B, pr['attributes']['NORMAL']), pi) for pi, pr in enumerate(prims)]]
    for l in (1, 2):
        ss = []
        for pi, pt in enumerate(manifest['trees'][t - 1][str(l)]):
            g = lambda o, n, dt, c: np.frombuffer(bytes(blob), dtype=dt, count=n * c, offset=o).reshape(-1, c).astype(float)
            ss.append((g(pt['pos'], pt['nv'], '<f4', 3), np.frombuffer(bytes(blob), dtype='<u2', count=pt['ni'], offset=pt['idx']).astype(int), g(pt['nor'], pt['nv'], '<f4', 3), pi))
        sets.append(ss)
    H = max(p.max(0)[1] for p, _, _, _ in sets[0]); scale = 300 / (H * 1.05)
    for li, ss in enumerate(sets):
        ox = li * 300 + 150; oy = (t - 1) * 330 + 320
        tl = []
        for P, I, Nn, pi in ss:
            for tri in I.reshape(-1, 3): tl.append((P[tri][:, 2].mean(), P[tri], Nn[tri].mean(0), pi))
        tl.sort(key=lambda x: x[0])
        for _, tri, n, pi in tl:
            sh = 0.55 + 0.45 * max(0, float(n @ np.array([0.4, 0.8, 0.45])) / (np.linalg.norm(n) + 1e-9))
            c = (int(95 * sh), int(60 * sh), int(35 * sh)) if pi == 0 else (int(70 * sh), int(140 * sh), int(60 * sh))
            d.polygon([(ox + p[0] * scale, oy - p[1] * scale) for p in tri], fill=c)
img.save(f'{SRC}/out_v2/preview_tree_lods.png')
