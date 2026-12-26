// build_store_system.mjs — متجر FARM & BUILDING SUPPLY (منطق الخادم)
// وحدة مستقلة تماماً: تأخذ الاقتصاد والمخزون والسوق الحاليين كتبعيات (لا تنشئ نظاماً موازياً).
// كل الأرقام تأتي من build_store_config.json. الحالة تُحفظ في p.extra.build فتُحفظ مع بيانات اللاعب الحالية.
// القواعد الأساسية: كل عملية تُنفَّذ على نسخة عمل ولا تُطبَّق إلا عند النجاح (كل شيء أو لا شيء)،
// وكل بضاعة ملك للاعب الذي اشتراها: العمليات لا تقرأ إلا قائمة اللاعب نفسه، فلا يستطيع غيره أخذها.

import { readFileSync } from "node:fs";

const fail = (code, message) => ({ ok: false, code, message });
const isInt = (n) => Number.isInteger(n) && n > 0;
const fin = (n) => typeof n === "number" && Number.isFinite(n);
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- الإعدادات ----------
export function loadBuildConfig(path) {
  const c = JSON.parse(readFileSync(path, "utf8"));
  const q = Math.round(c.site.root.yaw / (Math.PI / 2));
  if (Math.abs(c.site.root.yaw - q * (Math.PI / 2)) > 1e-6) throw new Error("build store yaw must be a multiple of 90 degrees");
  c._q = ((q % 4) + 4) % 4;
  c._byId = new Map(); c._idx = new Map();
  const cats = new Set(c.categories.map((x) => x.id));
  c.products.forEach((p, i) => {
    if (c._byId.has(p.id)) throw new Error("duplicate product " + p.id);
    if (!cats.has(p.category)) throw new Error("unknown category for " + p.id);
    if (!(p.price > 0) || !(p.weight > 0) || !(p.stock >= 0)) throw new Error("bad price/weight/stock for " + p.id);
    if (!c.yards[p.yard] || String(p.yard).startsWith("_")) throw new Error("unknown yard for " + p.id);
    if (p.kind === "saw" && !c.saws[p.id]) throw new Error("missing saw config for " + p.id);
    c._byId.set(p.id, p); c._idx.set(p.id, i);
  });
  c._yardNames = Object.keys(c.yards).filter((k) => !k.startsWith("_"));
  return c;
}

// ---------- الإحداثيات (نفس رياضيات three.js لـ rotation.y؛ الدوران مضاعفات 90° فقط) ----------
export function worldOf(cfg, lx, lz) {
  const th = cfg.site.root.yaw, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
  return { x: cfg.site.root.x + lx * c + lz * s, z: cfg.site.root.z - lx * s + lz * c };
}
export function localOf(cfg, x, z) {
  const th = cfg.site.root.yaw, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th)), dx = x - cfg.site.root.x, dz = z - cfg.site.root.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
export const inLocalRect = (r, lx, lz) => lx >= r.x0 && lx <= r.x1 && lz >= r.z0 && lz <= r.z1;
export function yardCapacity(cfg, zone) { const y = cfg.yards[zone]; return y.cols * y.rows; }
export function yardRect(cfg, zone) {
  const y = cfg.yards[zone], m = 0.6;
  return { x0: y.origin[0] - m, x1: y.origin[0] + (y.cols - 1) * y.dx + m + (zone === "planks" || zone === "bundles" ? 2.1 : 0), z0: y.origin[1] - m, z1: y.origin[1] + (y.rows - 1) * y.dz + m };
}
export function yardSlotLocal(cfg, zone, slot) {
  const y = cfg.yards[zone], col = slot % y.cols, row = Math.floor(slot / y.cols);
  return { lx: y.origin[0] + col * y.dx, lz: y.origin[1] + row * y.dz, yaw: y.yaw || 0 };
}
export function yardSlotWorld(cfg, zone, slot) {
  const l = yardSlotLocal(cfg, zone, slot), w = worldOf(cfg, l.lx, l.lz);
  return { x: w.x, z: w.z, yaw: l.yaw + cfg.site.root.yaw };
}

