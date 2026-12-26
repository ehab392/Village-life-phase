// الحافظة (12 لحم) والسلة (40 بيضة، غير معروضة للبيع حتى يصل مجسمها). كل التحقق على الخادم.
import { readFileSync } from "node:fs";
const read = (n) => JSON.parse(readFileSync(new URL(n, import.meta.url), "utf8"));
export const BIG = read("./big_items.json");
export const JERRY = read("./jerry_config.json"), FUEL = read("./fuel_config.json");
export const BOXES = {
  jerrycan: { cap: JERRY.liters },
  crate: {},
  meat_cooler: { cap: 12, list: "meat", max: 32, lid: true },
  egg_basket: { cap: 40, list: "eggs", max: 64, lid: false },
};
const bad = (message) => ({ ok: false, code: "box", message });
const ok = (message) => ({ ok: true, message });
const local = (L, p) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)), dx = p.x - L.root.x, dz = p.z - L.root.z; return { x: +(dx * c - dz * s).toFixed(2), z: +(dx * s + dz * c).toFixed(2) }; };
// موضع الوضع: إزاحة من اللاعب لا تتجاوز 3.5 متر
export function spot(L, pos, msg, def) {
  let x = Number(msg.off?.x), z = Number(msg.off?.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) ({ x, z } = def);
  const k = Math.min(1, 3.5 / (Math.hypot(x, z) || 1)), yaw = Number.isFinite(msg.yaw) ? +msg.yaw.toFixed(2) : 0;
  const h = Math.min(2, Math.max(0, +msg.h || 0)), tilt = Number.isFinite(msg.tilt) ? +(msg.tilt % (2 * Math.PI)).toFixed(2) : 0;
  return { ...local(L, { x: pos.x + x * k, z: pos.z + z * k }), yaw, h: +h.toFixed(2), tilt };
}
export function boxOp(msg, w, L, now, uuid) {
  const f = w.farm, boxes = (f.boxes ??= []), me = local(L, w.pos);
  const near = (o) => Math.hypot(o.x - me.x, o.z - me.z) <= 3.5;
  if (typeof msg.rid !== "string" || msg.rid.length > 64) return bad("طلب غير صحيح");
  f.boxRids ??= [];
  if (f.boxRids.includes(msg.rid)) return bad("طلب مكرر");
  f.boxRids = [...f.boxRids.slice(-63), msg.rid];
  const carried = boxes.find((b) => b.carried);
  if (msg.act === "take") {
    if (!Object.hasOwn(BOXES, msg.item) || !(w.inv[msg.item] > 0)) return bad("اشترها من المتجر أولاً");
    if (carried) return bad("يداك مشغولتان");
    if (--w.inv[msg.item] === 0) delete w.inv[msg.item];
    boxes.push({ id: uuid(), type: msg.item, carried: true, open: false, x: me.x, z: me.z, items: [] }); f.hand = null;
    return ok("حملتها");
  }
  if (msg.act === "crate") { // معدة كبيرة: تُحمل داخل صندوق
    if (!BIG.includes(msg.item) || !(w.inv[msg.item] > 0)) return bad("لا تملكها");
    if (boxes.some((x) => x.carried)) return bad("يداك مشغولتان");
    if (--w.inv[msg.item] === 0) delete w.inv[msg.item];
    boxes.push({ id: uuid(), type: "crate", item: msg.item, carried: true, open: false, items: [], x: me.x, z: me.z }); f.hand = null;
    return ok("حملت الصندوق");
  }
  if (msg.act === "unpack") { // فتح صندوق جديد: يظهر على الأرض
    if (!Object.hasOwn(BOXES, msg.item) || !(w.inv[msg.item] > 0)) return bad("لا تملكها");
    if (--w.inv[msg.item] === 0) delete w.inv[msg.item];
    boxes.push({ id: uuid(), type: msg.item, carried: false, open: false, items: [], ...spot(L, w.pos, msg, { x: 0.8, z: 0 }) });
    return ok("ظهرت على الأرض");
  }
  const b = boxes.find((x) => x.id === msg.box);
  if (!b) return bad("غير موجودة");
  if (!b.carried && !near(b)) return bad("اقترب منها");
  if (b.carried) Object.assign(b, me);
  const k = BOXES[b.type];
  if (msg.act === "lift") {
    if (carried) return bad("يداك مشغولتان");
    b.carried = true; f.hand = null; return ok("حملتها");
  }
  if (msg.act === "drop") {
    if (!b.carried) return bad("لست تحملها");
    Object.assign(b, spot(L, w.pos, msg, { x: 0, z: 0 })); b.carried = false; return ok("وضعتها على الأرض");
  }
  if (b.type === "crate" && msg.act === "open") {
    const list = (f.dropped ??= []);
    if (list.length >= 32) return bad("على الأرض أشياء كثيرة");
    list.push({ id: uuid(), item: b.item, ...spot(L, w.pos, msg, { x: 0.8, z: 0 }) }); boxes.splice(boxes.indexOf(b), 1);
    return ok("فتحت الصندوق");
  }
  if (msg.act === "open" || msg.act === "close") { b.open = msg.act === "open"; return ok(b.open ? "فتحتها" : "أغلقتها"); }
  if (msg.act === "put" && b.carried) b.open = true; // لمس اللحم والحافظة في اليد يفتحها
  if (b.type === "jerrycan") {
    const liters = b.liters ?? 0;
    if (msg.act === "fill") {
      const st = FUEL.station.root;
      if (!b.carried || Math.hypot(w.pos.x - st.x, w.pos.z - st.z) > FUEL.rules.playerRange) return bad("احمل الجركل واذهب إلى المحطة");
      const type = msg.fuel === undefined ? JERRY.fuelType : msg.fuel;       // الجركل يأخذ نوع ما يُعبّأ فيه
      if (!Object.hasOwn(FUEL.prices, type)) return bad("نوع وقود غير معروف");
      if (liters > 0.05 && (b.fuel ?? JERRY.fuelType) !== type) return bad(`في الجركل ${FUEL.fuelNames[b.fuel ?? JERRY.fuelType]}: أفرغه أولاً`);
      const price = FUEL.prices[type], n = Math.min(k.cap - liters, Math.floor(w.money / price));
      if (n <= 0) return bad(liters >= k.cap ? "الجركل ممتلئ" : "المال لا يكفي");
      w.money -= Math.ceil(n * price); b.liters = +(liters + n).toFixed(1); b.fuel = type;
      return ok(`عبأت ${n.toFixed(1)} لتر ${FUEL.fuelNames[type]}`);
    }
    if (msg.act === "pour") {
      const rec = msg._veh;
      if (!b.carried || !rec || rec.st !== "out") return bad("احمل الجركل واقترب من سيارتك");
      if (Math.hypot(w.pos.x - rec.x, w.pos.z - rec.z) > 6) return bad("اقترب من المركبة");
      if (msg._driven || rec.eng) return bad("أطفئ المحرك أولاً");
      const spec = FUEL.vehicles[rec.type];
      if (spec?.fuelType !== (b.fuel ?? JERRY.fuelType)) return bad("نوع الوقود غير متوافق");
      const n = Math.min(JERRY.pourStep, liters, spec.tank - (rec.fuel ?? 0));
      if (!(n > 0.05)) return bad(liters <= 0 ? "الجركل فارغ" : "الخزان ممتلئ");
      rec.fuel = +((rec.fuel ?? 0) + n).toFixed(2); b.liters = +(liters - n).toFixed(2);
      return ok(`الجركل ${b.liters} لتر — الخزان ${rec.fuel} / ${spec.tank}`);
    }
    return bad("طلب غير صحيح");
  }
  if (k.lid && !b.open) return bad("افتح الغطاء أولاً");
  if (msg.act === "put") {
    if (b.items.length >= k.cap) return bad("ممتلئة");
    const i = f[k.list].findIndex((x) => x.id === msg.id), it = f[k.list][i];
    if (!it || (k.list === "meat" && !/^meat_/.test(it.item))) return bad("لا يمكن وضع هذا");
    if (!near(it)) return bad("اقترب منها");
    if (k.list === "eggs") { b.items.push({ ...it, storedAt: now }); f.eggs.splice(i, 1); }
    else { b.items.push({ item: it.item }); if (--it.qty <= 0) f.meat.splice(i, 1); }
    return ok(`${b.items.length} / ${k.cap}`);
  }
  if (msg.act === "out" || msg.act === "empty") {
    let n = 0;
    while (b.items.length && (msg.act === "empty" || n < 1)) {
      const it = b.items.at(-1), at = { x: +(me.x + 0.6).toFixed(2), z: me.z };
      if (k.list === "eggs") {
        if (f.eggs.length >= k.max) break;
        const { storedAt, ...egg } = it; // الحضانة تتوقف داخل السلة
        f.eggs.push({ ...egg, ...at, hatchAt: egg.hatchAt ? egg.hatchAt + (now - storedAt) : 0 });
      } else {
        const d = f.meat.find((x) => x.item === it.item && x.qty < 20 && near(x));
        if (d) d.qty++;
        else if (f.meat.length < k.max) f.meat.push({ id: "m_" + uuid(), item: it.item, qty: 1, ...at });
        else break;
      }
      b.items.pop(); n++;
    }
    return n ? ok(`أخرجت ${n}`) : bad("لا يمكن الإخراج: فارغة أو لا مكان في الأرض");
  }
  return bad("طلب غير صحيح");
}
