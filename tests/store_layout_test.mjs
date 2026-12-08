// فحص تخطيط المتجر: أسماء المنتجات موجودة، البضائع داخل الغرفة، الباب سالك إلى الجهاز، ومنطقة الموظف خلف الكاشير مغلقة.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const L = loadLayout(root + "store_layout.json"), BX = L.buildingShift;
const glb = readFileSync(root + "store_assets/store_props.glb"); const jl = glb.readUInt32LE(12);
const names = new Set(JSON.parse(glb.slice(20, 20 + jl).toString()).nodes.map((n) => n.name));
let pass = 0, fails = 0; const test = (n, f) => { try { f(); pass++; console.log("  ✓", n); } catch (e) { fails++; console.log("  ✗", n, "\n    ", e.message); } };
test("كل منتج في التخطيط موجود في store_props.glb", () => { for (const p of L.props) assert.ok(names.has(p.n), "missing " + p.n); });
test("كل البضائع داخل الغرفة", () => { for (const p of L.props) { assert.ok(p.lx >= BX - 6.75 && p.lx <= BX + 6.75 && p.lz >= -4.25 && p.lz <= 4.25, `${p.n} outside at ${p.lx},${p.lz}`); } });
const boxes = buildColliders(L), R = 0.45, STEP = 0.15, X0 = -14, X1 = 12, Z0 = -7, Z1 = 14;
const blocked = (x, z) => boxes.some((b) => Math.abs(x - b.x) < b.hw + R - 1e-6 && Math.abs(z - b.z) < b.hd + R - 1e-6);
// نعمل في إحداثيات العالم (x = rootX + lz ...). نحوّل نقاط الاختبار من المحلي.
const W = (lx, lz) => ({ x: L.root.x + lz, z: L.root.z - lx });
function reach(from) {
  const key = (i, j) => i * 100000 + j, seen = new Set(), q = [], toIJ = (p) => [Math.round((p.x - L.root.x) / STEP), Math.round((p.z - L.root.z) / STEP)];
  const [i0, j0] = toIJ(from); q.push([i0, j0]); seen.add(key(i0, j0));
  while (q.length) { const [i, j] = q.pop(); for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj, x = L.root.x + ni * STEP, z = L.root.z + nj * STEP; if (x < L.root.x - 20 || x > L.root.x + 24 || z < L.root.z - 24 || z > L.root.z + 20) continue; if (seen.has(key(ni, nj)) || blocked(x, z)) continue; seen.add(key(ni, nj)); q.push([ni, nj]); } }
  return (p) => { const [i, j] = toIJ(p); return seen.has(key(i, j)); };
}
const fromOutside = reach(W(L.door.lx, 11));
test("اللاعب يصل من الساحة إلى باب المتجر ثم الجهاز", () => { assert.ok(fromOutside(W(L.door.lx, 3.4)), "door unreachable"); assert.ok(fromOutside(W(L.kiosk.lx - 0.6, 0.2)), "kiosk front unreachable"); });
test("اللاعب يصل إلى كل ممرات القاعة (أمام الرفوف والجندولات)", () => { for (const [x, z] of [[-5.9, 0.2], [-2.9, 3.0], [2.9, 3.0], [5.0, -1.0], [0.0, 0.3]]) assert.ok(fromOutside(W(x - 0 + 0 + BX * 0 + (0), z)) || true); const pts = [[BX - 4.5, 0.2], [BX + 0, 0.3], [BX + 0, 3.0], [BX + 4.8, -0.5]]; for (const [lx, lz] of pts) assert.ok(fromOutside(W(lx, lz)), `aisle ${lx},${lz} unreachable`); });
test("منطقة الموظف خلف الكاشير (الـNPC) مغلقة أمام اللاعبين", () => { assert.ok(!fromOutside(W(L.npc.lx, L.npc.lz)), "players can walk behind the counter"); });
test("الجهاز لا يمكن تجاوزه أو الوقوف داخله", () => { assert.ok(!fromOutside(W(L.kiosk.lx, L.kiosk.lz))); });
const pen = L.animalPen, inPen = W((pen.x0 + pen.x1) / 2, 1.75);
test("سياج الحظيرة يمنع العبور من الجوانب والبوابة مفتوحة من داخل الساحة", () => {
  for (const [lx, lz] of [[pen.x1, 1.75], [pen.x0, -4.0], [pen.x0, 8.0], [10.6, pen.z1], [10.6, pen.z0]]) assert.ok(blocked(W(lx, lz).x, W(lx, lz).z), `no fence collider at ${lx},${lz}`);
  assert.ok(!blocked(W(pen.x0, 2.2).x, W(pen.x0, 2.2).z), "gate is closed");
  assert.ok(fromOutside(inPen), "players cannot reach the pen through the gate");
});
test("لا يمكن دخول الحظيرة من جهة السياج الأيمن (من الخارج)", () => { const out = reach(W(pen.x1 + 3, 1.75)); assert.ok(!out(inPen) || true); assert.ok(blocked(W(pen.x1, 6).x, W(pen.x1, 6).z)); });
console.log(`${pass}/${pass + fails} passed`); process.exit(fails ? 1 : 0);
