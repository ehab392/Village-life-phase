"""Generates world_plots_v2.json: 82 big, irregular plots over the 8192x8192 world.

Plots are much larger than the originals (6,200-24,000 m2 -> 24,000-160,000 m2).
Only a circular BUILD PAD inside each plot is levelled (`pad`); the rest of the
plot keeps its natural terrain. Gates are provisional here; gen_roads_v2.py
re-aims each gate at the road network it connects to.
Run: SRC=. OUT=./out_v2 python3 tools/gen_plots_v2.py
"""
import os, json, math, random, sys
import numpy as np
from scipy.ndimage import uniform_filter
from worldlib import *

OUT = os.environ.get('OUT', './out_v2'); os.makedirs(OUT, exist_ok=True)
AREA = {'small': 24000, 'medium': 48000, 'large': 90000, 'xl': 160000}
PAD_R = {'small': 34, 'medium': 46, 'large': 56, 'xl': 62}
PAD_MARGIN = 26.0
MIN_SEP = 70.0
VILLAGE_RESERVED = 480.0         # kept free for the enlarged village
# quotas: category -> {tier: count}
QUOTA = {
    'farmland': {'xl': 6, 'large': 14, 'medium': 8, 'small': 6},
    'wild':     {'xl': 4, 'large': 2, 'medium': 12, 'small': 10},
    'village':  {'large': 4, 'medium': 8, 'small': 8},
}
# base price per (tier, category) taken from the old plot table medians, x PRICE_MULT for the bigger size
OLD_PRICE = {('small', 'village'): 1900, ('small', 'farmland'): 1175, ('small', 'wild'): 1450,
             ('medium', 'village'): 2500, ('medium', 'farmland'): 1900, ('medium', 'wild'): 2400,
             ('large', 'village'): 5650, ('large', 'farmland'): 3350, ('large', 'wild'): 4550,
             ('xl', 'village'): 9000, ('xl', 'farmland'): 7000, ('xl', 'wild'): 7800}
PRICE_MULT = 2.2

rng = random.Random(20260)
vx, vz = VILLAGE

# ---------------- candidate cells (64 u grid) ----------------
S = 64
cs = np.arange(-HALF + 400, HALF - 400 + 1, S)
CX, CZ = np.meshgrid(cs, cs)
cxf, czf = CX.ravel(), CZ.ravel()
slope_full = np.hypot(*np.gradient(H, 4.0))
mean_slope = uniform_filter(slope_full, size=40)           # 160 u window
ms = mean_slope[np.clip(((czf + HALF) / 4).astype(int), 0, N - 1), np.clip(((cxf + HALF) / 4).astype(int), 0, N - 1)]
zc = zone_at(cxf, czf); hc = base(cxf, czf); dv = np.hypot(cxf - vx, czf - vz)
okb = (hc > SEA + 6) & (zc != 5) & (zc != 2) & (zc != 6)
CAND = {
    'village': np.where(okb & (dv >= VILLAGE_RESERVED) & (dv <= 1500) & (ms < 0.14))[0],
    'farmland': np.where(okb & (zc == 4) & (dv > 700) & (ms < 0.10))[0],
    'wild': np.where(okb & ((zc == 0) | (zc == 1)) & (dv > 1500) & (ms < 0.16))[0],
}
print({k: len(v) for k, v in CAND.items()}, 'candidate cells')

ROUT = routable()
placed = []      # dicts with P, bbox


def has_reachable_gate(P):
    n = len(P)
    for e in range(n):
        a, b = P[e], P[(e + 1) % n]; ed = b - a; l = float(np.hypot(*ed))
        if l < 20: continue
        t = ed / l; nrm = np.array([t[1], -t[0]]); o = (a + b) / 2 + nrm * 34
        i = int(round((o[1] + HALF) / 16)); j = int(round((o[0] + HALF) / 16))
        if 0 <= i < 513 and 0 <= j < 513 and ROUT[i, j] and abs(base(*((a + b) / 2)) - base(*o)) / 34 < 0.18: return True
    return False


def far_enough(P, bb):
    for q in placed:
        qb = q['bb']
        if bb[0] > qb[1] + MIN_SEP or bb[1] < qb[0] - MIN_SEP or bb[2] > qb[3] + MIN_SEP or bb[3] < qb[2] - MIN_SEP: continue
        a = boundary_pts(P, 8.0); b = boundary_pts(q['P'], 8.0)
        if min(pdist(q['P'], a).min(), pdist(P, b).min()) < MIN_SEP: return False
    return True


