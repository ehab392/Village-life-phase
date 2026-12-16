"""Shared helpers for the v2 (8192x8192) world generators."""
import os, math
import numpy as np

SRC = os.environ.get('SRC', '.')
HALF = 4096.0
N = 2049                       # height samples per side, 4 units each
NZ = 1024                      # zone cells per side, 8 units each
HEIGHT_SCALE = 640.0
SEA = 28.0
VILLAGE = (118.0, -66.0)
ZONE_NAMES = ['wild', 'forest', 'mountain', 'village', 'farmland', 'lake', 'river']

H = (np.fromfile(f'{SRC}/world_height_2049.r16', dtype='<u2').astype(np.float64) / 65535 * HEIGHT_SCALE).reshape(N, N)
Z = np.fromfile(f'{SRC}/world_zones_1024.bin', dtype=np.uint8).reshape(NZ, NZ)


def base(x, z):
    """Same triangle interpolation as the game (shared/world.ts baseHeightAt)."""
    x = np.asarray(x, float); z = np.asarray(z, float)
    cu = np.clip((x + HALF) / 4, 0, N - 1.0001); cv = np.clip((z + HALF) / 4, 0, N - 1.0001)
    j = np.floor(cu).astype(int); i = np.floor(cv).astype(int); u = cu - j; v = cv - i
    ha = H[i, j]; hb = H[i, j + 1]; hc = H[i + 1, j]; hd = H[i + 1, j + 1]
    return np.where(u + v <= 1, ha + u * (hb - ha) + v * (hc - ha), hd + (1 - u) * (hc - hd) + (1 - v) * (hb - hd))


def zone_at(x, z):
    return Z[np.clip(((np.asarray(z) + HALF) // 8).astype(int), 0, NZ - 1),
             np.clip(((np.asarray(x) + HALF) // 8).astype(int), 0, NZ - 1)]


def slope_at(x, z, d=4.0):
    gx = (base(x + d, z) - base(x - d, z)) / (2 * d)
    gz = (base(x, z + d) - base(x, z - d)) / (2 * d)
    return np.hypot(gx, gz)


# ------------------------------------------------------------- polygons
def area(P):
    P = np.asarray(P); x, z = P[:, 0], P[:, 1]
    return 0.5 * np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z)


def ensure_ccw(P):
    return P if area(P) > 0 else P[::-1].copy()


def seg_dist(P, pts):
    P = np.asarray(P); Q = np.roll(P, -1, axis=0); d2 = np.full(len(pts), 1e18)
    for a, b in zip(P, Q):
        ab = b - a; l2 = ab @ ab
        t = np.clip(((pts - a) @ ab) / l2, 0, 1) if l2 > 0 else np.zeros(len(pts))
        c = a + t[:, None] * ab; d2 = np.minimum(d2, ((pts - c) ** 2).sum(1))
    return np.sqrt(d2)


def inside(P, pts):
    P = np.asarray(P); x = pts[:, 0]; z = pts[:, 1]; res = np.zeros(len(pts), bool)
    n = len(P); j = n - 1
    for i in range(n):
        xi, zi = P[i]; xj, zj = P[j]
        cond = ((zi > z) != (zj > z)) & (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi)
        res ^= cond; j = i
    return res


def pdist(P, pts):
    d = seg_dist(P, pts); d[inside(P, pts)] = 0; return d


def simple(P):
    n = len(P)

    def ccw(a, b, c): return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]
        for j in range(i + 1, n):
            if abs(i - j) <= 1 or (i == 0 and j == n - 1): continue
            c, d = P[j], P[(j + 1) % n]
            if ccw(a, b, c) * ccw(a, b, d) < 0 and ccw(c, d, a) * ccw(c, d, b) < 0: return False
    return True


def angles_ok(P, lo=62, hi=205, allow_reflex=False):
    n = len(P)
    for i in range(n):
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        v1 = a - b; v2 = c - b
        ang = math.degrees(math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1 @ v2)) % 360
        ang = min(ang, 360 - ang) if not allow_reflex else ang
        if ang < lo: return False
    return True


def edges_ok(P, minlen=11):
    Q = np.roll(P, -1, axis=0); return (np.hypot(*(Q - P).T) >= minlen).all()


def grid_pts(P, step=5.0):
    gx, gz = np.meshgrid(np.arange(P[:, 0].min(), P[:, 0].max() + step, step), np.arange(P[:, 1].min(), P[:, 1].max() + step, step))
    pts = np.c_[gx.ravel(), gz.ravel()]; return pts[inside(P, pts)]


def boundary_pts(P, step=4.0):
    out = []; n = len(P)
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]; m = max(1, int(np.hypot(*(b - a)) / step))
        for k in range(m): out.append(a + (b - a) * k / m)
    return np.array(out)


def make_shape(fam, rng, target):
    """CCW polygon centred on origin with area == target (varied, non-identical shapes)."""
    asp = rng.uniform(0.70, 1.42)
    a, b = math.sqrt(target * asp), math.sqrt(target / asp)
    if fam == 'quad':
        P = np.array([[-a / 2, -b / 2], [a / 2, -b / 2], [a / 2, b / 2], [-a / 2, b / 2]], float)
        P += np.array([[rng.uniform(-.16, .16) * a, rng.uniform(-.16, .16) * b] for _ in range(4)])
    elif fam == 'trap':
        k = rng.uniform(.66, .85)
        P = np.array([[-a / 2, -b / 2], [a / 2, -b / 2], [a / 2 * k, b / 2], [-a / 2 * k, b / 2]], float)
        P[:, 0] += rng.uniform(-.12, .12) * a * np.array([0, 0, 1, 1])
    elif fam in ('penta', 'hexa', 'hepta'):
        n = {'penta': 5, 'hexa': 6, 'hepta': 7}[fam]
        angs = np.sort(np.linspace(0, 2 * math.pi, n, endpoint=False) + rng.uniform(0, 2 * math.pi / n) + np.array([rng.uniform(-.17, .17) for _ in range(n)]))
        r = np.array([rng.uniform(.84, 1.0) for _ in range(n)])
        P = np.c_[np.cos(angs) * r * a * 0.62, np.sin(angs) * r * b * 0.62]
    else:  # 'L'
        nw, nd = rng.uniform(.3, .46) * a, rng.uniform(.3, .46) * b
        P = np.array([[-a / 2, -b / 2], [a / 2, -b / 2], [a / 2, b / 2 - nd], [a / 2 - nw, b / 2 - nd], [a / 2 - nw, b / 2], [-a / 2, b / 2]], float)
        P += np.array([[rng.uniform(-.05, .05) * a, rng.uniform(-.05, .05) * b] for _ in range(len(P))])
        for _ in range(rng.randint(0, 3)): P = np.c_[-P[:, 1], P[:, 0]]
    P = ensure_ccw(P)
    P = P * math.sqrt(target / abs(area(P)))
    P = P - P.mean(axis=0)
    th = math.radians(rng.uniform(-38, 38)) + (math.pi / 2 * rng.randint(0, 3))
    R = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]])
    return P @ R.T


