"""Generates trees2_Tree_01..05.bin (same record layout as the originals:
float32 x, y(ground), z, rotation, scale, variation) for the 8192x8192 world.

Density follows the zone map modulated by smooth noise (groves, clearings), plus roadside
trees, trees around plots and small groves around the village. Trees keep clear of roads,
plot interiors (+ margin), the village centre, water and steep ground.
Run: SRC=. OUT=./out_v2 python3 tools/gen_trees_v2.py
"""
import os, json, math
import numpy as np
from scipy.ndimage import zoom
from scipy.spatial import cKDTree
from worldlib import *

OUT = os.environ.get('OUT', './out_v2')
rs = np.random.RandomState(2468)
RADIUS = np.array([0.45, 0.6, 0.4, 0.12, 0.35])          # shared/world.ts TREE_INFO
R_VILLAGE = 330.0
plots = json.load(open(f'{OUT}/world_plots_v2.json'))
roads = json.load(open(f'{OUT}/world_roads_v2.json'))['roads']
vx, vz = VILLAGE


def noise(cells, seed, n=NZ):
    r = np.random.RandomState(seed); g = r.rand(cells + 3, cells + 3)
    z = zoom(g, (n / cells, n / cells), order=3, mode='reflect')[:n, :n]
    return (z - z.min()) / (z.max() - z.min())


# ---------------- density (trees per m2) on the 8 u zone grid ----------------
cs = (np.arange(NZ) + 0.5) * 8 - HALF
CXg, CZg = np.meshgrid(cs, cs)
H8 = base(CXg, CZg); SL8 = slope_at(CXg, CZg)
n1 = noise(24, 1); n2 = noise(60, 2); n3 = noise(10, 3)
dens = np.zeros((NZ, NZ))
forest = Z == 1
dens[forest] = (1 / 150) * (0.35 + 1.5 * n1[forest]) * (n2[forest] > 0.18)           # dense woods with clearings
wild = (Z == 0)
cluster = np.clip((n1 - 0.52) * 5, 0, 1) * (0.4 + n2)                                   # groves
dens[wild] = (1 / 900) * cluster[wild] + (1 / 6000)
mount = Z == 2
dens[mount] = (1 / 2200) * (H8[mount] < 340) * (0.3 + n3[mount])
dens[Z == 4] = 1 / 14000                                                               # farmland: nearly open
dens[Z == 3] = 1 / 3000
dens[(Z == 5) | (Z == 6)] = 0
dens[H8 < SEA + 1.5] = 0
dens[SL8 > 0.55] *= 0.2
dens[(np.abs(CXg) > HALF - 40) | (np.abs(CZg) > HALF - 40)] = 0
lam = dens * 64.0
cnt = rs.poisson(lam)
ci, cj = np.nonzero(cnt)
rep = cnt[ci, cj]
ii = np.repeat(ci, rep); jj = np.repeat(cj, rep)
px = -HALF + (jj + rs.rand(len(ii))) * 8.0
pz = -HALF + (ii + rs.rand(len(ii))) * 8.0
zone = Z[ii, jj]
print('zone candidates', len(px))

# ---------------- extras: roadside, around plots, village groves ----------------
ex, ez, ezone = [], [], []
for r in roads:
    a = np.array(r['p']).reshape(-1, 2)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
    for s in np.arange(10, d[-1] - 10, 18.0):
        if rs.rand() > 0.38: continue
        k = int(np.searchsorted(d, s)); k = min(k, len(a) - 2)
        t = a[k + 1] - a[k]; t = t / (np.hypot(*t) + 1e-9); nrm = np.array([-t[1], t[0]]) * rs.choice([-1, 1])
        off = r['w'] / 2 + 4.5 + rs.exponential(4.5)
        q = a[k] + nrm * off + t * rs.uniform(-6, 6)
        ex.append(q[0]); ez.append(q[1]); ezone.append(-1)
for p in plots:
    P = np.array(p['poly']); bp = boundary_pts(P, 11.0); c = P.mean(axis=0)
    for b in bp:
        if rs.rand() > 0.33: continue
        v = b - c; v /= (np.hypot(*v) + 1e-9)
        q = b + v * rs.uniform(7, 22)
        ex.append(q[0]); ez.append(q[1]); ezone.append(-2)
for _ in range(900):                                    # small groves ringing the village
    ang = rs.uniform(0, 2 * math.pi); rr = rs.uniform(R_VILLAGE + 15, R_VILLAGE + 520)
    gxv, gzv = vx + rr * math.cos(ang), vz + rr * math.sin(ang)
    for _k in range(rs.randint(2, 7)):
        ex.append(gxv + rs.normal(0, 14)); ez.append(gzv + rs.normal(0, 14)); ezone.append(-3)
