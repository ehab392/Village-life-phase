#!/usr/bin/env python3
"""يقرأ Car_Dealership_Integrated.glb (دون تعديله) ويولّد dealership_layout.json:
تصادمات الطابق الأرضي (صناديق محاذية للمحاور بالإحداثيات المحلية للمعرض) + نقاط الموظف والمواقف والاستلام والعرض.
الاستخدام: python3 tools/build_dealership_layout.py <Car_Dealership_Integrated.glb> <Vehicle_Display_Registry.json> dealership_layout.json
"""
import sys, json, struct, math
import numpy as np

def load(p):
    d = open(p, 'rb').read(); off = 12; js = None
    while off < len(d):
        l, t = struct.unpack('<II', d[off:off + 8]); c = d[off + 8:off + 8 + l]; off += 8 + l
        if t == 0x4E4F534A: js = json.loads(c)
    return js

def qmat(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def local(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    M = np.eye(4); M[:3, :3] = qmat(n.get('rotation', [0, 0, 0, 1])) @ np.diag(n.get('scale', [1, 1, 1])); M[:3, 3] = n.get('translation', [0, 0, 0]); return M

def walk(j):
    nodes = j['nodes']; out = {}
    def rec(i, P, path):
        n = nodes[i]; W = P @ local(n); out[i] = (W, path + [n.get('name', '')])
        for c in n.get('children', []): rec(c, W, path + [n.get('name', '')])
    for r in j['scenes'][0]['nodes']: rec(r, np.eye(4), [])
    return out

def main(glb, reg, outp):
    j = load(glb); W = walk(j); nodes = j['nodes']; acc = j['accessors']; meshes = j['meshes']
    def aabb(i):
        M = W[i][0]; mn = np.array([1e9]*3); mx = np.array([-1e9]*3)
        for pr in meshes[nodes[i]['mesh']]['primitives']:
            a = acc[pr['attributes']['POSITION']]; mn = np.minimum(mn, a['min']); mx = np.maximum(mx, a['max'])
        cs = np.array([[x, y, z, 1] for x in (mn[0], mx[0]) for y in (mn[1], mx[1]) for z in (mn[2], mx[2])])
        w = (M @ cs.T).T[:, :3]; return w.min(0), w.max(0)
    boxes = {}
    skipped = {'floor': 0, 'roof': 0, 'vehicle_volume': 0, 'upper': 0, 'low': 0}
    for i, (M, path) in W.items():
        n = nodes[i]
        if 'Collision' not in path[:-1] or n.get('mesh') is None: continue
        layer = (n.get('extras') or {}).get('layer', '')
        if layer in ('floor', 'roof') or n['name'].startswith('UCX_vehicle_volume'): skipped['vehicle_volume' if 'vehicle' in n['name'] else layer] += 1; continue
        lo, hi = aabb(i)
        if hi[1] < 0.25: skipped['low'] += 1; continue          # أقل من ركبة اللاعب: لا يمنع المشي
        if lo[1] > 1.9: skipped['upper'] += 1; continue         # الطابق العلوي
        if layer == 'stair_ramp' or 'stair' in n['name']: continue   # الدرج لا يمنع الحركة هنا (الطابق العلوي غير مفعّل)
        key = tuple(round(float(v), 2) for v in (lo[0], lo[2], hi[0], hi[2]))
        if key[2] - key[0] < 0.06 or key[3] - key[1] < 0.06: continue
        boxes[key] = layer
    cols = [{'x': round((k[0]+k[2])/2, 3), 'z': round((k[1]+k[3])/2, 3), 'hw': round((k[2]-k[0])/2, 3), 'hd': round((k[3]-k[1])/2, 3), 'layer': v} for k, v in sorted(boxes.items())]
    def mk(name):
        for i, (M, path) in W.items():
            if nodes[i].get('name') == name:
                p = M[:3, 3]; yaw = math.degrees(math.atan2(M[0, 2], M[2, 2])); return {'x': round(float(p[0]), 3), 'y': round(float(p[1]), 3), 'z': round(float(p[2]), 3), 'yaw': round(yaw, 1)}
        raise KeyError(name)
    L = {'source': 'Car_Dealership_Integrated.glb', 'colliders': cols, 'skipped': skipped,
         'clerk': mk('Dealership_Clerk'), 'clerkTalk': mk('Dealership_Clerk_Interaction'),
         'parking': [mk('PK_Customer_%02d' % k) for k in range(1, 10)],
         'bays': {b: {'marking': mk('PickupBay_%s_Marking' % b)} for b in 'ABCD'},
         'vehicles': {}}
    for tag, node in [('suv', 'SUV_01'), ('pickup', 'Pickup_01'), ('buggy', 'FarmBuggy_01'), ('truck', 'CargoTruck_01')]:
        L['vehicles'][tag] = {'display': mk('DisplayPoint_' + node), 'select': mk('SelectInteract_' + node), 'pickupVehicle': mk('PickupPoint_' + node), 'pickupPlayer': mk('PickupInteract_' + node)}
    R = json.load(open(reg))
    tags = {'suv': 'suv_01', 'pickup': 'pickup_01', 'buggy': 'farm_buggy_01', 'truck': 'cargo_truck_01'}
    for v in R['vehicles']:
        tag = [t for t, k in tags.items() if v['vehicle_id'].endswith(k)][0]; a = v['display']['world_aabb_m']
        L['vehicles'][tag]['displayAABB'] = a
        L['colliders'].append({'x': round((a['min'][0]+a['max'][0])/2, 3), 'z': round((a['min'][2]+a['max'][2])/2, 3), 'hw': round((a['max'][0]-a['min'][0])/2, 3), 'hd': round((a['max'][2]-a['min'][2])/2, 3), 'layer': 'display_' + tag})
    json.dump(L, open(outp, 'w'), ensure_ascii=False, indent=1)
    print(len(cols), 'colliders', skipped)

if __name__ == '__main__': main(sys.argv[1], sys.argv[2], sys.argv[3])
