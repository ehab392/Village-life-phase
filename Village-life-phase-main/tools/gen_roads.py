#!/usr/bin/env python3
"""Generates the road network, village house layout and cleans trees.
Usage: SRC=. OUT=./out python3 tools/gen_roads.py
Outputs (in OUT): world_roads.json, village_houses.json, trees_Tree_0N.bin, roads_report.txt
Deterministic: same inputs -> same outputs."""
import os, json, math, heapq, random
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

SRC = os.environ.get("SRC", ".")
OUT = os.environ.get("OUT", "./out")
os.makedirs(OUT, exist_ok=True)
V = (118.0, -66.0)               # village centre (same as index.html V)
WORLD = 4096.0; HALF = 2048.0
CELL = 8.0; N = 512
SEA = 28.0

H = np.frombuffer(open(f"{SRC}/world_height_1025.r16", "rb").read(), dtype="<u2").reshape(1025, 1025).astype(np.float32) / 65535 * 640
Zn = np.frombuffer(open(f"{SRC}/world_zones_512.bin", "rb").read(), dtype=np.uint8).reshape(512, 512)
plots = json.load(open(f"{SRC}/world_plots.json"))

def hh(x, z):
    u = min(1024 - 1e-3, max(0, (x + HALF) / 4)); v = min(1024 - 1e-3, max(0, (z + HALF) / 4))
    a, b = int(u), int(v); fu, fv = u - a, v - b
    c = H[b, a]; e = H[b, a + 1]; xx = H[b + 1, a]; vv = H[b + 1, a + 1]
    return c + fu * (e - c) + fv * (xx - c) if fu + fv <= 1 else vv + (1 - fu) * (xx - vv) + (1 - fv) * (e - vv)

# ---------------------------------------------------------------- village houses
MODELS = {  # footprint W (x) x D (z) in metres, front faces local -z
    "cottage":   dict(w=9.0,  d=7.0,  h=6.3),
    "city":      dict(w=9.0,  d=11.0, h=9.9),
    "apartment": dict(w=14.0, d=10.0, h=16.7),
}
rng = random.Random(20261204)
SHOPS = [dict(x=V[0] - 27, z=V[1] - 36, hw=3.5, hd=4.5), dict(x=V[0] + 27, z=V[1] - 36, hw=3.5, hd=4.5)]
WELL = (V[0], V[1] - 9, 1.4)

def obb(cx, cz, hw, hd, ang):
    c, s = math.cos(ang), math.sin(ang)
    # three.js rotation.y: local (x,z) -> world (x*c+z*s, -x*s+z*c)
    ax = (c, -s); az = (s, c)
    return dict(cx=cx, cz=cz, hw=hw, hd=hd, ax=ax, az=az)

def sat(a, b, margin=0.0):
    axes = [a["ax"], a["az"], b["ax"], b["az"]]
    for ax in axes:
        def proj(o):
            r = o["hw"] * abs(ax[0] * o["ax"][0] + ax[1] * o["ax"][1]) + o["hd"] * abs(ax[0] * o["az"][0] + ax[1] * o["az"][1])
            c = o["cx"] * ax[0] + o["cz"] * ax[1]
            return c - r, c + r
        a0, a1 = proj(a); b0, b1 = proj(b)
        if a1 + margin < b0 or b1 + margin < a0:
            return False
    return True

placed = []
keepout = []   # obbs that houses must avoid
for s in SHOPS:
    keepout.append(obb(s["x"], s["z"], s["hw"] + 3, s["hd"] + 3, 0))
keepout.append(obb(V[0] - 11, V[1] - 36, 11, 3.2, 0))   # shop lanes
keepout.append(obb(V[0] + 11, V[1] - 36, 11, 3.2, 0))
keepout.append(obb(WELL[0], WELL[1], 5, 5, 0))
keepout.append(obb(V[0] + 6, V[1] + 8, 8, 8, 0))         # player spawn area
keepout.append(obb(V[0], V[1], 11, 11, 0))               # crossroads

