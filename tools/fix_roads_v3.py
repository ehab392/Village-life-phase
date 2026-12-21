"""إصلاح شبكة الطرق (المرحلة الثالثة) — يقرأ world_roads_v2.json ويكتب نسخة مصلَّحة (idempotent).
  1) دمج الفروع الرئيسية المتطابقة (5 فروع كانت تمر فوق بعضها حتى الحلقة) في جذع واحد بدمج على شكل Y.
  2) عقد تقاطع حقيقية: كل تقاطع هندسي بين طريقين يصبح رأساً مشتركاً في الطريقين؛ أطراف الطرق القريبة (<=12م) تُوصَل.
  3) ساحة القرية: وصلات غير مرئية (k="link") تربط أطراف شوارع القرية ببعضها (كانت تنتهي عند الساحة بلا اتصال).
  4) ممر لمدخل متجر المزرعة (لم يكن بينه وبين أي طريق أقل من 24م) يتفادى المنازل وجدران المتجر.
الاستعمال: python3 tools/fix_roads_v3.py [--check]   (النسخة الأصلية تُحفظ مرة واحدة)"""
import json, math, os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "world_roads_v2.json")
BAK = os.path.join(ROOT, "_backup_world_roads_v2.before_roadfix_v3.json")
hyp = math.hypot
SNAP_END = 12.0          # أطراف أقرب من هذا إلى طريق آخر تُوصَل
NEAR_V = 1.6            # لا تُدرَج رؤوس أقرب من هذا إلى رأس موجود (تمنع التواء الشريط)
MERGE_EPS = 0.75         # مسافة التطابق (متر) لاعتبار فرعين متطابقين
SKIP_JOIN = ("stripe",)  # خطوط مواقف السيارات لا تدخل الشبكة

def pts(r):
    p = r["p"]; return [(p[i], p[i + 1]) for i in range(0, len(p), 2)]
def setpts(r, P):
    r["p"] = [round(c, 2) for q in P for c in q]
