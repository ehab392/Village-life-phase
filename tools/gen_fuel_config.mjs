// يولّد fuel_config.js (إعدادات عميل محطة الوقود) من fuel_config.json + fuel_layout.json + إعدادات المعرض
import { writeFileSync } from "node:fs";
import { loadDealerConfig } from "../dealership_system.mjs";
import { loadFuelConfig } from "../fuel_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const d = loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json");
const f = loadFuelConfig(root + "fuel_config.json", root + "fuel_layout.json", d);
const c = { station: f.station, rules: f.rules, prices: f.prices, fuelNames: f.fuelNames, storeName: f.storeName, vehicles: f.vehicles, _q: f._q,
  derived: { pumps: f.derived.pumps, colliders: f.derived.colliders, center: f.derived.center }, layout: { pumps: f._layout.pumps, doors: f._layout.doors },
  stationModel: "fuel_assets/Gas_Station.glb", pumpsModel: "fuel_assets/Gas_Pumps.glb" };
writeFileSync(root + "fuel_config.js", "// مولَّد: node tools/gen_fuel_config.mjs — لا تعدّله يدوياً\nwindow.PG_FUEL_CFG = " + JSON.stringify(c) + ";\n");
console.log("fuel_config.js", JSON.stringify(c).length, "bytes");