def pick_type(along):
    r = rng.random(); a = abs(along)
    if a < 48: w = [("apartment", .38), ("city", .40), ("cottage", .22)]
    else:      w = [("apartment", .08), ("city", .30), ("cottage", .62)]
    acc = 0
    for t, p in w:
        acc += p
        if r <= acc: return t
    return "cottage"

def place_house(kind, along_u, side_f, axis):
    m = MODELS[kind]; W, D = m["w"], m["d"]
    setback = 7.0 + rng.random() * 2.0
    lat = (rng.random() - .5) * 2.4
    jitter = math.radians((rng.random() - .5) * 10)
    if axis == "x":
        f = (0.0, 1.0 if side_f > 0 else -1.0)
        front = (V[0] + along_u + lat, V[1] - f[1] * setback)
    else:
        f = (1.0 if side_f > 0 else -1.0, 0.0)
        front = (V[0] - f[0] * setback, V[1] + along_u + lat)
    theta = math.atan2(-f[0], -f[1]) + jitter
    fd = (-math.sin(theta), -math.cos(theta))     # world direction the front faces
    cx = front[0] - fd[0] * (D / 2)               # centre is D/2 behind the front face
    cz = front[1] - fd[1] * (D / 2)
    box = obb(cx, cz, W / 2, D / 2, theta)
    return dict(kind=kind, x=cx, z=cz, w=W, d=D, h=m["h"], ang=theta, box=box)

def ok(cand):
    for k in keepout:
        if sat(cand["box"], k, 0.0): return False
    for p in placed:
        if sat(cand["box"], p["box"], 3.0): return False
    return True

def run_side(axis, side_f, direction, start, end):
    u = start
    guard = 0
    while u < end and guard < 400:
        guard += 1
        kind = pick_type(u)
        W = MODELS[kind]["w"]
        a = u + W / 2
        along = direction * a
        cand = place_house(kind, along, side_f, axis)
        # house must stay inside the along-range
        if a + W / 2 > end + 1: break
        if ok(cand):
            placed.append(cand)
            u += W + 5 + rng.random() * 4
        else:
            u += 3.5

for dirn in (-1, 1):
    for sf in (1, -1):
        run_side("x", sf, dirn, 24, 78)
for dirn_start, (lo, hi) in ((-1, (24, 74)), (1, (24, 100))):
    for sf in (1, -1):
        run_side("z", sf, dirn_start, lo, hi)

houses = []
for i, p in enumerate(placed):
    houses.append(dict(id=i, t=["cottage", "city", "apartment"].index(p["kind"]), x=round(p["x"], 2), z=round(p["z"], 2),
                       w=p["w"], d=p["d"], h=p["h"], ang=round(p["ang"], 4)))
json.dump(houses, open(f"{OUT}/village_houses.json", "w"))

# ---------------------------------------------------------------- road helpers
def poly_from_cells(path):
    return [(-HALF + CELL * i + CELL / 2, -HALF + CELL * j + CELL / 2) for (i, j) in path]

def resample(pts, step):
    out = [pts[0]]; acc = 0.0
    for a, b in zip(pts[:-1], pts[1:]):
        L = math.dist(a, b)
        if L < 1e-9: continue
        d = step - acc
        while d <= L:
            t = d / L
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            d += step
        acc = L - (d - step)
    if math.dist(out[-1], pts[-1]) > 0.05: out.append(pts[-1])
    return out

