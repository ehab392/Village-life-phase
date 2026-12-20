#!/usr/bin/env python3
"""يقرأ Gas_Station.glb و Gas_Pumps.glb و Gas_Station_Collision.glb (دون تعديلها) ويولّد fuel_layout.json:
تصادمات الطابق الأرضي (صناديق بالإحداثيات المحلية للمحطة) + مواضع المضخات وجهاتها ونقاط وقوف المركبات + مواضع الأبواب.
الاستخدام: python3 tools/build_fuel_layout.py <مجلد الملفات الثلاثة> fuel_layout.json"""
import sys, json, struct, math
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from build_dealership_layout import load, walk   # نفس قارئ GLB

def main(d, outp):
    jc = load(d + '/Gas_Station_Collision.glb'); W = walk(jc); nodes = jc['nodes']; acc = jc['accessors']
    cols = []; skipped = {}
    for i, (M, path) in W.items():
        n = nodes[i]
        if n.get('mesh') is None: continue
        mn = np.array([1e9] * 3); mx = -mn
        for pr in jc['meshes'][n['mesh']]['primitives']:
            a = acc[pr['attributes']['POSITION']]; mn = np.minimum(mn, a['min']); mx = np.maximum(mx, a['max'])
        cs = np.array([[x, y, z, 1] for x in (mn[0], mx[0]) for y in (mn[1], mx[1]) for z in (mn[2], mx[2])]); w = (M @ cs.T).T[:, :3]; lo, hi = w.min(0), w.max(0)
        nm = n['name']
        if nm.startswith('Col_Door_Front'): skipped[nm] = 'door (opens)'; continue          # الأبواب لا تمنع الدخول
        if hi[1] < 0.25 or lo[1] > 1.9: skipped[nm] = 'floor/roof/low'; continue            # أرضيات وأسقف وحواف منخفضة
        cols.append({'name': nm, 'x': round(float((lo[0] + hi[0]) / 2), 3), 'z': round(float((lo[2] + hi[2]) / 2), 3), 'hw': round(float((hi[0] - lo[0]) / 2), 3), 'hd': round(float((hi[2] - lo[2]) / 2), 3)})
    jp = load(d + '/Gas_Pumps.glb'); WP = walk(jp); np_ = jp['nodes']; pumps = []
    for i, (M, path) in WP.items():
        ex = np_[i].get('extras') or {}
        if ex.get('type') == 'fuel_pump':
            p = M[:3, 3]; pid = ex['pump_id']; sides = {}
            for j, (M2, p2) in WP.items():
                nm = np_[j].get('name', '')
                if nm.startswith(np_[i]['name'] + '_VehicleStop_'):
                    q = M2[:3, 3]; sides[nm[-1]] = {'x': round(float(q[0]), 3), 'z': round(float(q[2]), 3)}
            pumps.append({'id': pid, 'node': np_[i]['name'], 'fuel': ex['fuel_type'], 'x': round(float(p[0]), 3), 'z': round(float(p[2]), 3), 'sides': sides})
    pumps.sort(key=lambda p: p['id'])
    js = load(d + '/Gas_Station.glb'); WS = walk(js); doors = {}
    for i, (M, path) in WS.items():
        nm = js['nodes'][i].get('name', '')
        if nm in ('Door_Front_L', 'Door_Front_R'): doors[nm] = {'x': round(float(M[0, 3]), 3), 'z': round(float(M[2, 3]), 3)}
    L = {'colliders': cols, 'skipped': skipped, 'pumps': pumps, 'doors': doors, 'lot': {'x': 40, 'z': 36}}
    json.dump(L, open(outp, 'w'), ensure_ascii=False, indent=1)
    print(len(cols), 'colliders;', len(pumps), 'pumps;', 'skipped', len(skipped))

if __name__ == '__main__': main(sys.argv[1], sys.argv[2])
