#!/usr/bin/env python3
"""يخطّط داخل المتجر: يضع الرفوف والمنتجات (من store_props.glb) والكاشير والـNPC والجهاز، ويحسب التصادمات وجدران الكاميرا،
ويكتب store_layout.json. ثم شغّل: node tools/gen_store_layout.mjs
الإحداثيات محلية للمتجر (z+ = الواجهة)، وBX إزاحة المبنى نحو الغرب لتبقى الحظيرة ومنصة البيع بعيدتين."""
import json, math, sys, os
BX = -3.0
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(P + '/store_layout.json', encoding='utf-8'))
props = []; colliders = []
def rot(cx, cz, yaw, dx, dz):
    c, s = math.cos(yaw), math.sin(yaw); return cx + dx * c + dz * s, cz - dx * s + dz * c
def put(name, cx, cz, yaw, dx=0.0, dy=0.0, dz=0.0):
    x, z = rot(cx, cz, yaw, dx, dz); props.append({"n": name, "lx": round(x + BX, 3), "lz": round(z, 3), "y": round(dy, 3), "yaw": round(yaw, 4)})
def box(name, cx, cz, w, d, yaw=0.0):
    x, z = rot(cx, cz, yaw, 0, 0); sw = abs(math.sin(yaw)) > 0.7
    colliders.append({"name": name, "lx": round(x + BX, 3), "lz": round(z, 3), "w": round(d if sw else w, 3), "d": round(w if sw else d, 3)})
def line(name, n, step, cx, cz, yaw, y, dz=0.0, extra=0.0):
    off = [(i - (n - 1) / 2) * step for i in range(n)]
    for o in off: put(name, cx, cz, yaw, o + extra, y, dz)
H = math.pi / 2
# ---- جدران (محلية قبل الإزاحة؛ سماكة 0.3)
box("wall_back", 0, -4.35, 14.0, 0.3); box("wall_left", -6.85, 0, 0.3, 9.0); box("wall_right", 6.85, 0, 0.3, 9.0)
box("front_left", -4.0, 4.35, 6.0, 0.3); box("front_right", 4.0, 4.35, 6.0, 0.3)
box("counter", 0, -2.1, 5.6, 1.0); box("partition_l", -2.7, -2.75, 0.2, 2.3); box("partition_r", 2.7, -2.75, 0.2, 2.3)
# ---- الصف الخلفي (رفوف الجدار): مستويات الرف 0.15 / 0.65 / 1.15 / 1.65
LV = [0.15, 0.65, 1.15, 1.65]; zb = -3.92
for x in (-5.8, -3.9, 3.9, 5.8): put("shelf_wall", x, zb, 0); box("shelf", x, zb, 1.8, 0.51)
for lvl, nm in zip(LV, ["seed_bag_wheat", "seed_bag_carrot", "seed_bag_tomato", "seed_bag_potato"]): line(nm, 5, 0.33, -5.8, zb, 0, lvl)
line("fertilizer_npk", 3, 0.55, -3.9, zb, 0, LV[0]); line("fertilizer_compost", 3, 0.55, -3.9, zb, 0, LV[1]); line("bucket_metal", 4, 0.4, -3.9, zb, 0, LV[2]); line("bucket_wood", 4, 0.4, -3.9, zb, 0, LV[3])
line("watering_can", 2, 0.9, 3.9, zb, 0, LV[0]); line("toolbox_wood", 3, 0.55, 3.9, zb, 0, LV[1]); line("water_jerrycan", 5, 0.33, 3.9, zb, 0, LV[2]); line("bucket_metal", 4, 0.4, 3.9, zb, 0, LV[3])
line("milk_churn", 3, 0.55, 5.8, zb, 0, LV[0]); line("milk_churn", 3, 0.55, 5.8, zb, 0, LV[1]); line("water_jerrycan", 5, 0.33, 5.8, zb, 0, LV[2]); line("seed_bag_wheat", 5, 0.33, 5.8, zb, 0, LV[3])
# لوحة الأدوات خلف الكاشير
put("pegboard", 0, -4.17, 0, 0, 1.0, 0)
for nm, dx, dy in [("hatchet", -0.65, 1.55), ("axe_felling", -0.2, 1.3), ("pickaxe", 0.35, 1.3), ("hatchet", 0.75, 1.55)]: put(nm, 0, -4.14, 0, dx, dy, 0)
# ---- الجدار الأيسر: حاملا أدوات (الأدوات الطويلة واقفة داخل الحامل)
xl = -6.43
for z0, tools in [(-1.7, ["shovel_round", "shovel_square", "rake_garden", "hoe", "pitchfork", "scythe"]), (0.6, ["shovel_round", "shovel_square", "pickaxe", "axe_felling", "hoe", "rake_garden"])]:
    put("tool_rack", xl, z0, H); box("rack", xl, z0, 2.2, 0.5, H)
    for i, t in enumerate(tools): put(t, xl, z0, H, (i - 2.5) * 0.36, 0.06, 0)
