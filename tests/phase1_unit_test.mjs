// المرحلة 1: اختبارات وحدة للإصلاحات الأمنية والمنطقية.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { clientIp, RateLimiter } from "../net_guard.mjs";
import { isPublicPath } from "../static_guard.mjs";
import { dbConfig } from "../db_ssl.mjs";
import { propertyOnPlot, describeProperty } from "../plot_property.mjs";
import { shoot, GUN } from "../pistol_system.mjs";

let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ✓", name); };

t("X-Forwarded-For المزوّر لا يغيّر العنوان", () => {
  const h = { "x-forwarded-for": "1.1.1.1, 2.2.2.2", "cf-connecting-ip": "9.9.9.9" };
  assert.equal(clientIp(h, "10.0.0.1", "0"), "10.0.0.1");
  assert.equal(clientIp(h, "10.0.0.1", "1"), "2.2.2.2");
  assert.equal(clientIp(h, "10.0.0.1", "cloudflare"), "9.9.9.9");
});
t("امتلاء جدول المحاولات لا يصفّر الحد", () => {
  const r = new RateLimiter(2, 60000, 100);
  r.allow("victim", 1); r.allow("victim", 2);
  for (let i = 0; i < 80; i++) r.allow("k" + i, 3);
  assert.equal(r.allow("victim", 4), false);
  for (let i = 0; i < 500; i++) r.allow("z" + i, 5);
  assert.ok(r.hits.size <= 100);
});
t("الملفات الحساسة محجوبة والأصول متاحة", () => {
  const root = resolve("/srv/game"), ok = (p) => isPublicPath(root, resolve(join(root, p)));
  for (const p of ["index.html", "store_client.js", "world_height_2049.r16", "manifest.webmanifest", "Character/Character_Body.glb", "store_assets/tools/farm_basket.glb"]) assert.ok(ok(p), p);
  for (const p of ["server.mjs", "package.json", "HANDOVER_AR.md", "_backup_world_roads_v2.before_dealership.json", "backup_v1/index.html", "backup_before_farmer/index.html", "tools/gen_plots.py", "tools/obstacles_world.json", "tests/build_client_test.html", ".git/config"]) assert.ok(!ok(p), p);
  assert.ok(!isPublicPath(root, resolve("/srv/game-secret/x.js")));
});
t("كل <script src> في index.html ما زال متاحاً", () => {
  const root = resolve(new URL("..", import.meta.url).pathname);
  const list = [...readFileSync(join(root, "index.html"), "utf8").matchAll(/<script[^>]*src="(?!https?:)([^"?]+)/g)].map((m) => m[1]);
  assert.ok(list.length > 20);
  for (const src of list) assert.ok(isPublicPath(root, resolve(join(root, src))), src);
});
t("TLS يُتحقق منه افتراضياً", () => {
  assert.equal(dbConfig("postgresql://u:p@ep-x.neon.tech/db?sslmode=require", {}).ssl.rejectUnauthorized, true);
  assert.ok(!dbConfig("postgresql://u:p@ep-x.neon.tech/db?sslmode=require", {}).connectionString.includes("sslmode"));
  assert.equal(dbConfig("postgresql://u:p@localhost/db", {}).ssl, false);
  assert.equal(dbConfig("postgresql://u:p@dpg-abc-a/db", {}).ssl.rejectUnauthorized, false);
  assert.equal(dbConfig("postgresql://u:p@db.example.com/db", { DATABASE_SSL: "insecure" }).ssl.rejectUnauthorized, false);
});
const L = { root: { x: 0, z: 0, yaw: 0 }, animalPen: { cols: [0], z_first: 0, z_step: 1 } }, AN = { describe: () => ({ stage: "adult" }) };
const gun = (z, x = 0) => ({ pos: { x: 0, z: 0 }, inv: { pistol: 1, ammo_box: 1 }, farm: { hand: "pistol", meat: [], animals: [{ id: "h", type: "hen", pos: { x, z } }] } });
const fire = (w, dz = 1) => shoot({ dx: 0, dz, rid: "r" + Math.random(), target: "h" }, w, AN, L, 9000);
t("هدف العميل خلف اتجاه التصويب يُرفض", () => { const w = gun(8); fire(w, -1); assert.equal(w.farm.animals.length, 1); });
t("هدف أبعد من المدى يُرفض", () => { const w = gun(GUN.range + 3); fire(w); assert.equal(w.farm.animals.length, 1); });
t("جدار بين اللاعب والهدف يمنع الإصابة", () => { const w = gun(8); w.lineBlocked = () => true; fire(w); assert.equal(w.farm.animals.length, 1); });
t("تصويب سليم يصيب", () => { const w = gun(8, 1); fire(w); assert.equal(w.farm.animals.length, 0); });
t("ممتلكات الأرض تُكتشف من كل الأنظمة", () => {
  const layout = { root: { x: 0, z: 0, yaw: 0 } }, inside = (x, z) => Math.abs(x) < 10 && Math.abs(z) < 10, at = { x: 1, z: 1 };
  const extra = { book: { sites: [{ item: "h", x: 0, z: 0, yaw: 0, done: true }] }, build: { goods: [{ loc: "ground", ...at }], saws: [at] },
    farm: { animals: [{ where: "farm", pos: at }], eggs: [at], meat: [at], boxes: [{ ...at, carried: false }], dropped: [at], objects: [at] } };
  const found = propertyOnPlot({ inside, extra, geo: {}, layout });
  assert.equal(found.length, 9); assert.match(describeProperty(found), /المباني المكتملة/);
  assert.equal(propertyOnPlot({ inside: () => false, extra, geo: {}, layout }).length, 0);
  assert.equal(propertyOnPlot({ inside, extra: {}, geo: {}, layout }).length, 0);
});
console.log(`${n} اختباراً نجحت`);