// مربعات تصادم محاذية للمحاور بصيغة {name,x,z,hw,hd} (نفس صيغة store_system.buildColliders)
export function buildColliders(cfg) {
  const S = cfg.site, B = S.building, W = B.walls, t = B.wallThickness, swap = cfg._q % 2 === 1, out = [];
  const add = (name, lx, lz, w, d) => { const p = worldOf(cfg, lx, lz); out.push({ name, x: p.x, z: p.z, hw: (swap ? d : w) / 2, hd: (swap ? w : d) / 2 }); };
  add("bw_back", (W.x0 + W.x1) / 2, W.z0, W.x1 - W.x0 + t, t);
  add("bw_left", W.x0, (W.z0 + W.z1) / 2, t, W.z1 - W.z0);
  add("bw_right", W.x1, (W.z0 + W.z1) / 2, t, W.z1 - W.z0);
  const dl = B.door.x0, dr = B.door.x1;
  add("bw_front_l", (W.x0 + dl) / 2, W.z1, dl - W.x0, t);
  add("bw_front_r", (dr + W.x1) / 2, W.z1, W.x1 - dr, t);
  add("bs_counter", S.counter.lx, S.counter.lz, S.counter.w, S.counter.d);
  add("bs_kiosk", S.kiosk.lx, S.kiosk.lz, S.kiosk.w, S.kiosk.d);
  add("bs_npc", S.npc.lx, S.npc.lz, 0.6, 0.4);
  for (const [i, d] of S.interiorDisplays.entries()) add("bs_disp" + i, d.lx, d.lz, d.w, d.d);
  const sd = S.sawDisplay, ed = S.equipDisplay;
  for (const [i, m] of (sd.saws || []).entries()) add("bs_saw" + i, sd.lx + m.dx, sd.lz + 0.2, m.w, m.d);   // المناشير المعروضة صلبة
  add("bs_table", ed.lx, ed.lz, ed.w, ed.tableD ?? 1.8);   // طاولة المعدات
  return out;
}
// موقع الكشك في العالم (نقطة تفاعل الشراء)
export const kioskWorld = (cfg) => worldOf(cfg, cfg.site.kiosk.lx, cfg.site.kiosk.lz);

// تسوية الأرض تحت المجمّع: ارتفاع ثابت داخل المستطيل وتدرّج ناعم خارجه (نفس الصيغة في العميل)
export function padHeight(cfg) {
  const P = cfg.site.pad, a = worldOf(cfg, P.x0, P.z0), b = worldOf(cfg, P.x1, P.z1);
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z), H = cfg.site.groundY, blend = P.blend;
  return (x, z, h) => {
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d = Math.hypot(dx, dz);
    if (d >= blend) return h;
    const t = d / blend, k = t * t * (3 - 2 * t);
    return h + (H - h) * (1 - k);
  };
}

// ---------- الوزن والحمل ----------
export const WEIGHT_TIER = (cfg, product) => (product.weight <= cfg.carry.handKg ? "hand" : "drag");
export function carryInfo(cfg, goods) {
  const carried = goods.filter((g) => g.loc === "carried");
  let kg = 0, mode = "none";
  for (const g of carried) { const p = cfg._byId.get(g.item); kg += p.weight; if (WEIGHT_TIER(cfg, p) === "drag") mode = "drag"; }
  if (carried.length && mode !== "drag") mode = "hand";
  let mul = 1;
  if (mode === "hand") mul = Math.max(cfg.carry.handMinSpeed, 1 - (1 - cfg.carry.handMinSpeed) * (kg / cfg.carry.handKg));
  if (mode === "drag") mul = cfg.carry.dragSpeed;
  return { kg: r2(kg), mode, mul: r2(mul), count: carried.length };
}

// ---------- سجل خانات الاستلام (على مستوى العالم/الغرفة) ----------
export function newYard() {
  const taken = new Map();   // "zone:slot" -> owner|id
  return {
    taken,
    isFree: (zone, slot) => !taken.has(zone + ":" + slot),
    free(cfg, zone, extra = new Set()) {
      const cap = yardCapacity(cfg, zone);
      for (let s = 0; s < cap; s++) if (!taken.has(zone + ":" + s) && !extra.has(zone + ":" + s)) return s;
      return -1;
    },
    // يعيد تسجيل كل بضائع اللاعب في الاستلام (يُستدعى بعد كل عملية ناجحة وعند الدخول). يعيد الأرقام المتعارضة لإعادة توزيعها.
    sync(cfg, ownerId, goods) {
      for (const [k, v] of [...taken]) if (v.startsWith(ownerId + "|")) taken.delete(k);
      let moved = 0;
      for (const g of goods) {
        if (g.loc !== "yard") continue;
        const k = g.zone + ":" + g.slot;
        if (g.slot >= 0 && !taken.has(k)) { taken.set(k, ownerId + "|" + g.id); continue; }
        const s = this.free(cfg, g.zone);                                                     // الخانة مأخوذة من لاعب آخر: نعيد توزيعها
        if (s >= 0) { g.slot = s; taken.set(g.zone + ":" + s, ownerId + "|" + g.id); moved++; }
        else if (g.slot < 0) g.slot = 0;                                                    // لا خانة فارغة: نُبقيها ظاهرة وقابلة للالتقاط (تداخل نادر) بدل ضياعها
      }
      return moved;
    },
    release(ownerId) { for (const [k, v] of [...taken]) if (v.startsWith(ownerId + "|")) taken.delete(k); },
    used: (zone) => [...taken.keys()].filter((k) => k.startsWith(zone + ":")).length,
  };
}

