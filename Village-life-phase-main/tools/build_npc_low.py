#!/usr/bin/env python3
"""يبني مجسم الـNPC الخفيف: يخفف شبكة Villager_Male_Base.glb بدمج الرؤوس القريبة (مع احترام حدود الخامة UV) ثم يلبسه قميصاً وبنطالاً."""
import sys, os, json, struct
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
def load(f):
    d = open(f, 'rb').read(); l = struct.unpack('<I', d[12:16])[0]; return json.loads(d[20:20 + l]), d[20 + l + 8:]
def acc(j, b, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]; n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    ct = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a['componentType']]; s = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(b, ct, a['count'] * n, s).reshape(-1, n)
SRC, DST = sys.argv[1], sys.argv[2]; CELL = float(sys.argv[3]) if len(sys.argv) > 3 else 0.02
j, b = load(SRC); p = j['meshes'][0]['primitives'][0]
pos = acc(j, b, p['attributes']['POSITION']).copy(); nrm = acc(j, b, p['attributes']['NORMAL']).copy(); uv = acc(j, b, p['attributes']['TEXCOORD_0']).copy(); idx = acc(j, b, p['indices']).reshape(-1, 3)
if CELL <= 0:
    P, N, U, T = pos, nrm, uv, idx
else:
  kp = np.floor(pos / CELL).astype(np.int64); ku = np.floor(uv / 0.02).astype(np.int64)   # الدمج داخل نفس خلية الموضع والخامة
  key = (((kp[:, 0] * 73856093) ^ (kp[:, 1] * 19349663) ^ (kp[:, 2] * 83492791)) * 31 + ku[:, 0] * 1000003 + ku[:, 1] * 7919)
  _, first, inv = np.unique(key, return_index=True, return_inverse=True)
  t = first[inv][idx]; ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2]); t = t[ok]
  used = np.unique(t.reshape(-1)); rm = -np.ones(len(pos), int); rm[used] = np.arange(len(used)); P, N, U, T = pos[used], nrm[used], uv[used], rm[t]
new = {"asset": j['asset'], "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": "Villager", "mesh": 0}], "meshes": [{"name": "Villager", "primitives": []}],
       "materials": list(j['materials']), "textures": j['textures'], "images": [], "samplers": j.get('samplers', []), "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}]}
nb = bytearray()
def push(data, target=None):
    while len(nb) % 4: nb.append(0)
    o = len(nb); nb.extend(data); bv = {"buffer": 0, "byteOffset": o, "byteLength": len(data)}
    if target: bv["target"] = target
    new["bufferViews"].append(bv); return len(new["bufferViews"]) - 1
for im in j['images']:
    bv = j['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
    new["images"].append({"bufferView": push(bytes(b[o:o + bv['byteLength']])), "mimeType": im.get('mimeType', 'image/png'), "name": im.get('name', '')})
def acc_(arr, ct, typ, target, mm=False):
    a = {"bufferView": push(np.ascontiguousarray(arr).tobytes(), target), "componentType": ct, "count": int(len(arr)), "type": typ}
    if mm: a["min"] = [float(x) for x in arr.min(0)]; a["max"] = [float(x) for x in arr.max(0)]
    new["accessors"].append(a); return len(new["accessors"]) - 1
def shell(mask, name, col):
    tt = T[mask]; u = np.unique(tt.reshape(-1)); r = -np.ones(len(P), int); r[u] = np.arange(len(u))
    new["materials"].append({"name": name, "pbrMetallicRoughness": {"baseColorFactor": col, "metallicFactor": 0.0, "roughnessFactor": 0.95}, "doubleSided": True})
    new["meshes"][0]["primitives"].append({"attributes": {"POSITION": acc_((P[u] + N[u] * 0.012).astype(np.float32), 5126, "VEC3", 34962, True), "NORMAL": acc_(N[u].astype(np.float32), 5126, "VEC3", 34962)},
        "indices": acc_(r[tt].reshape(-1).astype(np.uint32), 5125, "SCALAR", 34963), "material": len(new["materials"]) - 1})
cen = P[T].mean(1); x, y = np.abs(cen[:, 0]), cen[:, 1]
shirt = ((x < 0.19) & (y > 1.02) & (y < 1.52)) | ((x >= 0.19) & (y > 1.05) & (y < 1.50)); pants = (x < 0.2) & (y > 0.12) & (y < 1.03)
new["meshes"][0]["primitives"].append({"attributes": {"POSITION": acc_(P.astype(np.float32), 5126, "VEC3", 34962, True), "NORMAL": acc_(N.astype(np.float32), 5126, "VEC3", 34962), "TEXCOORD_0": acc_(U.astype(np.float32), 5126, "VEC2", 34962)},
    "indices": acc_(T[~(shirt | pants)].reshape(-1).astype(np.uint32), 5125, "SCALAR", 34963), "material": p['material']})   # الجلد المغطّى بالملابس لا يُرسم
shell(shirt, "Shirt", [0.30, 0.45, 0.60, 1]); shell(pants, "Pants", [0.36, 0.28, 0.20, 1])
new["buffers"][0]["byteLength"] = len(nb)
js = json.dumps(new, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
open(DST, 'wb').write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(nb)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(nb), b'BIN\x00') + bytes(nb))
print("tris", sum(new['accessors'][pr['indices']]['count'] // 3 for pr in new['meshes'][0]['primitives']), "KB", os.path.getsize(DST) // 1024)
