"""Generates the enlarged village (radius ~330 m around (118,-66)).

Writes  out_v2/village_v2.json  and appends village streets to out_v2/world_roads_v2.json.
 * organic streets routed on a 3 m grid (slope + noise cost, existing stores/shop/well are keep-out)
 * plazas, parking lots, sidewalks, footpaths to every front door, lamp posts, benches, entrance pillars
 * houses: the 3 real models (Small/Medium/Large) placed along the streets, facade (+Z) turned to the
   street, varied set-backs / gaps / yaw, no overlaps; the exact model footprints from house_models.json
Run: SRC=. OUT=./out_v2 python3 tools/gen_village_v2.py     (after gen_roads_v2.py)
"""
import os, json, math, random
import numpy as np
from scipy.ndimage import gaussian_filter1d, zoom
from scipy.spatial import cKDTree
from skimage.graph import MCP_Geometric
from worldlib import *

OUT = os.environ.get('OUT', './out_v2')
rng = random.Random(4242); nrs = np.random.RandomState(4242)
VC = np.array(VILLAGE, float)
RV = 332.0
roads_doc = json.load(open(f'{OUT}/world_roads_v2.json'))
entrances = [np.array(e, float) for e in roads_doc['entrances']]
MOD = json.load(open(f'{SRC}/houses/house_models.json'))['models']

# ---------------- keep-out areas that already exist in the game (world coordinates) ----------------
KEEP = [  # (x0, x1, z0, z1, margin)
    (62, 92, -130, -88, 9),      # animal store yard (store_layout.json)
    (54, 90, -38, 12, 9),        # building-supply store pad (build_store_config.json)
    (87.5, 94.5, -106.5, -97.5, 10),   # farm shop
]
WELL = (118.0, -75.0); SPAWN = (124.0, -58.0)
PLAZA = dict(x=118.0, z=-70.0, r=22.0)


def in_keep(x, z, extra=0.0):
    for x0, x1, z0, z1, m in KEEP:
        if x0 - m - extra < x < x1 + m + extra and z0 - m - extra < z < z1 + m + extra: return True
    return False


# ---------------- routing grid (3 m) ----------------
G = 3.0; NG = 241
gx = VC[0] - 360 + G * np.arange(NG); gz = VC[1] - 360 + G * np.arange(NG)
GX, GZ = np.meshgrid(gx, gz)
Hg = base(GX, GZ)
gy_, gx_ = np.gradient(Hg, G); grade = np.hypot(gx_, gy_)
rr = np.hypot(GX - VC[0], GZ - VC[1])


def fbm_grid(cells, seed):
    r = np.random.RandomState(seed); g = r.rand(cells + 3, cells + 3)
    z = zoom(g, (NG / cells, NG / cells), order=3, mode='reflect')[:NG, :NG]; return (z - z.min()) / (z.max() - z.min())


noise = fbm_grid(16, 3) * 0.9 + fbm_grid(40, 4) * 0.4
base_cost = 1.0 + 30 * (grade / 0.10) ** 2 + noise
base_cost[(GX > -1e9) & (rr > RV + 8)] = np.inf
keepmask = np.zeros_like(base_cost, bool)
for x0, x1, z0, z1, m in KEEP:
    keepmask |= (GX > x0 - m) & (GX < x1 + m) & (GZ > z0 - m) & (GZ < z1 + m)
keepmask |= np.hypot(GX - WELL[0], GZ - WELL[1]) < 4
base_cost[keepmask] = np.inf
base_cost[np.hypot(GX - PLAZA['x'], GZ - PLAZA['z']) < PLAZA['r'] - 2] = 0.6


def cell(x, z): return (int(round((z - gz[0]) / G)), int(round((x - gx[0]) / G)))
def xz(i, j): return (gx[j], gz[i])


def free_near(x, z, c, rad=10):
    i0, j0 = cell(x, z); best = None
    for di in range(-rad, rad + 1):
        for dj in range(-rad, rad + 1):
            i, j = i0 + di, j0 + dj
            if 0 <= i < NG and 0 <= j < NG and np.isfinite(c[i, j]):
                d = di * di + dj * dj
                if best is None or d < best[0]: best = (d, i, j)
    return None if best is None else (best[1], best[2])


