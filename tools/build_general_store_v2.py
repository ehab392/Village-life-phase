#!/usr/bin/env python3
"""General Store (Ranch Simulator style) -> GLB. Units: meters, Y up.
Origin: center of building footprint at ground level. Building front faces +Z.
Requires: numpy, Pillow. Run: python3 build_general_store.py
"""
import json, struct, io, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

rng = np.random.default_rng(7)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
def font(sz):
    try: return ImageFont.truetype(FONT, sz)
    except Exception: return ImageFont.load_default()

# ---------------------------------------------------------------- textures
def noise_tex(base, var, size=256):
    a = np.full((size, size, 3), base, np.float32)
    a += rng.normal(0, var, (size, size, 1))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def brick_tex(size=256):
    img = Image.new("RGB", (size, size), (150, 140, 130))  # mortar
    d = ImageDraw.Draw(img)
    rows, per = 10, 4
    h, w = size / rows, size / per
    for r in range(rows):
        off = (w / 2) if r % 2 else 0
        for c in range(-1, per + 1):
            x0 = c * w + off + 2
            col = tuple(int(v) for v in np.clip(np.array([128, 52, 42]) + rng.normal(0, 9, 3), 0, 255))
            d.rectangle([x0, r * h + 2, x0 + w - 4, (r + 1) * h - 2], fill=col)
    return img

def shingle_tex(size=256):
    img = Image.new("RGB", (size, size), (60, 55, 52))
    d = ImageDraw.Draw(img)
    rows = 8
    h = size / rows
    for r in range(rows):
        for c in range(8):
            x0 = c * 32 + (16 if r % 2 else 0)
            g = int(np.clip(88 + rng.normal(0, 8), 60, 120))
            d.rectangle([x0, r * h, x0 + 30, (r + 1) * h - 2], fill=(g, g - 4, g - 8))
    return img

def sign_general():
    img = Image.new("RGB", (512, 160), (18, 22, 28))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([6, 6, 505, 153], 14, outline=(60, 120, 120), width=5)
    d.rounded_rectangle([16, 16, 495, 143], 10, outline=(200, 150, 60), width=2)
    f = font(50)
    t = "GENERAL STORE"
    w = d.textlength(t, font=f)
    d.text(((512 - w) / 2, 52), t, font=f, fill=(235, 165, 60))
    return img

def sign_sell():
    img = Image.new("RGB", (512, 160), (25, 45, 150))
    d = ImageDraw.Draw(img)
    d.rectangle([5, 5, 506, 154], outline=(230, 235, 255), width=5)
    f = font(78)
    t = "SELL AREA"
    w = d.textlength(t, font=f)
    d.text(((512 - w) / 2, 34), t, font=f, fill=(240, 244, 255))
    return img

def sell_pad():
    img = noise_tex((120, 116, 110), 6, 512)
    d = ImageDraw.Draw(img)
    d.rectangle([14, 14, 497, 497], outline=(225, 110, 30), width=14)
    d.rectangle([44, 44, 467, 467], outline=(225, 110, 30), width=4)
    f = font(84)
    t = "SELL"
    w = d.textlength(t, font=f)
    d.text(((512 - w) / 2, 170), t, font=f, fill=(225, 110, 30))
    t = "AREA"
    w = d.textlength(t, font=f)
    d.text(((512 - w) / 2, 270), t, font=f, fill=(225, 110, 30))
    return img

def wood_tex(size=256):
    img = Image.new("RGB", (size, size), (110, 76, 46)); d = ImageDraw.Draw(img)
    for r in range(8):
        g = int(np.clip(112 + rng.normal(0, 10), 80, 140))
        d.rectangle([0, r * 32 + 1, size, (r + 1) * 32 - 2], fill=(g, int(g * .68), int(g * .42)))
    return img

TEX = {
    "wood": wood_tex(),
    "brick": brick_tex(), "roof": shingle_tex(),
    "asphalt": noise_tex((58, 58, 60), 7), "concrete": noise_tex((150, 148, 143), 6),
    "sign_general": sign_general(), "sign_sell": sign_sell(), "sell_pad": sell_pad(),
}