def smooth(pts, passes=4, keep_ends=True):
    p = list(pts)
    for _ in range(passes):
        q = [p[0]]
        for i in range(1, len(p) - 1):
            q.append(((p[i - 1][0] + 2 * p[i][0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * p[i][1] + p[i + 1][1]) / 4))
        q.append(p[-1]); p = q
    return p

# ---------------------------------------------------------------- cost grid
hg = np.zeros((N, N), np.float32)
for j in range(N):
    for i in range(N):
        hg[j, i] = H[2 * j + 1, 2 * i + 1]
forbid = hg < SEA + 3
river = np.zeros((N, N), bool)
for j in range(N):
    for i in range(N):
        river[j, i] = Zn[j // 1, i // 1] == 6 if (j < 512 and i < 512) else False

def raster_poly(poly, scale=2):
    im = Image.new("L", (N * scale, N * scale), 0)
    ImageDraw.Draw(im).polygon([((x + HALF) / CELL * scale, (z + HALF) / CELL * scale) for x, z in poly], fill=1)
    a = np.array(im, bool)
    return a.reshape(N, scale, N, scale).any(axis=(1, 3))

plot_block = np.zeros((N, N), bool)
gates = []
for p in plots:
    poly = p["poly"]; n = len(poly)
    m = raster_poly(poly)
    plot_block |= ndimage.binary_dilation(m, iterations=1)
    gi = p["gi"]; a = poly[gi]; b = poly[(gi + 1) % n]
    mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
    nx, nz = dz / L, -dx / L
    # outward = pointing away from polygon centroid
    cxp = sum(q[0] for q in poly) / n; czp = sum(q[1] for q in poly) / n
    if (mx - cxp) * nx + (mz - czp) * nz < 0: nx, nz = -nx, -nz
    gates.append(dict(id=p["id"], x=mx, z=mz, nx=nx, nz=nz))
    for t in np.arange(-4, 34, 2.0):
        for s in (-8, -4, 0, 4, 8):
            px = mx + nx * t + (-nz) * s; pz = mz + nz * t + nx * s
            ci = int((px + HALF) // CELL); cj = int((pz + HALF) // CELL)
            if 0 <= ci < N and 0 <= cj < N: plot_block[cj, ci] = False

# village core is blocked except along the village streets
core = np.zeros((N, N), bool)
def cell_of(x, z): return int((x + HALF) // CELL), int((z + HALF) // CELL)
vx0, vx1 = V[0] - 92, V[0] + 92; vz0, vz1 = V[1] - 84, V[1] + 112
i0, j0 = cell_of(vx0, vz0); i1, j1 = cell_of(vx1, vz1)
core[j0:j1 + 1, i0:i1 + 1] = True
village_streets = [
    dict(k="village", w=8.0, p=[(V[0] - 104, V[1]), (V[0] + 104, V[1])]),
    dict(k="village", w=8.0, p=[(V[0], V[1] - 104), (V[0], V[1] + 132)]),
    dict(k="lane", w=4.5, p=[(V[0] - 22.5, V[1] - 36), (V[0], V[1] - 36)]),
    dict(k="lane", w=4.5, p=[(V[0] + 22.5, V[1] - 36), (V[0], V[1] - 36)]),
]
net = np.zeros((N, N), bool)
def stamp(pts, halfw=1):
    for pt in resample(pts, 3.0):
        ci, cj = cell_of(*pt)
        for dj in range(-halfw, halfw + 1):
            for di in range(-halfw, halfw + 1):
                a, b = ci + di, cj + dj
                if 0 <= a < N and 0 <= b < N: net[b, a] = True
for s in village_streets:
    stamp(s["p"], 1)
    for pt in resample(s["p"], 3.0):
        ci, cj = cell_of(*pt)
        for dj in range(-1, 2):
            for di in range(-1, 2):
                a, b = ci + di, cj + dj
                if 0 <= a < N and 0 <= b < N: core[b, a] = False   # streets are passable
village_net = net.copy()

NB = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, 1.41421), (1, -1, 1.41421), (-1, 1, 1.41421), (-1, -1, 1.41421)]

SMAX = [0.7]
def step_cost(i, j, a, b, dist, extra):
    h1 = hg[j, i]; h2 = hg[b, a]
    s = abs(h2 - h1) / (dist * CELL)
    if s > SMAX[0]: return None
    c = dist * CELL * (1 + (s / SLOPE_K) ** 2)
    if river[b, a]: c *= 2.5
    return c * extra(a, b)

def astar(start, goal, extra=lambda a, b: 1.0, blocked=None):
    blocked = forbid | plot_block | core if blocked is None else blocked
    gx, gy = goal
    def hfun(i, j): return math.hypot(i - gx, j - gy) * CELL
    openq = [(hfun(*start), 0.0, start)]; g = {start: 0.0}; prev = {}
    closed = set()
    while openq:
        f, gc, cur = heapq.heappop(openq)
        if cur in closed: continue
        if cur == goal:
            path = [cur]
            while cur in prev: cur = prev[cur]; path.append(cur)
            return path[::-1]
        closed.add(cur)
        i, j = cur
        for di, dj, dist in NB:
            a, b = i + di, j + dj
            if not (0 <= a < N and 0 <= b < N) or blocked[b, a]: continue
            c = step_cost(i, j, a, b, dist, extra)
            if c is None: continue
            ng = gc + c
            if ng < g.get((a, b), 1e18):
                g[(a, b)] = ng; prev[(a, b)] = cur
                heapq.heappush(openq, (ng + hfun(a, b), ng, (a, b)))
    return None

def to_network(start, targets_mask, extra=lambda a, b: 1.0, blocked=None):
    """Dijkstra from start to the nearest cell of targets_mask."""
    blocked = forbid | plot_block | core if blocked is None else blocked
    openq = [(0.0, start)]; g = {start: 0.0}; prev = {}; closed = set()
    while openq:
        gc, cur = heapq.heappop(openq)
        if cur in closed: continue
        i, j = cur
        if targets_mask[j, i] and cur != start:
            path = [cur]
            while cur in prev: cur = prev[cur]; path.append(cur)
            return path[::-1]
        closed.add(cur)
        for di, dj, dist in NB:
            a, b = i + di, j + dj
            if not (0 <= a < N and 0 <= b < N) or blocked[b, a]: continue
            c = step_cost(i, j, a, b, dist, extra)
            if c is None: continue
            ng = gc + c
            if ng < g.get((a, b), 1e18):
                g[(a, b)] = ng; prev[(a, b)] = cur
                heapq.heappush(openq, (ng, (a, b)))
    return None

def snap(x, z, blocked=None):
    blocked = forbid | plot_block | core if blocked is None else blocked
    ci, cj = cell_of(x, z); ci = min(N - 1, max(0, ci)); cj = min(N - 1, max(0, cj))
    if not blocked[cj, ci]: return (ci, cj)
    for r in range(1, 40):
        best = None
        for dj in range(-r, r + 1):
            for di in range(-r, r + 1):
                if max(abs(di), abs(dj)) != r: continue
                a, b = ci + di, cj + dj
                if 0 <= a < N and 0 <= b < N and not blocked[b, a]:
                    d = di * di + dj * dj
                    if best is None or d < best[0]: best = (d, (a, b))
        if best: return best[1]
    return (ci, cj)

def nearest_on_roads(p, maxd=30.0):
    best = None; bd = maxd
    for r in roads:
        pts = r["p"]
        for a, b in zip(pts[:-1], pts[1:]):
            if min(a[0], b[0]) - bd > p[0] or max(a[0], b[0]) + bd < p[0]: continue
            if min(a[1], b[1]) - bd > p[1] or max(a[1], b[1]) + bd < p[1]: continue
            ax, az = a; bx, bz = b; dx, dz = bx - ax, bz - az
            L2 = dx * dx + dz * dz
            t = 0 if L2 == 0 else max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / L2))
            q = (ax + t * dx, az + t * dz); d = math.dist(p, q)
            if d < bd: bd = d; best = q
    return best