for k, (z, y) in enumerate([(2.2, 0), (2.85, 0), (3.5, 0), (2.2, 0.48), (2.85, 0.48)]): put("crate", -6.3, z, 0, 0, y, 0)
box("crates", -6.3, 2.85, 0.6, 1.9)
# ---- رفّا الجندول في وسط القاعة (وجهان)
for gx in (-2.9, 2.9):
    gz = 1.6; box("gondola", gx, gz, 2.25, 0.9)
    put("shelf_gondola", gx, gz, 0)
GL = [0.15, 0.6, 1.05]
for lvl, nm in zip(GL, ["seed_bag_wheat", "seed_bag_carrot", "seed_bag_tomato"]): line(nm, 6, 0.36, -2.9, 1.6, 0, lvl, 0.2)
line("seed_bag_potato", 6, 0.36, -2.9, 1.6, math.pi, GL[0], 0.2); line("fertilizer_npk", 4, 0.5, -2.9, 1.6, math.pi, GL[1], 0.2); line("fertilizer_compost", 4, 0.5, -2.9, 1.6, math.pi, GL[2], 0.2)
line("bucket_metal", 5, 0.42, 2.9, 1.6, 0, GL[0], 0.2); line("bucket_wood", 5, 0.42, 2.9, 1.6, 0, GL[1], 0.2); line("watering_can", 3, 0.7, 2.9, 1.6, 0, GL[2], 0.2)
line("water_jerrycan", 6, 0.36, 2.9, 1.6, math.pi, GL[0], 0.2); line("toolbox_wood", 3, 0.7, 2.9, 1.6, math.pi, GL[1], 0.2); line("milk_churn", 3, 0.7, 2.9, 1.6, math.pi, GL[2], 0.2)
# ---- الجدار الأيمن: رفّا المنصات
xr = 6.25
for z0, mids in [(-2.2, "milk_churn"), (0.1, "water_jerrycan")]:
    put("pallet_rack", xr, z0, -H); box("pallet_rack", xr, z0, 2.27, 0.81, -H)
    line("water_barrel", 3, 0.72, xr, z0, -H, 0.12); line(mids, 4 if mids == "milk_churn" else 6, 0.55 if mids == "milk_churn" else 0.33, xr, z0, -H, 0.95); line("crate", 3, 0.72, xr, z0, -H, 1.8)
# ---- منصة العرض الأمامية اليمنى
put("display_platform", 5.2, 2.7, 0); box("display", 5.2, 2.7, 2.0, 1.6)
put("wheelbarrow", 4.7, 2.7, 0, 0, 0.11, 0); line("watering_can", 2, 0.7, 5.7, 2.2, 0, 0.11); put("crate", 5.8, 3.2, 0, 0, 0.11, 0); put("crate", 5.8, 3.2, 0, 0, 0.59, 0); put("seed_bag_wheat", 5.7, 2.75, 0, 0, 0.11, 0)
# ---- سياج حظيرة استلام الحيوانات (إحداثيات الساحة، بلا إزاحة المبنى) مع بوابة مفتوحة على الجهة الداخلية
raw = lambda name, lx, lz, w, d: colliders.append({"name": name, "lx": lx, "lz": lz, "w": w, "d": d})
raw("pen_right", 13.7, 1.75, 0.3, 20.5); raw("pen_top", 10.6, 12.0, 6.2, 0.3); raw("pen_bottom", 10.6, -8.5, 6.2, 0.3)
raw("pen_left_a", 7.5, -4.0, 0.3, 9.0); raw("pen_left_b", 7.5, 7.95, 0.3, 8.1)
# ---- الجهاز والـNPC والباب
kiosk = {"lx": round(3.4 + BX, 3), "lz": -1.0, "yaw": 0.0}; box("kiosk", 3.4, -1.0, 0.6, 0.5)
npc = {"lx": round(0 + BX, 3), "lz": -3.2, "yaw": 0.0}; box("npc", 0, -3.2, 0.6, 0.6)
L['kiosk'] = kiosk; L['npc'] = npc; L['door'] = {"lx": round(0 + BX, 3), "w": 2.0, "lz": 4.35}
L['kioskScreen'] = {"scale": 2.4, "y": 1.25}
L['props'] = props; L['colliders'] = colliders
shift = lambda c: dict(c, lx=round(c['lx'], 3))
walls = [("front_left", -4.0, 4.35, 6.0, 0.3, 0, 3.6), ("front_right", 4.0, 4.35, 6.0, 0.3, 0, 3.6), ("door_top", 0, 4.35, 2.0, 0.3, 2.3, 3.6),
         ("back", 0, -4.35, 14.0, 0.3, 0, 3.6), ("left", -6.85, 0, 0.3, 9.0, 0, 3.6), ("right", 6.85, 0, 0.3, 9.0, 0, 3.6)]
L['camWalls'] = [{"lx": round(x + BX, 3), "lz": z, "w": w, "d": d, "y0": y0, "y1": y1} for (_, x, z, w, d, y0, y1) in walls]
L['room'] = {"x0": round(-7.4 + BX, 3), "x1": round(7.4 + BX, 3), "z0": -5.1, "z1": 5.1, "roofY0": 3.3, "roofY1": 6.0}
L['buildingShift'] = BX
L['range'] = 5.0
L.pop('productPad', None)
json.dump(L, open(P + '/store_layout.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print("props", len(props), "colliders", len(colliders))
