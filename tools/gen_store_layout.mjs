// يولّد store_layout.js (للعميل) من store_layout.json (المصدر الوحيد للحقيقة، يقرأه الخادم أيضاً)
import { readFileSync, writeFileSync } from "node:fs";
import { loadLayout, worldOf, buildColliders, sellZoneRect } from "../store_system.mjs";
const path = new URL("../store_layout.json", import.meta.url);
const L = loadLayout(path.pathname);
const k = buildColliders(L).find((c) => c.name === "kiosk");
L.derived = {
  kiosk: { x: k.x, z: k.z, w: k.hw * 2, d: k.hd * 2 },
  colliders: buildColliders(L, ["kiosk"]).map(({ x, z, hw, hd }) => ({ x, z, hw, hd })),
  sellRect: sellZoneRect(L),
  npc: worldOf(L, L.npc.lx, L.npc.lz),
};
delete L._q;
writeFileSync(new URL("../store_layout.js", import.meta.url), "// مولَّد تلقائياً من store_layout.json — لا تعدّله يدوياً (node tools/gen_store_layout.mjs)\nwindow.PG_STORE_LAYOUT=" + JSON.stringify(L) + ";\n");
console.log("store_layout.js written", JSON.stringify(L.derived.kiosk));