roads = []
report = []
def add_road(kind, width, cells, start_pt=None, end_pt=None, note=""):
    pts = poly_from_cells(cells)
    if start_pt: pts[0] = start_pt
    if end_pt: pts[-1] = end_pt
    pts = resample(pts, 8.0)
    pts = smooth(pts, 5)
    j = nearest_on_roads(pts[-1])
    if j: pts[-1] = j
    pts = resample(pts, 4.0)
    roads.append(dict(k=kind, w=width, p=pts, note=note))
    for c in cells: net[c[1], c[0]] = True
    return pts

# ---------------------------------------------------------------- 1) perimeter main road
INS = 96.0
RING_W = float(os.environ.get('RING_W','45'))
SLOPE_K = float(os.environ.get('SLOPE_K','0.12'))
RING = HALF - INS
def ring_extra(a, b):
    x = -HALF + CELL * a + CELL / 2; z = -HALF + CELL * b + CELL / 2
    d = abs(max(abs(x), abs(z)) - RING)
    return 1 + (d / RING_W) ** 2
# waypoints: the NW corner sits on the mountain, so the loop leaves the border there and
# rounds the mountain's foot (weak border-hugging on that leg).
NWX = float(os.environ.get('NWX', '-1300'))
wps_f = [(NWX, -RING), (0, -RING), (RING, -RING), (RING, 0), (RING, RING), (0, RING), (-RING, RING), (-RING, 0)]
leg_w = [RING_W, RING_W, RING_W, RING_W, RING_W, RING_W, RING_W, float(os.environ.get('MTN_W', '500'))]
wps = [snap(*w) for w in wps_f]
ring_cells = []
SMAX[0] = float(os.environ.get('RING_SMAX', '0.5'))
for k in range(len(wps)):
    a = wps[k]; b = wps[(k + 1) % len(wps)]
    wk = leg_w[k]
    def ex(ca, cb, wk=wk):
        x = -HALF + CELL * ca + CELL / 2; z = -HALF + CELL * cb + CELL / 2
        d = abs(max(abs(x), abs(z)) - RING)
        return 1 + (d / wk) ** 2
    path = astar(a, b, ex)
    if path is None: raise SystemExit(f"ring leg {k} failed")
    ring_cells += path if not ring_cells else path[1:]