def route(starts, ends, c):
    m = MCP_Geometric(c, fully_connected=True); cum, _ = m.find_costs(starts, ends, find_all_ends=False)
    ec = [cum[e] for e in ends]; k = int(np.argmin(ec))
    if not np.isfinite(ec[k]): return None
    return [xz(i, j) for i, j in m.traceback(ends[k])]


def resample(pts, step=3.0):
    a = np.asarray(pts, float); d = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
    if d[-1] < step: return a
    t = np.r_[np.arange(0, d[-1], step), d[-1]]; return np.c_[np.interp(t, d, a[:, 0]), np.interp(t, d, a[:, 1])]


def smooth(pts, sigma=2.6, closed=False):
    a = resample(pts, 1.5); mode = 'wrap' if closed else 'nearest'
    s = np.c_[gaussian_filter1d(a[:, 0], sigma * 2.5, mode=mode), gaussian_filter1d(a[:, 1], sigma * 2.5, mode=mode)]
    if not closed: s[0], s[-1] = a[0], a[-1]
    return resample(s, 3.0)


streets = []           # dict(k,w,pts,sidewalk)


def penalise(pts, w):
    """make cells near an existing street expensive so later streets cross instead of running alongside"""
    for p in pts:
        i, j = cell(*p)
        for di in range(-3, 4):
            for dj in range(-3, 4):
                a, b = i + di, j + dj
                if 0 <= a < NG and 0 <= b < NG and np.isfinite(cur_cost[a, b]) and di * di + dj * dj <= 9: cur_cost[a, b] *= 2.2


cur_cost = base_cost.copy()
# 1) radials: entrance -> plaza edge
pz_cells = [(i, j) for i in range(NG) for j in range(NG) if abs(np.hypot(gx[j] - PLAZA['x'], gz[i] - PLAZA['z']) - (PLAZA['r'] - 1)) < 2.2 and np.isfinite(base_cost[i, j])]
for e in entrances:
    d = e - VC; e_in = VC + d / np.hypot(*d) * (RV - 6)
    s = free_near(*e_in, cur_cost, 6)
    path = route([s], pz_cells, cur_cost)
    if not path: print('radial unroutable'); continue
    pts = smooth([tuple(e)] + path)
    streets.append(dict(k='village', w=8.0, pts=pts, side=True, name='radial')); penalise(pts, 8)
# 2) rings
def make_ring(R, n, jitter, w, name):
    ws = []
    for k in range(n):
        th = 2 * math.pi * (k + rng.uniform(-.18, .18)) / n
        rrad = R + rng.uniform(-jitter, jitter)
        ij = free_near(VC[0] + rrad * math.cos(th), VC[1] + rrad * math.sin(th), cur_cost, 14)
        if ij and ij not in ws: ws.append(ij)
    path = []
    for a, b in zip(ws, ws[1:] + ws[:1]):
        c2 = cur_cost.copy(); c2[a] = max(c2[a], 1.0) if np.isfinite(c2[a]) else 1.0; c2[b] = c2[b] if np.isfinite(c2[b]) else 1.0
        rt = route([a], [b], c2)
        if rt: path += rt[:-1]
    print('  ring', name, 'waypoints', len(ws), 'cells', len(path))
    if len(path) < 20: return
    seen = {}; out = []
    h2 = len(path) // 2; path = path[h2:] + path[:h2]
    for c in path:
        if c in seen:
            k = seen[c]
            for d in out[k + 1:]: seen.pop(d, None)
            out = out[:k + 1]
        else: seen[c] = len(out); out.append(c)
    print('  ring', name, 'after loop-erase', len(out))
    pts = smooth(out, 2.4, True); pts = np.vstack([pts, pts[:1]])
    streets.append(dict(k='village', w=w, pts=pts, side=True, name=name, closed=True)); penalise(pts, w)
make_ring(128, 9, 16, 7.0, 'ring1')
make_ring(238, 13, 18, 6.5, 'ring2')
# 3) lanes (cul-de-sacs / connectors)
def street_cells():
    out = set()
    for s in streets:
        for p in s['pts']: out.add(cell(*p))
    return [c for c in out if 0 <= c[0] < NG and 0 <= c[1] < NG and np.isfinite(base_cost[c])]
