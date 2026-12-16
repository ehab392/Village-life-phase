"""Generates the 8192x8192 world terrain (heightmap + zones) from the original 4096x4096 one.

* Coordinates are NOT changed: origin stays at the centre, so every plot, road, saved
  player position and the village (118,-66) keep their exact old x/z values.
* The original heightmap (1025x1025 @4u) and zone map (512x512 @8u) are pasted
  bit-for-bit into the centre of the new maps. Only the new ring is synthesised.
* Output: world_height_2049.r16 (2049x2049 u16 LE, 4 units/px, x=-4096+4*j)
          world_zones_1024.bin  (1024x1024 u8, 8 units/cell)
Run:  SRC=. OUT=./out_v2 python3 tools/gen_world_v2.py
"""
import os, json
import numpy as np
from scipy.ndimage import zoom, gaussian_filter

SRC = os.environ.get('SRC', '.'); OUT = os.environ.get('OUT', './out_v2')
os.makedirs(OUT, exist_ok=True)
HEIGHT_SCALE = 640.0
WATER = 28.0
OLD_N, NEW_N = 1025, 2049
OFF = (NEW_N - OLD_N) // 2            # 512 px  (== 2048 units)
OLD_Z, NEW_Z = 512, 1024
OFFZ = (NEW_Z - OLD_Z) // 2           # 256 cells
OLD_HALF, NEW_HALF = 2048.0, 4096.0

old_u16 = np.fromfile(f'{SRC}/world_height_1025.r16', dtype='<u2').reshape(OLD_N, OLD_N)
old_h = old_u16.astype(np.float64) / 65535 * HEIGHT_SCALE
old_z = np.fromfile(f'{SRC}/world_zones_512.bin', dtype=np.uint8).reshape(OLD_Z, OLD_Z)


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fbm(n, cells, octaves, seed, persistence=0.5):
    """Smooth value-noise fBm in [-1,1], `cells` = coarse cells across the whole world."""
    rs = np.random.RandomState(seed)
    out = np.zeros((n, n)); amp = 1.0; tot = 0.0
    for o in range(octaves):
        c = max(2, int(cells * (2 ** o)))
        g = rs.rand(c + 3, c + 3) * 2 - 1
        z = zoom(g, (n / c, n / c), order=3, mode='reflect')
        z = z[:n, :n] if z.shape[0] >= n else np.pad(z, ((0, n - z.shape[0]), (0, n - z.shape[1])), mode='edge')
        out += z * amp; tot += amp; amp *= persistence
    out /= tot
    return out / max(1e-9, np.abs(out).max())


ax = (-NEW_HALF + 4.0 * np.arange(NEW_N)).astype(np.float64)
X, Zc = np.meshgrid(ax, ax)            # X[i,j]=x, Zc[i,j]=z   (row i = z, as in the old file)
dx = np.maximum(np.abs(X) - OLD_HALF, 0); dz = np.maximum(np.abs(Zc) - OLD_HALF, 0)
dist_old = np.hypot(dx, dz)            # distance outside the original square (0 inside)

# --- edge extension of the old terrain (clamped, tangentially smoothed) ---
ii = np.clip(np.arange(NEW_N) - OFF, 0, OLD_N - 1)
E = old_h[np.ix_(ii, ii)]
E_s = gaussian_filter(E, sigma=28)
mixw = sstep(0, 120, dist_old)
E = E * (1 - mixw) + E_s * mixw

# --- new terrain field ---
plains = sstep(-0.05, 0.30, fbm(NEW_N, 4, 2, 11))                   # wide flat areas
und = fbm(NEW_N, 6, 3, 12)
hills = fbm(NEW_N, 22, 3, 13)
rid = 1 - np.abs(fbm(NEW_N, 11, 3, 14)); rid = rid ** 2
mnoise = fbm(NEW_N, 4, 2, 15)
mask_m = sstep(-0.05, 0.40, mnoise) * sstep(450, 1300, dist_old) * (1 - 0.9 * plains)
vall = fbm(NEW_N, 9, 2, 16)
lake_n = fbm(NEW_N, 7, 2, 17)

N = 74 + 30 * und + hills * (58 * (1 - 0.85 * plains) + 8)
N += mask_m * (50 + 260 * rid + 60 * fbm(NEW_N, 30, 2, 18))
valley_cut = np.exp(-(vall / 0.13) ** 2) * (5 + 20 * (1 - plains)) * sstep(0, 0.35, np.abs(hills) + mask_m + 0.2)
N -= valley_cut
lake_w = sstep(-0.30, -0.45, lake_n) * (0.4 + 0.6 * plains) * sstep(350, 900, dist_old)
N = N * (1 - lake_w) + (16 + 6 * (1 - lake_w)) * lake_w
N += 1.6 * fbm(NEW_N, 380, 2, 19) * (1 - 0.5 * plains)   # fine detail, similar roughness to the original
N = np.clip(N, 10, 520)