ring_pts = poly_from_cells(ring_cells)
ring_pts = resample(ring_pts, 8.0)
# close the loop cleanly
ring_pts = smooth(ring_pts + ring_pts[:6], 5)[:-6] if False else ring_pts
ring_pts = smooth(ring_pts, int(os.environ.get('RING_SMOOTH','40')))
ring_pts = resample(ring_pts + [ring_pts[0]], 4.0)
ring_pts[-1] = ring_pts[0]
roads.append(dict(k="main", w=9.0, p=ring_pts, note="perimeter loop", closed=True))
for c in ring_cells: net[c[1], c[0]] = True
net |= ndimage.binary_dilation(net, iterations=0 if False else 1) & False

# ---------------------------------------------------------------- 2) village streets + spokes to the ring
for s in village_streets:
    roads.append(dict(k=s["k"], w=s["w"], p=resample(s["p"], 4.0), note="village street"))
net |= village_net
ports = [(V[0] - 104, V[1]), (V[0] + 104, V[1]), (V[0], V[1] - 104), (V[0], V[1] + 132)]
ring_mask = np.zeros((N, N), bool)
for c in ring_cells: ring_mask[c[1], c[0]] = True
# each spoke heads for the part of the perimeter road on its own side (W, E, N, S)
xs_c = (-HALF + CELL * np.arange(N) + CELL / 2)
side_masks = [
    ring_mask & (xs_c[None, :] < -1700),      # west port  -> west edge
    ring_mask & (xs_c[None, :] > 1700),       # east port  -> east edge
    ring_mask & (xs_c[:, None] < -1700),      # north port -> top edge
    ring_mask & (xs_c[:, None] > 1700),       # south port -> bottom edge
]
for pi_, pt in enumerate(ports):
    st = snap(*pt)
    path = to_network(st, side_masks[pi_])
    if path is None: raise SystemExit("spoke failed")
    add_road("dirt2", 6.0, path, start_pt=pt, note=f"village spoke {pi_}")

# ---------------------------------------------------------------- 3) region destinations
def zone_pick(zone_id, fn):
    ys, xs = np.where(Zn == zone_id)
    return fn(xs, ys)
