// graphics_settings.js + the tier table / shadow hook patched into index.html
import fs from "node:fs"; import vm from "node:vm";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
// ---- tier table straight from index.html
const S = fs.readFileSync("index.html", "utf8");
const pe = vm.runInNewContext("(" + S.slice(S.indexOf("pe=[") + 3, S.indexOf("Yt=()=>ne?0:2") - 1) + ")", { Math, window: { devicePixelRatio: 3 } });
ok(pe.length === 3, "three graphics tiers in the renderer table");
const mono = (k) => pe[0][k] <= pe[1][k] && pe[1][k] <= pe[2][k];
ok(["radius", "treeDensity", "treeDist", "treeLod", "houseLod", "pixelRatio", "shadows"].every(mono), "every setting grows from Low to Medium to High (view distance, tree density/distance, LOD distances, resolution, shadows)");
ok(pe[0].shadows === 0 && pe[1].shadows === 1 && pe[2].shadows === 2, "shadows: Low off, Medium 1024 map, High 2048 map");
// ---- sun shadow hook (extracted from the sky class)
const m = S.match(/setShadows\(e\)\{[\s\S]*?updateProjectionMatrix\(\)\}\}/)[0];
const sun = { castShadow: false, shadow: { mapSize: { x: 2048, set(a) { this.x = a } }, map: { dispose() { sun.disposed = (sun.disposed || 0) + 1 } }, camera: { left: -60, right: 60, top: 60, bottom: -60, updateProjectionMatrix() {} } } };
const sky = vm.runInNewContext("({sun, " + m + "})", { sun }); 
sky.setShadows(1); ok(sun.castShadow && sun.shadow.mapSize.x === 1024 && sun.shadow.camera.right === 44 && sun.disposed === 1, "medium shadows: 1024 map, 44 m range, old map disposed");
sky.setShadows(2); ok(sun.shadow.mapSize.x === 2048 && sun.shadow.camera.right === 60, "high shadows: 2048 map, 60 m range");
sky.setShadows(0); ok(!sun.castShadow, "low: shadows off");
// ---- governor guard + bind hook present
ok(S.includes("window.PG_GFX&&window.PG_GFX.manual||(j>=2&&v>0"), "FPS governor is frozen when the player picks a fixed tier");
ok(S.includes("r.lodK=S.treeLod||1") && S.includes("setLodScale(S.houseLod||1)"), "tier applies tree LOD and village-house LOD scales");
// ---- the menu logic with DOM stubs
const store = {}; const els = {};
const mk = () => ({ style: {}, children: [], classList: { toggle() {}, add() {} }, dataset: {}, appendChild(c) { this.children.push(c) }, setAttribute() {}, addEventListener() {}, querySelector() { return mk() }, querySelectorAll() { return [] }, set innerHTML(v) { this._h = v }, get innerHTML() { return this._h }, hidden: true });
const doc = { createElement: () => mk(), getElementById: () => null, head: mk(), body: mk(), addEventListener() {} };
function load(initial) {
  for (const k of Object.keys(store)) delete store[k]; Object.assign(store, initial || {});
  const win = {}; const ctx = { window: win, document: doc, navigator: { deviceMemory: 4, hardwareConcurrency: 8 }, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: (k) => delete store[k] }, MutationObserver: class { observe() {} }, console };
  win.addEventListener = () => {}; vm.createContext(ctx); vm.runInContext(fs.readFileSync("graphics_settings.js", "utf8"), ctx); return ctx.window.PG_GFX;
}
let calls = []; const ctl = (def) => ({ get: () => 0, set: (t, k) => calls.push([t, k]), def, names: ["منخفضة", "متوسطة", "عالية"] });
let g = load(); ok(g.choice === "auto" && !g.manual, "default choice is automatic");
ok(g.initial(0) === 0 && g.initial(2) === 2, "auto: weak/normal phone starts Low, desktop starts High");
calls = []; g = load(); const ctx2 = ctl(0); g.bind(ctx2); ok(calls.length === 0, "bind() writes nothing into the renderer while it is still initialising (this caused the 'Cannot access ge before initialization' error)");
calls = []; g.set("1"); ok(store.pg_gfx_v1 === "1" && g.manual && JSON.stringify(calls) === JSON.stringify([[1, 1]]), "choosing Medium applies tier 1, freezes the governor and is saved");
g = load({ pg_gfx_v1: "2" }); ok(g.choice === "2" && g.manual && g.initial(0) === 2, "saved choice is restored on the next launch (High)");
calls = []; g.bind(ctl(0)); ok(calls.length === 0, "a fixed saved choice is not overridden by auto-detection");
calls = []; g.set("auto"); ok(store.pg_gfx_v1 === "auto" && !g.manual && calls.length === 1, "switching back to Auto re-enables adaptation");
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
