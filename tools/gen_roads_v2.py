"""Generates world_roads_v2.json (same {k,w,closed,p:[x,z,...]} format the client already reads).

* Least-cost routing on a 16 u grid (slope, water and plot interiors are avoided) -> curvy roads
  that follow the terrain instead of straight lines.
* 1 closed outer ring road around the map, 5 spokes village-entrance -> ring,
  one access road per plot (gate re-aimed at the road it joins), plus nature trails.
Run: SRC=. OUT=./out_v2 python3 tools/gen_roads_v2.py   (needs out_v2/world_plots_v2.json)
"""
import os, json, math, random
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from skimage.graph import MCP_Geometric
from worldlib import *

OUT = os.environ.get('OUT', './out_v2')
plots = json.load(open(f'{OUT}/world_plots_v2.json'))
rng = random.Random(77)
G = 16.0; NG = 513
gx = -HALF + G * np.arange(NG)
GX, GZ = np.meshgrid(gx, gx)                      # [i(z), j(x)]
R_VILLAGE = 310.0
vx, vz = VILLAGE


def to_ij(x, z): return (int(round((z + HALF) / G)), int(round((x + HALF) / G)))
def to_xz(i, j): return (gx[j], gx[i])


# ---------------- cost field ----------------
Hs = H[::4, ::4]
gy_, gx_ = np.gradient(Hs, G)
grade = np.hypot(gx_, gy_)
zs = Z.repeat(1, 0)[np.clip(((GZ + HALF) // 8).astype(int), 0, NZ - 1), np.clip(((GX + HALF) // 8).astype(int), 0, NZ - 1)]
cost = 1.0 + 40.0 * (grade / 0.10) ** 2
cost[zs == 2] *= 4.0
cost[zs == 1] *= 1.3
cost[grade > 0.20] = np.inf
from scipy.ndimage import binary_dilation
water = binary_dilation((Hs < SEA + 2.0) | (zs >= 5), iterations=1)
cost[water] = np.inf
cost[np.hypot(GX - vx, GZ - vz) < R_VILLAGE] = np.inf
cost[(np.abs(GX) > HALF - 150) | (np.abs(GZ) > HALF - 150)] = np.inf
plot_polys = [np.array(p['poly']) for p in plots]
plot_mask = np.zeros_like(cost, bool)
for P in plot_polys:
    i0, j0 = to_ij(P[:, 0].min() - 40, P[:, 1].min() - 40); i1, j1 = to_ij(P[:, 0].max() + 40, P[:, 1].max() + 40)
    ii, jj = np.meshgrid(np.arange(max(i0, 0), min(i1, NG - 1) + 1), np.arange(max(j0, 0), min(j1, NG - 1) + 1), indexing='ij')
    pts = np.c_[gx[jj.ravel()], gx[ii.ravel()]]
    d = pdist(P, pts)
    sel = d <= 14
    plot_mask[ii.ravel()[sel], jj.ravel()[sel]] = True
cost_base = cost.copy()
cost_base[plot_mask] = np.inf
from scipy.ndimage import label
lab, nl = label(np.isfinite(cost_base), structure=np.ones((3, 3)))
sizes = np.bincount(lab.ravel()); sizes[0] = 0
main_c = int(np.argmax(sizes))
print('routable components', nl, 'main component cells', int(sizes[main_c]), 'of', int(np.isfinite(cost_base).sum()))
cost_base[lab != main_c] = np.inf


_fin_cache = {}
def nearest_global(i, j, c):
    key = id(c)
    if key not in _fin_cache:
        ii, jj = np.where(np.isfinite(c)); _fin_cache[key] = (cKDTree(np.c_[ii, jj]), ii, jj)
    t, ii, jj = _fin_cache[key]
    d, k = t.query([i, j]); return (int(ii[k]), int(jj[k]))


def nearest_free(i, j, c, rad=8):
    best = None
    for di in range(-rad, rad + 1):
        for dj in range(-rad, rad + 1):
            a, b = i + di, j + dj
            if 0 <= a < NG and 0 <= b < NG and np.isfinite(c[a, b]):
                d = di * di + dj * dj + c[a, b] * 0.05
                if best is None or d < best[0]: best = (d, a, b)
    return nearest_global(i, j, c) if best is None else (best[1], best[2])


def route(starts, ends, c):
    m = MCP_Geometric(c, fully_connected=True)
    cum, _ = m.find_costs(starts, ends, find_all_ends=False)
    ec = [cum[e] for e in ends]
    k = int(np.argmin(ec))
    if not np.isfinite(ec[k]): return None
    path = m.traceback(ends[k])
    return [to_xz(i, j) for i, j in path], float(ec[k])


def erase_loops(path):
    seen = {}; out = []
    for c in path:
        if c in seen:
            k = seen[c]
            for d in out[k + 1:]: seen.pop(d, None)
            out = out[:k + 1]
        else:
            seen[c] = len(out); out.append(c)
    return out


def resample(pts, step=4.0):
    a = np.asarray(pts, float)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
    if d[-1] < step: return a
    t = np.arange(0, d[-1], step); t = np.r_[t, d[-1]]
    return np.c_[np.interp(t, d, a[:, 0]), np.interp(t, d, a[:, 1])]


def smooth(pts, sigma, closed=False):
    a = np.asarray(pts, float)
    if sigma <= 0: return resample(a)
    a = resample(a, G / 2)
    mode = 'wrap' if closed else 'nearest'
    s = np.c_[gaussian_filter1d(a[:, 0], sigma * 2, mode=mode), gaussian_filter1d(a[:, 1], sigma * 2, mode=mode)]
    if not closed: s[0], s[-1] = a[0], a[-1]
    return resample(s)


LAST_WHY = ['']


def road_ok(pts, own=None, closed=False):
    x, z = pts[:, 0], pts[:, 1]
    h = base(x, z)
    if (h < SEA + 0.8).any() or (zone_at(x, z) >= 5).any(): LAST_WHY[0] = 'water'; return False
    stp = np.hypot(*np.diff(pts, axis=0).T)
    cum = np.r_[0, np.cumsum(stp)]
    k4 = 4 if len(h) > 8 else 1
    g = np.abs(h[k4:] - h[:-k4]) / (cum[k4:] - cum[:-k4] + 1e-6)     # grade over ~16 m, ignores 1 m terrain noise
    if g.max() > 0.24: LAST_WHY[0] = 'grade'; return False
    if (np.hypot(x - vx, z - vz) < R_VILLAGE - 20).any(): LAST_WHY[0] = 'village'; return False
    for k, P in enumerate(plot_polys):
        if own is not None and k == own: continue
        if P[:, 0].min() - 8 > x.max() or P[:, 0].max() + 8 < x.min() or P[:, 1].min() - 8 > z.max() or P[:, 1].max() + 8 < z.min(): continue
        if pdist(P, pts[::2]).min() < 6: LAST_WHY[0] = 'plot'; return False
    return True


roads = []
net_pts = []              # resampled points of every road (for junction snapping)


def add_road(kind, w, pts, closed=False, to=None):
    roads.append(dict(k=kind, w=w, p=[round(float(v), 1) for v in np.asarray(pts).ravel()], **({'closed': True} if closed else {}), **({'to': to} if to else {})))
    net_pts.extend(map(tuple, pts))


def best_smooth(path, own=None, closed=False):
    for s in (2.2, 1.2, 0.6, 0):
        sp = smooth(path, s, closed)
        if road_ok(sp, own, closed): return sp
    return None


# ---------------- 1. outer ring ----------------
NW = 20
wps = []
for k in range(NW):
    th = 2 * math.pi * (k + rng.uniform(-.18, .18)) / NW
    r = 3350 + 220 * math.sin(th * 3 + 1.0) + rng.uniform(-90, 90)
    x, z = vx * 0 + r * math.cos(th), r * math.sin(th)
    ij = nearest_free(*to_ij(x, z), cost_base, 14)
    wps.append(ij)
ring = []
for a, b in zip(wps, wps[1:] + wps[:1]):
    rt = route([a], [b], cost_base)
    assert rt, 'ring segment unroutable'
    ring += rt[0][:-1]
print('ring cells', len(ring), 'first-cell repeats at', [i for i,c in enumerate(ring) if c==ring[0]][:6], 'wps', wps[:3], end=' -> ')
h2 = len(ring) // 2
ring = erase_loops(ring[h2:] + ring[:h2])
print(len(ring))
ring_s = best_smooth(ring[:] , None, True)
if ring_s is None: ring_s = smooth(ring, 1.2, True)
ring_s = np.vstack([ring_s, ring_s[:1]])
add_road('main', 9.0, ring_s, closed=True)
print('ring length', int(np.hypot(*np.diff(ring_s, axis=0).T).sum()), 'm')


def net_mask_cells():
    arr = np.array(net_pts)
    ii = np.clip(np.round((arr[:, 1] + HALF) / G).astype(int), 0, NG - 1); jj = np.clip(np.round((arr[:, 0] + HALF) / G).astype(int), 0, NG - 1)
    cells = sorted(set(zip(ii.tolist(), jj.tolist())))
    return [c for c in cells if np.isfinite(cost_base[c])]


def snap_to_net(pt):
    tree = cKDTree(np.array(net_pts)); d, k = tree.query(pt); return np.array(net_pts[k]), d


# ---------------- 2. village entrances + spokes ----------------
ENT_ANG = [12, 88, 160, 238, 315]
entrances = []
for a in ENT_ANG:
    th = math.radians(a + rng.uniform(-6, 6))
    x, z = vx + (R_VILLAGE + 22) * math.cos(th), vz + (R_VILLAGE + 22) * math.sin(th)
    c2 = cost_base.copy(); c2[np.hypot(GX - vx, GZ - vz) < R_VILLAGE - 1] = 1.0   # entrance cells are allowed
    ij = nearest_free(*to_ij(x, z), cost_base, 6) or nearest_free(*to_ij(x, z), c2, 6)
    entrances.append(ij)
ring_cells = net_mask_cells()
village_entrances = []
for ij in entrances:
    c2 = cost_base.copy(); c2[ij] = 1.0
    rt = route([ij], ring_cells, c2)
    if not rt: print('spoke unroutable'); continue
    sp = best_smooth(rt[0])
    if sp is None: print('spoke smoothing failed'); continue
    end, d = snap_to_net(sp[-1]); sp = np.vstack([sp, end])
    add_road('main', 8.0, sp, to='village')
    village_entrances.append([round(float(sp[0][0]), 1), round(float(sp[0][1]), 1)])
print('spokes', len(village_entrances))

# ---------------- 3. plot access roads (nearest first) ----------------
order = sorted(range(len(plots)), key=lambda k: math.hypot(plots[k]['cx'] - vx, plots[k]['cz'] - vz))
failed = []
KIND = {'xl': ('dirt2', 6.0), 'large': ('dirt2', 5.5), 'medium': ('dirt', 5.0), 'small': ('lane', 4.2)}
for k in order:
    p = plots[k]; P = plot_polys[k]; n = len(P)
    starts = []; meta = []
    for e in range(n):
        a, b = P[e], P[(e + 1) % n]; ed = b - a; l = float(np.hypot(*ed))
        if l < 20: continue
        t = ed / l; nrm = np.array([t[1], -t[0]]); mid = (a + b) / 2
        out = mid + nrm * 30
        ij = to_ij(*out)
        if not (0 <= ij[0] < NG and 0 <= ij[1] < NG) or not np.isfinite(cost_base[ij]): continue
        # gate must sit on gentle ground
        if abs(base(*mid) - base(*(mid + nrm * 12))) / 12 > 0.2: continue
        starts.append(ij); meta.append((e, mid, nrm))
    ends = net_mask_cells()
    rt = None
    if starts:
        m = MCP_Geometric(cost_base, fully_connected=True)
        cum, _ = m.find_costs(starts, ends, find_all_ends=False)
        ec = np.array([cum[e] for e in ends]); kk = int(np.argmin(ec))
        if np.isfinite(ec[kk]):
            path = [to_xz(i, j) for i, j in m.traceback(ends[kk])]
            si = None
            first = np.array(path[0])
            for s_i, (e, mid, nrm) in enumerate(meta):
                if np.allclose(to_xz(*starts[s_i]), first): si = s_i; break
            if si is not None: rt = (path, si)
    if rt is None: failed.append(p['id']); continue
    path, si = rt; e, mid, nrm = meta[si]
    sp = best_smooth([mid] + [tuple(mid + nrm * 14)] + path, own=k)
    if sp is None: failed.append(p['id'] + '(' + LAST_WHY[0] + ')'); continue
    sp[0] = mid
    end, d = snap_to_net(sp[-1]); sp = np.vstack([sp, end])
    kind, w = KIND[p['tier']]
    if len(sp) * 4 > 2500: kind, w = 'dirt2', max(w, 5.5)
    add_road(kind, w, sp, to=p['id'])
    p['gi'] = int(e); p['gate'] = max(DIRS, key=lambda kk2: nrm @ np.array(DIRS[kk2], float))
    p['gateXZ'] = [round(float(mid[0]), 1), round(float(mid[1]), 1)]
print('plot roads', len(roads) - 1 - len(village_entrances), 'failed', failed)

# ---------------- 4. nature trails to viewpoints / forests ----------------
pois = []
cand = np.argwhere((zs == 1) | (zs == 2))
rng.shuffle(cand.tolist()) if False else None
idx = list(range(len(cand))); rng.shuffle(idx)
for t in idx:
    i, j = cand[t]
    if not np.isfinite(cost_base[i, j]) or grade[i, j] > 0.10 or Hs[i, j] < 110: continue
    x, z = gx[j], gx[i]
    if np.hypot(x - vx, z - vz) < 900: continue
    if any(math.hypot(x - q[0], z - q[1]) < 700 for q in pois): continue
    pois.append((x, z))
    if len(pois) >= 14: break
for (x, z) in pois:
    ij = to_ij(x, z); ends = net_mask_cells()
    rt = route([ij], ends, cost_base)
    if not rt: continue
    sp = best_smooth(rt[0])
    if sp is None or len(sp) < 6: continue
    end, d = snap_to_net(sp[-1]); sp = np.vstack([sp, end])
    add_road('lane', 4.0, sp, to='poi')
print('trails', sum(1 for r in roads if r.get('to') == 'poi'))

total = sum(np.hypot(*np.diff(np.array(r['p']).reshape(-1, 2), axis=0).T).sum() for r in roads)
json.dump(dict(v=2, entrances=village_entrances, roads=roads), open(f'{OUT}/world_roads_v2.json', 'w'), separators=(',', ':'))
json.dump(plots, open(f'{OUT}/world_plots_v2.json', 'w'), separators=(',', ':'))
print('roads', len(roads), 'total km', round(total / 1000, 1), 'size KB', os.path.getsize(f'{OUT}/world_roads_v2.json') // 1024)
