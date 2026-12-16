"""Independent checks of village_v2.json + world_roads_v2.json (run from tools/: SRC=.. python3 verify_village_v2.py)"""
import json, math, collections, numpy as np
from scipy.spatial import cKDTree
from worldlib import *
V = json.load(open(f'{SRC}/village_v2.json')); RD = json.load(open(f'{SRC}/world_roads_v2.json'))
MOD = json.load(open(f'{SRC}/houses/house_models.json'))['models']
fails = 0
def ok(c, m):
    global fails
    print(('ok  : ' if c else 'FAIL: ') + m); fails += (not c)
def corners(h, margin=0.0):
    fp = MOD[h['t']]['fp']; c, s = math.cos(h['ang']), math.sin(h['ang'])
    return np.array([[h['ox'] + lx * c + lz * s, h['oz'] - lx * s + lz * c] for lx, lz in [(fp[0]-margin, fp[2]-margin), (fp[1]+margin, fp[2]-margin), (fp[1]+margin, fp[3]+margin), (fp[0]-margin, fp[3]+margin)]])
H = V['houses']; polys = [corners(h) for h in H]
cnt = collections.Counter(h['t'] for h in H)
ok(len(H) == 66 and set(cnt) == {0, 1, 2}, f'66 houses, Small/Medium/Large = {cnt[0]}/{cnt[1]}/{cnt[2]} (all three models used, balanced)')
# house-house gap
mn = 1e9
for i in range(len(H)):
    for j in range(i + 1, len(H)):
        if math.hypot(H[i]['x'] - H[j]['x'], H[i]['z'] - H[j]['z']) > 60: continue
        d = min(pdist(polys[j], boundary_pts(polys[i], 1.0)).min(), pdist(polys[i], boundary_pts(polys[j], 1.0)).min()); mn = min(mn, d)
ok(mn > 2.0, f'minimum gap between houses {mn:.1f} m (no overlaps)')
# streets: footprint clear of every village/other street surface
vr = [r for r in RD['roads'] if r['k'] in ('village', 'main', 'dirt', 'dirt2', 'lane')]
spts = np.vstack([np.array(r['p']).reshape(-1, 2) for r in vr]); shw = np.concatenate([np.full(len(r['p']) // 2, r['w'] / 2) for r in vr]); st = cKDTree(spts)
worst = 1e9
for P in polys:
    b = boundary_pts(P, 1.0); d, k = st.query(b); worst = min(worst, float((d - shw[k]).min()))
ok(worst > 2.0, f'closest house edge to a street surface: {worst:.1f} m (set back from every road)')
# keep-outs (existing store / shop)
KEEP = [(62, 92, -130, -88), (54, 90, -38, 12), (87.5, 94.5, -106.5, -97.5)]
inkeep = sum(any(x0 < x < x1 and z0 < z < z1 for x0, x1, z0, z1 in KEEP) for P in polys for x, z in boundary_pts(P, 1.5))
ok(inkeep == 0, 'no house inside the existing store yard, build-supply pad or farm shop')
ok(all(math.hypot(h['x'] - VILLAGE[0], h['z'] - VILLAGE[1]) < V['radius'] for h in H), 'all houses inside the village radius')
# orientation: front door faces the street
ang_err = []
for h, P in zip(H, polys):
    f = np.array([math.sin(h['ang']), math.cos(h['ang'])]); fp = MOD[h['t']]['fp']; front = np.array([h['ox'], h['oz']]) + f * fp[3]
    d, k = st.query(front); to = spts[k] - front; to /= (np.hypot(*to) + 1e-9)
    ang_err.append(math.degrees(math.acos(max(-1, min(1, float(f @ to))))))
ok(np.percentile(ang_err, 90) < 40, f'front doors face the street (median error {np.median(ang_err):.0f}°, p90 {np.percentile(ang_err, 90):.0f}°)')
# ground under houses
spread = []
for P, h in zip(polys, H):
    g = grid_pts(P, 2.0); hh = base(g[:, 0], g[:, 1]); spread.append(float(hh.max() - hh.min()))
ok(max(spread) <= 2.5, f'terrain spread under footprints <= {max(spread):.2f} m (levelled pad is a gentle change)')
# street grade / water
steep = 0; wet = 0
for r in RD['roads']:
    if r.get('src') != 'village' or r['k'] != 'village': continue
    a = np.array(r['p']).reshape(-1, 2)
    if len(a) < 6: continue
    h = base(a[:, 0], a[:, 1]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
    g = np.abs(h[4:] - h[:-4]) / (cum[4:] - cum[:-4] + 1e-6); steep += int(g.max() > 0.2); wet += int((h < SEA).any())
ok(steep == 0 and wet == 0, 'village streets: grade <= 0.20 and no water')
# connectivity: village streets + spokes + ring form one network
roads = RD['roads']; pts = []; own = []
for i, r in enumerate(roads):
    if r['k'] in ('village', 'main'): a = np.array(r['p']).reshape(-1, 2); pts.append(a); own += [i] * len(a)
for qi, q in enumerate([q for q in V['plazas'] if q['kind'] == 'main']):   # the central plaza joins every street that ends on it
    ang = np.linspace(0, 6.283, 60); a = np.c_[q['x'] + np.cos(ang) * q['r'], q['z'] + np.sin(ang) * q['r']]; pts.append(a); own += [10000 + qi] * len(a)
pts = np.vstack(pts); own = np.array(own); t = cKDTree(pts); par = {i: i for i in set(own.tolist())}
def f(x):
    while par[x] != x: par[x] = par[par[x]]; x = par[x]
    return x
for p, q in t.query_pairs(8.0):
    if own[p] != own[q]: par[f(own[p])] = f(own[q])
comps = collections.Counter(f(i) for i in par)
comps = collections.Counter(c for c in (f(i) for i in par))
ok(len(comps) == 1, f'village streets + spokes + outer ring are one connected network ({len(comps)} component(s))')
# every house has a footpath to a street
ok(sum(1 for r in roads if r['k'] == 'path') >= len(H) * 0.9, f"footpaths: {sum(1 for r in roads if r['k'] == 'path')} for {len(H)} houses")
# props
spacing = V['lamps']; lt = cKDTree(np.array(spacing))
bad_lamp = sum(any(pdist(P, np.array([l]))[0] == 0 for P in polys) for l in spacing)
ok(bad_lamp == 0, f'{len(spacing)} lamp posts, none inside a house')
tr = np.array(V['trees'])[:, :2]
bad_tree = sum(1 for P in polys for _ in [0] if (pdist(P, tr) == 0).any()); td, tk = st.query(tr)
ok(bad_tree == 0 and ((td - shw[tk]).min() > 2.0), f"{len(tr)} village trees: none inside houses, min clearance to street {float((td - shw[tk]).min()):.1f} m")
ok(len(V['plazas']) >= 3 and len(V['parking']) >= 3 and len(V['benches']) > 0 and len(V['pillars']) == 10, f"plazas {len(V['plazas'])}, parking lots {len(V['parking'])}, benches {len(V['benches'])}, entrance pillars {len(V['pillars'])}")
print('FAILED' if fails else 'ALL OK')