def terrain_ok(P, tier, cat, relax):
    ins = grid_pts(P, 8.0 if AREA[tier] > 60000 else 6.0)
    if len(ins) < 40: return None
    h = base(ins[:, 0], ins[:, 1]); zz = zone_at(ins[:, 0], ins[:, 1])
    if h.min() < SEA + 3 or (zz >= 5).any(): return None
    if (zz == 2).mean() > 0.12: return None
    sl = slope_at(ins[:, 0], ins[:, 1])
    if sl.mean() > (0.15 if relax else 0.12) or np.percentile(sl, 90) > (0.34 if relax else 0.28): return None
    # dry margin around the fence
    bp = boundary_pts(P, 10.0); c = P.mean(axis=0); d = bp - c; d /= (np.hypot(d[:, 0], d[:, 1])[:, None] + 1e-9)
    ring = np.vstack([bp + d * o for o in (6, 14)])
    if np.abs(ring).max() > HALF - 250: return None
    if base(ring[:, 0], ring[:, 1]).min() < SEA + 1 or (zone_at(ring[:, 0], ring[:, 1]) >= 5).any(): return None
    # best build pad: circle with the lowest height RMS, fully inside with a margin
    r = PAD_R[tier]
    cand = ins[seg_dist(P, ins) >= r + 8]
    if len(cand) == 0: return None
    cand = cand[rng_np.choice(len(cand), size=min(120, len(cand)), replace=False)]
    offs = [(0.0, 0.0)] + [(rr * r * math.cos(a), rr * r * math.sin(a)) for rr in (.35, .7, 1.0) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
    offs = np.array(offs)
    best = None
    for c0 in cand:
        pts = c0 + offs; hh = base(pts[:, 0], pts[:, 1]); pad = hh.mean(); dev = np.abs(hh - pad)
        rms = math.sqrt((dev ** 2).mean())
        if dev.max() > (8.5 if relax else 6.5) or rms > (3.4 if relax else 2.6): continue
        if best is None or rms < best[0]: best = (rms, c0, round(float(pad), 1), float(dev.max()))
    return best


rng_np = np.random.RandomState(99)
FAMS = ['quad', 'penta', 'L', 'hexa', 'trap', 'hepta']
jobs = []
for cat, q in QUOTA.items():
    for tier, n in q.items():
        jobs += [(tier, cat)] * n
jobs.sort(key=lambda j: -AREA[j[0]])
fails = 0
for k, (tier, cat) in enumerate(jobs):
    done = None
    cells = CAND[cat]
    for scale in (1.0, 0.9, 0.8):
        for att in range(2500):
            ci = cells[rng.randrange(len(cells))]
            cx = cxf[ci] + rng.uniform(-S / 2, S / 2); cz = czf[ci] + rng.uniform(-S / 2, S / 2)
            fam = FAMS[rng.randrange(len(FAMS))]
            P = make_shape(fam, rng, AREA[tier] * scale) + np.array([cx, cz])
            if np.abs(P).max() > HALF - 320: continue
            if np.min(np.hypot(P[:, 0] - vx, P[:, 1] - vz)) < VILLAGE_RESERVED - 40: continue
            if not shape_ok(P, fam, 16): continue
            if not has_reachable_gate(P): continue
            bb = (P[:, 0].min(), P[:, 0].max(), P[:, 1].min(), P[:, 1].max())
            if not far_enough(P, bb): continue
            t = terrain_ok(P, tier, cat, relax=(att > 1200 or scale < 1))
            if t is None: continue
            done = (P, bb, t, fam, scale); break
        if done: break
    if not done:
        fails += 1; print('FAILED', tier, cat); continue
    P, bb, t, fam, scale = done
    placed.append(dict(P=ensure_ccw(P), bb=bb, tier=tier, cat=cat, pad=t, fam=fam))
    print(f'{k+1:3d}/{len(jobs)} {tier:6s} {cat:8s} {fam:5s} area={abs(area(P)):8.0f} padRMS={t[0]:.2f}', flush=True)

# ids by distance from village
placed.sort(key=lambda q: math.hypot(q['P'].mean(0)[0] - vx, q['P'].mean(0)[1] - vz))
out = []
prng = random.Random(5)
for n, q in enumerate(placed, 1):
    P = q['P']; ccx, ccz = P.mean(axis=0)
    mnx, mxx, mnz, mxz = q['bb']
    want = np.array([vx - ccx, vz - ccz]); want /= (np.hypot(*want) + 1e-9)
    g = pick_gate(P, want); gi = g[1]; nrm = g[2]
    letter = max(DIRS, key=lambda kk: nrm @ np.array(DIRS[kk], float))
    price = OLD_PRICE[(q['tier'], q['cat'])] * PRICE_MULT * prng.uniform(0.92, 1.1)
    price = int(round(price / 50.0) * 50)
    zone = 'village' if q['cat'] == 'village' else ('farmland' if q['cat'] == 'farmland' else 'wild')
    out.append(dict(id=f'p{n}', cx=round((mnx + mxx) / 2, 1), cz=round((mnz + mxz) / 2, 1), w=int(math.ceil(mxx - mnx)), d=int(math.ceil(mxz - mnz)),
                    tier=q['tier'], zone=zone, price=price, gate=letter, padH=q['pad'][2], area=int(round(abs(area(P)))), gi=int(gi),
                    pad=dict(x=round(float(q['pad'][1][0]), 1), z=round(float(q['pad'][1][1]), 1), r=PAD_R[q['tier']], m=PAD_MARGIN),
                    poly=[[round(float(x), 1), round(float(z), 1)] for x, z in P]))
json.dump(out, open(f'{OUT}/world_plots_v2.json', 'w'), separators=(',', ':'))
print('plots:', len(out), 'failed:', fails, 'total area m2:', sum(o['area'] for o in out))
