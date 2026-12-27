// كتاب البناء — منطق الخادم. الحالة في p.extra.book فتُحفظ مع بيانات اللاعب الحالية.
import { readFileSync } from "node:fs";
const r3 = (v) => Math.round(v * 1000) / 1000, fin = Number.isFinite, fail = (code, message) => ({ ok: false, code, message });
export const toWorld = (s, x, z) => ({ x: s.x + x * Math.cos(s.yaw) + z * Math.sin(s.yaw), z: s.z - x * Math.sin(s.yaw) + z * Math.cos(s.yaw) });
export function footprint(g, s) {
  const c = toWorld(s, (g.min[0] + g.max[0]) / 2, (g.min[2] + g.max[2]) / 2);
  return { x: c.x, z: c.z, hw: (g.max[0] - g.min[0]) / 2, hd: (g.max[2] - g.min[2]) / 2, yaw: s.yaw };
}
function overlap(a, b, shrink = 0.15) {   // SAT لمستطيلين مُدارين
  const axes = (o) => [[Math.cos(o.yaw), -Math.sin(o.yaw)], [Math.sin(o.yaw), Math.cos(o.yaw)]];
  for (const [ux, uz] of [...axes(a), ...axes(b)]) {
    const rad = (o) => { const [p, q] = axes(o); return o.hw * Math.abs(p[0] * ux + p[1] * uz) + o.hd * Math.abs(q[0] * ux + q[1] * uz); };
    if (Math.abs((a.x - b.x) * ux + (a.z - b.z) * uz) > rad(a) + rad(b) - shrink) return false;
  }
  return true;
}
const distTo = (f, x, z) => { const dx = x - f.x, dz = z - f.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw); return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - f.hw), Math.max(0, Math.abs(dx * s + dz * c) - f.hd)); };

