// كل مجسم متاح: وضع ← إضافة متطلباته بالضبط ← اكتمال ← حفظ/استعادة عبر JSON
import assert from "node:assert/strict";
import { loadBook } from "../build_book_system.mjs";
const at = (f) => new URL("../" + f, import.meta.url);
const S = loadBook(at("build_book_config.json"), at("book_assets/geometry.json"));
let count = 0;
for (const it of S.cfg.items) {
  const extra = {}, w = { book: S.bookOf(extra), inv: {}, goods: [], pos: { x: 0, z: 0 } };
  const r = S.handle({ t: "book.place", item: it.id, x: 0, y: 0, z: 0, yaw: 0.7 }, w);
  if (!S.buildable(it)) { assert.equal(r.code, "locked"); console.log("  – مقفل:", it.id); continue; }
  assert.ok(r.ok, it.id + " " + r.message);
  for (const [m, n] of Object.entries(it.cost)) { const small = Object.entries(S.cfg.materials[m].items)[0]; w.inv[small[0]] = Math.ceil(n / small[1]); }
  const d = S.handle({ t: "book.deposit", id: r.id }, w); assert.ok(d.ok, it.id + " " + d.message);
  const s = w.book.sites[0]; assert.ok(s.done, it.id); assert.deepEqual(s.got, it.cost);
  assert.deepEqual(S.bookOf({ book: JSON.parse(JSON.stringify(w.book)) }).sites, w.book.sites);
  count++; console.log("  ✓", it.id, JSON.stringify(it.cost));
}
console.log(count, "مجسماً اكتمل بناؤه");