def seg_closest(px, pz, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; L = dx * dx + dz * dz
    t = 0 if L == 0 else max(0.0, min(1.0, ((px - a[0]) * dx + (pz - a[1]) * dz) / L))
    return (a[0] + dx * t, a[1] + dz * t), t, hyp(px - (a[0] + dx * t), pz - (a[1] + dz * t))

class Grid:
    def __init__(s, roads, skip, cell=32):
        s.c = cell; s.g = {}; s.roads = roads; s.skip = skip
        for ri, r in enumerate(roads):
            if r["k"] in skip: continue
            P = r.get("_P") or pts(r)
            for i in range(len(P) - 1):
                for cx in range(int(min(P[i][0], P[i + 1][0]) // cell) - 1, int(max(P[i][0], P[i + 1][0]) // cell) + 2):
                    for cz in range(int(min(P[i][1], P[i + 1][1]) // cell) - 1, int(max(P[i][1], P[i + 1][1]) // cell) + 2):
                        s.g.setdefault((cx, cz), []).append((ri, i))
    def nearest(s, x, z, excl=None, maxd=40, only=None):
        best = (1e9, None, (0, 0.0), None)
        r = int(maxd // s.c) + 1; cx, cz = int(x // s.c), int(z // s.c); seen = set()
        for a in range(cx - r, cx + r + 1):
            for b in range(cz - r, cz + r + 1):
                for (ri, i) in s.g.get((a, b), ()):
                    if ri == excl or (ri, i) in seen: continue
                    if only is not None and not only(s.roads[ri]): continue
                    seen.add((ri, i)); P = s.roads[ri]["_P"]
                    q, t, d = seg_closest(x, z, P[i], P[i + 1])
                    if d < best[0]: best = (d, ri, (i, t), q)
        return best

def crossings(roads, skip):
    """كل تقاطعات القطع بين طريقين مختلفين: [(ra, ia, ta, rb, ib, tb, x, z)]"""
    G = Grid(roads, skip); out = []; seen = set()
    for key, items in G.g.items():
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                (ra, ia), (rb, ib) = items[i], items[j]
                if ra == rb: continue
                k = (ra, ia, rb, ib) if ra < rb else (rb, ib, ra, ia)
                if k in seen: continue
                seen.add(k)
                (ra, ia, rb, ib) = k
                a1, a2 = roads[ra]["_P"][ia], roads[ra]["_P"][ia + 1]; b1, b2 = roads[rb]["_P"][ib], roads[rb]["_P"][ib + 1]
                den = (a2[0] - a1[0]) * (b2[1] - b1[1]) - (a2[1] - a1[1]) * (b2[0] - b1[0])
                if abs(den) < 1e-9: continue
                t = ((b1[0] - a1[0]) * (b2[1] - b1[1]) - (b1[1] - a1[1]) * (b2[0] - b1[0])) / den
                u = ((b1[0] - a1[0]) * (a2[1] - a1[1]) - (b1[1] - a1[1]) * (a2[0] - a1[0])) / den
                if 0 <= t <= 1 and 0 <= u <= 1:
                    out.append((ra, ia, t, rb, ib, u, a1[0] + (a2[0] - a1[0]) * t, a1[1] + (a2[1] - a1[1]) * t))
    return out

def insert_vertices(roads, reqs):
    """reqs: {road_index: [(seg, t, (x,z))]} -> يدرج الرؤوس (أو يعيد استعمال رأس قريب ≤0.4م) ويعيد إحداثيات الرأس الفعلي"""
    for ri, lst in reqs.items():
        P = roads[ri]["_P"]
        lst.sort(key=lambda q: (-q[0], -q[1]))
        for seg, t, q in lst:
            if seg + 1 >= len(P): continue
            if hyp(P[seg][0] - q[0], P[seg][1] - q[1]) < NEAR_V or hyp(P[seg + 1][0] - q[0], P[seg + 1][1] - q[1]) < NEAR_V: continue
            P.insert(seg + 1, (round(q[0], 2), round(q[1], 2)))
    for r in roads: setpts(r, r["_P"]) if "_P" in r else None

def rect_hit(x, z, rects, pad):
    for (cx, cz, w, d, ang) in rects:
        dx, dz = x - cx, z - cz; c, s = math.cos(ang), math.sin(ang)
        lx, lz = dx * c - dz * s, dx * s + dz * c      # الدوران المعاكس
        if abs(lx) <= w / 2 + pad and abs(lz) <= d / 2 + pad: return True
    return False

def obstacles():
    obs = []
    try:
        v = json.load(open(os.path.join(ROOT, "village_v2.json")))
        for h in v["houses"]:
            # ang في اللعبة: دوران المنزل حول Y؛ نستعمل مربعاً محافظاً حول المركز
            r = max(h["w"], h["d"]) / 2
            obs.append((h["x"], h["z"], 2 * r, 2 * r, 0.0))
    except Exception: pass
    L = json.load(open(os.path.join(ROOT, "store_layout.json"))); rt = L["root"]; c, s = math.cos(rt["yaw"]), math.sin(rt["yaw"])
    W = lambda lx, lz: (rt["x"] + lx * c + lz * s, rt["z"] - lx * s + lz * c)
    for q in L["colliders"]:
        x, z = W(q["lx"], q["lz"]); obs.append((x, z, q["d"] if abs(c) < .5 else q["w"], q["w"] if abs(c) < .5 else q["d"], 0.0))
    return obs, L, W

def main(check=False):
    if not os.path.exists(BAK): shutil.copyfile(SRC, BAK)
    data = json.load(open(BAK)); roads = data["roads"]
    for r in roads: r["_P"] = pts(r)
    log = []
    # ---- 1) دمج الجذوع الرئيسية المتطابقة ----
    mains = [i for i, r in enumerate(roads) if r["k"] == "main" and not r.get("closed") and r.get("to")]
    kept = []
    for ri in mains:
        P = roads[ri]["_P"]; cut = None
        for i, (x, z) in enumerate(P):
            hit = None
            for kj in kept:
                for j in range(len(roads[kj]["_P"]) - 1):
                    q, t, d = seg_closest(x, z, roads[kj]["_P"][j], roads[kj]["_P"][j + 1])
                    if d <= MERGE_EPS: hit = (kj, j, t, q); break
                if hit: break
            if hit: cut = (i, hit); break
        if cut and cut[0] >= 1:
            i, (kj, j, t, q) = cut
            before = len(P); P2 = P[:i] + [(round(q[0], 2), round(q[1], 2))]
            roads[ri]["_P"] = P2
            roads[kj]["_P"].insert(j + 1, (round(q[0], 2), round(q[1], 2))) if hyp(roads[kj]["_P"][j][0] - q[0], roads[kj]["_P"][j][1] - q[1]) > .4 and hyp(roads[kj]["_P"][j + 1][0] - q[0], roads[kj]["_P"][j + 1][1] - q[1]) > .4 else None
            log.append(f"دمج الفرع {ri} في الجذع {kj}: {before} -> {len(P2)} نقطة")
        kept.append(ri)
    # ---- 2) عقد التقاطع الحقيقية ----
    cr = crossings(roads, SKIP_JOIN); reqs = {}
    for (ra, ia, t, rb, ib, u, x, z) in cr:
        reqs.setdefault(ra, []).append((ia, t, (x, z))); reqs.setdefault(rb, []).append((ib, u, (x, z)))
    for ri, lst in reqs.items():
        P = roads[ri]["_P"]; lst.sort(key=lambda q: (-q[0], -q[1]))
        for seg, t, q in lst:
            if hyp(P[seg][0] - q[0], P[seg][1] - q[1]) < NEAR_V or hyp(P[seg + 1][0] - q[0], P[seg + 1][1] - q[1]) < NEAR_V: continue
            P.insert(seg + 1, (round(q[0], 2), round(q[1], 2)))
    log.append(f"عقد تقاطع مضافة: {len(cr)} تقاطعاً")
    # أطراف قريبة من طريق آخر: مدّ الطرف إلى أقرب نقطة وإدراج الرأس في الطريق الهدف (طلبات مجمّعة على هندسة ثابتة)
    G = Grid(roads, SKIP_JOIN); ins = {}; ext = []
    ROADLIKE = ("main", "village", "lane", "dirt", "dirt2")
    for ri, r in enumerate(roads):
        if r["k"] in SKIP_JOIN or r["k"] == "parking" or r.get("closed"): continue
        P = r["_P"]
        for end in (0, -1):
            x, z = P[end]; nb = P[1] if end == 0 else P[-2]
            tx, tz = x - nb[0], z - nb[1]; tl = hyp(tx, tz) or 1.0; tx /= tl; tz /= tl      # اتجاه الطرف (للخارج)
            targets = ("walk", "path") if r["k"] in ("walk", "path") else ROADLIKE
            d, rj, (seg, t), q = G.nearest(x, z, excl=ri, maxd=SNAP_END + 1, only=lambda o: o["k"] in targets)
            if rj is None or d > SNAP_END or d < 0.4: continue
            if r["k"] in ("walk", "path") and d > 3: continue                  # الأرصفة لا تُمدّ بعيداً
            vx, vz = q[0] - x, q[1] - z; vl = hyp(vx, vz) or 1.0
            if (vx * tx + vz * tz) / vl < math.cos(math.radians(18)): continue  # المدّ يجب أن يتابع اتجاه الطرق لا أن يلتوي
            ins.setdefault(rj, []).append((seg, t, q)); ext.append((ri, end, (round(q[0], 2), round(q[1], 2))))
    for rj, lst in ins.items():
        Q = roads[rj]["_P"]; lst.sort(key=lambda q: (-q[0], -q[1]))
        for seg, t, q in lst:
            if hyp(Q[seg][0] - q[0], Q[seg][1] - q[1]) > NEAR_V and hyp(Q[seg + 1][0] - q[0], Q[seg + 1][1] - q[1]) > NEAR_V: Q.insert(seg + 1, (round(q[0], 2), round(q[1], 2)))
    for ri, end, qq in ext:
        P = roads[ri]["_P"]
        if end == 0: P.insert(0, qq)
        else: P.append(qq)
    snapped = len(ext)
    log.append(f"أطراف وُصلت بالطريق الأقرب: {snapped}")
    # ---- 3) ساحة القرية: وصلات غير مرئية ----
    v = json.load(open(os.path.join(ROOT, "village_v2.json"))); plaza = v["plazas"][0]; cx, cz, pr = plaza["x"], plaza["z"], plaza["r"]
    ring = [(round(cx + 14 * math.cos(a * math.pi / 18), 2), round(cz + 14 * math.sin(a * math.pi / 18), 2)) for a in range(36)]
    ring.append(ring[0])
    links = [{"k": "link", "w": 4.0, "p": [c for q in ring for c in q], "closed": True, "_P": ring, "note": "plaza ring (invisible, routing only)"}]
    nspur = 0
    for ri, r in enumerate(roads):
        if r["k"] != "village" or r.get("closed"): continue
        for end in (0, -1):
            x, z = r["_P"][end]
            if abs(hyp(x - cx, z - cz) - pr) < 5:        # ينتهي عند حافة الساحة
                ang = math.atan2(z - cz, x - cx); q = (round(cx + 14 * math.cos(ang), 2), round(cz + 14 * math.sin(ang), 2))
                links.append({"k": "link", "w": 4.0, "p": [x, z, q[0], q[1]], "_P": [(x, z), q], "note": "plaza spur"}); nspur += 1
    # الحلقة تحتاج رؤوساً عند تلاقي الوصلات: ندرج نقاط الإسقاط في الحلقة
    for L in links[1:]:
        q = L["_P"][1]; best = min(range(len(ring) - 1), key=lambda i: hyp(ring[i][0] - q[0], ring[i][1] - q[1]))
        L["_P"][1] = ring[best]
    roads.extend(links); log.append(f"وصلات الساحة: حلقة + {nspur} فرع")
    # ---- 4) ممرات مداخل المنشآت (لكل منشأة لا يصلها طريق) ----
    obs, L, W = obstacles()
    try:
        import subprocess
        subprocess.run(["node", os.path.join(ROOT, "tools", "dump_obstacles.mjs")], check=True, capture_output=True)
        ow = json.load(open(os.path.join(ROOT, "tools", "obstacles_world.json")))
        for grp in ow.values():
            for (x, z, hw, hd) in grp: obs.append((x, z, 2 * hw, 2 * hd, 0.0))
    except Exception as e: log.append("تحذير: تعذّر تحميل عوائق المنشآت: " + str(e))
    G = Grid(roads, SKIP_JOIN + ("path",))
    def lane_for(name, start, dirs, wid=4.2, reach=90):
        """أقصر خط مستقيم من نقطة المدخل إلى أقرب طريق صالح للمركبات لا يمر بعائق (منزل/جدار/حاجز)"""
        cand = []
        for ang in dirs:
            for dist in range(8, reach, 3):
                x, z = start[0] + dist * math.cos(ang), start[1] + dist * math.sin(ang)
                d, rj, (seg, t), q = G.nearest(x, z, maxd=6, only=lambda o: o["k"] in ("village", "main", "lane", "dirt", "dirt2"))
                if rj is None or d > 3: continue
                cand.append((hyp(q[0] - start[0], q[1] - start[1]), rj, seg, q))
        cand.sort(key=lambda c: c[0])
        for (dl, rj, seg, q) in cand[:120]:
            if all(not rect_hit(start[0] + (q[0] - start[0]) * k / 24, start[1] + (q[1] - start[1]) * k / 24, obs, 1.4) for k in range(2, 24)):
                Q = roads[rj]["_P"]; qq = (round(q[0], 2), round(q[1], 2))
                if hyp(Q[seg][0] - q[0], Q[seg][1] - q[1]) > NEAR_V and hyp(Q[seg + 1][0] - q[0], Q[seg + 1][1] - q[1]) > NEAR_V: Q.insert(seg + 1, qq)
                P = [(round(start[0], 2), round(start[1], 2)), (round((start[0] + qq[0]) / 2, 2), round((start[1] + qq[1]) / 2, 2)), qq]
                roads.append({"k": "lane", "w": wid, "p": [c for q2 in P for c in q2], "_P": P, "to": name, "note": "مدخل " + name})
                log.append(f"ممر {name}: {round(dl)}م إلى الطريق {rj} ({roads[rj]['k']})"); return True
        log.append(f"تحذير: لم يوجد ممر خالٍ لـ {name}"); return False
    door = W(L["door"]["lx"], L["door"]["lz"]); front = (door[0] + 4.5, door[1])
    G = Grid(roads, SKIP_JOIN + ("path",))
    full = [a * math.pi / 12 for a in range(24)]
    lane_for("farm_store", front, [a * 0.2 for a in range(-8, 9)])
    G = Grid(roads, SKIP_JOIN + ("path",)); lane_for("build_store", (75.0, -2.0), full)     # باب متجر البناء (70.5,-2) يواجه +x
    G = Grid(roads, SKIP_JOIN + ("path",)); lane_for("dealer_garage", (108.5, 91.0), full, wid=5.0)     # مخرج ساحة وقوف المعرض الشرقية (المركبات تظهر في المواقف عند x≈101)
    # ---- 5) أطراف تلتقي بطريق آخر ← خط توقف عندها (village/main) ----
    G = Grid(roads, SKIP_JOIN + ("path", "walk", "parking", "link")); nstop = 0
    for ri, r in enumerate(roads):
        r.pop("stop", None)
        if r["k"] not in ("village", "main") or r.get("closed"): continue
        fl = []
        for end in (0, -1):
            x, z = r["_P"][end]; d, rj, _, _ = G.nearest(x, z, excl=ri, maxd=8)
            fl.append(bool(rj is not None and d <= 6))
        if any(fl): r["stop"] = fl; nstop += 1
    log.append(f"طرق بخطوط توقف عند التقاطع: {nstop}")
    for r in roads: setpts(r, r["_P"]); r.pop("_P", None)
    # الترتيب: الفروع نفسها، لا تغيير في الفهارس القديمة (الجديد في النهاية)
    data["plazas"] = [{"x": q["x"], "z": q["z"], "r": q["r"]} for q in v["plazas"]]      # لتجنّب رسم علامات الطريق فوق رصيف الساحات
    if not check:
        data["v"] = 3 if data.get("v", 2) < 3 else data["v"]
        json.dump(data, open(SRC, "w"), separators=(",", ":"))
    print("\n".join(log))
if __name__ == "__main__": main("--check" in sys.argv)
