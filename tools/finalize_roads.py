"""Cleans world_roads_v2.json: drops duplicate points and removes sharp hooks (junction snaps, smoothing cusps)
that would fold the road ribbon. Run last:  SRC=.. OUT=../out_v2 python3 finalize_roads.py  (then copy to project root)"""
import os, json, numpy as np
OUT = os.environ.get('OUT', '../out_v2')
doc = json.load(open(f'{OUT}/world_roads_v2.json'))

def sharp_idx(a, thr=0.25):
    d = np.diff(a, axis=0); L = np.hypot(d[:, 0], d[:, 1]); d = d / np.maximum(L, 1e-9)[:, None]
    cos = (d[1:] * d[:-1]).sum(1); return [i + 1 for i in np.nonzero(cos < thr)[0]]

def clean(a, closed):
    keep = [0]
    for i in range(1, len(a)):
        if np.hypot(*(a[i] - a[keep[-1]])) > 0.4: keep.append(i)
    if keep[-1] != len(a) - 1:
        if len(keep) > 1: keep[-1] = len(a) - 1
        else: keep.append(len(a) - 1)
    a = a[keep]
    for _ in range(8):
        s = sharp_idx(a)
        if not s: break
        i = s[0]
        lo, hi = max(1, i - 3), min(len(a) - 1, i + 4)            # interior cusp: relax the neighbourhood
        for _k in range(6):
            b = a.copy(); b[lo:hi] = 0.5 * a[lo:hi] + 0.25 * (a[lo - 1:hi - 1] + a[lo + 1:hi + 1]); a = b
    return a

def resample(a, step=3.0):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
    if d[-1] < step * 1.5: return a
    t = np.r_[np.arange(0, d[-1] - step * 0.5, step), d[-1]]
    return np.c_[np.interp(t, d, a[:, 0]), np.interp(t, d, a[:, 1])]


def relax_tight(a, thr=0.5, passes=40):
    """smooth every turn sharper than ~60 degrees (ribbon would fold) over a +-8 point window"""
    for _ in range(passes):
        s = sharp_idx(a, thr)
        if not s: break
        for i in s:
            lo, hi = max(1, i - 8), min(len(a) - 1, i + 9)
            b = a.copy(); b[lo:hi] = 0.5 * a[lo:hi] + 0.25 * (a[lo - 1:hi - 1] + a[lo + 1:hi + 1]); a = b
    return a


def relax_curv(a, w, passes=60):
    """the ribbon is offset by ~0.6*w each side: a curve tighter than that radius folds on its inside, so smooth it"""
    rmin = 0.62 * w + 1.0
    for _ in range(passes):
        d = np.diff(a, axis=0); L = np.hypot(d[:, 0], d[:, 1]); t = d / np.maximum(L, 1e-9)[:, None]
        cross = t[:-1, 0] * t[1:, 1] - t[:-1, 1] * t[1:, 0]; dot = (t[:-1] * t[1:]).sum(1)
        th = np.abs(np.arctan2(cross, dot)); seg = 0.5 * (L[:-1] + L[1:])
        rad = seg / np.maximum(th, 1e-6)
        bad = np.nonzero(rad < rmin)[0] + 1
        if len(bad) == 0: break
        for i in bad:
            lo, hi = max(1, i - 6), min(len(a) - 1, i + 7)
            b = a.copy(); b[lo:hi] = 0.5 * a[lo:hi] + 0.25 * (a[lo - 1:hi - 1] + a[lo + 1:hi + 1]); a = b
    return a


fixed = 0; left = 0
doc['roads'] = [r for r in doc['roads'] if r['k'] in ('stripe', 'path') or len(r['p']) < 6 or float(np.hypot(*np.diff(np.array(r['p']).reshape(-1, 2), axis=0).T).sum()) >= 8.0]
for r in doc['roads']:
    a = np.array(r['p']).reshape(-1, 2)
    if len(a) < 3: continue
    b = relax_curv(relax_tight(resample(clean(a, bool(r.get('closed'))), 3.0 if r['k'] != 'stripe' else 2.5)), r['w'])
    if len(b) != len(a) or not np.allclose(a[:len(b)], b[:len(a)]): fixed += 1
    if len(b) >= 3 and sharp_idx(b, 0.5): left += 1
    r['p'] = [round(float(v), 1) for v in b.ravel()]
json.dump(doc, open(f'{OUT}/world_roads_v2.json', 'w'), separators=(',', ':'))
print('roads cleaned:', fixed, '| still with a turn sharper than 60 deg:', left)

# ---- keep village props clear of the cleaned roads (smoothing moved the centre lines by up to a few metres) ----
from scipy.spatial import cKDTree
vp = f'{OUT}/village_v2.json'
if os.path.exists(vp):
    V = json.load(open(vp)); lines = []
    for r in doc['roads']:
        if r['k'] in ('stripe', 'parking'): continue
        a = np.array(r['p']).reshape(-1, 2); lines.append((cKDTree(a), r['w'] / 2, r['k'] in ('walk', 'path')))
    def clear(x, z, extra, lamp=False):
        return all(t.query([x, z])[0] - hw >= (1.2 if (small and not lamp) else (0.0 if small else extra)) for t, hw, small in lines)
    n0 = len(V['trees']); V['trees'] = [t for t in V['trees'] if clear(t[0], t[1], 3.2)]
    l0 = len(V['lamps']); V['lamps'] = [l for l in V['lamps'] if clear(l[0], l[1], 0.8, True)]
    json.dump(V, open(vp, 'w'), separators=(',', ':'))
    print(f"village props kept clear of roads: trees {n0}->{len(V['trees'])}, lamps {l0}->{len(V['lamps'])}")
