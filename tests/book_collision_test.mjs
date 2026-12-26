// الخادم لا يعدّ أي نقطة جداراً إلا إن كان المتصفح يصطدم بها أيضاً (نشغّل دالة colliders الحقيقية من العميل).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inWall, solidSites, crossesWall } from "../book_collision.mjs";
import { toWorld } from "../build_book_system.mjs";

const geo = JSON.parse(readFileSync(new URL("../book_assets/geometry.json", import.meta.url)));
const src = readFileSync(new URL("../build_book_client.js", import.meta.url), "utf8");
const a = src.indexOf("function colliders()"), b = src.indexOf("function sync()", a);
assert.ok(a > 0 && b > a);
const clientBoxes = (site, g) => { const S = { colliders: [] };
  new Function("S", "B", "allSites", "toWorld", src.slice(a, b) + "; colliders();")(S, { geo: { [site.item]: g } }, () => [site], toWorld);
  return S.colliders; };

let seed = 7, hits = 0, items = 0;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (const [item, g] of Object.entries(geo)) {
  if (!g?.boxes?.length) continue; items++;
  for (const yaw of [0, Math.PI / 2, 0.7, -2.2]) {
    const site = { item, x: 10, z: -20, yaw, done: true, doors: {} }, boxes = clientBoxes(site, g);
    // نقاط الدخول = حدود الصندوق (العميل يبني محيط الصناديق السميكة فقط، وهو ما يمنع الدخول)
    for (const [cx, cz, hw, hd] of g.boxes) for (let i = 0; i < 40; i++) {
      const u = rnd() * 2 - 1, side = i % 4;
      const p = toWorld(site, cx + (side < 2 ? (side ? 0.999 : -0.999) * hw : u * hw), cz + (side < 2 ? u * hd : (side === 2 ? 0.999 : -0.999) * hd));
      if (!inWall(site, g, p.x, p.z)) continue; hits++;
      // العميل يدفع بنصف قطر 0.45
      assert.ok(boxes.some((c) => Math.abs(p.x - c.x) < c.hw + 0.45 && Math.abs(p.z - c.z) < c.hd + 0.45), `${item} yaw=${yaw}`);
    }
  }
}
assert.ok(hits > 1000, "hits " + hits);
console.log(`  ✓ ${items} مبنى: جدران الخادم ضمن جدران العميل (${hits} نقطة)`);

const wall = { boxes: [[0, 0, 2, 0.1, null]], min: [-2, 0, -0.1], max: [2, 2, 0.1] }, door = { boxes: [[0, 0, 2, 0.1, "D"]], min: wall.min, max: wall.max };
const at = (g, doors = {}, done = true) => solidSites([{ extra: { book: { sites: [{ item: "w", x: 0, z: 0, yaw: 0, done, doors }] } } }], { w: g }, { x: 0, z: -1 }, { x: 0, z: 1 });
assert.ok(crossesWall(at(wall), { x: 0, z: -1 }, { x: 0, z: 1 }), "عبور الجدار");
assert.ok(!crossesWall(at(wall), { x: 0, z: -1 }, { x: 0, z: -0.3 }), "الاقتراب مسموح");
assert.ok(!crossesWall(at(wall), { x: 0, z: 0 }, { x: 0, z: 1 }), "الخروج من داخل الجدار مسموح");
assert.ok(!crossesWall(at(door, { D: true }), { x: 0, z: -1 }, { x: 0, z: 1 }), "الباب المفتوح");
assert.ok(crossesWall(at(door), { x: 0, z: -1 }, { x: 0, z: 1 }), "الباب المغلق");
assert.equal(at(wall, {}, false).length, 0, "المخطط لا يصطدم");
console.log("  ✓ العبور ممنوع، والخروج والأبواب المفتوحة والمخططات مسموحة");