px = np.r_[px, ex]; pz = np.r_[pz, ez]; zone = np.r_[zone, ezone]

# ---------------- exclusions ----------------
keep = (np.abs(px) < HALF - 30) & (np.abs(pz) < HALF - 30)
keep &= np.hypot(px - vx, pz - vz) > R_VILLAGE
px, pz, zone = px[keep], pz[keep], zone[keep]
h = base(px, pz); keep = (h > SEA + 1.5) & (zone_at(px, pz) < 5)
px, pz, zone, h = px[keep], pz[keep], zone[keep], h[keep]
pts = np.c_[px, pz]
# roads: clear half-width + 3.5 m
keep = np.ones(len(pts), bool)
for r in roads:
    a = np.array(r['p']).reshape(-1, 2)
    t = cKDTree(a); d, _ = t.query(pts, distance_upper_bound=r['w'] / 2 + 3.5 + 2.0)
    keep &= ~(d < r['w'] / 2 + 3.5)
pts = pts[keep]; zone = zone[keep]; h = h[keep]
# plots: polygon + 6 m margin
keep = np.ones(len(pts), bool)
for p in plots:
    P = np.array(p['poly'])
    m = (pts[:, 0] > P[:, 0].min() - 8) & (pts[:, 0] < P[:, 0].max() + 8) & (pts[:, 1] > P[:, 1].min() - 8) & (pts[:, 1] < P[:, 1].max() + 8) & keep
    idx = np.nonzero(m)[0]
    if len(idx): keep[idx[pdist(P, pts[idx]) < 6.0]] = False
pts = pts[keep]; zone = zone[keep]; h = h[keep]
print('after exclusions', len(pts))

# ---------------- species, size, spacing ----------------
W = {1: [.35, .08, .25, .07, .25], 0: [.15, .20, .30, .15, .20], 2: [.40, .05, .15, .05, .35], 4: [.2, .2, .3, .1, .2], 3: [.2, .2, .3, .1, .2]}
sp = np.zeros(len(pts), int)
for zc in np.unique(zone):
    m = zone == zc
    w = np.array(W.get(int(zc), [.2, .15, .3, .1, .25])); sp[m] = rs.choice(5, size=m.sum(), p=w / w.sum())
scale = np.clip(rs.normal(1.0, 0.13, len(pts)), 0.8, 1.35)
rot = rs.uniform(0, 2 * math.pi, len(pts)); var = rs.rand(len(pts))
# thin to a natural spacing (random priority, drop the lower one of any pair that overlaps)
rr = RADIUS[sp] * scale * 1.6 + 0.35
tree = cKDTree(pts)
alive = np.ones(len(pts), bool); prio = rs.rand(len(pts))
pairs = tree.query_pairs(5.0, output_type='ndarray')
if len(pairs):
    d = np.hypot(*(pts[pairs[:, 0]] - pts[pairs[:, 1]]).T)
    hit = d < (rr[pairs[:, 0]] + rr[pairs[:, 1]])
    for a, b in pairs[hit]:
        if alive[a] and alive[b]: alive[a if prio[a] < prio[b] else b] = False
pts, sp, scale, rot, var, h = pts[alive], sp[alive], scale[alive], rot[alive], var[alive], h[alive]
print('after spacing', len(pts))

# landscaping trees inside the village (generated by gen_village_v2.py, already clear of houses/streets/plazas)
vp = f'{OUT}/village_v2.json'
if os.path.exists(vp):
    vt = np.array(json.load(open(vp))['trees'], float).reshape(-1, 4)
    if len(vt):
        vpts = vt[:, :2]; vsp = vt[:, 2].astype(int).clip(0, 4)
        pts = np.vstack([pts, vpts]); sp = np.r_[sp, vsp]; scale = np.r_[scale, vt[:, 3]]
        rot = np.r_[rot, rs.uniform(0, 2 * math.pi, len(vt))]; var = np.r_[var, rs.rand(len(vt))]
        h = np.r_[h, base(vpts[:, 0], vpts[:, 1])]
        print('village trees added', len(vt))

counts = []
for t in range(5):
    m = sp == t
    rec = np.c_[pts[m, 0], h[m], pts[m, 1], rot[m], scale[m], var[m]].astype('<f4')
    rec.tofile(f'{OUT}/trees2_Tree_0{t + 1}.bin'); counts.append(int(m.sum()))
json.dump(dict(counts=counts, total=int(sum(counts))), open(f'{OUT}/trees_report.json', 'w'))
print('trees per type', counts, 'total', sum(counts))