# material name -> (baseColor rgba, metallic, roughness, texture key or None, alpha mode)
MATS = {
    "brick":        ((1, 1, 1, 1), 0, 0.9, "brick"),
    "roof":         ((1, 1, 1, 1), 0, 0.85, "roof"),
    "paint_blue":   ((0.30, 0.45, 0.62, 1), 0, 0.7, None),
    "glass":        ((0.55, 0.75, 0.90, 0.35), 0, 0.1, None),
    "metal":        ((0.10, 0.10, 0.11, 1), 0.6, 0.5, None),
    "concrete":     ((1, 1, 1, 1), 0, 0.9, "concrete"),
    "asphalt":      ((1, 1, 1, 1), 0, 0.95, "asphalt"),
    "paint_white":  ((0.88, 0.88, 0.86, 1), 0, 0.6, None),
    "notice_red":   ((0.65, 0.10, 0.10, 1), 0, 0.7, None),
    "sign_general": ((1, 1, 1, 1), 0, 0.6, "sign_general"),
    "sign_sell":    ((1, 1, 1, 1), 0, 0.6, "sign_sell"),
    "sell_pad":     ((1, 1, 1, 1), 0, 0.9, "sell_pad"),
    "plaster":      ((0.86, 0.82, 0.72, 1), 0, 0.95, None),
    "wood_floor":   ((1, 1, 1, 1), 0, 0.9, "wood"),
    "wood_dark":    ((0.36, 0.24, 0.14, 1), 0, 0.9, None),
    "rug_red":      ((0.55, 0.14, 0.12, 1), 0, 1.0, None),
    "good_tan":     ((0.76, 0.64, 0.40, 1), 0, 0.9, None),
    "good_green":   ((0.30, 0.52, 0.28, 1), 0, 0.9, None),
    "good_grey":    ((0.55, 0.57, 0.60, 1), 0, 0.6, None),
    "good_cream":   ((0.90, 0.88, 0.80, 1), 0, 0.9, None),
}
MAT_ORDER = list(MATS)
TILE = {"brick": 1.0, "roof": 1.0, "asphalt": 4.0, "concrete": 2.0}

# ---------------------------------------------------------------- geometry
class Group:
    def __init__(self, name):
        self.name = name
        self.prims = {}  # mat -> dict(p, n, uv, i)

    def _p(self, mat):
        return self.prims.setdefault(mat, {"p": [], "n": [], "uv": [], "i": []})

    def solid(self, mat, verts, faces):
        """Convex solid, flat shaded, outward winding auto-fixed, planar-projected UVs."""
        V = np.array(verts, np.float32)
        c = V.mean(0)
        P = self._p(mat)
        s = TILE.get(mat, 1.0)
        for f in faces:
            pts = V[f]
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            ln = np.linalg.norm(n)
            if ln < 1e-9: continue
            n = n / ln
            if np.dot(n, pts.mean(0) - c) < 0:
                pts = pts[::-1]; n = -n
            ax = np.argmax(np.abs(n))
            uvs = []
            for q in pts:
                if ax == 0: uvs.append((q[2] / s, -q[1] / s))
                elif ax == 1: uvs.append((q[0] / s, q[2] / s))
                else: uvs.append((q[0] / s, -q[1] / s))
            base = len(P["p"])
            for q, uv in zip(pts, uvs):
                P["p"].append(q.tolist()); P["n"].append(n.tolist()); P["uv"].append(uv)
            for k in range(1, len(pts) - 1):
                P["i"] += [base, base + k, base + k + 1]

    def box(self, mat, x0, x1, y0, y1, z0, z1):
        v = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1),
             (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)]
        f = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
        self.solid(mat, v, f)

    def quad(self, mat, pts, uvs, normal_hint):
        P = self._p(mat)
        pts = np.array(pts, np.float32)
        n = np.cross(pts[1] - pts[0], pts[2] - pts[0]); n /= np.linalg.norm(n)
        if np.dot(n, normal_hint) < 0:
            pts = pts[::-1]; uvs = uvs[::-1]; n = -n
        base = len(P["p"])
        for q, uv in zip(pts, uvs):
            P["p"].append(q.tolist()); P["n"].append(n.tolist()); P["uv"].append(uv)
        P["i"] += [base, base + 1, base + 2, base, base + 2, base + 3]