dest = []
# forest: closest forest cell to the village
ys, xs = np.where(Zn == 1)
fx = (xs * 8 - HALF + 4); fz = (ys * 8 - HALF + 4)
k = np.argmin((fx - V[0]) ** 2 + (fz - V[1]) ** 2); dest.append(("forest edge", fx[k], fz[k]))
cxf = np.median(fx); czf = np.median(fz); k = np.argmin((fx - cxf) ** 2 + (fz - czf) ** 2); dest.append(("forest heart", fx[k], fz[k]))
ys, xs = np.where(Zn == 4)
ax_ = (xs * 8 - HALF + 4); az_ = (ys * 8 - HALF + 4)
k = np.argmin((ax_ - V[0]) ** 2 + (az_ - V[1]) ** 2); dest.append(("farmland edge", ax_[k], az_[k]))
cxa = np.median(ax_); cza = np.median(az_); k = np.argmin((ax_ - cxa) ** 2 + (az_ - cza) ** 2); dest.append(("farmland heart", ax_[k], az_[k]))
ys, xs = np.where(Zn == 5)
lx = (xs * 8 - HALF + 4); lz = (ys * 8 - HALF + 4)
k = np.argmin((lx - V[0]) ** 2 + (lz - V[1]) ** 2); dest.append(("lake shore", lx[k], lz[k]))
ys, xs = np.where(Zn == 2)
mx_ = (xs * 8 - HALF + 4); mz_ = (ys * 8 - HALF + 4)
k = np.argmin((mx_ - V[0]) ** 2 + (mz_ - V[1]) ** 2); dest.append(("mountain foot", mx_[k], mz_[k]))
for name, x, z in dest:
    st = snap(x, z)
    path = to_network(st, net.copy())
    if path is None: report.append(f"destination {name}: FAILED"); continue
    add_road("dirt2", 5.0, path, note=f"to {name}")
    report.append(f"destination {name}: ok ({len(path)} cells)")

# ---------------------------------------------------------------- 4) plot roads (nearest-first so plots chain onto each other)
order = sorted(gates, key=lambda g: math.hypot(g["x"] - V[0], g["z"] - V[1]))
gate_roads = {}
for g in order:
    sx = g["x"] + g["nx"] * 20; sz = g["z"] + g["nz"] * 20
    st = snap(sx, sz)
    path = to_network(st, net.copy())
    if path is None:
        report.append(f"plot {g['id']}: FAILED"); continue
    pts = poly_from_cells(path)
    # approach the gate: straight lead-in along the gate normal
    lead = [(g["x"] + g["nx"] * 1.5, g["z"] + g["nz"] * 1.5), (g["x"] + g["nx"] * 10, g["z"] + g["nz"] * 10)]
    pts = lead + [pts[0]] + pts[1:] if math.dist(lead[1], pts[0]) > 2 else lead + pts[1:]
    pts = resample(pts, 8.0); pts = smooth(pts, 4); pts[0] = lead[0]
    j = nearest_on_roads(pts[-1])
    if j: pts[-1] = j
    pts = resample(pts, 4.0)
    roads.append(dict(k="dirt", w=4.0, p=pts, note=f"plot {g['id']}"))
    for c in path: net[c[1], c[0]] = True
    report.append(f"plot {g['id']}: ok ({len(path)} cells)")

# ---------------------------------------------------------------- verification
def pt_seg_dist(p, a, b):
    ax, az = a; bx, bz = b; dx, dz = bx - ax, bz - az
    L2 = dx * dx + dz * dz
    t = 0 if L2 == 0 else max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / L2))
    return math.hypot(p[0] - (ax + t * dx), p[1] - (az + t * dz))

def dist_to_roads(p, skip):
    best = 1e9
    for r in roads:
        if r is skip: continue
        pts = r["p"]
        for a, b in zip(pts[:-1], pts[1:]):
            if abs(a[0] - p[0]) > 60 and abs(b[0] - p[0]) > 60: continue
            if abs(a[1] - p[1]) > 60 and abs(b[1] - p[1]) > 60: continue
            best = min(best, pt_seg_dist(p, a, b))
    return best

