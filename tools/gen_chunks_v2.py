"""world_height_coarse_513.r16: every 4th sample of world_height_2049.r16 (16 m grid, 513x513 u16).
The client loads this at start-up; 256 m detail tiles (65x65, 4 m) are served by /api/world/h/<tx>/<tz>.
Terrain chunks farther than ~450 m use 16 m / 32 m vertex spacing, which lands exactly on coarse nodes.
Run from the project root:  python3 tools/gen_chunks_v2.py"""
import numpy as np
h = np.fromfile('world_height_2049.r16', dtype='<u2').reshape(2049, 2049)
c = np.ascontiguousarray(h[::4, ::4]); assert c.shape == (513, 513)
c.astype('<u2').tofile('world_height_coarse_513.r16')
# tile check: 32x32 tiles of 65x65 samples reproduce the full map exactly
tiles = {}
for tz in range(32):
    for tx in range(32): tiles[(tx, tz)] = h[tz * 64:tz * 64 + 65, tx * 64:tx * 64 + 65]
rec = np.zeros_like(h)
for (tx, tz), t in tiles.items(): rec[tz * 64:tz * 64 + 65, tx * 64:tx * 64 + 65] = t
print('coarse', c.shape, c.nbytes // 1024, 'KB | 1024 tiles of', 65 * 65 * 2, 'bytes | tiles reproduce the full map:', bool((rec == h).all()))