def fence(g, x0, z0, x1, z1, h=1.2, step=3.0):
    L = max(abs(x1 - x0), abs(z1 - z0))
    n = max(1, int(round(L / step)))
    for k in range(n + 1):
        t = k / n
        x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
        g.box("metal", x - .04, x + .04, 0, h, z - .04, z + .04)
    for y in (0.45, 1.0):
        g.box("metal", min(x0, x1) - (0 if x0 != x1 else .025), max(x0, x1) + (0 if x0 != x1 else .025),
              y, y + .05, min(z0, z1) - (0 if z0 != z1 else .025), max(z0, z1) + (0 if z0 != z1 else .025))

# ---------------------------------------------------------------- BUILDING (v2: walk-in interior, floor at ground level)
B = Group("Building")
WT, RIDGE = 3.5, 5.3          # wall top, ridge height
SL = (RIDGE - WT) / 3.0       # roof slope
top = lambda z: RIDGE + 0.12 - SL * abs(z)
FL = 0.02                     # interior floor top (flush with the yard asphalt)
DOOR = (-2.9, -1.5, 2.3)      # x0, x1, height of the doorway in the front wall
WINDOWS = [(-3.7, 1.0), (0.0, 1.3), (2.6, 1.3)]   # (centre x, width); y 0.95..2.25
WY0, WY1 = 0.95, 2.25

def wall(mat, axis, a0, a1, y0, y1, c0, c1, holes=()):
    """Straight wall along `axis` ('x' or 'z') from a0..a1, thickness c0..c1 on the other axis; holes=(h0,h1,hy0,hy1)."""
    def piece(p0, p1, q0, q1):
        if p1 - p0 < 1e-4 or q1 - q0 < 1e-4: return
        if axis == "x": B.box(mat, p0, p1, q0, q1, c0, c1)
        else: B.box(mat, c0, c1, q0, q1, p0, p1)
    cur = a0
    for h0, h1, hy0, hy1 in sorted(holes):
        piece(cur, h0, y0, y1)
        piece(h0, h1, y0, hy0); piece(h0, h1, hy1, y1)
        cur = h1
    piece(cur, a1, y0, y1)

holes_front = [(DOOR[0], DOOR[1], 0, DOOR[2])] + [(cx - w / 2, cx + w / 2, WY0, WY1) for cx, w in WINDOWS]
# floor + ceiling
B.box("wood_floor", -4.2, 4.2, 0, FL, -2.7, 2.7)
B.box("plaster", -4.2, 4.2, WT - 0.08, WT, -2.7, 2.7)
# outer brick shell (0.2) + inner plaster layer (0.1)
wall("brick", "x", -4.5, 4.5, 0, WT, 2.8, 3.0, holes_front)      # front
wall("plaster", "x", -4.2, 4.2, 0, WT - 0.08, 2.7, 2.8, holes_front)
wall("brick", "x", -4.5, 4.5, 0, WT, -3.0, -2.8)                 # back
wall("plaster", "x", -4.2, 4.2, 0, WT - 0.08, -2.8, -2.7)
for s in (-1, 1):                                                 # sides
    x_out0, x_out1 = (-4.5, -4.3) if s < 0 else (4.3, 4.5)
    x_in0, x_in1 = (-4.3, -4.2) if s < 0 else (4.2, 4.3)
    wall("brick", "z", -3.0, 3.0, 0, WT, x_out0, x_out1)
    wall("plaster", "z", -2.7, 2.7, 0, WT - 0.08, x_in0, x_in1)