terminal_ok = {f"plot {g['id']}" for g in gates} | {f"to {d[0]}" for d in dest}
loose = []
for r in roads:
    if r.get("closed"): continue
    if r["note"].startswith("village"): continue
    ends = [r["p"][0], r["p"][-1]]
    for ei, e in enumerate(ends):
        if r["note"] in terminal_ok and ei == 0 and r["note"].startswith("plot"):
            continue   # gate end is intentional
        if r["note"] in terminal_ok and r["note"].startswith("to ") and ei == 0:
            continue   # destination end is intentional
        d = dist_to_roads(e, r)
        if d > 6: loose.append((r["note"], ei, round(d, 1)))
report.append(f"unintended dead ends: {loose}")
# slope stats
mx = 0; wet = 0
for r in roads:
    pts = r["p"]
    for a, b in zip(pts[:-1], pts[1:]):
        s = abs(hh(*a) - hh(*b)) / max(0.1, math.dist(a, b)); mx = max(mx, s)
    for q in pts:
        if hh(*q) < SEA + 0.3: wet += 1
report.append(f"max road slope {mx:.2f}; points below waterline {wet}")
total = sum(sum(math.dist(a, b) for a, b in zip(r['p'][:-1], r['p'][1:])) for r in roads)
report.append(f"roads {len(roads)} total length {total/1000:.1f} km")

out = dict(v=1, roads=[dict(k=r["k"], w=r["w"], closed=bool(r.get("closed")), p=[round(c, 1) for q in r["p"] for c in q]) for r in roads])
json.dump(out, open(f"{OUT}/world_roads.json", "w"), separators=(",", ":"))

# ---------------------------------------------------------------- trees cleanup
scale = 2   # 0.5 m raster would be big; use 1 m raster
R = 1.0; M = int(WORLD / R)
mask = Image.new("L", (M, M), 0); dr = ImageDraw.Draw(mask)
def W2P(x, z): return ((x + HALF) / R, (z + HALF) / R)
for r in roads:
    wpx = max(2, int((r["w"] + 4.5) / R))
    pts = [W2P(*q) for q in r["p"]]
    dr.line(pts, fill=1, width=wpx)
    for q in pts[::3]:
        dr.ellipse([q[0] - wpx / 2, q[1] - wpx / 2, q[0] + wpx / 2, q[1] + wpx / 2], fill=1)
for h in houses:
    c, s = math.cos(h["ang"]), math.sin(h["ang"])
    hw = h["w"] / 2 + 4.5; hd = h["d"] / 2 + 4.5
    corners = []
    for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)):
        corners.append(W2P(h["x"] + lx * c + lz * s, h["z"] - lx * s + lz * c))
    dr.polygon(corners, fill=1)
for s in SHOPS:
    dr.rectangle([*W2P(s["x"] - s["hw"] - 3, s["z"] - s["hd"] - 3), *W2P(s["x"] + s["hw"] + 3, s["z"] + s["hd"] + 3)], fill=1)
mk = np.array(mask, bool)
removed = 0; kept = 0
for t in range(1, 6):
    arr = np.frombuffer(open(f"{SRC}/trees_Tree_0{t}.bin", "rb").read(), dtype="<f4").reshape(-1, 6)
    keep = np.ones(len(arr), bool)
    for idx, row in enumerate(arr):
        ci = int((row[0] + HALF) / R); cj = int((row[2] + HALF) / R)
        if 0 <= ci < M and 0 <= cj < M and mk[cj, ci]: keep[idx] = False
    removed += int((~keep).sum()); kept += int(keep.sum())
    arr[keep].astype("<f4").tofile(f"{OUT}/trees_Tree_0{t}.bin")
report.append(f"trees removed {removed}, kept {kept}")
report.append(f"village houses {len(houses)}: " + ", ".join(f"{k}={sum(1 for h in houses if h['t']==i)}" for i, k in enumerate(['cottage', 'city', 'apartment'])))
open(f"{OUT}/roads_report.txt", "w").write("\n".join(report))
print("\n".join(report))
