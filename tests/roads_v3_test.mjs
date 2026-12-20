// اختبار شبكة الطرق بعد الإصلاح (المرحلة 3): اتصال، عدم تطابق الجذوع، وصول المنشآت، مسارات معقولة
import fs from "node:fs"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); globalThis.window = globalThis; require("../map_nav.js");
const C = window.PG_MapX._core, J = JSON.parse(fs.readFileSync(new URL("../world_roads_v2.json", import.meta.url)));
let bad = 0; const ok = (c, m) => { console.log((c ? "ok  : " : "FAIL: ") + m); if (!c) bad++; };
const R = J.roads, g = C.buildGraph(R);
// 1) الاتصال: كل شيء في مكوّن واحد ما عدا موقف السيارات المعزول
const sz = {}; for (const c of g.comp) sz[c] = (sz[c] || 0) + 1; const comps = Object.values(sz).sort((a, b) => b - a);
ok(comps[0] / g.X.length > 0.999, `مكوّن رئيسي واحد يضم ${(comps[0] / g.X.length * 100).toFixed(2)}% من العقد (المكونات: ${comps.slice(0, 3)})`);
// 2) لا جذوع رئيسية متطابقة: قياس أطول تتابع نقاط main على بعد <0.5م من main آخر
const mains = R.map((r, i) => [r, i]).filter(([r]) => r.k === "main");
const seg = []; for (const [r, i] of mains) { const p = r.p; for (let k = 0; k + 3 < p.length; k += 2) seg.push([i, p[k], p[k + 1], p[k + 2], p[k + 3]]); }
const cell = 20, grid = new Map(); seg.forEach((s, n) => { for (let x = Math.floor(Math.min(s[1], s[3]) / cell) - 1; x <= Math.floor(Math.max(s[1], s[3]) / cell) + 1; x++) for (let z = Math.floor(Math.min(s[2], s[4]) / cell) - 1; z <= Math.floor(Math.max(s[2], s[4]) / cell) + 1; z++) { const k = x * 100003 + z; (grid.get(k) || grid.set(k, []).get(k)).push(n); } });
const dseg = (px, pz, s) => { const dx = s[3] - s[1], dz = s[4] - s[2], L = dx * dx + dz * dz; let t = L ? ((px - s[1]) * dx + (pz - s[2]) * dz) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - s[1] - dx * t, pz - s[2] - dz * t); };
let worst = 0;
for (const [r, i] of mains) { let run = 0; const p = r.p; for (let k = 0; k < p.length; k += 2) { let hit = false; const c = grid.get(Math.floor(p[k] / cell) * 100003 + Math.floor(p[k + 1] / cell)) || []; for (const n of c) if (seg[n][0] !== i && dseg(p[k], p[k + 1], seg[n]) < 0.5) { hit = true; break; } if (hit) { run += 3; worst = Math.max(worst, run); } else run = 0; } }
ok(worst <= 45, `أطول تطابق بين طريقين رئيسيين ${worst}م (كان ≈2000م؛ المسموح دمج Y قصير فقط)`);
// 3) وصول المنشآت وطول المسارات
const F = { farm: [71, -116], build: [145, -102], dealer: [76, 90], fuel: [188, -186] };
for (const [n, [x, z]] of Object.entries(F)) { const q = g.nearest(x, z, 200); ok(q && q.d < 35, `${n}: أقرب عقدة طريق ${q ? q.d.toFixed(0) : "-"}م`); }
const pairs = [["farm", "build"], ["farm", "dealer"], ["farm", "fuel"], ["build", "fuel"], ["dealer", "fuel"], ["dealer", "build"]];
for (const [a, b] of pairs) { const r = C.route(g, ...F[a], ...F[b]); const dir = Math.hypot(F[a][0] - F[b][0], F[a][1] - F[b][1]); ok(r.road && r.len < dir * 2.6 + 80, `مسار ${a}→${b}: ${Math.round(r.len)}م مقابل ${Math.round(dir)}م مباشرة`); }
// 4) وصلات الساحة غير مرئية ولا تحتوي نقاطاً شاذة؛ وكل نقاط الطرق منتهية
ok(R.every((r) => r.p.length >= 4 && r.p.every(Number.isFinite)), "كل الإحداثيات منتهية");
ok(R.filter((r) => r.k === "link").length >= 5, "وصلات الساحة موجودة (حلقة + فروع)");
// 5) لا نقاط متجاورة أقرب من 0.3م (تمنع التواء الشريط) ولا انعطاف أحدّ من 60° بين مقطعين
let dup = 0, kink = 0; for (const r of R) { const p = r.p; for (let k = 2; k < p.length; k += 2) if (Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]) < 0.3) dup++; for (let k = 2; k + 3 < p.length; k += 2) { const ax = p[k] - p[k - 2], az = p[k + 1] - p[k - 1], bx = p[k + 2] - p[k], bz = p[k + 3] - p[k + 1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la > .05 && lb > .05 && (ax * bx + az * bz) / (la * lb) < Math.cos(Math.PI / 3) && r.k !== "link") kink++; } }
ok(dup === 0, `لا نقاط مكررة (${dup})`); ok(kink === 0, `لا انعطافات حادة (${kink})`);
console.log(bad ? "FAILED " + bad : "ALL OK"); process.exit(bad ? 1 : 0);