allp = np.vstack([s['pts'] for s in streets]); tree = cKDTree(allp)
lanes = 0; tries = 0
while lanes < 14 and tries < 400:
    tries += 1
    r = rng.uniform(70, 300); th = rng.uniform(0, 2 * math.pi)
    x, z = VC[0] + r * math.cos(th), VC[1] + r * math.sin(th)
    if in_keep(x, z, 6): continue
    d, _ = tree.query([x, z])
    if d < 46: continue
    st = free_near(x, z, base_cost, 3)
    if not st: continue
    path = route([st], street_cells(), cur_cost)
    if not path or len(path) < 12 or len(path) > 55: continue
    pts = smooth(path, 2.0)
    if pts[-1] is None: continue
    streets.append(dict(k='village', w=5.0, pts=pts, side=False, name='lane')); penalise(pts, 5); lanes += 1
    allp = np.vstack([s['pts'] for s in streets]); tree = cKDTree(allp)
print('streets', len(streets), [(s['name']) for s in streets].count('lane'), 'lanes')

# ---- make sure every street belongs to ONE network (radials meet in the central plaza) ----
def connect_components():
    n = len(streets); par = list(range(n))
    def f(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    def union(a, b): par[f(a)] = f(b)
    P = np.vstack([s['pts'] for s in streets]); own = np.concatenate([np.full(len(s['pts']), i) for i, s in enumerate(streets)])
    for a, b in cKDTree(P).query_pairs(8.0): union(own[a], own[b])
    rad = [i for i, s in enumerate(streets) if s['name'] == 'radial']
    for i in rad[1:]: union(rad[0], i)
    added = 0
    for _ in range(60):
        groups = collections.defaultdict(list)
        for i in range(n): groups[f(i)].append(i)
        main = f(rad[0]); others = [g for g in groups if g != main]
        if not others: break
        g = others[0]
        A = np.vstack([streets[i]['pts'] for i in groups[g]]); B = np.vstack([streets[i]['pts'] for i in groups[main]])
        d, k = cKDTree(B).query(A); ai = int(np.argmin(d)); a_pt = A[ai]; b_pt = B[k[ai]]
        if d[ai] < 8.0:                      # road surfaces already touch: no connector needed
            union(groups[g][0], groups[main][0]); continue
        ends = list({cell(*q) for q in B if 0 <= cell(*q)[0] < NG and 0 <= cell(*q)[1] < NG and np.isfinite(base_cost[cell(*q)])})
        st_ = free_near(a_pt[0], a_pt[1], base_cost, 3)
        path = route([st_], ends, cur_cost) if st_ and ends else None
        pts = smooth([tuple(a_pt)] + path + [tuple(b_pt)], 1.6) if path and len(path) > 2 else resample([tuple(a_pt), tuple(b_pt)], 3.0)
        streets.append(dict(k='village', w=5.0, pts=pts, side=False, name='lane')); par.append(len(par)); n += 1
        union(n - 1, groups[g][0]); union(n - 1, groups[main][0]); added += 1
    return added
import collections
print('connector lanes added:', connect_components())

# acceleration structure for street distance queries (village streets + every road already crossing the village area)
other = [r for r in roads_doc['roads'] if r.get('src') != 'village' and r['k'] in ('main', 'dirt', 'dirt2', 'lane')]
op, oh = [], []
for r in other:
    a = np.array(r['p']).reshape(-1, 2); m = np.hypot(a[:, 0] - VC[0], a[:, 1] - VC[1]) < RV + 120
    op.append(a[m]); oh.append(np.full(int(m.sum()), r['w'] / 2))
sp_pts = np.vstack([s['pts'] for s in streets] + op); sp_hw = np.concatenate([np.full(len(s['pts']), s['w'] / 2) for s in streets] + oh)
sp_tree = cKDTree(sp_pts)


def street_clear(x, z, clearance):
    idx = sp_tree.query_ball_point([x, z], 40.0)
    if not idx: return 99.0
    d = np.hypot(sp_pts[idx, 0] - x, sp_pts[idx, 1] - z) - sp_hw[idx]
    return float(d.min()) - clearance


# ---------------- plazas / parking ----------------
plazas = [dict(PLAZA, kind='main')]


def street_normal_at(s, k):
    p = s['pts']; a = max(0, k - 1); b = min(len(p) - 1, k + 1); t = p[b] - p[a]; t = t / (np.hypot(*t) + 1e-9); return np.array([-t[1], t[0]])


def try_square(r):
    for _ in range(200):
        s = streets[rng.randrange(len(streets))]
        if s['name'] == 'lane' or len(s['pts']) < 10: continue
        k = rng.randrange(3, len(s['pts']) - 3); n = street_normal_at(s, k) * rng.choice([-1, 1])
        c = s['pts'][k] + n * (s['w'] / 2 + 2.2 + r + 1.0)
        if np.hypot(*(c - VC)) > RV - 40 or np.hypot(*(c - VC)) < 60: continue
        if in_keep(c[0], c[1], r) or street_clear(c[0], c[1], r) < 0.5: continue
        if any(math.hypot(c[0] - q['x'], c[1] - q['z']) < q['r'] + r + 8 for q in plazas): continue
        if slope_at(c[0], c[1]) > 0.1: continue
        return dict(x=float(c[0]), z=float(c[1]), r=float(r), kind='square')
    return None


for r in (13, 11, 10, 9):
    q = try_square(r)
    if q: plazas.append(q)

parking = []


def try_parking(near, minr, maxr):
    best = None
    for s in streets:
        if s['name'] == 'lane': continue
        for k in range(2, len(s['pts']) - 2, 2):
            p = s['pts'][k]; dd = math.hypot(p[0] - near[0], p[1] - near[1])
            if dd < minr or dd > maxr: continue
            for side in (1, -1):
                n = street_normal_at(s, k) * side; t = np.array([n[1], -n[0]]); ang = math.atan2(t[1], t[0])
                c = p + n * (s['w'] / 2 + 2.2 + 7.5)
                if in_keep(c[0], c[1], 14) or street_clear(c[0], c[1], 14) < -6.0: continue
                # reject if it would sit on another street: sample its corners
                ok = True
                for a_, b_ in [(-14, -7), (14, -7), (14, 7), (-14, 7)]:
                    q = c + t * a_ + n * b_
                    if street_clear(q[0], q[1], 1.0) < 0: ok = False
                    if in_keep(q[0], q[1], 1) or np.hypot(*(q - VC)) > RV - 25: ok = False
                    if any(math.hypot(q[0] - u['x'], q[1] - u['z']) < u['r'] + 2 for u in plazas): ok = False
                if not ok or slope_at(c[0], c[1]) > 0.09: continue
                score = dd + rng.uniform(0, 8)
                if best is None or score < best[0]: best = (score, c, ang, n)
    return best


for near in [(118, -66), (77, -109), (72, -13), (91, -102)]:
    b = try_parking(near, 38, 140)
    if b: parking.append(dict(x=float(b[1][0]), z=float(b[1][1]), ang=float(b[2]), w=26.0, d=13.0))
print('plazas', len(plazas), 'parking lots', len(parking))

# ---------------- houses ----------------
houses = []; occupied = []     # world rectangles of placed houses (centre, axes, half sizes)


def rect_of(m, ox, oz, ang, margin=0.0):
    fp = MOD[m]['fp']; c, s = math.cos(ang), math.sin(ang)
    lcx, lcz = (fp[0] + fp[1]) / 2, (fp[2] + fp[3]) / 2
    cx = ox + lcx * c + lcz * s; cz = oz - lcx * s + lcz * c
    return dict(cx=cx, cz=cz, c=c, s=s, hx=(fp[1] - fp[0]) / 2 + margin, hz=(fp[3] - fp[2]) / 2 + margin)


def rect_pts(R, step=1.6):
    pts = []
    nx = max(2, int(2 * R['hx'] / step)); nz = max(2, int(2 * R['hz'] / step))
    for a in np.linspace(-R['hx'], R['hx'], nx):
        for b in (-R['hz'], R['hz']): pts.append((a, b))
    for b in np.linspace(-R['hz'], R['hz'], nz):
        for a in (-R['hx'], R['hx']): pts.append((a, b))
    P = np.array(pts); return np.c_[R['cx'] + P[:, 0] * R['c'] + P[:, 1] * R['s'], R['cz'] - P[:, 0] * R['s'] + P[:, 1] * R['c']]


def rect_overlap(A, B):
    # separating axis test for two oriented rectangles
    for R in (A, B):
        for ax in ((R['c'], -R['s']), (R['s'], R['c'])):
            def proj(Q):
                d = (Q['cx'] * ax[0] + Q['cz'] * ax[1])
                ex = Q['hx'] * abs(Q['c'] * ax[0] - Q['s'] * ax[1]) + Q['hz'] * abs(Q['s'] * ax[0] + Q['c'] * ax[1])
                return d - ex, d + ex
            a0, a1 = proj(A); b0, b1 = proj(B)
            if a1 < b0 or b1 < a0: return False
    return True


def inside_rect(R, x, z):
    dx, dz = x - R['cx'], z - R['cz']
    lx = dx * R['c'] - dz * R['s']; lz = dx * R['s'] + dz * R['c']
    return abs(lx) <= R['hx'] and abs(lz) <= R['hz']


def valid_house(m, ox, oz, ang):
    Rm = rect_of(m, ox, oz, ang, 3.0)                       # house + eaves/yard margin
    P = rect_pts(Rm)
    if (np.hypot(P[:, 0] - VC[0], P[:, 1] - VC[1]) > RV - 14).any(): return None
    for x, z in P:
        if in_keep(x, z): return None
    for q in plazas:
        if (np.hypot(P[:, 0] - q['x'], P[:, 1] - q['z']) < q['r'] + 3).any(): return None
    for pk in parking:
        pr = dict(cx=pk['x'], cz=pk['z'], c=math.cos(pk['ang']), s=-math.sin(pk['ang']), hx=pk['w'] / 2 + 2, hz=pk['d'] / 2 + 2)
        # parking axes: local x along ang; reuse oriented rect test with matching convention
        if rect_overlap(Rm, dict(cx=pk['x'], cz=pk['z'], c=math.cos(-pk['ang']), s=math.sin(-pk['ang']), hx=pk['w'] / 2 + 2, hz=pk['d'] / 2 + 2)): return None
    # streets (+sidewalk 2.2 + 1.2 m clear)
    idx = sp_tree.query_ball_point([Rm['cx'], Rm['cz']], max(Rm['hx'], Rm['hz']) * 1.5 + 20)
    for i in idx:
        d = np.hypot(P[:, 0] - sp_pts[i, 0], P[:, 1] - sp_pts[i, 1]).min() if len(P) else 99
        if d < sp_hw[i] + 3.2: return None
    for o in occupied:
        if math.hypot(o['cx'] - Rm['cx'], o['cz'] - Rm['cz']) > 40: continue
        if rect_overlap(Rm, o): return None
    # terrain: footprint spread / slope
    Rf = rect_of(m, ox, oz, ang, 0.0); F = rect_pts(Rf, 2.5)
    hh = base(F[:, 0], F[:, 1])
    if hh.max() - hh.min() > 2.4: return None
    if (zone_at(F[:, 0], F[:, 1]) >= 5).any(): return None
    return Rm, float(np.median(hh))


counts = [0, 0, 0]; TARGET = [24, 24, 18]; CAP = sum(TARGET)
order = [si for si, s in enumerate(streets) if s['name'] in ('ring1', 'ring2', 'radial', 'lane')]
for pass_ in range(5):
    rng.shuffle(order)
    for si in order:
        s = streets[si]; p = s['pts']
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        for side in (1, -1):
            pos = rng.uniform(6, 30)
            while pos < d[-1] - 6 and sum(counts) < CAP:
                k = int(np.searchsorted(d, pos)); k = min(max(k, 1), len(p) - 2)
                if math.hypot(*(p[k] - VC)) < 52 or (pass_ < 3 and rng.random() < 0.5):
                    pos += rng.uniform(8, 22); continue
                need = [TARGET[t] - counts[t] for t in range(3)]
                cand = sorted([t for t in range(3) if need[t] > 0], key=lambda t: -(need[t] + rng.uniform(-3, 3)))
                placed = False
                for m in cand:
                    fp = MOD[m]['fp']; width = fp[1] - fp[0]
                    n_ = street_normal_at(s, k) * side
                    setback = rng.uniform(4.0, 12.5) + (3 if m == 2 else 0)
                    t_ = np.array([n_[1], -n_[0]])
                    P0 = p[k] + t_ * rng.uniform(-2, 2)
                    ang = math.atan2(-n_[0], -n_[1]) + math.radians(rng.uniform(-7, 7))
                    f = np.array([math.sin(ang), math.cos(ang)])
                    ox, oz = P0 + n_ * (s['w'] / 2 + 2.2 + setback) - f * fp[3]
                    v = valid_house(m, ox, oz, ang)
                    if v is None: continue
                    Rm, Y = v
                    houses.append(dict(t=m, ox=float(ox), oz=float(oz), ang=float(ang), y=round(Y, 2), street=s['name']))
                    occupied.append(Rm); counts[m] += 1; placed = True
                    pos += width + rng.uniform(5.0, 16.0); break
                if not placed: pos += rng.uniform(5, 9)
    if sum(counts) >= CAP: break
print('houses', len(houses), 'S/M/L =', counts)

# ---------------- footpaths, sidewalks, lamps, benches, trees ----------------
paths = []
for h in houses:
    m = MOD[h['t']]; c, s_ = math.cos(h['ang']), math.sin(h['ang'])
    lx, lz = m['entrance']; fx = h['ox'] + lx * c + (lz + 0.3) * s_; fz = h['oz'] - lx * s_ + (lz + 0.3) * c
    d, k = sp_tree.query([fx, fz]); tgt = sp_pts[k]
    v = tgt - np.array([fx, fz]); L = np.hypot(*v)
    if L < 3: continue
    # end at the sidewalk edge of the street
    end = np.array([fx, fz]) + v / L * max(0.0, L - sp_hw[k] - 0.6)
    mid = (np.array([fx, fz]) + end) / 2 + np.array([-v[1], v[0]]) / L * rng.uniform(-1.2, 1.2)
    paths.append(resample([(fx, fz), tuple(mid), tuple(end)], 2.0))
walk = []        # sidewalks as offset polylines, clipped where other streets cross


def clip_runs(pts, owner):
    keep = []
    for q in pts:
        ok = True
        for j, s2 in enumerate(streets):
            if j == owner: continue
            dd = np.hypot(s2['pts'][:, 0] - q[0], s2['pts'][:, 1] - q[1]).min()
            if dd < s2['w'] / 2 + 1.6: ok = False; break
        if ok:
            for pl in plazas:
                if math.hypot(q[0] - pl['x'], q[1] - pl['z']) < pl['r'] + 1: ok = False; break
        keep.append(ok)
    runs = []; cur = []
    for q, ok in zip(pts, keep):
        if ok: cur.append(q)
        else:
            if len(cur) >= 5: runs.append(np.array(cur))
            cur = []
    if len(cur) >= 5: runs.append(np.array(cur))
    return runs


for si, s in enumerate(streets):
    if not s['side']: continue
    p = s['pts']
    for side in (1, -1):
        off = []
        for k in range(len(p)):
            n_ = street_normal_at(s, k) * side
            off.append(p[k] + n_ * (s['w'] / 2 + 1.25))
        for run in clip_runs(off, si): walk.append(run)
lamps = []
for si, s in enumerate(streets):
    p = s['pts']; d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    if s['name'] == 'lane': spacing = 42
    else: spacing = 30
    pos = rng.uniform(5, 15); side = 1
    while pos < d[-1] - 3:
        k = min(max(int(np.searchsorted(d, pos)), 1), len(p) - 2)
        n_ = street_normal_at(s, k) * side
        q = p[k] + n_ * (s['w'] / 2 + 2.6)
        ok = street_clear(q[0], q[1], 0.0) > 0.9 and not in_keep(q[0], q[1], 0) and math.hypot(*(q - VC)) < RV - 10
        if ok:
            for h_ in occupied:
                if inside_rect(h_, q[0], q[1]): ok = False; break
        if ok: lamps.append([round(float(q[0]), 1), round(float(q[1]), 1)])
        side = -side; pos += spacing
for pl in plazas:
    n = 8 if pl['kind'] == 'main' else 4
    for k in range(n):
        a = 2 * math.pi * k / n + 0.3; q = (pl['x'] + math.cos(a) * (pl['r'] - 1.2), pl['z'] + math.sin(a) * (pl['r'] - 1.2))
        lamps.append([round(q[0], 1), round(q[1], 1)])
for pk in parking:
    for sx, sz in [(-13, -6), (13, -6), (-13, 6), (13, 6)]:
        c, s_ = math.cos(pk['ang']), math.sin(pk['ang'])
        lamps.append([round(pk['x'] + sx * c - sz * s_, 1), round(pk['z'] + sx * s_ + sz * c, 1)]) if False else None
benches = []
for pl in plazas:
    n = 6 if pl['kind'] == 'main' else 3
    for k in range(n):
        a = 2 * math.pi * k / n + 0.9; r_ = pl['r'] - 4.0
        benches.append([round(pl['x'] + math.cos(a) * r_, 1), round(pl['z'] + math.sin(a) * r_, 1), round(a + math.pi / 2, 3)])
pillars = []
for e, st in zip(entrances, [s for s in streets if s['name'] == 'radial']):
    p = st['pts']; t = p[1] - p[0]; t /= np.hypot(*t); n_ = np.array([-t[1], t[0]])
    for sd in (1, -1):
        q = p[2] + n_ * sd * (st['w'] / 2 + 2.8)
        pillars.append([round(float(q[0]), 1), round(float(q[1]), 1), round(math.atan2(t[0], t[1]), 3)])
# village trees: street trees, plaza trees, small parks
vtrees = []


def tree_ok(x, z, margin=2.4):
    if street_clear(x, z, 3.4) < 0 or in_keep(x, z, 1): return False
    if math.hypot(x - VC[0], z - VC[1]) > RV - 8: return False
    for pl in plazas:
        if math.hypot(x - pl['x'], z - pl['z']) < pl['r'] - 3.5 and pl['kind'] == 'main' and math.hypot(x - pl['x'], z - pl['z']) < 12: return False
    for pk in parking:
        dx, dz = x - pk['x'], z - pk['z']; c, s_ = math.cos(pk['ang']), math.sin(pk['ang'])
        if abs(dx * c + dz * s_) < pk['w'] / 2 + 2 and abs(-dx * s_ + dz * c) < pk['d'] / 2 + 2: return False
    for h_ in occupied:
        if math.hypot(h_['cx'] - x, h_['cz'] - z) < max(h_['hx'], h_['hz']) * 1.5:
            R2 = dict(h_); R2['hx'] += margin - 3; R2['hz'] += margin - 3
            if inside_rect(R2, x, z): return False
    return True


def add_tree(x, z, typ, sc=None):
    if tree_ok(x, z): vtrees.append([round(float(x), 1), round(float(z), 1), typ, round(sc or rng.uniform(0.85, 1.25), 2)])


for si, s in enumerate(streets):
    p = s['pts']; d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    pos = rng.uniform(2, 12)
    while pos < d[-1]:
        k = min(max(int(np.searchsorted(d, pos)), 1), len(p) - 2)
        for side in (1, -1):
            if rng.random() < 0.5:
                n_ = street_normal_at(s, k) * side; q = p[k] + n_ * (s['w'] / 2 + 3.9 + rng.uniform(0, 3.5))
                add_tree(q[0], q[1], rng.choice([0, 2, 4]))
        pos += rng.uniform(14, 26)
for pl in plazas:
    n = 10 if pl['kind'] == 'main' else 5
    for k in range(n):
        a = 2 * math.pi * k / n + rng.uniform(-.2, .2); rr_ = pl['r'] * rng.uniform(0.55, 0.78)
        q = (pl['x'] + math.cos(a) * rr_, pl['z'] + math.sin(a) * rr_)
        if pl['kind'] == 'main' and math.hypot(q[0] - WELL[0], q[1] - WELL[1]) < 7: continue
        add_tree(q[0], q[1], rng.choice([0, 2, 4]))
parks = []
for _ in range(400):                                   # small green spaces between streets
    if len(parks) >= 5: break
    a = rng.uniform(0, 2 * math.pi); r_ = rng.uniform(80, 280); x, z = VC[0] + r_ * math.cos(a), VC[1] + r_ * math.sin(a)
    if street_clear(x, z, 26) < 0 or in_keep(x, z, 24): continue
    if any(math.hypot(x - h_['cx'], z - h_['cz']) < 30 for h_ in occupied): continue
    if any(math.hypot(x - q['x'], z - q['z']) < 50 for q in plazas) or any(math.hypot(x - o[0], z - o[1]) < 70 for o in parks): continue
    parks.append((x, z))
    for _k in range(rng.randint(18, 30)):
        aa = rng.uniform(0, 2 * math.pi); rr2 = abs(rng.gauss(0, 11))
        add_tree(x + rr2 * math.cos(aa), z + rr2 * math.sin(aa), rng.choice([0, 2, 4, 1, 3]))
for h in houses:                                       # garden trees beside houses
    m = MOD[h['t']]; c, s_ = math.cos(h['ang']), math.sin(h['ang'])
    for _k in range(rng.randint(0, 3)):
        lx = rng.choice([-1, 1]) * (abs(m['fp'][1]) + rng.uniform(3.5, 8)); lz = rng.uniform(m['fp'][2], m['fp'][3])
        add_tree(h['ox'] + lx * c + lz * s_, h['oz'] - lx * s_ + lz * c, rng.choice([0, 2, 4]))
print('lamps', len(lamps), 'benches', len(benches), 'pillars', len(pillars), 'trees', len(vtrees), 'footpaths', len(paths), 'sidewalk runs', len(walk), 'parks', len(parks))

# ---------------- output ----------------
outh = []
for i, h in enumerate(houses):
    R = rect_of(h['t'], h['ox'], h['oz'], h['ang'])
    outh.append(dict(id=i, t=h['t'], x=round(R['cx'], 2), z=round(R['cz'], 2), w=round(2 * R['hx'], 2), d=round(2 * R['hz'], 2), h=9.0, ang=round(h['ang'], 4),
                     ox=round(h['ox'], 2), oz=round(h['oz'], 2), y=h['y']))
V = dict(center=VILLAGE, radius=RV, houses=outh, lamps=lamps, benches=benches, plazas=[{k: (round(v, 1) if isinstance(v, float) else v) for k, v in q.items()} for q in plazas],
         parking=[{k: round(v, 3) for k, v in q.items()} for q in parking], pillars=pillars, trees=vtrees)
json.dump(V, open(f'{OUT}/village_v2.json', 'w'), separators=(',', ':'))
# roads json: add village streets, sidewalks, footpaths, parking aisles / bay lines
rd = json.load(open(f'{OUT}/world_roads_v2.json'))
rd['roads'] = [r for r in rd['roads'] if r.get('src') != 'village']
def addr(k, w, pts, **kw): rd['roads'].append(dict(k=k, w=w, p=[round(float(v), 1) for v in np.asarray(pts).ravel()], src='village', **kw))
for s in streets: addr('village', s['w'], s['pts'], **({'closed': True} if s.get('closed') else {}))
for w_ in walk: addr('walk', 2.0, w_)
for p_ in paths: addr('path', 1.4, p_)
for pk in parking:
    c, s_ = math.cos(pk['ang']), math.sin(pk['ang']); a = np.array([c, s_]); n = np.array([-s_, c])
    ctr = np.array([pk['x'], pk['z']])
    addr('parking', pk['d'], [ctr - a * pk['w'] / 2, ctr + a * pk['w'] / 2])
    for k in range(-5, 6):
        q = ctr + a * (k * 2.6)
        addr('stripe', 0.16, [q - n * pk['d'] / 2, q - n * (pk['d'] / 2 - 5.0)])
json.dump(rd, open(f'{OUT}/world_roads_v2.json', 'w'), separators=(',', ':'))
print('roads total', len(rd['roads']))

print('STREETS:', [(s['name'], int(np.hypot(*np.diff(s['pts'], axis=0).T).sum()), bool(s.get('closed'))) for s in streets])
print('ENTRANCES (angle deg):', [round(math.degrees(math.atan2(e[1]-VC[1], e[0]-VC[0])) % 360) for e in entrances])
