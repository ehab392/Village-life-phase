// يولّد build_store_config.js (للعميل) من build_store_config.json (المصدر الوحيد للحقيقة، يقرأه الخادم أيضاً)
import { writeFileSync } from "node:fs";
import { loadBuildConfig, buildColliders, yardRect } from "../build_store_system.mjs";
const cfg = loadBuildConfig(new URL("../build_store_config.json", import.meta.url));
const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k.startsWith("_") ? undefined : v)));
const out = strip(cfg);
out.derived = { colliders: buildColliders(cfg), yardRects: Object.fromEntries(Object.keys(cfg.yards).filter((z) => cfg.yards[z] && cfg.yards[z].origin).map((z) => [z, yardRect(cfg, z)])), items: cfg.products.map((p) => p.id) };
writeFileSync(new URL("../build_store_config.js", import.meta.url), "/* مولَّد من build_store_config.json — لا تعدّله يدوياً: node tools/gen_build_config.mjs */\nwindow.PG_BUILD_CFG = " + JSON.stringify(out) + ";\n");
console.log("ok", out.derived.colliders.length, "colliders");