def shape_ok(P, fam, minedge=14):
    P = np.asarray(P); A = abs(area(P)); per = np.hypot(*(np.roll(P, -1, axis=0) - P).T).sum()
    if 4 * math.pi * A / per ** 2 < 0.56: return False
    if not simple(P) or not edges_ok(P, minedge): return False
    if fam != 'L' and not angles_ok(P, 60, 200): return False
    if fam == 'L' and not angles_ok(P, 60, 300, True): return False
    gx, gz = np.meshgrid(np.linspace(P[:, 0].min(), P[:, 0].max(), 30), np.linspace(P[:, 1].min(), P[:, 1].max(), 30))
    pts = np.c_[gx.ravel(), gz.ravel()]; ins = inside(P, pts)
    if ins.sum() == 0: return False
    return seg_dist(P, pts[ins]).max() >= 0.30 * math.sqrt(A)


DIRS = {'N': (0, -1), 'S': (0, 1), 'W': (-1, 0), 'E': (1, 0)}


def pick_gate(P, want):
    """edge whose outward normal best matches the unit vector `want` -> (score, edge index, normal)."""
    want = np.asarray(want, float); best = None; n = len(P)
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]; e = b - a; l = math.hypot(*e)
        if l < 18: continue
        t = e / l; nrm = np.array([t[1], -t[0]])
        score = nrm @ want + 0.0008 * l
        if best is None or score > best[0]: best = (score, i, nrm)
    return best


def inscribed_point(P, step=6.0):
    """point inside P farthest from its boundary (pole of inaccessibility, grid approx)."""
    pts = grid_pts(P, step)
    d = seg_dist(P, pts)
    k = int(np.argmax(d)); return pts[k], float(d[k])


def routable(grade_max=0.20, village_r=310.0):
    """bool grid (513x513, 16 u) of cells in the main drivable component (no steep ground / water / village disc)."""
    from scipy.ndimage import label
    G = 16.0; NG = 513
    gx = -HALF + G * np.arange(NG); GX, GZ = np.meshgrid(gx, gx)
    Hs = H[::4, ::4]; gy_, gx_ = np.gradient(Hs, G); gr = np.hypot(gx_, gy_)
    zs = Z[np.clip(((GZ + HALF) // 8).astype(int), 0, NZ - 1), np.clip(((GX + HALF) // 8).astype(int), 0, NZ - 1)]
    ok = (gr <= grade_max) & (Hs >= SEA + 2.0) & (zs < 5) & (np.hypot(GX - VILLAGE[0], GZ - VILLAGE[1]) >= village_r)
    ok &= (np.abs(GX) <= HALF - 150) & (np.abs(GZ) <= HALF - 150)
    lab, _ = label(ok, structure=np.ones((3, 3)))
    sz = np.bincount(lab.ravel()); sz[0] = 0
    return lab == int(np.argmax(sz))