w = sstep(0, 520, dist_old)
H = E * (1 - w) + N * w
# paste original, bit-exact
u16 = np.clip(np.round(H / HEIGHT_SCALE * 65535), 0, 65535).astype('<u2')
u16[OFF:OFF + OLD_N, OFF:OFF + OLD_N] = old_u16
u16.tofile(f'{OUT}/world_height_2049.r16')
Hf = u16.astype(np.float64) / 65535 * HEIGHT_SCALE

# --- zones ---
H8 = Hf[::2, ::2][:NEW_Z, :NEW_Z]
sl = np.hypot(*np.gradient(gaussian_filter(Hf, 1.0), 4.0))[::2, ::2][:NEW_Z, :NEW_Z]
pl8 = plains[::2, ::2][:NEW_Z, :NEW_Z]
fn = fbm(NEW_Z, 10, 3, 21)
zones = np.zeros((NEW_Z, NEW_Z), np.uint8)
zones[(fn > -0.05) & (H8 > 85) & (H8 < 200)] = 1              # forest
zones[(pl8 > 0.55) & (sl < 0.07) & (H8 > 52) & (H8 < 95)] = 4   # farmland
zones[(fn > 0.35) & (pl8 > 0.4) & (H8 > 70) & (H8 < 140) & (zones == 0)] = 1
zones[H8 > 200] = 2                                              # mountain
zones[H8 < WATER] = 5                                            # lake
zones[OFFZ:OFFZ + OLD_Z, OFFZ:OFFZ + OLD_Z] = old_z              # original, exact
zones.tofile(f'{OUT}/world_zones_1024.bin')

# --- report ---
rep = {}
rep['old_region_identical'] = bool(np.array_equal(np.fromfile(f'{OUT}/world_height_2049.r16', dtype='<u2').reshape(NEW_N, NEW_N)[OFF:OFF + OLD_N, OFF:OFF + OLD_N], old_u16))
rep['zones_old_identical'] = bool(np.array_equal(zones[OFFZ:OFFZ + OLD_Z, OFFZ:OFFZ + OLD_Z], old_z))
gx = np.abs(np.diff(Hf, axis=1)) / 4.0; gy = np.abs(np.diff(Hf, axis=0)) / 4.0
new_mask = np.ones((NEW_N, NEW_N), bool); new_mask[OFF:OFF + OLD_N, OFF:OFF + OLD_N] = False
rep['slope_new_p50_p95_p99_max'] = [float(np.percentile(gx[new_mask[:, :-1]], q)) for q in (50, 95, 99, 100)]
rep['slope_old_p99_max'] = [float(np.percentile(gx[~new_mask[:, :-1]], 99)), float(gx[~new_mask[:, :-1]].max())]
seam = np.concatenate([np.abs(Hf[OFF - 1, OFF:OFF + OLD_N] - Hf[OFF, OFF:OFF + OLD_N]), np.abs(Hf[OFF + OLD_N, OFF:OFF + OLD_N] - Hf[OFF + OLD_N - 1, OFF:OFF + OLD_N]),
                       np.abs(Hf[OFF:OFF + OLD_N, OFF - 1] - Hf[OFF:OFF + OLD_N, OFF]), np.abs(Hf[OFF:OFF + OLD_N, OFF + OLD_N] - Hf[OFF:OFF + OLD_N, OFF + OLD_N - 1])])
rep['seam_step_max_m'] = float(seam.max())
rep['new_height_min_mean_max'] = [float(Hf[new_mask].min()), float(Hf[new_mask].mean()), float(Hf[new_mask].max())]
names = ['wild', 'forest', 'mountain', 'village', 'farmland', 'lake', 'river']
tot = zones.size; oldm = np.ones(zones.shape, bool); oldm[OFFZ:OFFZ + OLD_Z, OFFZ:OFFZ + OLD_Z] = False
rep['zone_frac_new_ring'] = {names[c]: round(float(((zones == c) & oldm).sum() / oldm.sum()), 3) for c in range(7)}
rep['world_units'] = [NEW_N - 1, 4]
json.dump(rep, open(f'{OUT}/terrain_report.json', 'w'), indent=1)
print(json.dumps(rep, indent=1))

# --- previews ---
from PIL import Image
sh = np.clip(0.5 + (np.gradient(Hf, axis=1) - np.gradient(Hf, axis=0)) * 0.08, 0, 1)
g = np.clip(Hf / 400, 0, 1)
rgb = np.stack([g * 0.9, g * 0.8 + 0.1, g * 0.5], -1) * sh[..., None] * 1.3
rgb[Hf < WATER] = [0.1, 0.3, 0.7]
Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{OUT}/preview_height.png')
pal = np.array([[150, 150, 90], [30, 110, 40], [120, 120, 120], [200, 60, 60], [200, 190, 60], [40, 90, 200], [60, 140, 220]], np.uint8)
Image.fromarray(pal[zones]).save(f'{OUT}/preview_zones.png')
