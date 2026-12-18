// يولّد dealership_config.js (إعدادات العميل) من dealership_config.json + dealership_layout.json (نفس مصدر الخادم)
import { writeFileSync } from "node:fs";
import { loadDealerConfig, clientConfig } from "../dealership_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const cfg = loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json");
const c = clientConfig(cfg); c.siteModel = "dealership_assets/Car_Dealership_Integrated.glb";
writeFileSync(root + "dealership_config.js", "// مولَّد: node tools/gen_dealership_config.mjs — لا تعدّله يدوياً\nwindow.PG_DEAL_CFG = " + JSON.stringify(c) + ";\n");
console.log("dealership_config.js", JSON.stringify(c).length, "bytes");
