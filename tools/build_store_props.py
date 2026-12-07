#!/usr/bin/env python3
"""يبني store_assets/store_props.glb: مجموعة مقتطعة من كتالوج المنتجات المرجعي (Individual_Products_LOD2.glb).
نأخذ ما يلزم متجر المزرعة فقط (تجهيزات + منتجات)، ونحذف الباقي، ونبقي خامة اللون فقط (لا Normal/ORM)، مع تصغير الصور إلى 512."""
import json, struct, io, sys
import numpy as np
from PIL import Image

SRC = sys.argv[1]; DST = sys.argv[2]
KEEP = ["shelf_wall", "shelf_gondola", "pallet_rack", "tool_rack", "pegboard", "workbench", "display_platform", "crate",
        "shovel_round", "shovel_square", "axe_felling", "hatchet", "pickaxe", "rake_garden", "hoe", "pitchfork", "scythe",
        "watering_can", "bucket_metal", "bucket_wood", "wheelbarrow", "seed_bag_wheat", "seed_bag_carrot", "seed_bag_tomato",
        "seed_bag_potato", "fertilizer_npk", "fertilizer_compost", "water_jerrycan", "water_barrel", "milk_churn", "toolbox_wood"]
d = open(SRC, 'rb').read(); jl = struct.unpack('<I', d[12:16])[0]
J = json.loads(d[20:20 + jl]); BIN = d[20 + jl + 8:]
def view(i):
    bv = J['bufferViews'][i]; o = bv.get('byteOffset', 0); return BIN[o:o + bv['byteLength']]
out_bin = bytearray(); out = {"asset": {"version": "2.0", "generator": "build_store_props.py"}, "scene": 0, "scenes": [{"nodes": []}],
                              "nodes": [], "meshes": [], "materials": [], "accessors": [], "bufferViews": [], "images": [], "textures": [], "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]}
def push(data, target=None):
    while len(out_bin) % 4: out_bin.append(0)
    off = len(out_bin); out_bin.extend(data)
    bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target: bv["target"] = target
    out["bufferViews"].append(bv); return len(out["bufferViews"]) - 1
mat_map = {}; tex_map = {}
def tex(ti):
    if ti in tex_map: return tex_map[ti]
    src = J['images'][J['textures'][ti]['source']]
    im = Image.open(io.BytesIO(view(src['bufferView']))).convert('RGB')
    if max(im.size) > 512: im = im.resize((512, 512), Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=88)
    out["images"].append({"bufferView": push(buf.getvalue()), "mimeType": "image/jpeg"})
    out["textures"].append({"source": len(out["images"]) - 1, "sampler": 0}); tex_map[ti] = len(out["textures"]) - 1; return tex_map[ti]
def mat(mi):
    if mi in mat_map: return mat_map[mi]
    m = J['materials'][mi]; pbr = m['pbrMetallicRoughness']; nm = {"name": m['name'], "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.9}}
    if 'baseColorTexture' in pbr: nm['pbrMetallicRoughness']['baseColorTexture'] = {"index": tex(pbr['baseColorTexture']['index'])}
    if 'baseColorFactor' in pbr: nm['pbrMetallicRoughness']['baseColorFactor'] = pbr['baseColorFactor']
    if m.get('doubleSided'): nm['doubleSided'] = True
    out["materials"].append(nm); mat_map[mi] = len(out["materials"]) - 1; return mat_map[mi]
def acc(ai, target):
    a = J['accessors'][ai]; bv = J['bufferViews'][a['bufferView']]; o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a['type']]; es = {5123: 2, 5125: 4, 5126: 4, 5121: 1}[a['componentType']] * ncomp
    na = {"bufferView": push(BIN[o:o + a['count'] * es], target), "componentType": a['componentType'], "count": a['count'], "type": a['type']}
    for k in ('min', 'max'):
        if k in a: na[k] = a[k]
    out["accessors"].append(na); return len(out["accessors"]) - 1
kept = 0
for n in J['nodes']:
    nm = n.get('name', '').replace('SM_', '').replace('_LOD1', '').replace('_LOD2', '')
    if 'mesh' not in n or nm not in KEEP: continue
    prims = []
    for p in J['meshes'][n['mesh']]['primitives']:
        at = {"POSITION": acc(p['attributes']['POSITION'], 34962), "NORMAL": acc(p['attributes']['NORMAL'], 34962)}
        if 'TEXCOORD_0' in p['attributes']: at['TEXCOORD_0'] = acc(p['attributes']['TEXCOORD_0'], 34962)
        prims.append({"attributes": at, "indices": acc(p['indices'], 34963), "material": mat(p['material'])})
    out["meshes"].append({"name": nm, "primitives": prims}); out["nodes"].append({"name": nm, "mesh": len(out["meshes"]) - 1})
    out["scenes"][0]["nodes"].append(len(out["nodes"]) - 1); kept += 1
out["buffers"] = [{"byteLength": len(out_bin)}]
while len(out_bin) % 4: out_bin.append(0)
js = json.dumps(out, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
open(DST, 'wb').write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(out_bin)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out_bin), b'BIN\x00') + bytes(out_bin))
print("kept", kept, "of", len([n for n in J['nodes'] if 'mesh' in n]), "items ->", DST, len(open(DST, 'rb').read()) // 1024, "KB")