# gable fill (triangle in z-y, extruded along x)
tv = [(-4.5, WT, -3), (-4.5, WT, 3), (-4.5, RIDGE, 0), (4.5, WT, -3), (4.5, WT, 3), (4.5, RIDGE, 0)]
B.solid("brick", tv, [[0, 1, 2], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]])
# roof slabs
for sgn in (1, -1):
    v = []
    for x in (-4.9, 4.9):
        for z in (0, 3.6):
            v.append((x, top(z), sgn * z)); v.append((x, top(z) - 0.15, sgn * z))
    B.solid("roof", v, [[0, 1, 3, 2], [4, 5, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6]])
# porch slab + roof
B.box("concrete", -4.7, 4.7, 0, 0.04, 3.0, 5.4)
pv = []
for x in (-4.9, 4.9):
    for z, yt in ((3.3, 3.4), (5.5, 3.0)):
        pv.append((x, yt, z)); pv.append((x, yt - 0.12, z))
B.solid("roof", pv, [[0, 1, 3, 2], [4, 5, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6]])
# porch columns (brick base + painted post)
for x in (-4.4, -1.5, 1.5, 4.4):
    B.box("brick", x - .25, x + .25, 0, 0.7, 4.95, 5.45)
    B.box("paint_blue", x - .1, x + .1, 0.7, 3.0, 5.1, 5.3)
# windows: frame + glass in the real wall opening
for cx, w in WINDOWS:
    B.box("paint_blue", cx - w / 2 - .08, cx + w / 2 + .08, WY1, WY1 + .08, 2.72, 3.08)
    B.box("paint_blue", cx - w / 2 - .12, cx + w / 2 + .12, WY0 - .1, WY0, 2.72, 3.14)
    B.box("paint_blue", cx - w / 2 - .08, cx - w / 2, WY0, WY1, 2.72, 3.08)
    B.box("paint_blue", cx + w / 2, cx + w / 2 + .08, WY0, WY1, 2.72, 3.08)
    B.box("paint_blue", cx - .025, cx + .025, WY0, WY1, 2.84, 2.9)
    B.box("glass", cx - w / 2, cx + w / 2, WY0, WY1, 2.86, 2.88)
# doorway frame (open doorway, no leaf) + notice board next to it
B.box("paint_blue", DOOR[0] - .08, DOOR[0], 0, DOOR[2] + .08, 2.72, 3.08)
B.box("paint_blue", DOOR[1], DOOR[1] + .08, 0, DOOR[2] + .08, 2.72, 3.08)
B.box("paint_blue", DOOR[0] - .08, DOOR[1] + .08, DOOR[2], DOOR[2] + .1, 2.72, 3.08)
B.box("notice_red", -1.35, -0.85, 1.4, 2.1, 3.0, 3.04)
# sign on porch roof
for x in (-1.2, 1.2):
    B.box("metal", x - .05, x + .05, 3.0, 3.2, 5.3, 5.38)
B.box("metal", -1.65, 1.65, 3.15, 4.25, 5.25, 5.4)
B.quad("sign_general", [(-1.55, 3.22, 5.402), (1.55, 3.22, 5.402), (1.55, 4.18, 5.402), (-1.55, 4.18, 5.402)],
       [(0, 1), (1, 1), (1, 0), (0, 0)], (0, 0, 1))
# ---- interior design ----
# back-wall shelving (3 units) with goods
goods = ["good_tan", "good_green", "good_grey", "good_cream", "paint_blue", "notice_red"]
for ux in (-2.8, 0.0, 2.8):
    for xp in (ux - 1.2, ux + 1.2):
        B.box("wood_dark", xp - .04, xp + .04, 0, 2.25, -2.7, -2.25)
    for sy in (0.25, 0.85, 1.45, 2.05):
        B.box("wood_dark", ux - 1.2, ux + 1.2, sy, sy + .05, -2.7, -2.25)
        x = ux - 1.1
        while x < ux + 0.95:
            w = float(rng.uniform(.22, .42)); h = float(rng.uniform(.2, .42))
            B.box(goods[int(rng.integers(len(goods)))], x, x + w, sy + .05, sy + .05 + h, -2.62, -2.35)
            x += w + float(rng.uniform(.03, .12))