export function loadBook(configPath, geometryPath) {
  const cfg = JSON.parse(readFileSync(configPath, "utf8")), geo = JSON.parse(readFileSync(geometryPath, "utf8"));
  return createBook(cfg, geo);
}
export function createBook(cfg, geo, uid = () => Math.random().toString(36).slice(2, 12)) {
  const ITEM = new Map(cfg.items.map((i) => [i.id, i])), MAT = cfg.materials, L = cfg.limits;
  const buildable = (i) => !!(i && geo[i.id] && i.cost && Object.keys(i.cost).length && Object.entries(i.cost).every(([m, n]) => MAT[m] && Number.isInteger(n) && n > 0));
  const clean = new WeakSet();
  function bookOf(extra) {
    if (extra.book && clean.has(extra.book)) return extra.book;
    const raw = extra.book || {}, out = { sites: [], credit: {} };
    for (const s of Array.isArray(raw.sites) ? raw.sites : []) {
      // لا نحذف أبداً مبنى محفوظاً لنوع غير معروف حالياً؛ نحتفظ به كما هو
      if (s && typeof s.id === "string" && typeof s.item === "string" && [s.x, s.z, s.yaw].every(fin)) out.sites.push({ ...s, got: { ...(s.got || {}) }, doors: { ...(s.doors || {}) } });
    }
    for (const m of Object.keys(MAT)) if (Number.isInteger(raw.credit?.[m]) && raw.credit[m] > 0) out.credit[m] = raw.credit[m];
    clean.add(out); return (extra.book = out);
  }
  const socketWorld = (parent, sk) => ({ ...toWorld(parent, sk.x, sk.z), yaw: parent.yaw + sk.yaw, y: parent.y });
  // w: { book, inv, goods, pos, inOwnPlot, blockedAt, others: [footprints] }
  function place(w, m) {
    const it = ITEM.get(m.item);
    if (!buildable(it)) return fail("locked", "هذا المجسم غير جاهز للبناء (لا ملف أو لا متطلبات)");
    if (w.book.sites.length >= L.maxSites) return fail("limit", "وصلت للحد الأقصى من المباني");
    let s = { x: Number(m.x), y: Number(m.y), z: Number(m.z), yaw: Number(m.yaw) }, parent = null, socket = null;
    if (m.parent != null) {
      parent = w.book.sites.find((p) => p.id === m.parent);
      const sk = parent && ITEM.get(parent.item)?.sockets?.[m.socket];
      if (!sk || !sk.accepts.some((t) => it.tags?.includes(t))) return fail("socket", "نقطة الاتصال غير مناسبة");
      if (w.book.sites.some((o) => o.parent === parent.id && o.socket === m.socket)) return fail("socket", "نقطة الاتصال مشغولة");
      const p = socketWorld(parent, sk); socket = m.socket;
      const yaw = sk.freeYaw ? s.yaw : p.yaw, back = sk.back || 0;   // back: القطعة تنتهي عند العمود بدل أن تبدأ منه
      s = { x: p.x - back * Math.cos(yaw), y: p.y, z: p.z + back * Math.sin(yaw), yaw };
      if (it.tags.includes("fence")) {
        const c = toWorld(s, 1, 0);
        if (w.book.sites.some((o) => { if (!ITEM.get(o.item)?.tags?.includes("fence")) return false; const d = toWorld(o, 1, 0); return Math.hypot(c.x - d.x, c.z - d.z) < 0.5; })) return fail("socket", "توجد قطعة سياج في هذا المكان");
      }
    }
    if (![s.x, s.y, s.z, s.yaw].every(fin) || Math.abs(s.x) > 5000 || Math.abs(s.z) > 5000 || Math.abs(s.y) > 1000) return fail("bad_request", "طلب غير صحيح");
    // الارتفاع يقرّره الخادم: نقبل قيمة العميل فقط إن كانت قريبة من الأرض (القطع المتصلة ترث ارتفاع الأم)
    if (!parent && w.heightAt) { const g = w.heightAt(s.x, s.z); if (Math.abs(s.y - g) > 1.5) s.y = g; }
    s = { x: r3(s.x), y: r3(s.y), z: r3(s.z), yaw: r3(s.yaw) };
    const f = footprint(geo[it.id], s);
    if (!w.pos || distTo(f, w.pos.x, w.pos.z) > L.placeRange) return fail("far", "المكان بعيد عنك");
    const g = geo[it.id];
    for (const fx of [0, 0.5, 1]) for (const fz of [0, 0.5, 1]) {
      const p = toWorld(s, g.min[0] + fx * (g.max[0] - g.min[0]), g.min[2] + fz * (g.max[2] - g.min[2]));
      // قطع الاتصال (أبواب/حواجز) تقع داخل أرض القطعة الأم المفحوصة مسبقاً
      if (w.inOwnPlot && !w.inOwnPlot(p.x, p.z)) return fail("plot", "ضع المبنى بالكامل داخل أرض تملكها");
      if (w.blockedAt?.(p.x, p.z)) return fail("blocked", "المكان قريب جداً من جدار أو سياج");
    }
    const id = uid(), group = parent ? parent.group : id;
    for (const o of w.book.sites) if (o.group !== group && geo[o.item] && overlap(f, footprint(geo[o.item], o))) return fail("overlap", "يتداخل مع مبنى آخر");
    for (const o of w.others || []) if (overlap(f, o)) return fail("overlap", "يتداخل مع مبنى لاعب آخر");
    w.book.sites.push({ id, item: it.id, ...s, parent: parent?.id ?? null, socket, group, got: {}, done: false, doors: {} });
    return { ok: true, id, message: `وضعت مخطط ${it.name}` };
  }
  const near = (w, id) => {
    const s = w.book.sites.find((x) => x.id === id);
    if (!s || !geo[s.item] || !ITEM.get(s.item)) return [null, fail("bad_request", "المبنى غير موجود")];
    if (!w.pos || distTo(footprint(geo[s.item], s), w.pos.x, w.pos.z) > L.useRange) return [null, fail("far", "اقترب من المبنى أولاً")];
    return [s];
  };
  function deposit(w, id) {
    const [s, err] = near(w, id); if (err) return err;
    const it = ITEM.get(s.item);
    if (s.done) return fail("done", "البناء مكتمل");
    const added = [];
    for (const [m, need] of Object.entries(it.cost || {})) {
      let left = need - (s.got[m] || 0); if (left <= 0) continue;
      const start = left;
      const use = Math.min(left, w.book.credit[m] || 0); if (use) { w.book.credit[m] -= use; left -= use; }
      const kinds = Object.entries(MAT[m].items).sort((a, b) => b[1] - a[1]);
      // مصادر اللاعب الفعلية: المحمول ثم الأرض القريبة ثم الحقيبة
      const nearGood = (g) => g.loc === "carried" || (g.loc === "ground" && Math.hypot(g.x - s.x, g.z - s.z) <= L.groundRange + Math.max(geo[s.item].max[0], geo[s.item].max[2]));
      const take = (item) => {
        let k = w.goods.findIndex((g) => g.item === item && g.loc === "carried");
        if (k < 0) k = w.goods.findIndex((g) => g.item === item && nearGood(g));
        if (k >= 0) { w.goods.splice(k, 1); return true; }
        if ((w.inv[item] || 0) > 0) { if (--w.inv[item] === 0) delete w.inv[item]; return true; }
        return false;
      };
      for (const [item, units] of kinds) while (left >= units && take(item)) left -= units;
      if (left > 0) for (const [item, units] of [...kinds].reverse()) if (take(item)) {   // وحدة أكبر من المتبقي: الفائض يُحفظ رصيداً
        if (units > left) w.book.credit[m] = (w.book.credit[m] || 0) + units - left;
        left = Math.max(0, left - units); break;
      }
      if (w.book.credit[m] === 0) delete w.book.credit[m];
      if (start > left) { s.got[m] = need - left; added.push(`${start - left} ${MAT[m].name}`); }
    }
    if (!added.length) return fail("no_materials", "لا تملك المواد المطلوبة (في الحقيبة أو محمولة أو قربك)");
    s.done = Object.entries(it.cost).every(([m, n]) => s.got[m] === n);
    return { ok: true, message: s.done ? `اكتمل بناء ${it.name}!` : "أضفت " + added.join("، ") };
  }
  function remove(w, id, demolish) {
    const [s, err] = near(w, id); if (err) return err;
    if (s.done && demolish !== true) return fail("done", "المبنى مكتمل: استخدم زر الهدم");   // تأكيد صريح للهدم
    if (w.book.sites.some((o) => o.parent === id)) return fail("children", "أزل القطع المتصلة به أولاً");
    for (const [m, n] of Object.entries(s.got)) if (n > 0) w.book.credit[m] = (w.book.credit[m] || 0) + n;
    w.book.sites.splice(w.book.sites.indexOf(s), 1);
    return { ok: true, message: s.done ? "هُدم المبنى وأعيدت مواده إلى رصيدك" : "أزيل المخطط وأعيدت مواده إلى رصيدك" };
  }
  function door(w, id, node) {
    const [s, err] = near(w, id); if (err) return err;
    if (!s.done || !geo[s.item].doors.some((d) => d.node === node)) return fail("bad_request", "لا يوجد باب يعمل هنا");
    s.doors[node] = !s.doors[node];
    return { ok: true, silentMsg: true };
  }
  function handle(msg, w) {
    switch (msg.t) {
      case "book.sync": return { ok: true, silent: true };
      case "book.place": return place(w, msg);
      case "book.deposit": return deposit(w, msg.id);
      case "book.remove": return remove(w, msg.id, msg.demolish);
      case "book.door": return door(w, msg.id, msg.node);
      default: return fail("bad_request", "طلب غير معروف");
    }
  }
  // الوحدات المتاحة لكل مادة (للعرض)
  function have(book, inv, goods) {
    return Object.fromEntries(Object.entries(MAT).map(([m, d]) => [m, (book.credit[m] || 0) + Object.entries(d.items).reduce((n, [i, u]) => n + u * ((inv[i] || 0) + goods.filter((g) => g.item === i && g.loc !== "yard").length), 0)]));
  }
  const footprints = (extra) => bookOf(extra).sites.filter((s) => geo[s.item]).map((s) => footprint(geo[s.item], s));
  return { cfg, geo, bookOf, handle, have, footprints, buildable };
}
