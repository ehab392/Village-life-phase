// نقل الحيوانات: التحقق كله على الخادم، وسجل المركبة يحقنه الخادم لا العميل.
import { readFileSync } from "node:fs";
export const CARGO = JSON.parse(readFileSync(new URL("./cargo_config.json", import.meta.url), "utf8"));
const bad = (message) => ({ ok: false, code: "cargo", message });
export function cargoOp(msg, w, L) {
  const f = w.farm, rec = msg._veh;
  if (!rec || rec.st !== "out") return bad("المركبة ليست لك أو ليست في الخارج");
  if (msg._driven) return bad("المركبة قيد الاستخدام");
  if (Math.hypot(w.pos.x - rec.x, w.pos.z - rec.z) > 6) return bad("اقترب من المركبة");
  const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw));
  const local = (x, z) => ({ x: +((x - L.root.x) * c - (z - L.root.z) * s).toFixed(2), z: +((x - L.root.x) * s + (z - L.root.z) * c).toFixed(2) });
  const all = (f.cargo ??= {}), load = (all[rec.id] ??= []);
  const cap = CARGO.capacity[rec.type] ?? 0, used = load.reduce((n, a) => n + CARGO.size[a.type], 0);
  if (msg.act === "load") {
    const i = f.animals.findIndex((a) => a.id === f.held), a = f.animals[i];
    if (!a) return bad("اربط الحيوان بالحبل أولاً");
    if (used + (CARGO.size[a.type] ?? Infinity) > cap) return bad("لا تتسع المركبة لهذا الحيوان");
    f.animals.splice(i, 1); load.push(a); f.held = null;
    return { ok: true, message: `صعد الحيوان (${used + CARGO.size[a.type]} / ${cap})` };
  }
  if (msg.act === "unload") {
    const a = load.at(-1);
    if (!a) return bad("لا حيوانات في المركبة");
    const vc = Math.cos(rec.yaw), vs = Math.sin(rec.yaw);
    for (const side of [2.6, -2.6, 3.8, -3.8]) for (const along of [0, -1.5, 1.5, -3]) {
      const x = rec.x + side * vc + along * vs, z = rec.z - side * vs + along * vc, at = local(x, z);
      if (msg._blocked?.(x, z) || f.animals.some((o) => o.pos && Math.hypot(o.pos.x - at.x, o.pos.z - at.z) < 1)) continue;
      load.pop(); f.animals.push({ ...a, where: "farm", pos: at });
      return { ok: true, message: "نزل الحيوان" };
    }
    return bad("لا يوجد مكان آمن بجانب المركبة");
  }
  return bad("طلب غير صحيح");
}
