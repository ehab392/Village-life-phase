// يولّد store_layout.js (للعميل) من store_layout.json (المصدر الوحيد للحقيقة، يقرأه الخادم أيضاً)
import { readFileSync, writeFileSync } from "node:fs";
import { loadLayout, worldOf, buildColliders, sellZoneRect, STORE_ITEMS } from "../store_system.mjs";
const path = new URL("../store_layout.json", import.meta.url);
const L = loadLayout(path.pathname);
const k = buildColliders(L).find((c) => c.name === "kiosk");
L.derived = {
  kiosk: { x: k.x, z: k.z, w: k.hw * 2, d: k.hd * 2 },
  colliders: buildColliders(L, ["kiosk"]).map(({ x, z, hw, hd }) => ({ x, z, hw, hd })),
  sellRect: sellZoneRect(L),
  npc: worldOf(L, L.npc.lx, L.npc.lz),
};
L.items = STORE_ITEMS;
const AC = JSON.parse(readFileSync(new URL("../animal_config.json", import.meta.url), "utf8"));
L.animalCfg = { stageFractions: AC.stageFractions, needs: { minHealth: AC.needs.minHealth, minHunger: AC.needs.minHunger, minThirst: AC.needs.minThirst, eatBelow: AC.needs.eatBelow, drinkBelow: AC.needs.drinkBelow }, objects: AC.objects, milk: AC.milk, shear: { regrowDays: AC.shear.regrowDays, readyAt: AC.shear.readyAt, actionGapMs: AC.shear.actionGapMs } };
L.kinds = { placeable: ["قابل للوضع", "#b08b4f"], feed: ["علف", "#8bc34a"], product: ["منتج", "#e0a030"] };
delete L._q;
writeFileSync(new URL("../store_layout.js", import.meta.url), "// مولَّد تلقائياً من store_layout.json — لا تعدّله يدوياً (node tools/gen_store_layout.mjs)\nwindow.PG_STORE_LAYOUT=" + JSON.stringify(L) + ";\n");
console.log("store_layout.js written", JSON.stringify(L.derived.kiosk));
