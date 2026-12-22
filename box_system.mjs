// الحافظة (12 لحم) والسلة (40 بيضة، غير معروضة للبيع حتى يصل مجسمها). كل التحقق على الخادم.
export const BOXES = {
  meat_cooler: { cap: 12, list: "meat", max: 32, lid: true },
  egg_basket: { cap: 40, list: "eggs", max: 64, lid: false },
};
const bad = (message) => ({ ok: false, code: "box", message });
const ok = (message) => ({ ok: true, message });
const local = (L, p) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)), dx = p.x - L.root.x, dz = p.z - L.root.z; return { x: +(dx * c - dz * s).toFixed(2), z: +(dx * s + dz * c).toFixed(2) }; };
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
    b.carried = false; return ok("وضعتها على الأرض");
  }
  if (msg.act === "open" || msg.act === "close") { b.open = msg.act === "open"; return ok(b.open ? "فتحتها" : "أغلقتها"); }
  if (msg.act === "put" && b.carried) b.open = true; // لمس اللحم والحافظة في اليد يفتحها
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
