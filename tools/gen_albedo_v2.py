"""world_albedo_2048.jpg: 2048x2048 @4 u/px. The original 1024x1024 albedo is pasted bit-for-bit in the
centre; the new ring is coloured from zone, height, slope and water proximity using the original's palette."""
import os, numpy as np
from PIL import Image
from scipy.ndimage import zoom, gaussian_filter, distance_transform_edt
from worldlib import *
OUT = os.environ.get('OUT', './out_v2')
old = np.asarray(Image.open(f'{SRC}/world_albedo_1024.jpg').convert('RGB')).astype(np.float64)
oz = np.fromfile(f'{SRC}/world_zones_512.bin', dtype=np.uint8).reshape(512, 512).repeat(2, 0).repeat(2, 1)   # 1024^2 @4u
pal = {c: old[oz == c].mean(axis=0) for c in range(7) if (oz == c).any()}
print({ZONE_NAMES[c]: v.round(0).tolist() for c, v in pal.items()})
M = 2048
z4 = Z.repeat(2, 0).repeat(2, 1)                              # 2048^2 @4u
col = np.zeros((M, M, 3))
for c in range(7):
    col[z4 == c] = pal.get(c, pal[0])
col = np.stack([gaussian_filter(col[..., k], 2.0) for k in range(3)], -1)   # soft zone borders
h = H[:M, :M]; xs = -HALF + 4.0 * np.arange(M)
gx, gy = np.gradient(gaussian_filter(h, 1.0), 4.0); sl = np.hypot(gx, gy)
rock = np.clip((sl - 0.35) * 2.2, 0, 1)[..., None]
col = col * (1 - rock) + np.array([128, 122, 112]) * rock                    # steep slopes -> rock
hi = np.clip((h - 190) / 160, 0, 1)[..., None]
col = col * (1 - 0.35 * hi) + np.array([150, 148, 140]) * 0.35 * hi           # high ground greyer
wd = distance_transform_edt(h >= SEA)                                           # px from water
sand = np.clip(1 - wd / 7, 0, 1)[..., None] * (h >= SEA)[..., None]
col = col * (1 - 0.55 * sand) + np.array([176, 160, 112]) * 0.55 * sand         # shores
rs = np.random.RandomState(5)
def vn(cells, a):
    g = rs.rand(cells + 3, cells + 3); z = zoom(g, (M / cells, M / cells), order=3, mode='reflect')[:M, :M]
    return (z - z.mean()) * a
col *= (1 + vn(60, 0.16) + vn(260, 0.05) + vn(700, 0.025))[..., None]
img = np.clip(col, 0, 255).astype(np.uint8)
img[512:1536, 512:1536] = np.clip(old, 0, 255).astype(np.uint8)
Image.fromarray(img).save(f'{OUT}/world_albedo_2048.jpg', quality=84)
Image.fromarray(img).resize((768, 768)).save(f'{OUT}/preview_albedo.png')
print('albedo ok', os.path.getsize(f'{OUT}/world_albedo_2048.jpg') // 1024, 'KB')