// ---------- المخزون المتاح (عالمي لكل غرفة، يتجدد مع الزمن) ----------
export function newStock(cfg, clock = Date.now) {
  const m = new Map(); const now = clock();
  for (const p of cfg.products) m.set(p.id, { qty: p.stock, at: now });
  const cur = (id) => { const p = cfg._byId.get(id), e = m.get(id); const t = clock(); e.qty = Math.min(p.stock, e.qty + (p.restockPerHour || 0) * Math.max(0, t - e.at) / 3600000); e.at = t; return e; };
  return { available: (id) => Math.floor(cur(id).qty + 1e-9), take: (id, n) => { cur(id).qty -= n; }, give: (id, n) => { cur(id).qty += n; } };
}

// ---------- النظام ----------
export function createBuildSystem(d) {
  const { ITEMS, def, canAdd, addItem, removeItem, randomUUID, MAX_MONEY, cfg, quoteBuy, clock = Date.now } = d;
  const P = (id) => cfg._byId.get(id);
  const L = cfg.limits, C = cfg.carry, SC = cfg.saws;
  const colliders = buildColliders(cfg);
  const pad = padHeight(cfg);
  const ICON = { lumber: "🪵", cement: "🧱", iron: "⛓️", saws: "🪚" };

  // تسجيل العناصر الجديدة في اقتصاد اللعبة الحالي (ITEMS): المنتجات «good» و«saw» فقط؛ الأدوات (فأس، معول، مجرفة) موجودة أصلاً
  function registerItems() {
    for (const p of cfg.products) {
      if (p.kind === "inventory") { if (!ITEMS[p.id]) throw new Error("inventory product missing from ITEMS: " + p.id); continue; }
      const [id, o] = def(p.id, p.name, p.kind === "saw" ? "tool" : "material", p.price, p.invStack ?? 1, ICON[p.category] || "📦", p.desc);
      if (!ITEMS[id]) ITEMS[id] = o;
    }
  }

  // ---------- حالة اللاعب ----------
  const KINDS = new Set(["yard", "ground", "carried"]);
  function sanitizeBuild(raw) {
    const out = { goods: [], saws: [], rids: [], bought: 0 };
    if (!raw || typeof raw !== "object") return out;
    const seen = new Set();
    if (Array.isArray(raw.goods)) for (const g of raw.goods.slice(0, L.maxGoods)) {
      if (!g || typeof g.id !== "string" || seen.has(g.id) || !P(g.item) || !KINDS.has(g.loc)) continue;
      const c = { id: g.id, item: g.item, loc: g.loc, yaw: fin(g.yaw) ? g.yaw : 0, lv: Number.isInteger(g.lv) && g.lv >= 0 && g.lv < 40 ? g.lv : 0 };
      if (g.loc === "yard") {
        const zone = P(g.item).yard;                                                    // المنطقة تُشتق من المنتج دائماً (لا نثق بالمحفوظ)
        c.zone = zone; c.slot = Number.isInteger(g.slot) && g.slot >= 0 && g.slot < yardCapacity(cfg, zone) ? g.slot : -1;
      } else if (g.loc === "ground") {
        if (!fin(g.x) || !fin(g.z) || Math.abs(g.x) > 5000 || Math.abs(g.z) > 5000) continue;
        c.x = r2(g.x); c.z = r2(g.z);
      }
      seen.add(c.id); out.goods.push(c);
    }
    if (Array.isArray(raw.saws)) for (const s of raw.saws.slice(0, L.maxSaws)) {
      if (!s || typeof s.id !== "string" || seen.has(s.id) || !P(s.item) || P(s.item).kind !== "saw" || !fin(s.x) || !fin(s.z) || Math.abs(s.x) > 5000 || Math.abs(s.z) > 5000) continue;
      const q = Number.isInteger(s.queue) && s.queue > 0 ? Math.min(s.queue, SC[s.item].queueCap) : 0;
      seen.add(s.id);
      out.saws.push({ id: s.id, item: s.item, x: r2(s.x), z: r2(s.z), yaw: fin(s.yaw) ? s.yaw : 0, queue: q, startedAt: q > 0 && fin(s.startedAt) ? s.startedAt : 0, out: Number.isInteger(s.out) && s.out > 0 ? Math.min(s.out, 500) : 0, made: Number.isInteger(s.made) && s.made > 0 ? s.made : 0 });
    }
    if (Array.isArray(raw.rids)) out.rids = raw.rids.filter((r) => typeof r === "string").slice(-L.ridMemory);
    if (Number.isInteger(raw.bought) && raw.bought > 0) out.bought = raw.bought;
    return out;
  }
  const clean = new WeakSet();                                  // ما تم تنقيحه فلا نعيد نسخه كل ثانية
  const buildOf = (extra) => { if (!clean.has(extra.build ?? {})) { extra.build = sanitizeBuild(extra.build); clean.add(extra.build); } return extra.build; };
  function seenRid(b, rid) {
    if (typeof rid !== "string" || !rid || rid.length > 64) return false;
    if (b.rids.includes(rid)) return true;
    b.rids.push(rid); if (b.rids.length > L.ridMemory) b.rids.shift();
    return false;
  }
  const uid = () => randomUUID().slice(0, 12);

  // ---------- مواقع البضائع في العالم ----------
  function goodWorld(g) {
    if (g.loc === "yard") return g.slot >= 0 ? yardSlotWorld(cfg, g.zone, g.slot) : null;
    if (g.loc === "ground") return { x: g.x, z: g.z, yaw: g.yaw };
    return null;
  }
  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

  // ---------- الكتالوج (عرض الجهاز) ----------
  function catalog(w, market, stock) {
    return cfg.products.map((p) => ({
      id: p.id, name: p.name, desc: p.desc, cat: p.category, weight: p.weight, base: p.price, v: market.pressureOf(p.id),
      price: quoteBuy(p.id, p.price, 1, market.pressureOf(p.id)),
      stock: stock.available(p.id), thumb: p.thumb, tier: WEIGHT_TIER(cfg, p), kind: p.kind,
    }));
  }

  // ---------- الشراء (كل شيء أو لا شيء) ----------
  function checkout(w, lines, market, stock, rid) {
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > L.maxLines) return fail("bad_request", "السلة فارغة أو غير صحيحة");
    const want = new Map();
    for (const l of lines) {
      if (!l || typeof l.id !== "string" || !P(l.id) || !isInt(l.qty) || l.qty > L.maxLinePerOrder) return fail("bad_request", "طلب غير صحيح");
      want.set(l.id, (want.get(l.id) ?? 0) + l.qty);
    }
    const work = structuredClone(w.build);
    if (seenRid(work, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    let total = 0;
    for (const [id, qty] of want) {
      const have = stock.available(id);
      if (qty > have) return fail("stock", `${P(id).name}: المتاح ${have} فقط`);
      total += quoteBuy(id, P(id).price, qty, market.pressureOf(id));
    }
    if (w.money < total) return fail("money", "رصيدك غير كافٍ");
    const nGoods = [...want.values()].reduce((a, b) => a + b, 0);
    if (work.goods.length + work.saws.length + nGoods > L.maxGoods) return fail("goods_full", "وصلت للحد الأقصى من البضائع، انقل بعضها أو استخدمها أولاً");
    const yardNow = work.goods.filter((g) => g.loc === "yard").length;
    if (yardNow + nGoods > L.maxYardPerPlayer) return fail("pickup_full", "منطقة الاستلام الخاصة بك ممتلئة، استلم بضائعك أولاً");
    const tmp = new Set(), created = [];
    for (const [id, qty] of want) {
      const p = P(id);
      for (let i = 0; i < qty; i++) {
        const slot = w.yard.free(cfg, p.yard, tmp);
        if (slot < 0) return fail("pickup_full", "منطقة الاستلام ممتلئة حالياً، انتظر حتى يستلم اللاعبون بضائعهم");
        tmp.add(p.yard + ":" + slot);
        const g = { id: uid(), item: id, loc: "yard", zone: p.yard, slot, yaw: 0, lv: 0 };
        work.goods.push(g); created.push(g.id);
      }
    }
    work.bought += nGoods;
    w.money -= total; w.build = work;
    for (const [id, qty] of want) { stock.take(id, qty); market.record(id, qty); }
    const names = [...want].map(([id, q]) => `${q} × ${P(id).name}`).join("، ");
    return { ok: true, total, goods: created, message: `تمت عملية الشراء بمبلغ ${total} ${cfg.currency} — ${names}. ستجدها في منطقة الاستلام بجانب المتجر` };
  }

  // ---------- الالتقاط ----------
  function canCarry(goods, product) {
    const cur = carryInfo(cfg, goods);
    if (WEIGHT_TIER(cfg, product) === "drag") return cur.count === 0 ? null : "أنزل ما تحمله أولاً: هذا ثقيل ويُسحب وحده";
    if (cur.mode === "drag") return "أنت تسحب حملاً ثقيلاً، أنزله أولاً";
    return cur.kg + product.weight <= C.handKg ? null : `حمولتك ثقيلة (${cur.kg}/${C.handKg} كجم) — أنزل شيئاً أو خزّنه في الحقيبة`;
  }
  function pickup(w, id) {
    const g = w.build.goods.find((x) => x.id === id);
    if (!g || g.loc === "carried") return fail("bad_request", "هذه البضاعة غير موجودة");
    const pos = goodWorld(g); if (!pos || !w.pos || dist(w.pos.x, w.pos.z, pos.x, pos.z) > C.pickRange) return fail("far", "اقترب من البضاعة أولاً");
    const p = P(g.item);
    if (p.kind === "inventory") {
      if (!canAdd(w.inv, p.id, 1)) return fail("full", "الحقيبة ممتلئة");
      addItem(w.inv, p.id, 1); w.build.goods.splice(w.build.goods.indexOf(g), 1);
      return { ok: true, message: `استلمت ${p.name} إلى حقيبتك` };
    }
    if (p.stackH && w.build.goods.filter((c) => c.loc === "carried" && c.item === g.item).length >= 8) return fail("heavy", "الحد الأقصى 8 ألواح");
    const why = canCarry(w.build.goods, p); if (why) return fail("heavy", why);
    delete g.slot; delete g.zone; delete g.x; delete g.z; g.loc = "carried";
    return { ok: true, message: WEIGHT_TIER(cfg, p) === "drag" ? `تسحب ${p.name} (${p.weight} كجم) ببطء` : `حملت ${p.name} (${p.weight} كجم)` };
  }

  // ---------- الوضع في العالم ----------
  // مناطق الوضع المسموحة: ساحة المتجر (خارج المبنى وخارج خانات الاستلام) أو أرض يملكها اللاعب
  function storeGround(lx, lz) {
    const S = cfg.site, W = S.building.walls, m = 0.8;
    if (!inLocalRect(S.dropZone, lx, lz)) return false;
    if (S.dropZone.excludeBuilding && lx >= W.x0 - m && lx <= W.x1 + m && lz >= W.z0 - m && lz <= W.z1 + m + 2.2) return false;       // المبنى والمظلة
    for (const z of cfg._yardNames) if (inLocalRect(yardRect(cfg, z), lx, lz)) return false;
    return true;
  }
  function placeCheck(w, x, z, gapMin, ignoreId, stackItem) {
    if (!fin(x) || !fin(z) || Math.abs(x) > 5000 || Math.abs(z) > 5000) return fail("bad_request", "طلب غير صحيح");
    if (!w.pos || dist(w.pos.x, w.pos.z, x, z) > C.dropRange) return fail("far", "المكان بعيد عنك، اقترب أكثر");
    const l = localOf(cfg, x, z), inStore = storeGround(l.lx, l.lz), inPlot = !!(w.inOwnPlot && w.inOwnPlot(x, z));
    if (!inStore && !inPlot) return fail("place_zone", "ضعها داخل ساحة المتجر أو داخل أرضك فقط");
    if (w.blockedAt && w.blockedAt(x, z)) return fail("place_blocked", "المكان مشغول بمبنى أو جدار، اختر مكاناً آخر");
    for (const g of w.build.goods) {
      if (g.id === ignoreId || g.loc !== "ground") continue;
      const dd = dist(g.x, g.z, x, z);
      if (stackItem && g.item === stackItem && dd < 0.12) continue;                           // الألواح تُكدَّس فوق بعضها
      if (dd < gapMin) return fail("place_blocked", "يوجد شيء آخر في هذا المكان، ابتعد قليلاً");
    }
    for (const s of w.build.saws) if (s.id !== ignoreId && dist(s.x, s.z, x, z) < Math.max(gapMin, C.sawMinGap)) return fail("place_blocked", "يوجد منشار قريب، ابتعد قليلاً");
    if (inStore && !inPlot) {
      const n = w.build.goods.filter((g) => g.loc === "ground" && storeGround(localOf(cfg, g.x, g.z).lx, localOf(cfg, g.x, g.z).lz)).length + w.build.saws.filter((s) => storeGround(localOf(cfg, s.x, s.z).lx, localOf(cfg, s.x, s.z).lz)).length;
      if (n >= L.maxStoreGroundPerPlayer) return fail("limit", "ساحة المتجر ممتلئة بأغراضك، انقل بعضها إلى أرضك");
    }
    return null;
  }
  function drop(w, id, x, z, yaw, box) {
    const carried = w.build.goods.filter((g) => g.loc === "carried");
    const g = id ? carried.find((c) => c.id === id) : carried[carried.length - 1];
    if (!g) return fail("bad_request", "لا تحمل شيئاً لتضعه");
    const p = P(g.item);
    if (p.kind === "saw" && !box) {   // مع box تبقى الآلة صندوقاً على الأرض
      if (w.build.saws.length >= L.maxSaws) return fail("limit", `وصلت للحد الأقصى من المناشير (${L.maxSaws})`);
      const bad = placeCheck(w, x, z, C.sawMinGap, null); if (bad) return bad;
      w.build.goods.splice(w.build.goods.indexOf(g), 1);
      const s = { id: g.id, item: p.id, x: r2(x), z: r2(z), yaw: fin(yaw) ? r2(yaw) : 0, queue: 0, startedAt: 0, out: 0, made: 0 };
      w.build.saws.push(s);
      return { ok: true, saw: s.id, message: `وضعت ${p.name} — اقترب منها والمسها لتغذيتها بالجذوع` };
    }
    const bad = placeCheck(w, x, z, C.minGap, g.id, p.stackH ? p.id : null); if (bad) return bad;
    g.loc = "ground"; g.x = r2(x); g.z = r2(z); g.yaw = fin(yaw) ? r2(yaw) : 0;
    if (p.stackH) g.lv = lvAt(w.build.goods, g, p);
    return { ok: true, message: `وضعت ${p.name}` };
  }
  function lvAt(goods, self, p) {
    let n = 0; for (const o of goods) if (o !== self && o.loc === "ground" && o.item === self.item && dist(o.x, o.z, self.x, self.z) < 0.12) n++;
    return Math.min(n, 39);
  }
  function stow(w, id) {
    const g = w.build.goods.find((x) => x.id === id && x.loc === "carried");
    if (!g) return fail("bad_request", "هذه البضاعة ليست في يدك");
    const p = P(g.item);
    if (!canAdd(w.inv, p.id, 1)) return fail("full", "الحقيبة ممتلئة — ضع البضاعة على الأرض أو أعدها إلى الساحة");
    addItem(w.inv, p.id, 1); w.build.goods.splice(w.build.goods.indexOf(g), 1);
    return { ok: true, message: `خزّنت ${p.name} في حقيبتك` };
  }
  function takeOut(w, item, qty) {
    const p = P(item);
    if (!p || p.kind === "inventory" || !isInt(qty) || qty > 20) return fail("bad_request", "طلب غير صحيح");
    if ((w.inv[item] ?? 0) < qty) return fail("missing", "لا تملك هذه الكمية");
    if (w.build.goods.length + w.build.saws.length + qty > L.maxGoods) return fail("goods_full", "وصلت للحد الأقصى من البضائع");
    const test = w.build.goods.map((g) => ({ ...g }));
    for (let i = 0; i < qty; i++) { const why = canCarry(test, p); if (why) return fail("heavy", i === 0 ? why : `تستطيع حمل ${i} فقط — ${why}`); test.push({ item, loc: "carried" }); }
    removeItem(w.inv, item, qty);
    for (let i = 0; i < qty; i++) w.build.goods.push({ id: uid(), item, loc: "carried", yaw: 0, lv: 0 });
    return { ok: true, message: `أخرجت ${qty} × ${p.name} من الحقيبة` };
  }
  function toYard(w, id) {
    const g = w.build.goods.find((x) => x.id === id), saw = g ? null : w.build.saws.find((x) => x.id === id);
    if (!g && !saw) return fail("bad_request", "هذه البضاعة غير موجودة");
    const item = (g ?? saw).item, p = P(item);
    if (saw) return fail("bad_request", "ارفع المنشار أولاً");
    if (g.loc === "yard") return fail("bad_request", "هي في منطقة الاستلام أصلاً");
    const l = w.pos && localOf(cfg, w.pos.x, w.pos.z);
    if (!l || !inLocalRect({ x0: -30, x1: 60, z0: -40, z1: 50 }, l.lx, l.lz)) return fail("far", "اذهب إلى المتجر لإعادة البضاعة إلى منطقة الاستلام");
    if (w.build.goods.filter((x) => x.loc === "yard").length >= L.maxYardPerPlayer) return fail("pickup_full", "منطقة الاستلام الخاصة بك ممتلئة");
    const slot = w.yard.free(cfg, p.yard); if (slot < 0) return fail("pickup_full", "منطقة الاستلام ممتلئة حالياً");
    delete g.x; delete g.z; g.loc = "yard"; g.zone = p.yard; g.slot = slot; g.yaw = 0; g.lv = 0;
    return { ok: true, message: `أعدت ${p.name} إلى منطقة الاستلام` };
  }

  // ---------- المناشير ----------
  function sawOf(w, id) {
    const s = w.build.saws.find((x) => x.id === id);
    if (!s) return [null, fail("bad_request", "هذا المنشار ليس ملكك أو غير موجود")];
    if (!w.pos || dist(w.pos.x, w.pos.z, s.x, s.z) > SC.feedRange + 0.6) return [null, fail("far", "اقترب من المنشار أولاً")];
    return [s, null];
  }
  function sawFeed(w, id, now) {
    const [s, err] = sawOf(w, id); if (err) return err;
    const cf = SC[s.item], have = w.inv[SC.logItem] ?? 0;
    if (have < 1) return fail("no_logs", "تحتاج جذوعاً خشبية في حقيبتك (اقطع الأشجار بالفأس واجمع الجذوع)");
    const room = cf.queueCap - s.queue; if (room < 1) return fail("saw_full", `المنشار ممتلئ (${cf.queueCap} جذوع)`);
    const n = Math.min(room, have);
    removeItem(w.inv, SC.logItem, n);
    if (s.queue === 0) s.startedAt = now;
    s.queue += n;
    return { ok: true, message: `وضعت ${n} جذع في المنشار — سيُنتج ${n * cf.planksPerLog} لوحاً خلال ${Math.ceil(n * cf.secPerLog)} ثانية تقريباً` };
  }
  function sawPick(w, id) {
    const [s, err] = sawOf(w, id); if (err) return err;
    if (s.queue > 0) return fail("busy", "المنشار يعمل أو فيه جذوع، انتظر حتى ينتهي");
    if (s.out > 0) return fail("busy", "ما زالت ألواح ناتجة لم تخرج بعد (افسح مكاناً في بضائعك)");
    const p = P(s.item), why = canCarry(w.build.goods, p); if (why) return fail("heavy", why);
    w.build.saws.splice(w.build.saws.indexOf(s), 1);
    w.build.goods.push({ id: s.id, item: s.item, loc: "carried", yaw: 0, lv: 0 });
    return { ok: true, message: `رفعت ${p.name} — تسحبه الآن` };
  }
  // محاكاة الزمن للمناشير (تُستدعى عند أي عملية وكل ثانية وعند الدخول): تعمل بزمن الخادم فتستمر أثناء غياب اللاعب
  function tick(extra, now = clock()) {
    const b = buildOf(extra), ev = [];
    for (const s of b.saws) {
      const cf = SC[s.item];
      if (s.queue > 0 && s.startedAt > 0) {
        const each = cf.secPerLog * 1000, done = Math.min(s.queue, Math.floor((now - s.startedAt) / each));
        if (done > 0) {
          s.queue -= done; s.out += done * cf.planksPerLog; s.made += done;
          s.startedAt = s.queue > 0 ? s.startedAt + done * each : 0;
          ev.push({ t: "logs_done", saw: s.id, logs: done });
        }
      }
      if (s.out > 0 && flushOut(b, s)) ev.push({ t: "planks", saw: s.id });
    }
    return ev;
  }
  // يُخرج الألواح الناتجة كبضائع حقيقية على الأرض بجانب المنشار (ملك صاحبه). يتوقف عند حد البضائع.
  function flushOut(b, s) {
    let changed = false; const pp = P(SC.plankItem);
    while (s.out > 0 && b.goods.length + b.saws.length < L.maxGoods) {
      const pos = pileSpot(b, s, pp);
      b.goods.push({ id: uid(), item: SC.plankItem, loc: "ground", x: pos.x, z: pos.z, yaw: pos.yaw, lv: pos.lv });
      s.out--; changed = true;
    }
    return changed;
  }
  function pileSpot(b, s, pp) {
    const ang = s.yaw;
    // الإطار المحلي للمنشار (بعد yawOffset الخاص بالمجسم): الطول على المحور x، والكومة أمام المنشار (z موجب)
    const cs = Math.cos(ang), sn = Math.sin(ang);
    for (let k = 0; k < 6; k++) {
      const lz = SC.pileOffset + k * SC.pileGap;
      const x = s.x + lz * sn, z = s.z + lz * cs;                       // اتجاه z المحلي بعد دوران yaw
      let n = 0; for (const g of b.goods) if (g.loc === "ground" && g.item === pp.id && dist(g.x, g.z, x, z) < 0.12) n++;
      if (n < SC.pileMax || k === 5) return { x: r2(x), z: r2(z), yaw: r2(ang), lv: Math.min(n, 39) };
    }
  }

  // ---------- عرض الحالة للعميل ----------
  const toTuple = (g) => { const p = goodWorld(g); return p ? [g.id, cfg._idx.get(g.item), r2(p.x), r2(p.z), r2(p.yaw ?? 0), g.lv || 0] : null; };
  function sawView(s, now) {
    const cf = SC[s.item];
    const eta = s.queue > 0 && s.startedAt > 0 ? Math.max(0, Math.ceil((s.startedAt + cf.secPerLog * 1000 - now) / 1000)) : 0;
    return { id: s.id, item: cfg._idx.get(s.item), x: s.x, z: s.z, yaw: s.yaw, queue: s.queue, cap: cf.queueCap, run: s.queue > 0, eta, out: s.out, made: s.made };
  }
  function listing(w, market, stock, now = clock()) {
    const b = w.build, ci = carryInfo(cfg, b.goods);
    return {
      catalog: catalog(w, market, stock),
      goods: b.goods.map(toTuple).filter(Boolean),
      carried: b.goods.filter((g) => g.loc === "carried").map((g) => ({ id: g.id, item: cfg._idx.get(g.item) })),
      carry: ci,
      saws: b.saws.map((s) => sawView(s, now)),
      counts: { goods: b.goods.length, yard: b.goods.filter((g) => g.loc === "yard").length, saws: b.saws.length },
      logs: w.inv[SC.logItem] ?? 0,
    };
  }
  // عرض للآخرين (قراءة فقط): بلا المحمول
  function publicView(extra, now = clock()) {
    const b = buildOf(extra);
    return { goods: b.goods.map(toTuple).filter(Boolean), saws: b.saws.map((s) => sawView(s, now)) };
  }

  // ---------- موزّع الرسائل ----------
  function handle(msg, w, market, stock, now = clock()) {
    switch (msg.t) {
      case "build.sync": return { ok: true, silent: true };
      case "build.checkout": return typeof msg.rid === "string" && msg.rid && msg.rid.length <= 64 ? checkout(w, msg.lines, market, stock, msg.rid) : fail("bad_request", "طلب غير صالح، حدّث الصفحة");
      case "build.pickup": return typeof msg.id === "string" ? pickup(w, msg.id) : fail("bad_request", "طلب غير صحيح");
      case "build.drop": return drop(w, typeof msg.id === "string" ? msg.id : null, Number(msg.x), Number(msg.z), Number(msg.yaw), msg.box === true);
      case "build.stow": return typeof msg.id === "string" ? stow(w, msg.id) : fail("bad_request", "طلب غير صحيح");
      case "build.takeOut": return takeOut(w, msg.item, msg.qty);
      case "build.toYard": return typeof msg.id === "string" ? toYard(w, msg.id) : fail("bad_request", "طلب غير صحيح");
      case "build.sawFeed": return typeof msg.saw === "string" ? sawFeed(w, msg.saw, now) : fail("bad_request", "طلب غير صحيح");
      case "build.sawPick": return typeof msg.saw === "string" ? sawPick(w, msg.saw) : fail("bad_request", "طلب غير صحيح");
      default: return fail("bad_request", "طلب غير معروف");
    }
  }

  registerItems();
  return { cfg, colliders, padHeight: pad, tick, buildOf, sanitizeBuild, handle, listing, publicView, registerItems, newYard, newStock: (clk) => newStock(cfg, clk ?? clock), carryInfo: (b) => carryInfo(cfg, b.goods), kioskWorld: () => kioskWorld(cfg),
    checkout, pickup, drop, stow, takeOut, toYard, sawFeed, sawPick };
}