# right wall: stacked feed bags
for (z0, lvl) in [(-1.6, 0), (-0.9, 0), (-0.2, 0), (0.5, 0), (-1.25, 1), (-0.55, 1), (0.15, 1), (-0.9, 2)]:
    B.box("good_tan", 3.35, 4.1, lvl * 0.34, lvl * 0.34 + .32, z0, z0 + .6)
# left wall: crates and buckets
for (z0, lvl) in [(-1.8, 0), (-1.0, 0), (-0.2, 0), (-1.4, 1), (-0.6, 1)]:
    B.box("wood_dark", -4.1, -3.45, lvl * 0.4, lvl * 0.4 + .38, z0, z0 + .7)
for k in range(4):
    B.box("good_grey", -4.0 + (k % 2) * .3, -3.75 + (k % 2) * .3, 0.0, 0.3, 0.9 + (k // 2) * .35, 1.15 + (k // 2) * .35)
# display table (right-front) with small goods, and a rug in the customer area
B.box("wood_dark", 2.6, 4.0, 0.84, 0.9, 1.1, 2.3)
for lx in (2.75, 3.75): 
    for lz in (1.2, 2.2): B.box("wood_dark", lx - .04, lx + .04, 0, 0.84, lz - .04, lz + .04)
for k, m in enumerate(["good_green", "good_tan", "good_cream", "good_grey"]):
    B.box(m, 2.75 + k * .3, 2.95 + k * .3, 0.9, 1.12, 1.35 + (k % 2) * .5, 1.7 + (k % 2) * .5)
B.box("rug_red", -1.8, 2.0, FL, FL + .015, -0.6, 2.0)

# ---------------------------------------------------------------- YARD
Y = Group("Yard")
X0, X1, Z0, Z1 = -28, 14, -9, 21
Y.box("asphalt", X0, X1, -0.1, 0, Z0, Z1)
Y.box("concrete", -5.6, 7.2, 0, 0.06, 5.4, 6.8)                      # sidewalk in front of porch
# curbs (front has an entrance gap)
cw, ch = .25, .15
Y.box("concrete", X0, X1, 0, ch, Z0, Z0 + cw)
Y.box("concrete", X0, X0 + cw, 0, ch, Z0, Z1)
Y.box("concrete", X1 - cw, X1, 0, ch, Z0, Z1)
Y.box("concrete", X0, -10, 0, ch, Z1 - cw, Z1)
Y.box("concrete", 4, X1, 0, ch, Z1 - cw, Z1)
# parking lines (8 lines = 7 stalls of 3 m) + stall back line
for x in range(-9, 13, 3):
    Y.box("paint_white", x - .06, x + .06, 0, 0.015, 8, 14)
Y.box("paint_white", -9, 12, 0, 0.015, 7.94, 8.06)
# fence
fence(Y, X0 + .6, Z0 + .6, X1 - .6, Z0 + .6)
fence(Y, X0 + .6, Z0 + .6, X0 + .6, 9.5)
fence(Y, X1 - .6, Z0 + .6, X1 - .6, -1)

# ---------------------------------------------------------------- SELL AREA
S = Group("SellArea")
PX0, PX1, PZ0, PZ1 = -26, -13, -4, 9
S.box("concrete", PX0, PX1, 0, 0.05, PZ0, PZ1)
S.quad("sell_pad", [(PX0 + .3, 0.052, PZ0 + .3), (PX1 - .3, 0.052, PZ0 + .3),
                    (PX1 - .3, 0.052, PZ1 - .3), (PX0 + .3, 0.052, PZ1 - .3)],
       [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 1, 0))
for x in (-15.2, -12.8):
    S.box("metal", x - .05, x + .05, 0, 1.75, -3.6 - .05, -3.6 + .05)
S.box("metal", -15.45, -12.55, 1.7, 2.6, -3.7, -3.52)
S.quad("sign_sell", [(-15.35, 1.77, -3.51), (-12.65, 1.77, -3.51), (-12.65, 2.53, -3.51), (-15.35, 2.53, -3.51)],
       [(0, 1), (1, 1), (1, 0), (0, 0)], (0, 0, 1))
fence(S, -27.4, 9.5, -19, 9.5)

GROUPS = [B, Y, S]

# ---------------------------------------------------------------- GLB writer
bin_chunks, bufviews, accessors, images, textures, samplers = [], [], [], [], [], [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]

def add_view(data, target=None):
    pad = (-sum(len(c) for c in bin_chunks)) % 4
    if pad: bin_chunks.append(b"\0" * pad)
    off = sum(len(c) for c in bin_chunks)
    bin_chunks.append(data)
    v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target: v["target"] = target
    bufviews.append(v)
    return len(bufviews) - 1

def add_acc(arr, ctype, atype, target, minmax=False):
    vi = add_view(arr.tobytes(), target)
    a = {"bufferView": vi, "componentType": ctype, "count": int(arr.shape[0]), "type": atype}
    if minmax:
        a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
    accessors.append(a)
    return len(accessors) - 1

tex_index = {}
for k, im in TEX.items():
    buf = io.BytesIO(); im.save(buf, "PNG")
    vi = add_view(buf.getvalue())
    images.append({"bufferView": vi, "mimeType": "image/png", "name": k})
    textures.append({"sampler": 0, "source": len(images) - 1})
    tex_index[k] = len(textures) - 1

materials = []
for name in MAT_ORDER:
    col, met, rough, tk = MATS[name]
    pbr = {"baseColorFactor": list(col), "metallicFactor": met, "roughnessFactor": rough}
    if tk: pbr["baseColorTexture"] = {"index": tex_index[tk]}
    m = {"name": name, "pbrMetallicRoughness": pbr, "doubleSided": False}
    if col[3] < 1: m["alphaMode"] = "BLEND"
    materials.append(m)

meshes, nodes, stats = [], [], {}
for g in GROUPS:
    prims, tris, allp = [], 0, []
    for mat, d in g.prims.items():
        if not d["i"]: continue
        P = np.array(d["p"], np.float32); N = np.array(d["n"], np.float32)
        U = np.array(d["uv"], np.float32); I = np.array(d["i"], np.uint32)
        prims.append({"attributes": {
            "POSITION": add_acc(P, 5126, "VEC3", 34962, True),
            "NORMAL": add_acc(N, 5126, "VEC3", 34962),
            "TEXCOORD_0": add_acc(U, 5126, "VEC2", 34962)},
            "indices": add_acc(I.reshape(-1, 1)[:, 0:1].reshape(-1), 5125, "SCALAR", 34963) if False else None,
            "material": MAT_ORDER.index(mat), "mode": 4})
        # indices accessor (scalar)
        vi = add_view(I.tobytes(), 34963)
        accessors.append({"bufferView": vi, "componentType": 5125, "count": int(len(I)), "type": "SCALAR"})
        prims[-1]["indices"] = len(accessors) - 1
        tris += len(I) // 3; allp.append(P)
    meshes.append({"name": g.name + "_Mesh", "primitives": prims})
    nodes.append({"name": g.name, "mesh": len(meshes) - 1})
    A = np.concatenate(allp)
    stats[g.name] = (tris, A.min(0).round(2).tolist(), A.max(0).round(2).tolist())

nodes.insert(0, {"name": "GeneralStore_Root", "children": [1, 2, 3]})
gltf = {"asset": {"version": "2.0", "generator": "build_general_store.py"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": nodes, "meshes": meshes,
        "materials": materials, "textures": textures, "images": images, "samplers": samplers,
        "accessors": accessors, "bufferViews": bufviews}
binb = b"".join(bin_chunks)
binb += b"\0" * ((-len(binb)) % 4)
gltf["buffers"] = [{"byteLength": len(binb)}]
js = json.dumps(gltf, separators=(",", ":")).encode()
js += b" " * ((-len(js)) % 4)
out = "/home/claude/out/store_v2/GeneralStore_VillageLife_v2.glb"
with open(out, "wb") as f:
    f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)))
    f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack("<II", len(binb), 0x004E4942)); f.write(binb)

