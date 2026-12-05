#!/usr/bin/env python3
"""Sanity checks for world_roads.json / village_houses.json (run: SRC=. OUT=./out python3 tools/verify_roads.py)"""
import os, json, math, sys
import numpy as np
SRC = os.environ.get("SRC", "."); OUT = os.environ.get("OUT", "./out")
roads = json.load(open(f"{OUT}/world_roads.json"))["roads"]
houses = json.load(open(f"{OUT}/village_houses.json"))
plots = json.load(open(f"{SRC}/world_plots.json"))
H = np.frombuffer(open(f"{SRC}/world_height_1025.r16", "rb").read(), dtype="<u2").reshape(1025, 1025).astype(np.float32) / 65535 * 640
V = (118.0, -66.0)
def pts(r): return list(zip(r["p"][0::2], r["p"][1::2]))
def hh(x, z):
    u = min(1024 - 1e-3, max(0, (x + 2048) / 4)); v = min(1024 - 1e-3, max(0, (z + 2048) / 4)); a, b = int(u), int(v); fu, fv = u - a, v - b
    c = H[b, a]; e = H[b, a + 1]; xx = H[b + 1, a]; vv = H[b + 1, a + 1]
    return c + fu * (e - c) + fv * (xx - c) if fu + fv <= 1 else vv + (1 - fu) * (xx - vv) + (1 - fv) * (e - vv)
def inside(poly, x, z):
    c = False; n = len(poly)
    for i in range(n):
        a = poly[i]; b = poly[(i + 1) % n]
        if (a[1] > z) != (b[1] > z) and x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c
def seg_d(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dz * dz
    t = 0 if L2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz)
fail = 0
# 1) roads never cross a plot's fenced area (gate lead-in excepted: first 6 m of 'dirt' roads)
for r in roads:
    P = pts(r)
    for i, q in enumerate(P):
        if r["k"] == "dirt" and i < 3: continue
        for pl in plots:
            if inside(pl["poly"], *q):
                print("ROAD INSIDE PLOT", pl["id"], r["k"], [round(c) for c in q]); fail += 1; break
# 2) road/house overlap
for h in houses:
    c, s = math.cos(h["ang"]), math.sin(h["ang"])
    for r in roads:
        for q in pts(r):
            if abs(q[0] - h["x"]) > 20 or abs(q[1] - h["z"]) > 20: continue
            dx, dz = q[0] - h["x"], q[1] - h["z"]
            lx = dx * c - dz * s; lz = dx * s + dz * c      # world -> local (inverse of three.js rotation.y)
            if abs(lx) < h["w"] / 2 + r["w"] / 2 and abs(lz) < h["d"] / 2 + r["w"] / 2 - 0.5 and abs(lx) < h["w"] / 2 + r["w"] / 2 - 0.5:
                print("ROAD TOUCHES HOUSE", h["id"], r["k"]); fail += 1; break
# 3) house/house overlap handled in generator (SAT); re-check by centre distance
for i, a in enumerate(houses):
    for b in houses[i + 1:]:
        if math.dist((a["x"], a["z"]), (b["x"], b["z"])) < (min(a["w"], a["d"]) + min(b["w"], b["d"])) / 2:
            print("HOUSES TOO CLOSE", a["id"], b["id"]); fail += 1
# 4) connectivity
n = len(roads); par = list(range(n))
def find(x):
    while par[x] != x: par[x] = par[par[x]]; x = par[x]
    return x
for i, r in enumerate(roads):
    ends = [pts(r)[0], pts(r)[-1]]
    for e in ends:
        for j, o in enumerate(roads):
            if i == j: continue
            P = pts(o)
            if any(seg_d(e, a, b) < 2.5 for a, b in zip(P[:-1], P[1:])):
                par[find(i)] = find(j); break
    # also crossings with village streets handled through endpoints of branches
comps = {find(i) for i in range(n)}
print("road components:", len(comps), "of", n, "roads")
for i in range(n):
    if find(i) != find(0): print("  disconnected:", roads[i]["k"], [round(c) for c in pts(roads[i])[0]])
fail += (len(comps) - 1)
# 5) every plot gate reached
for pl in plots:
    gi = pl["gi"]; poly = pl["poly"]; a = poly[gi]; b = poly[(gi + 1) % len(poly)]; m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    best = min(math.dist(m, q) for r in roads for q in pts(r))
    if best > 6: print("GATE NOT REACHED", pl["id"], round(best, 1)); fail += 1
# 6) slopes
worst = 0
for r in roads:
    P = pts(r)
    for a, b in zip(P[:-1], P[1:]): worst = max(worst, abs(hh(*a) - hh(*b)) / max(.1, math.dist(a, b)))
print("max slope (4 m step): %.2f (player limit 1.2)" % worst)
if worst > 1.0: fail += 1
print("FAILURES:", fail)
sys.exit(1 if fail else 0)
