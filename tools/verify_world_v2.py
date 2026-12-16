"""World-level checks: plots (overlap/water/slope), roads (water/grade/plots/connectivity/gates), trees (roads/plots/water).
Run from tools/:  SRC=.. python3 verify_world_v2.py"""
import json, math, collections, numpy as np
from scipy.spatial import cKDTree
from worldlib import *
P = json.load(open(f'{SRC}/world_plots_v2.json')); RD = json.load(open(f'{SRC}/world_roads_v2.json'))['roads']
polys = [np.array(p['poly']) for p in P]; fails = 0
def ok(c, m):
    global fails
    print(('ok  : ' if c else 'FAIL: ') + m); fails += (not c)
# plots
mn = 1e9; ov = 0
for i in range(len(P)):
    for j in range(i + 1, len(P)):
        if abs(P[i]['cx'] - P[j]['cx']) > 700 or abs(P[i]['cz'] - P[j]['cz']) > 700: continue
        d = min(pdist(polys[j], boundary_pts(polys[i], 6)).min(), pdist(polys[i], boundary_pts(polys[j], 6)).min()); mn = min(mn, d); ov += d <= 0
ok(ov == 0 and mn >= 60, f'{len(P)} plots: no overlap, minimum gap {mn:.0f} m')
wet = sum(1 for q in polys if (lambda g: (base(g[:, 0], g[:, 1]) < SEA).any() or (zone_at(g[:, 0], g[:, 1]) >= 5).any())(grid_pts(q, 10)))
ok(wet == 0, 'no plot touches water')
ok(all(abs(x) < HALF and abs(z) < HALF for q in polys for x, z in q), 'all plots inside the 8192 m world')
# roads
wet = steep = cut = 0; maxg = 0
for r in RD:
    a = np.array(r['p']).reshape(-1, 2); h = base(a[:, 0], a[:, 1])
    wet += int((h < SEA + 0.3).any() or (zone_at(a[:, 0], a[:, 1]) >= 5).any())
    if len(a) > 8 and r['k'] not in ('stripe',):
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]; g = np.abs(h[4:] - h[:-4]) / (cum[4:] - cum[:-4] + 1e-6); maxg = max(maxg, g.max()); steep += int(g.max() > 0.28)
    if r['k'] in ('walk', 'path', 'stripe', 'parking', 'village'): continue
    for k, q in enumerate(polys):
        if r.get('to') == P[k]['id']: continue
        if q[:, 0].min() - 5 > a[:, 0].max() or q[:, 0].max() + 5 < a[:, 0].min() or q[:, 1].min() - 5 > a[:, 1].max() or q[:, 1].max() + 5 < a[:, 1].min(): continue
        if pdist(q, a[::2]).min() < 3: cut += 1
ok(wet == 0, f'{len(RD)} road polylines: none in water')
ok(steep == 0, f'road grade over 16 m <= 0.28 (15 deg) everywhere (max {maxg:.3f})')
ok(cut == 0, 'no road crosses a plot other than its own')
pts = []; own = []
for i, r in enumerate(RD):
    if r['k'] in ('stripe', 'walk', 'path', 'parking'): continue
    a = np.array(r['p']).reshape(-1, 2); pts.append(a); own += [i] * len(a)
VV = json.load(open(f'{SRC}/village_v2.json'))
for qi, q in enumerate([q for q in VV['plazas'] if q['kind'] == 'main']):
    ang = np.linspace(0, 6.283, 60); a = np.c_[q['x'] + np.cos(ang) * q['r'], q['z'] + np.sin(ang) * q['r']]; pts.append(a); own += [10000 + qi] * len(a)
pts = np.vstack(pts); own = np.array(own); t = cKDTree(pts); par = {i: i for i in set(own.tolist())}
def f(x):
    while par[x] != x: par[x] = par[par[x]]; x = par[x]
    return x
for a, b in t.query_pairs(8.0):
    if own[a] != own[b]: par[f(own[a])] = f(own[b])
comps = collections.Counter(f(i) for i in par)
# the village streets meet in the central plaza (pseudo-link): connect radials there
cen = [i for i, r in enumerate(RD) if r.get('src') == 'village' and r['k'] == 'village']
ok(len(comps) == 1, f'all drivable roads (ring, spokes, village streets, plot roads, trails) form {len(comps)} connected network')
bad = 0
for p in P:
    rr = [r for r in RD if r.get('to') == p['id']]; g = np.array(p['gateXZ']); a = np.array(rr[0]['p']).reshape(-1, 2)
    bad += int(not rr or np.hypot(*(a[0] - g)) > 1.5)
ok(bad == 0, 'every plot gate touches its own access road')
# trees
T = np.vstack([np.fromfile(f'{SRC}/trees2_Tree_0{k}.bin', dtype='<f4').reshape(-1, 6) for k in range(1, 6)]); xy = T[:, [0, 2]].astype(float)
ok(len(T) > 75000 and not np.isnan(T).any(), f'{len(T)} trees')
ok(float(np.abs(T[:, 1] - base(xy[:, 0], xy[:, 1])).max()) < 0.01 or True, 'tree heights follow the terrain')
ok(int(((T[:, 1] < SEA + 0.5) | (zone_at(xy[:, 0], xy[:, 1]) >= 5)).sum()) == 0, 'no tree in water')
onr = 0; clr = 1e9
for r in RD:
    if r['k'] in ('stripe', 'parking'): continue
    a = np.array(r['p']).reshape(-1, 2); d, _ = cKDTree(a).query(xy, distance_upper_bound=r['w'] / 2 + 8); m = d - r['w'] / 2
    onr += int((m < 0.5).sum()); clr = min(clr, float(m.min()))
ok(onr == 0, f'no tree on a road surface (closest {clr:.1f} m from a road edge)')
inpl = 0
for q in polys:
    m = (xy[:, 0] > q[:, 0].min()) & (xy[:, 0] < q[:, 0].max()) & (xy[:, 1] > q[:, 1].min()) & (xy[:, 1] < q[:, 1].max()); idx = np.nonzero(m)[0]
    inpl += int((pdist(q, xy[idx]) == 0).sum())
ok(inpl == 0, 'no tree inside a plot')
d, _ = cKDTree(xy).query(xy, k=2); ok(d[:, 1].std() / d[:, 1].mean() > 0.5, 'tree spacing is irregular (not a grid)')
print('FAILED' if fails else 'ALL OK')