tot = sum(s[0] for s in stats.values())
for k, v in stats.items(): print(k, "tris:", v[0], "min:", v[1], "max:", v[2])
print("TOTAL tris:", tot, "materials:", len(materials), "size KB:", round((12 + 16 + len(js) + len(binb)) / 1024))

# ---------------------------------------------------------------- preview (painter's algorithm)
try:
    import matplotlib; matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.collections import PolyCollection
    cols = {m: np.array(MATS[m][0][:3]) for m in MATS}
    for m in MATS:
        if MATS[m][3]: cols[m] = np.asarray(TEX[MATS[m][3]]).reshape(-1, 3).mean(0) / 255
    L = np.array([0.35, 0.8, 0.45]); L /= np.linalg.norm(L)
    def render(az, el, name, crop=None):
        a, e = math.radians(az), math.radians(el)
        fwd = np.array([math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)])  # camera position dir
        right = np.cross([0, 1, 0], fwd); right /= np.linalg.norm(right)
        up = np.cross(fwd, right)
        tris = []
        for g in GROUPS:
            for mat, d in g.prims.items():
                P = np.array(d["p"]); N = np.array(d["n"]); I = np.array(d["i"]).reshape(-1, 3)
                def split(pts, lim=2.0):
                    e = max(np.linalg.norm(pts[i] - pts[(i + 1) % 3]) for i in range(3))
                    if e <= lim: return [pts]
                    m = [(pts[0] + pts[1]) / 2, (pts[1] + pts[2]) / 2, (pts[2] + pts[0]) / 2]
                    out = []
                    for q in ([pts[0], m[0], m[2]], [m[0], pts[1], m[1]], [m[2], m[1], pts[2]], [m[0], m[1], m[2]]):
                        out += split(np.array(q), lim)
                    return out
                for t in I:
                    n = N[t[0]]
                    if np.dot(n, fwd) <= 0: continue
                    sh = 0.5 + 0.5 * max(0, float(np.dot(n, L)))
                    c = np.clip(cols[mat] * sh, 0, 1)
                    for pts in split(P[t]):
                        depth = float((pts.mean(0) * fwd).sum())
                        xy = np.stack([pts @ right, pts @ up], 1)
                        tris.append((depth, xy, tuple(c) + ((0.45,) if mat == "glass" else (1,))))
        tris.sort(key=lambda t: t[0])
        fig, ax = plt.subplots(figsize=(11, 6.5))
        ax.add_collection(PolyCollection([t[1] for t in tris], facecolors=[t[2] for t in tris], linewidths=0.1, edgecolors=[t[2] for t in tris]))
        allxy = np.concatenate([t[1] for t in tris])
        if crop: ax.set_xlim(*crop[0]); ax.set_ylim(*crop[1])
        else: ax.set_xlim(allxy[:, 0].min(), allxy[:, 0].max()); ax.set_ylim(allxy[:, 1].min(), allxy[:, 1].max())
        ax.set_aspect("equal"); ax.axis("off"); fig.patch.set_facecolor("#9fb6c9")
        fig.savefig("/home/claude/out/store_v2/" + name, dpi=110, bbox_inches="tight", facecolor=fig.get_facecolor()); plt.close(fig)
    render(25, 28, "preview_main.png")
    render(0, 89, "preview_top.png")
    render(20, 14, "preview_building.png", crop=((-7, 8), (-1, 6.5)))
except Exception as e:
    print("preview skipped:", e)
