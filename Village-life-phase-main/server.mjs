import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);

// server/src/main.ts
import { dirname, join as join3 } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";

// server/src/auth.ts
import { randomBytes, randomUUID, scrypt, createHash, timingSafeEqual } from "node:crypto";
import { loadBuildConfig, createBuildSystem } from "./build_store_system.mjs";
import { loadBook } from "./build_book_system.mjs";
import * as DL from "./dealership_system.mjs";
import { propertyOnPlot, describeProperty } from "./plot_property.mjs";
import { isPublicPath } from "./static_guard.mjs";
import { clientIp, RateLimiter } from "./net_guard.mjs";
import { dbConfig } from "./db_ssl.mjs";
import { inWall, solidSites, crossesWall, inFootprint } from "./book_collision.mjs";
import * as FUEL from "./fuel_system.mjs";
import { createStoreSystem, STORE_SHOP_ID, loadAnimalConfig, loadLayout, worldOf, buildColliders, sellZoneRect, inRect } from "./store_system.mjs";
var SESSION_MS = 30 * 24 * 3600 * 1e3;
var EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
var NAME_RE = /^[\p{L}\p{N}_ ]{3,16}$/u;
var COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var DEFAULT_APPEARANCE = { shirt: "#3b6ea5", pants: "#4a4033", skin: "#d9a77c" };
var AuthError = class extends Error {
  code;
  status;
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
};
var scryptAsync = (pw, salt) => new Promise((res, rej) => scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k)));
async function hashPassword(pw) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await scryptAsync(pw, salt)).toString("base64")}`;
}
async function verifyPassword(pw, stored) {
  const [alg, s, h] = stored.split("$");
  if (alg !== "scrypt" || !s || !h) return false;
  const expected = Buffer.from(h, "base64");
  const got = await scryptAsync(pw, Buffer.from(s, "base64"));
  return got.length === expected.length && timingSafeEqual(got, expected);
}
var hashToken = (t) => createHash("sha256").update(t).digest("hex");
function validateAppearance(a) {
  const o = a;
  if (!o || ![o.shirt, o.pants, o.skin].every((c) => typeof c === "string" && COLOR_RE.test(c))) throw new AuthError("bad_appearance", "\u0623\u0644\u0648\u0627\u0646 \u0627\u0644\u0645\u0638\u0647\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629");
  const res = { shirt: o.shirt, pants: o.pants, skin: o.skin };
  const outfit = validateOutfit(o.outfit);
  if (outfit) res.outfit = outfit;
  const prefs = validatePrefs(o.prefs);
  if (prefs) res.prefs = prefs;
  return res;
}
// تفضيلات اللاعب (إضاءة/صوت/اهتزاز/مواقع أزرار) تُحفظ مع الحساب وتُزامَن بين الأجهزة. قائمة بيضاء صارمة وحدّ للحجم؛ لا تُبثّ للاعبين الآخرين.
var PREFS_GROUPS = ["char_l", "char_p", "veh_l", "veh_p"];
var PREFS_ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
var clampN = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
function validatePrefs(x) {
  if (x === undefined || x === null) return null;
  if (typeof x !== "object" || Array.isArray(x)) throw new AuthError("bad_appearance", "\u062A\u0641\u0636\u064A\u0644\u0627\u062A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629");
  const out = { v: 1, ts: clampN(x.ts, 0, 4e12, 0) };
  const L = x.light || {};
  out.light = { bri: clampN(L.bri, 50, 150, 100), sun: clampN(L.sun, 50, 140, 100), amb: clampN(L.amb, 50, 150, 100) };
  const A = x.audio || {};
  out.audio = { sfx: A.sfx !== false, vol: clampN(A.vol, 0, 100, 80) };
  out.vib = x.vib !== false;
  out.layout = {};
  const lay = x.layout && typeof x.layout === "object" ? x.layout : {};
  let n = 0;
  for (const g of PREFS_GROUPS) {
    const G = lay[g]; if (!G || typeof G !== "object" || Array.isArray(G)) continue;
    const o2 = {};
    for (const [id, v] of Object.entries(G)) {
      if (!PREFS_ID_RE.test(id) || !v || typeof v !== "object" || ++n > 80) continue;
      o2[id] = { x: clampN(v.x, 0, 1, 0.5), y: clampN(v.y, 0, 1, 0.5), s: clampN(v.s, 0.5, 1.8, 1) };
    }
    out.layout[g] = o2;
  }
  return out;
}
var stripPrefs = (a) => { if (!a || !a.prefs) return a; const { prefs, ...rest } = a; return rest; };
// مظهر الملابس: خانة -> اسم قطعة (أو null). تُتحقق الأسماء بشكل صارم؛ التطابق مع الملفات يتأكد منه العميل.
var OUTFIT_SLOTS = ["Shirts", "Undershirts", "Pants", "Shoes", "Hats", "Gloves"];
var OUTFIT_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;
function validateOutfit(x) {
  if (x === undefined || x === null) return null;
  if (typeof x !== "object" || Array.isArray(x)) throw new AuthError("bad_appearance", "\u0645\u0638\u0647\u0631 \u0627\u0644\u0645\u0644\u0627\u0628\u0633 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  const out = {};
  for (const k of OUTFIT_SLOTS) {
    const v = x[k];
    if (v === undefined || v === null) out[k] = null;
    else if (typeof v === "string" && OUTFIT_NAME_RE.test(v)) out[k] = v;
    else throw new AuthError("bad_appearance", "\u0645\u0638\u0647\u0631 \u0627\u0644\u0645\u0644\u0627\u0628\u0633 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  }
  return out;
}
var publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, appearance: u.appearance });
var AuthService = class {
  repo;
  constructor(repo2) {
    this.repo = repo2;
  }
  async issue(user) {
    const token = randomBytes(32).toString("base64url");
    await this.repo.createSession(hashToken(token), user.id, Date.now() + SESSION_MS);
    return { token, user: publicUser(user) };
  }
  async register(email, password, name, appearance) {
    if (typeof email !== "string" || !EMAIL_RE.test(email.trim())) throw new AuthError("bad_email", "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
    if (typeof password !== "string" || password.length < 8 || password.length > 100) throw new AuthError("weak_password", "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 8 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644");
    if (typeof name !== "string" || !NAME_RE.test(name.trim())) throw new AuthError("bad_name", "\u0627\u0633\u0645 \u0627\u0644\u0634\u062E\u0635\u064A\u0629 \u0645\u0646 3 \u0625\u0644\u0649 16 \u062D\u0631\u0641\u0627\u064B (\u062D\u0631\u0648\u0641 \u0648\u0623\u0631\u0642\u0627\u0645 \u0648\u0645\u0633\u0627\u0641\u0629 \u0648\u0634\u0631\u0637\u0629 \u0633\u0641\u0644\u064A\u0629)");
    const user = {
      id: randomUUID(),
      email: email.trim().toLowerCase(),
      name: name.trim().replace(/\s+/g, " "),
      passHash: await hashPassword(password),
      appearance: appearance ? validateAppearance(appearance) : DEFAULT_APPEARANCE,
      createdAt: Date.now()
    };
    if (!await this.repo.createUser(user)) throw new AuthError("taken", "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0627\u0644\u0627\u0633\u0645 \u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0646 \u0642\u0628\u0644", 409);
    return this.issue(user);
  }
  async login(email, password) {
    if (typeof email !== "string" || typeof password !== "string") throw new AuthError("bad_login", "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629", 401);
    const user = await this.repo.userByEmail(email.trim().toLowerCase());
    const ok = await verifyPassword(password, user?.passHash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
    if (!user || !ok) throw new AuthError("bad_login", "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629", 401);
    return this.issue(user);
  }
  async userFromToken(token) {
    if (!token) return null;
    return this.repo.sessionUser(hashToken(token), Date.now());
  }
  logout(token) {
    return this.repo.deleteSession(hashToken(token));
  }
};

// shared/config.ts
var WORLD_HALF = 4096;
var HEIGHT_N = 2049;
var HEIGHT_SCALE = 640;
var WATER_LEVEL = 28;
var VILLAGE = { x: 118, z: -66 };
var SPAWN = { x: VILLAGE.x + 6, z: VILLAGE.z + 8 };

// shared/world.ts
var SEED = 1337;
var clamp = (v, a, b) => Math.min(b, Math.max(a, v));
var lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function rng(seed) {
  let a = seed | 0;
  return () => {
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var TREE_INFO = [
  { radius: 0.45, height: 8, draw: 420 },
  { radius: 0.6, height: 2.5, draw: 350 },
  { radius: 0.4, height: 4, draw: 350 },
  { radius: 0.12, height: 2, draw: 200 },
  { radius: 0.35, height: 5, draw: 420 }
];
var HF = null;
var ZONES = null;
var TREES = [];
var treeGrid = /* @__PURE__ */ new Map();
var TG = 32;
var tgKey = (cx, cz) => (cx + 200) * 1e3 + (cz + 200);
var HEIGHT_RAW = null;
var TILE_CACHE = new Map();
/** 256 m detail tile (65x65 u16, 4 m spacing, 1 sample overlap with the neighbours) of the authoritative heightmap */
function heightTile(tx, tz) {
  const key = tz * 32 + tx;
  let b = TILE_CACHE.get(key);
  if (b) return b;
  const out = new Uint16Array(65 * 65);
  for (let r = 0; r < 65; r++) out.set(HEIGHT_RAW.subarray((tz * 64 + r) * HEIGHT_N + tx * 64, (tz * 64 + r) * HEIGHT_N + tx * 64 + 65), r * 65);
  b = Buffer.from(out.buffer);
  TILE_CACHE.set(key, b);
  return b;
}
function setWorldData(d) {
  const u16 = new Uint16Array(d.height.slice(0));
  if (u16.length !== HEIGHT_N * HEIGHT_N) throw new Error("heightmap \u0628\u062D\u062C\u0645 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639: " + u16.length);
  HEIGHT_RAW = u16;
  TILE_CACHE.clear();
  HF = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) HF[i] = u16[i] / 65535 * HEIGHT_SCALE;
  ZONES = new Uint8Array(d.zones.slice(0));
  TREES = d.trees.map((b) => new Float32Array(b.slice(0)));
  treeGrid = /* @__PURE__ */ new Map();
  TREES.forEach((arr, t) => {
    for (let i = 0; i < arr.length / 6; i++) {
      const k = tgKey(Math.floor(arr[i * 6] / TG), Math.floor(arr[i * 6 + 2] / TG));
      let l = treeGrid.get(k);
      if (!l) treeGrid.set(k, l = []);
      l.push([t, i]);
    }
  });
}
function forEachTreeNear(x, z, fn) {
  const cx = Math.floor(x / TG), cz = Math.floor(z / TG);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const l = treeGrid.get(tgKey(cx + i, cz + j));
    if (!l) continue;
    for (const [t, idx] of l) {
      const a = TREES[t];
      fn(a[idx * 6], a[idx * 6 + 2], TREE_INFO[t].radius * a[idx * 6 + 4]);
    }
  }
}
var heightMod = null;
function setHeightModifier(f) {
  heightMod = f;
}
function baseHeightAt(x, z) {
  const H = HF, n = HEIGHT_N;
  const cu = clamp((x + WORLD_HALF) / 4, 0, n - 1.0001), cv = clamp((z + WORLD_HALF) / 4, 0, n - 1.0001);
  const j = Math.floor(cu), i = Math.floor(cv), u = cu - j, v = cv - i, o = i * n + j;
  const ha = H[o], hb = H[o + 1], hc = H[o + n], hd = H[o + n + 1];
  return u + v <= 1 ? ha + u * (hb - ha) + v * (hc - ha) : hd + (1 - u) * (hc - hd) + (1 - v) * (hb - hd);
}
function heightAt(x, z) {
  const h = baseHeightAt(x, z);
  return heightMod ? heightMod(x, z, h) : h;
}
var VILLAGE_HOUSES = /*HOUSES*/[{"id":0,"t":1,"x":100.92,"z":197.09,"w":15.55,"d":13.2,"h":9.0,"ang":-1.0777,"ox":101.92,"oz":195.79,"y":64.17,"fp":[-7.1,8.45,-5.1,8.1]},{"id":1,"t":1,"x":49.54,"z":201.26,"w":15.55,"d":13.2,"h":9.0,"ang":2.2395,"ox":48.78,"oz":202.72,"y":64.53,"fp":[-7.1,8.45,-5.1,8.1]},{"id":2,"t":1,"x":310.38,"z":-264.42,"w":15.55,"d":13.2,"h":9.0,"ang":1.3516,"ox":308.77,"oz":-264.09,"y":66.82,"fp":[-7.1,8.45,-5.1,8.1]},{"id":3,"t":1,"x":264.45,"z":-200.33,"w":15.55,"d":13.2,"h":9.0,"ang":0.7173,"ox":262.95,"oz":-201.02,"y":65.6,"fp":[-7.1,8.45,-5.1,8.1]},{"id":4,"t":2,"x":241.53,"z":-189.18,"w":18.2,"d":17.4,"h":9.0,"ang":0.7171,"ox":240.48,"oz":-190.38,"y":65.59,"fp":[-9.1,9.1,-7.1,10.3]},{"id":5,"t":0,"x":227.08,"z":-169.65,"w":9.2,"d":9.6,"h":9.0,"ang":0.5135,"ox":226.49,"oz":-170.69,"y":65.26,"fp":[-4.6,4.6,-3.6,6.0]},{"id":6,"t":0,"x":203.93,"z":-148.27,"w":9.2,"d":9.6,"h":9.0,"ang":0.7007,"ox":203.16,"oz":-149.19,"y":64.78,"fp":[-4.6,4.6,-3.6,6.0]},{"id":7,"t":0,"x":190.41,"z":-131.88,"w":9.2,"d":9.6,"h":9.0,"ang":0.777,"ox":189.57,"oz":-132.74,"y":64.76,"fp":[-4.6,4.6,-3.6,6.0]},{"id":8,"t":0,"x":156.28,"z":-114.01,"w":9.2,"d":9.6,"h":9.0,"ang":0.0791,"ox":156.19,"oz":-115.21,"y":64.95,"fp":[-4.6,4.6,-3.6,6.0]},{"id":9,"t":0,"x":345.28,"z":-231.35,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2105,"ox":346.25,"oz":-230.63,"y":66.78,"fp":[-4.6,4.6,-3.6,6.0]},{"id":10,"t":1,"x":316.09,"z":-190.17,"w":15.55,"d":13.2,"h":9.0,"ang":-2.2321,"ox":317.69,"oz":-189.78,"y":65.8,"fp":[-7.1,8.45,-5.1,8.1]},{"id":11,"t":1,"x":294.92,"z":-175.98,"w":15.55,"d":13.2,"h":9.0,"ang":-2.3346,"ox":296.47,"oz":-175.43,"y":65.83,"fp":[-7.1,8.45,-5.1,8.1]},{"id":12,"t":0,"x":241.72,"z":-120.64,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2608,"ox":242.64,"oz":-119.88,"y":65.22,"fp":[-4.6,4.6,-3.6,6.0]},{"id":13,"t":0,"x":224.12,"z":-106.93,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2902,"ox":225.02,"oz":-106.14,"y":64.87,"fp":[-4.6,4.6,-3.6,6.0]},{"id":14,"t":0,"x":229.19,"z":-246.89,"w":9.2,"d":9.6,"h":9.0,"ang":-0.1917,"ox":229.42,"oz":-248.07,"y":66.08,"fp":[-4.6,4.6,-3.6,6.0]},{"id":15,"t":2,"x":190.65,"z":113.45,"w":18.2,"d":17.4,"h":9.0,"ang":-1.2982,"ox":192.19,"oz":113.02,"y":64.3,"fp":[-9.1,9.1,-7.1,10.3]},{"id":16,"t":2,"x":172.42,"z":73.27,"w":18.2,"d":17.4,"h":9.0,"ang":-1.2599,"ox":173.95,"oz":72.78,"y":64.07,"fp":[-9.1,9.1,-7.1,10.3]},{"id":17,"t":1,"x":119.24,"z":79.27,"w":15.55,"d":13.2,"h":9.0,"ang":1.7008,"ox":117.84,"oz":80.13,"y":63.94,"fp":[-7.1,8.45,-5.1,8.1]},{"id":18,"t":2,"x":-95.8,"z":-78.43,"w":18.2,"d":17.4,"h":9.0,"ang":0.2231,"ox":-96.15,"oz":-79.99,"y":64.99,"fp":[-9.1,9.1,-7.1,10.3]},{"id":19,"t":0,"x":-57.84,"z":-52.83,"w":9.2,"d":9.6,"h":9.0,"ang":-2.5353,"ox":-57.15,"oz":-51.84,"y":64.83,"fp":[-4.6,4.6,-3.6,6.0]},{"id":20,"t":1,"x":-88.8,"z":-38.43,"w":15.55,"d":13.2,"h":9.0,"ang":-2.9445,"ox":-87.85,"oz":-37.09,"y":64.83,"fp":[-7.1,8.45,-5.1,8.1]},{"id":21,"t":0,"x":-120.47,"z":-29.05,"w":9.2,"d":9.6,"h":9.0,"ang":-2.6519,"ox":-119.91,"oz":-27.99,"y":64.82,"fp":[-4.6,4.6,-3.6,6.0]},{"id":22,"t":1,"x":-25.69,"z":-205.6,"w":15.55,"d":13.2,"h":9.0,"ang":0.9419,"ox":-27.3,"oz":-205.94,"y":66.25,"fp":[-7.1,8.45,-5.1,8.1]},{"id":23,"t":2,"x":-48.29,"z":-175.38,"w":18.2,"d":17.4,"h":9.0,"ang":1.4733,"ox":-49.89,"oz":-175.53,"y":66.11,"fp":[-9.1,9.1,-7.1,10.3]},{"id":24,"t":1,"x":-42.26,"z":-149.31,"w":15.55,"d":13.2,"h":9.0,"ang":1.383,"ox":-43.86,"oz":-148.92,"y":66.29,"fp":[-7.1,8.45,-5.1,8.1]},{"id":25,"t":2,"x":-55.01,"z":-111.04,"w":18.2,"d":17.4,"h":9.0,"ang":1.4848,"ox":-56.6,"oz":-111.18,"y":65.86,"fp":[-9.1,9.1,-7.1,10.3]},{"id":26,"t":0,"x":5.29,"z":-180.26,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2143,"ox":6.25,"oz":-179.54,"y":66.34,"fp":[-4.6,4.6,-3.6,6.0]},{"id":27,"t":0,"x":-5.07,"z":-162.17,"w":9.2,"d":9.6,"h":9.0,"ang":-1.7674,"ox":-3.89,"oz":-161.94,"y":66.18,"fp":[-4.6,4.6,-3.6,6.0]},{"id":28,"t":1,"x":-6.86,"z":-121.91,"w":15.55,"d":13.2,"h":9.0,"ang":-1.595,"ox":-5.34,"oz":-122.55,"y":66.15,"fp":[-7.1,8.45,-5.1,8.1]},{"id":29,"t":0,"x":-118.9,"z":-84.29,"w":9.2,"d":9.6,"h":9.0,"ang":-1.8045,"ox":-117.73,"oz":-84.01,"y":64.9,"fp":[-4.6,4.6,-3.6,6.0]},{"id":30,"t":1,"x":-159.83,"z":-57.3,"w":15.55,"d":13.2,"h":9.0,"ang":1.3095,"ox":-161.46,"oz":-57.04,"y":64.87,"fp":[-7.1,8.45,-5.1,8.1]},{"id":31,"t":0,"x":-156.73,"z":-78.6,"w":9.2,"d":9.6,"h":9.0,"ang":-2.3483,"ox":-155.88,"oz":-77.76,"y":65.02,"fp":[-4.6,4.6,-3.6,6.0]},{"id":32,"t":2,"x":-85.66,"z":-123.2,"w":18.2,"d":17.4,"h":9.0,"ang":-1.9749,"ox":-84.19,"oz":-122.57,"y":65.9,"fp":[-9.1,9.1,-7.1,10.3]},{"id":33,"t":0,"x":-49.49,"z":-209.41,"w":9.2,"d":9.6,"h":9.0,"ang":-1.5446,"ox":-48.29,"oz":-209.44,"y":66.01,"fp":[-4.6,4.6,-3.6,6.0]},{"id":34,"t":0,"x":-43.02,"z":-228.33,"w":9.2,"d":9.6,"h":9.0,"ang":-1.8525,"ox":-41.87,"oz":-228.0,"y":66.16,"fp":[-4.6,4.6,-3.6,6.0]},{"id":35,"t":2,"x":-30.58,"z":-263.61,"w":18.2,"d":17.4,"h":9.0,"ang":-1.6265,"ox":-28.98,"oz":-263.52,"y":66.53,"fp":[-9.1,9.1,-7.1,10.3]},{"id":36,"t":0,"x":-40.45,"z":-293.09,"w":9.2,"d":9.6,"h":9.0,"ang":-1.6776,"ox":-39.26,"oz":-292.97,"y":66.27,"fp":[-4.6,4.6,-3.6,6.0]},{"id":37,"t":0,"x":43.64,"z":-265.86,"w":9.2,"d":9.6,"h":9.0,"ang":-2.9731,"ox":43.84,"oz":-264.67,"y":66.38,"fp":[-4.6,4.6,-3.6,6.0]},{"id":38,"t":2,"x":83.39,"z":-266.0,"w":18.2,"d":17.4,"h":9.0,"ang":-3.1253,"ox":83.41,"oz":-264.4,"y":66.26,"fp":[-9.1,9.1,-7.1,10.3]},{"id":39,"t":2,"x":115.35,"z":-274.06,"w":18.2,"d":17.4,"h":9.0,"ang":-2.7125,"ox":116.01,"oz":-272.61,"y":66.22,"fp":[-9.1,9.1,-7.1,10.3]},{"id":40,"t":1,"x":160.86,"z":-290.77,"w":15.55,"d":13.2,"h":9.0,"ang":-2.4537,"ox":162.33,"oz":-290.04,"y":66.62,"fp":[-7.1,8.45,-5.1,8.1]},{"id":41,"t":0,"x":184.52,"z":-292.01,"w":9.2,"d":9.6,"h":9.0,"ang":2.8984,"ox":184.23,"oz":-290.84,"y":67.05,"fp":[-4.6,4.6,-3.6,6.0]},{"id":42,"t":1,"x":231.7,"z":-285.3,"w":15.55,"d":13.2,"h":9.0,"ang":2.9666,"ox":232.11,"oz":-283.71,"y":66.97,"fp":[-7.1,8.45,-5.1,8.1]},{"id":43,"t":2,"x":267.15,"z":-258.98,"w":18.2,"d":17.4,"h":9.0,"ang":-3.1715,"ox":267.1,"oz":-257.38,"y":66.27,"fp":[-9.1,9.1,-7.1,10.3]},{"id":44,"t":0,"x":352.28,"z":-248.76,"w":9.2,"d":9.6,"h":9.0,"ang":2.2789,"ox":351.37,"oz":-247.98,"y":67.23,"fp":[-4.6,4.6,-3.6,6.0]},{"id":45,"t":2,"x":346.38,"z":-204.06,"w":18.2,"d":17.4,"h":9.0,"ang":0.8431,"ox":345.19,"oz":-205.12,"y":66.17,"fp":[-9.1,9.1,-7.1,10.3]},{"id":46,"t":1,"x":336.59,"z":-178.89,"w":15.55,"d":13.2,"h":9.0,"ang":1.0054,"ox":334.96,"oz":-179.13,"y":65.89,"fp":[-7.1,8.45,-5.1,8.1]},{"id":47,"t":1,"x":325.48,"z":-141.54,"w":15.55,"d":13.2,"h":9.0,"ang":1.4914,"ox":323.93,"oz":-140.99,"y":65.88,"fp":[-7.1,8.45,-5.1,8.1]},{"id":48,"t":0,"x":329.22,"z":-117.48,"w":9.2,"d":9.6,"h":9.0,"ang":1.7399,"ox":328.03,"oz":-117.28,"y":65.92,"fp":[-4.6,4.6,-3.6,6.0]},{"id":49,"t":1,"x":401.02,"z":11.05,"w":15.55,"d":13.2,"h":9.0,"ang":0.8759,"ox":399.44,"oz":10.61,"y":65.85,"fp":[-7.1,8.45,-5.1,8.1]},{"id":50,"t":1,"x":373.63,"z":22.49,"w":15.55,"d":13.2,"h":9.0,"ang":0.0435,"ox":372.89,"oz":21.02,"y":66.13,"fp":[-7.1,8.45,-5.1,8.1]},{"id":51,"t":1,"x":310.05,"z":47.01,"w":15.55,"d":13.2,"h":9.0,"ang":0.726,"ox":308.55,"oz":46.33,"y":65.42,"fp":[-7.1,8.45,-5.1,8.1]},{"id":52,"t":2,"x":291.16,"z":66.68,"w":18.2,"d":17.4,"h":9.0,"ang":0.7555,"ox":290.06,"oz":65.52,"y":65.05,"fp":[-9.1,9.1,-7.1,10.3]},{"id":53,"t":0,"x":276.56,"z":82.85,"w":9.2,"d":9.6,"h":9.0,"ang":0.4718,"ox":276.02,"oz":81.78,"y":64.65,"fp":[-4.6,4.6,-3.6,6.0]},{"id":54,"t":1,"x":250.09,"z":94.71,"w":15.55,"d":13.2,"h":9.0,"ang":0.7222,"ox":248.59,"oz":94.03,"y":64.32,"fp":[-7.1,8.45,-5.1,8.1]},{"id":55,"t":0,"x":237.65,"z":110.18,"w":9.2,"d":9.6,"h":9.0,"ang":0.7336,"ox":236.85,"oz":109.28,"y":64.44,"fp":[-4.6,4.6,-3.6,6.0]},{"id":56,"t":1,"x":222.29,"z":124.79,"w":15.55,"d":13.2,"h":9.0,"ang":0.7727,"ox":220.76,"oz":124.18,"y":64.41,"fp":[-7.1,8.45,-5.1,8.1]},{"id":57,"t":2,"x":200.2,"z":141.56,"w":18.2,"d":17.4,"h":9.0,"ang":0.8512,"ox":199.0,"oz":140.51,"y":64.13,"fp":[-9.1,9.1,-7.1,10.3]},{"id":58,"t":2,"x":138.74,"z":137.0,"w":18.2,"d":17.4,"h":9.0,"ang":-0.396,"ox":139.36,"oz":135.52,"y":64.2,"fp":[-9.1,9.1,-7.1,10.3]},{"id":59,"t":1,"x":102.11,"z":123.18,"w":15.55,"d":13.2,"h":9.0,"ang":-0.1879,"ox":101.73,"oz":121.58,"y":64.04,"fp":[-7.1,8.45,-5.1,8.1]},{"id":60,"t":2,"x":61.57,"z":122.11,"w":18.2,"d":17.4,"h":9.0,"ang":0.2304,"ox":61.2,"oz":120.55,"y":64.0,"fp":[-9.1,9.1,-7.1,10.3]},{"id":61,"t":0,"x":34.3,"z":133.07,"w":9.2,"d":9.6,"h":9.0,"ang":-0.3388,"ox":34.7,"oz":131.94,"y":63.99,"fp":[-4.6,4.6,-3.6,6.0]},{"id":62,"t":2,"x":0.22,"z":102.49,"w":18.2,"d":17.4,"h":9.0,"ang":-0.5673,"ox":1.08,"oz":101.14,"y":64.24,"fp":[-9.1,9.1,-7.1,10.3]},{"id":63,"t":2,"x":-22.17,"z":84.41,"w":18.2,"d":17.4,"h":9.0,"ang":-0.7998,"ox":-21.02,"oz":83.3,"y":64.29,"fp":[-9.1,9.1,-7.1,10.3]},{"id":64,"t":1,"x":-40.43,"z":62.23,"w":15.55,"d":13.2,"h":9.0,"ang":-1.0449,"ox":-39.47,"oz":60.89,"y":64.41,"fp":[-7.1,8.45,-5.1,8.1]},{"id":65,"t":1,"x":-58.65,"z":37.39,"w":15.55,"d":13.2,"h":9.0,"ang":-0.8598,"ox":-57.95,"oz":35.9,"y":64.38,"fp":[-7.1,8.45,-5.1,8.1]}]/*END_HOUSES*/;
var HOUSE_MODELS = (() => {
  // exact collision data of Small_House / Medium_House / Large_Villa (houses/house_models.json)
  try { return JSON.parse(readFileSync(join3(dirname(fileURLToPath(import.meta.url)), "houses", "house_models.json"), "utf-8")).models; } catch { return null; }
})();
function villageHouses() {
  // fixed layout shared with the client (world_extras.js). x,z = footprint centre, w,d = footprint size,
  // ox,oz = model origin (the models' own origin), ang = yaw (three.js rotation.y; model facade is +Z), y = floor level
  return VILLAGE_HOUSES.map((h) => ({ ...h, rot: 0, rr: (Math.hypot(h.w, h.d) / 2 + 0.45 + 1.5) ** 2, c: Math.cos(h.ang), s: Math.sin(h.ang), M: HOUSE_MODELS ? HOUSE_MODELS[h.t] : null }));
}
var WELL = { x: VILLAGE.x, z: VILLAGE.z - 9, radius: 1.4 };

// shared/items.ts
var def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
var ITEMS = Object.fromEntries([
  def("axe", "\u0641\u0623\u0633", "tool", 60, 1, "\u{1FA93}", "\u0623\u062F\u0627\u0629 \u0644\u0642\u0637\u0639 \u0627\u0644\u0623\u0634\u062C\u0627\u0631 \u0648\u062C\u0645\u0639 \u0627\u0644\u062E\u0634\u0628."),
  def("pickaxe", "\u0645\u0639\u0648\u0644", "tool", 75, 1, "\u26CF\uFE0F", "\u0623\u062F\u0627\u0629 \u0644\u062A\u0643\u0633\u064A\u0631 \u0627\u0644\u0635\u062E\u0648\u0631 \u0648\u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0627\u0644\u062D\u062C\u0627\u0631\u0629 \u0648\u0627\u0644\u0645\u0639\u0627\u062F\u0646."),
  def("shovel", "\u0645\u062C\u0631\u0641\u0629", "tool", 50, 1, "\u{1F944}", "\u0623\u062F\u0627\u0629 \u0644\u0644\u062D\u0641\u0631 \u0648\u0646\u0642\u0644 \u0627\u0644\u062A\u0631\u0627\u0628."),
  def("plow", "\u0645\u062D\u0631\u0627\u062B \u064A\u062F\u0648\u064A", "tool", 90, 1, "\u{1F531}", "\u064A\u062D\u0631\u062B \u0627\u0644\u0623\u0631\u0636 \u0648\u064A\u062C\u0647\u0651\u0632\u0647\u0627 \u0644\u0644\u0632\u0631\u0627\u0639\u0629."),
  def("seed_wheat", "\u0628\u0630\u0648\u0631 \u0642\u0645\u062D", "seed", 8, 200, "\u{1F33E}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0642\u0645\u062D: \u0645\u062D\u0635\u0648\u0644 \u0623\u0633\u0627\u0633\u064A \u064A\u064F\u0628\u0627\u0639 \u0648\u064A\u064F\u0637\u062D\u0646."),
  def("seed_barley", "\u0628\u0630\u0648\u0631 \u0634\u0639\u064A\u0631", "seed", 8, 200, "\u{1F33F}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0634\u0639\u064A\u0631: \u062A\u0635\u0644\u062D \u0644\u0644\u0632\u0631\u0627\u0639\u0629 \u0648\u0639\u0644\u0641 \u0627\u0644\u062D\u064A\u0648\u0627\u0646\u0627\u062A."),
  def("seed_corn", "\u0628\u0630\u0648\u0631 \u0630\u0631\u0629", "seed", 12, 200, "\u{1F33D}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0630\u0631\u0629: \u0646\u0645\u0648 \u0645\u062A\u0648\u0633\u0637 \u0648\u0642\u064A\u0645\u0629 \u062C\u064A\u062F\u0629."),
  def("seed_tomato", "\u0628\u0630\u0648\u0631 \u0637\u0645\u0627\u0637\u0645", "seed", 15, 200, "\u{1F345}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0637\u0645\u0627\u0637\u0645: \u062A\u062D\u062A\u0627\u062C \u0631\u064A\u0651\u0627\u064B \u0645\u0646\u062A\u0638\u0645\u0627\u064B."),
  def("seed_potato", "\u0628\u0630\u0648\u0631 \u0628\u0637\u0627\u0637\u0633", "seed", 10, 200, "\u{1F954}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0628\u0637\u0627\u0637\u0633: \u062A\u0646\u0645\u0648 \u062A\u062D\u062A \u0627\u0644\u062A\u0631\u0628\u0629."),
  def("seed_onion", "\u0628\u0630\u0648\u0631 \u0628\u0635\u0644", "seed", 10, 200, "\u{1F9C5}", "\u0628\u0630\u0648\u0631 \u0627\u0644\u0628\u0635\u0644: \u0645\u062D\u0635\u0648\u0644 \u0633\u0647\u0644 \u0648\u0642\u064A\u0645\u062A\u0647 \u062B\u0627\u0628\u062A\u0629."),
  def("sapling_fruit", "\u0634\u062A\u0644\u0629 \u0634\u062C\u0631\u0629 \u0641\u0627\u0643\u0647\u0629", "seed", 40, 50, "\u{1F333}", "\u0634\u062A\u0644\u0629 \u062A\u0646\u0645\u0648 \u0625\u0644\u0649 \u0634\u062C\u0631\u0629 \u0641\u0627\u0643\u0647\u0629 \u062A\u0639\u0637\u064A \u062B\u0645\u0627\u0631\u0627\u064B."),
  def("fert_organic", "\u0633\u0645\u0627\u062F \u0639\u0636\u0648\u064A", "fertilizer", 20, 100, "\u{1F7E4}", "\u0633\u0645\u0627\u062F \u0637\u0628\u064A\u0639\u064A \u064A\u062D\u0633\u0651\u0646 \u0627\u0644\u062A\u0631\u0628\u0629."),
  def("fert_chem", "\u0633\u0645\u0627\u062F \u0643\u064A\u0645\u064A\u0627\u0626\u064A", "fertilizer", 35, 100, "\u{1F9EA}", "\u0633\u0645\u0627\u062F \u0642\u0648\u064A \u064A\u0633\u0631\u0651\u0639 \u0646\u0645\u0648 \u0627\u0644\u0645\u062D\u0627\u0635\u064A\u0644."),
  def("bucket", "\u062F\u0644\u0648 \u0645\u0627\u0621", "irrigation", 25, 1, "\u{1FAA3}", "\u0644\u0646\u0642\u0644 \u0627\u0644\u0645\u0627\u0621 \u0648\u0633\u0642\u0627\u064A\u0629 \u0627\u0644\u0646\u0628\u0627\u062A\u0627\u062A \u064A\u062F\u0648\u064A\u0627\u064B."),
  def("hose", "\u062E\u0631\u0637\u0648\u0645 \u0631\u064A", "irrigation", 80, 1, "\u3030\uFE0F", "\u064A\u0648\u0635\u0644 \u0627\u0644\u0645\u0627\u0621 \u0625\u0644\u0649 \u0627\u0644\u062D\u0642\u0644."),
  def("sprinkler", "\u0631\u0634\u0627\u0634 \u0631\u064A", "irrigation", 120, 10, "\u{1F6BF}", "\u064A\u0633\u0642\u064A \u0645\u0633\u0627\u062D\u0629 \u062D\u0648\u0644\u0647 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B."),
  def("wood", "\u062E\u0634\u0628", "material", 10, 200, "\u{1FAB5}", "\u0645\u0627\u062F\u0629 \u0623\u0633\u0627\u0633\u064A\u0629 \u0644\u0644\u0628\u0646\u0627\u0621 \u0648\u0627\u0644\u062A\u0635\u0646\u064A\u0639."),
  def("stone", "\u062D\u062C\u0631", "material", 12, 200, "\u{1FAA8}", "\u0645\u0627\u062F\u0629 \u0644\u0644\u0628\u0646\u0627\u0621 \u0648\u0627\u0644\u0623\u0633\u0627\u0633\u0627\u062A."),
  def("nails", "\u0645\u0633\u0627\u0645\u064A\u0631", "material", 5, 500, "\u{1F4CC}", "\u062A\u062B\u0628\u064A\u062A \u0627\u0644\u0623\u062E\u0634\u0627\u0628 \u0641\u064A \u0627\u0644\u0628\u0646\u0627\u0621.")
]);
var INV_SLOTS = 30;
var START_MONEY = 10e3;
var MAX_MONEY = 1e9;
var stacksOf = (inv) => Object.entries(inv).reduce((s, [id, n]) => s + Math.ceil(n / (ITEMS[id]?.stack ?? 1)), 0);
function canAdd(inv, id, qty) {
  const d = ITEMS[id];
  if (!d || !Number.isInteger(qty) || qty < 1) return false;
  const next = { ...inv, [id]: (inv[id] ?? 0) + qty };
  return stacksOf(next) <= INV_SLOTS;
}
function addItem(inv, id, qty) {
  if (!canAdd(inv, id, qty)) return false;
  inv[id] = (inv[id] ?? 0) + qty;
  return true;
}
function removeItem(inv, id, qty) {
  if (!Number.isInteger(qty) || qty < 1 || (inv[id] ?? 0) < qty) return false;
  inv[id] -= qty;
  if (inv[id] === 0) delete inv[id];
  return true;
}
function sanitizeInventory(raw) {
  const out = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) if (ITEMS[k] && Number.isInteger(v) && v > 0) out[k] = v;
  }
  return out;
}
var SHOPS = [
  {
    id: "farm",
    name: "\u0645\u062A\u062C\u0631 \u0627\u0644\u0623\u062F\u0648\u0627\u062A \u0627\u0644\u0632\u0631\u0627\u0639\u064A\u0629",
    x: VILLAGE.x - 27,
    z: VILLAGE.z - 36,
    w: 9,
    d: 7,
    rot: 1,
    sells: ["axe", "pickaxe", "shovel", "plow", "seed_wheat", "seed_barley", "seed_corn", "seed_tomato", "seed_potato", "seed_onion", "sapling_fruit", "fert_organic", "fert_chem", "bucket", "hose", "sprinkler"],
    buys: ["tool", "seed", "fertilizer", "irrigation"]
  }
];
var SHOP_RANGE = 10;
var shopById = (id) => SHOPS.find((s) => s.id === id);
var HALF_LIFE_MS = 30 * 60 * 1e3;
var PRESSURE_PER_UNIT = 0.01;
function quoteFromPressure(id, qty, side, v0, baseOverride) {
  const base = baseOverride ?? ITEMS[id].base, sign = side === "buy" ? 1 : -1;
  let v = v0, total = 0;
  for (let i = 0; i < qty; i++) {
    const m = Math.min(1.6, Math.max(0.6, 1 + v * PRESSURE_PER_UNIT));
    total += side === "buy" ? Math.max(1, Math.round(base * m)) : Math.max(1, Math.floor(base * m * 0.5));
    v += sign;
  }
  return total;
}
var Market = class {
  p = /* @__PURE__ */ new Map();
  clock;
  constructor(clock = Date.now) {
    this.clock = clock;
  }
  pressure(id) {
    const e = this.p.get(id);
    if (!e) return 0;
    return e.v * Math.pow(0.5, (this.clock() - e.t) / HALF_LIFE_MS);
  }
  multiplier(id) {
    return Math.min(1.6, Math.max(0.6, 1 + this.pressure(id) * PRESSURE_PER_UNIT));
  }
  /** qty موجبة = لاعب اشترى (طلب)، سالبة = لاعب باع (عرض). */
  record(id, qty) {
    this.p.set(id, { v: this.pressure(id) + qty, t: this.clock() });
  }
  /** إجمالي سعر دفعة كاملة: يُحسب وحدة وحدة مع تحرّك السعر، فلا يمكن استغلال سعر منخفض لشراء كمية كبيرة وبيعها بسعر أعلى. */
  quote(id, qty, side) {
    return quoteFromPressure(id, qty, side, this.pressure(id));
  }
  /** الضغط الحالي (يُرسل للعميل ليعرض تكلفة تقريبية قبل التأكيد). */
  pressureOf(id) {
    return this.pressure(id);
  }
  buyPrice(id) {
    return Math.max(1, Math.round(ITEMS[id].base * this.multiplier(id)));
  }
  sellPrice(id) {
    return Math.max(1, Math.floor(ITEMS[id].base * this.multiplier(id) * 0.5));
  }
};

// shared/plots.ts
var MAX_PLOTS_PER_PLAYER = 4;
var PLOT_SELL_REFUND = 0.7;
var PLOT_NEAR_MARGIN = 6;
var GATE_WIDTH = 8;
var PAD_MARGIN = 14;
var list = [];
var map = /* @__PURE__ */ new Map();
function setPlots(data) {
  list = data;
  for (const p of list) PG_prep(p);
  map = new Map(list.map((p) => [p.id, p]));
  fenceCache.clear();
  boxCache.clear();
}
var plotList = () => list;
var allPlots = () => map;
/* ===== irregular plot geometry (shared by client and server) ===== */
function PG_prep(p){
  if(p._g)return p._g;
  let poly=p.poly;
  if(!poly||poly.length<3){
    const x0=p.cx-p.w/2,x1=p.cx+p.w/2,z0=p.cz-p.d/2,z1=p.cz+p.d/2;
    poly=[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
  }
  const n=poly.length;
  let gi=p.gi;
  if(!Number.isInteger(gi)||gi<0||gi>=n)gi=({N:0,E:1,S:2,W:3})[p.gate]??0;
  const pts=new Float64Array(n*2);
  let minx=1e9,maxx=-1e9,minz=1e9,maxz=-1e9,A=0;
  for(let i=0;i<n;i++){
    const a=poly[i],b=poly[(i+1)%n];
    pts[i*2]=a[0];pts[i*2+1]=a[1];
    A+=a[0]*b[1]-b[0]*a[1];
    if(a[0]<minx)minx=a[0];if(a[0]>maxx)maxx=a[0];
    if(a[1]<minz)minz=a[1];if(a[1]>maxz)maxz=a[1];
  }
  const sgn=A>=0?1:-1,half=GATE_WIDTH/2,segs=[];
  const pushSeg=(x1,z1,x2,z2)=>{if(Math.hypot(x2-x1,z2-z1)>1e-6)segs.push({x1,z1,x2,z2});};
  let gate=null;
  for(let i=0;i<n;i++){
    const a=poly[i],b=poly[(i+1)%n];
    if(i!==gi){pushSeg(a[0],a[1],b[0],b[1]);continue;}
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),tx=dx/len,tz=dz/len,mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2;
    pushSeg(a[0],a[1],mx-tx*half,mz-tz*half);
    pushSeg(mx+tx*half,mz+tz*half,b[0],b[1]);
    gate={x:mx,z:mz,nx:sgn>0?tz:-tz,nz:sgn>0?-tx:tx,ax:tx,az:tz};
  }
  const posts=[],seen=new Set();
  for(const s of segs){
    const len=Math.hypot(s.x2-s.x1,s.z2-s.z1),m=Math.max(1,Math.round(len/POST_SPACING));
    for(let i=0;i<=m;i++){
      const x=s.x1+(s.x2-s.x1)*i/m,z=s.z1+(s.z2-s.z1)*i/m,k=x.toFixed(2)+","+z.toFixed(2);
      if(!seen.has(k)){seen.add(k);posts.push({x,z});}
    }
  }
  const pillars=[{x:gate.x-gate.ax*half,z:gate.z-gate.az*half},{x:gate.x+gate.ax*half,z:gate.z+gate.az*half}];
  const boxes=[],circles=[];
  for(const s of segs){
    const dx=s.x2-s.x1,dz=s.z2-s.z1,len=Math.hypot(dx,dz);
    if(Math.abs(dx)<1e-6||Math.abs(dz)<1e-6){
      boxes.push([(s.x1+s.x2)/2,(s.z1+s.z2)/2,Math.abs(dx)/2+FENCE_THICK,Math.abs(dz)/2+FENCE_THICK]);
    }else{
      const m=Math.max(1,Math.ceil(len/0.8));
      for(let i=0;i<=m;i++)circles.push([s.x1+dx*i/m,s.z1+dz*i/m,0.4]);
    }
  }
  for(const q of pillars)boxes.push([q.x,q.z,.6,.6]);
  const g={pts,minx,maxx,minz,maxz,segs,posts,pillars,gate,boxes,circles};
  Object.defineProperty(p,"_g",{value:g,enumerable:false,configurable:true});
  return g;
}
/** 0 inside the plot, otherwise distance (m) to its boundary */
function PG_dist(g,x,z){
  const P=g.pts,n=P.length/2;
  let inside=false,d2=1e18;
  for(let i=0,j=n-1;i<n;j=i++){
    const xi=P[i*2],zi=P[i*2+1],xj=P[j*2],zj=P[j*2+1];
    if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)inside=!inside;
    const dx=xj-xi,dz=zj-zi,l2=dx*dx+dz*dz;
    let t=l2>0?((x-xi)*dx+(z-zi)*dz)/l2:0;
    t=t<0?0:t>1?1:t;
    const px=xi+t*dx-x,pz=zi+t*dz-z,dd=px*px+pz*pz;
    if(dd<d2)d2=dd;
  }
  return inside?0:Math.sqrt(d2);
}
var VH_FEET = 0.3, VH_RAMP = 1.6, VH_BLEND = 5;
function VH_height(x, z, h) {
  let sw = 0, sT = 0, maxw = 0;
  for (const q of houses) {
    if (!q.M) continue;
    const dx = x - q.x, dz = z - q.z, R = Math.hypot(q.w, q.d) / 2 + VH_RAMP + VH_BLEND;
    if (dx * dx + dz * dz > R * R) continue;
    const ex = x - q.ox, ez = z - q.oz, lx = ex * q.c - ez * q.s, lz = ex * q.s + ez * q.c, fp = q.M.fp;
    const d = Math.hypot(Math.max(fp[0] - lx, 0, lx - fp[1]), Math.max(fp[2] - lz, 0, lz - fp[3]));
    let k, T;
    if (d <= 0) { k = 1; T = q.y + VH_FEET; }
    else if (d < VH_RAMP) { const t = d / VH_RAMP; k = 1; T = q.y + VH_FEET * (1 - t * t * (3 - 2 * t)); }
    else if (d < VH_RAMP + VH_BLEND) { const t = (d - VH_RAMP) / VH_BLEND; k = 1 - t * t * (3 - 2 * t); T = q.y; }
    else continue;
    sw += k; sT += k * T; if (k > maxw) maxw = k;
  }
  return maxw ? h * (1 - maxw) + sT / sw * maxw : h;
}
function PG_height(list,x,z,h){
  for(const p of list){
    const g=PG_prep(p);
    const pd=p.pad;
    if(pd){
      /* v2 plots: only the circular build pad is levelled, the rest of the plot keeps natural terrain */
      const R=pd.r+pd.m;
      if(x<pd.x-R||x>pd.x+R||z<pd.z-R||z>pd.z+R)continue;
      const dd=Math.max(0,Math.hypot(x-pd.x,z-pd.z)-pd.r);
      if(dd>=pd.m)continue;
      return lerp(h,p.padH,1-smoothstep(0,pd.m,dd));
    }
    if(x<g.minx-PAD_MARGIN||x>g.maxx+PAD_MARGIN||z<g.minz-PAD_MARGIN||z>g.maxz+PAD_MARGIN)continue;
    const d=PG_dist(g,x,z);
    if(d>=PAD_MARGIN)continue;
    return lerp(h,p.padH,1-smoothstep(0,PAD_MARGIN,d));
  }
  return VH_height(x,z,storePadHeight(x,z,h));
}
function PG_size(o){
  return o.area?new Intl.NumberFormat("ar-EG").format(Math.round(o.area/10)*10)+" م²":o.w+"×"+o.d+" م";
}

setHeightModifier((x, z, h) => PG_height(list, x, z, h));
var POST_SPACING = 3.5;
var FENCE_THICK = 0.2;
var fenceCache = /* @__PURE__ */ new Map();
function fenceLayout(p) {
  return PG_prep(p);
}
var boxCache = /* @__PURE__ */ new Map();
function fenceBoxes(p) {
  return PG_prep(p).boxes;
}

// shared/collision.ts
var houses = villageHouses();
var PLAYER_RADIUS = 0.45;
function pushOutOfBox(p, cx, cz, hw, hd, r) {
  const dx = p.x - cx, dz = p.z - cz;
  const ox = hw + r - Math.abs(dx), oz = hd + r - Math.abs(dz);
  if (ox <= 0 || oz <= 0) return;
  if (ox < oz) p.x += (dx < 0 ? -1 : 1) * ox;
  else p.z += (dz < 0 ? -1 : 1) * oz;
}
function pushOutOfOrientedBox(p, h, r) {
  const dx = p.x - h.x, dz = p.z - h.z;
  if (dx * dx + dz * dz > h.rr) return;
  const c = Math.cos(h.ang), s = Math.sin(h.ang);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const ox = h.w / 2 + r - Math.abs(lx), oz = h.d / 2 + r - Math.abs(lz);
  if (ox <= 0 || oz <= 0) return;
  let nx = 0, nz = 0;
  if (ox < oz) nx = (lx < 0 ? -1 : 1) * ox;
  else nz = (lz < 0 ? -1 : 1) * oz;
  p.x += nx * c + nz * s;
  p.z += -nx * s + nz * c;
}
var DOOR_OPEN_R = 2.1;
function pushOutOfHouse(p, h, r) {
  const M = h.M;
  if (!M) return pushOutOfOrientedBox(p, h, r);
  const dx = p.x - h.x, dz = p.z - h.z;
  if (dx * dx + dz * dz > h.rr) return;
  const c = h.c, s = h.s, ex = p.x - h.ox, ez = p.z - h.oz;
  let lx = ex * c - ez * s, lz = ex * s + ez * c;
  const push = (b) => {
    if (lx <= b[0] - r || lx >= b[2] + r || lz <= b[1] - r || lz >= b[3] + r) return;
    const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
    const px = (b[2] - b[0]) / 2 + r - Math.abs(lx - cx), pz = (b[3] - b[1]) / 2 + r - Math.abs(lz - cz);
    if (px < pz) lx += (lx < cx ? -1 : 1) * px; else lz += (lz < cz ? -1 : 1) * pz;
  };
  for (let it = 0; it < 2; it++) {
    for (const b of M.blockers) push(b);
    for (const d of M.doors) if (Math.hypot(lx - d.c[0], lz - d.c[1]) > DOOR_OPEN_R) push(d.box);
  }
  p.x = h.ox + lx * c + lz * s;
  p.z = h.oz - lx * s + lz * c;
}
function pushOutOfCircle(p, cx, cz, rad) {
  const dx = p.x - cx, dz = p.z - cz;
  const d2 = dx * dx + dz * dz, min = rad + PLAYER_RADIUS;
  if (d2 >= min * min) return;
  if (d2 < 1e-8) {
    p.x = cx + min;
    return;
  }
  const d = Math.sqrt(d2);
  p.x = cx + dx / d * min;
  p.z = cz + dz / d * min;
}
// الجدران العالية فقط: سياج الحظيرة والرفوف لا تحجب الرصاص
// هل يقطع جدارٌ (متجر/منزل/مبنى مكتمل) خط الرصاصة؟ إحداثيات عالمية.
function shotBlocked(room, a, b) {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const solid = solidSites(room.players.values(), BOOK.geo, a, b).filter(({ s }) => !BOOK.cfg.items.find((i) => i.id === s.item)?.tags?.includes("fence"));
  const walls = STORE_COLLIDERS.filter((c) => /^(wall_|front_|partition_)/.test(c.name));
  for (let d = 0.5; d < len - 0.5; d += 0.2) {
    const x = a.x + (b.x - a.x) * d / len, z = a.z + (b.z - a.z) * d / len;
    for (const c of walls) if (Math.abs(x - c.x) <= c.hw && Math.abs(z - c.z) <= c.hd) return true;
    for (const h of houses) { const q = { x, z }; pushOutOfHouse(q, h, 0); if (q.x !== x || q.z !== z) return true; }
    if (solid.some(({ s, g }) => inWall(s, g, x, z))) return true;
  }
  return false;
}
function resolveCollisions(p) {
  for (let iter = 0; iter < 2; iter++) {
    for (const h of houses) pushOutOfHouse(p, h, PLAYER_RADIUS);
    for (const s of SHOPS) pushOutOfBox(p, s.x, s.z, (s.rot === 0 ? s.w : s.d) / 2, (s.rot === 0 ? s.d : s.w) / 2, PLAYER_RADIUS);
    for (const b of STORE_COLLIDERS ?? []) pushOutOfBox(p, b.x, b.z, b.hw, b.hd, PLAYER_RADIUS);
    pushOutOfCircle(p, WELL.x, WELL.z, WELL.radius);
    for (const pl of plotList()) {
      const g = PG_prep(pl);
      if (p.x < g.minx - 4 || p.x > g.maxx + 4 || p.z < g.minz - 4 || p.z > g.maxz + 4) continue;
      for (const [bx, bz, hw, hd] of g.boxes) pushOutOfBox(p, bx, bz, hw, hd, PLAYER_RADIUS);
      for (const [cx, cz, cr] of g.circles) pushOutOfCircle(p, cx, cz, cr);
    }
    forEachTreeNear(p.x, p.z, (tx, tz, r) => pushOutOfCircle(p, tx, tz, r));
  }
}

// server/src/legacy.ts
var clamp2 = (v, a, b) => Math.min(b, Math.max(a, v));
var lerp2 = (a, b, t) => a + (b - a) * t;
var smoothstep2 = (e0, e1, x) => {
  const t = clamp2((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
function hash2(ix, iy, seed = 1337) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function valueNoise(x, y, seed = 1337) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp2(lerp2(hash2(ix, iy, seed), hash2(ix + 1, iy, seed), u), lerp2(hash2(ix, iy + 1, seed), hash2(ix + 1, iy + 1, seed), u), v);
}
function fbm(x, y, oct = 4, seed = 1337) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
var forestDensity = (x, z) => {
  const west = smoothstep2(-90, -230, x) * smoothstep2(-300, -160, z) * smoothstep2(250, 120, z);
  const patches = smoothstep2(0.55, 0.7, fbm(x * 0.012 + 9, z * 0.012 - 4, 3, 1337 + 11)) * 0.7;
  return clamp2(Math.max(west * 0.95, patches) * (1 - smoothstep2(-170, -270, z) * 0.7), 0, 1);
};
function oldZone(x, z) {
  if (Math.hypot(x + 270, z - 270) < 67) return "lake";
  if (Math.abs(z - (170 + Math.sin(x * 0.012) * 45)) < 11) return "river";
  if (Math.hypot(x, z) < 75) return "village";
  if (Math.hypot(x - 230, z - 10) < 90) return "farmland";
  if (z < -230) return "mountain";
  return forestDensity(x, z) > 0.25 ? "forest" : "wild";
}
var isLegacyPlotId = (id) => /^-?\d+,-?\d+$/.test(id);
function legacyPlotPrice(id) {
  const [gx, gz] = id.split(",").map(Number);
  const origin = -Math.ceil(512 / 24) * 24;
  const z = oldZone(origin + (gx + 0.5) * 24, origin + (gz + 0.5) * 24);
  return { village: 1500, farmland: 800, wild: 400 }[z] ?? 800;
}

// server/src/game/economy.ts
var fail = (code, message) => ({ ok: false, code, message });
var MAX_QTY = 999;
function parse(itemId, qty) {
  if (typeof itemId !== "string" || !Object.hasOwn(ITEMS, itemId) || typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
  return { id: itemId, qty };
}
function buy(w, shop, itemId, qty, market) {
  const r = parse(itemId, qty);
  if (!r) return fail("bad_request", "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  if (!shop.sells.includes(r.id)) return fail("not_sold", "\u0647\u0630\u0627 \u0627\u0644\u0645\u062A\u062C\u0631 \u0644\u0627 \u064A\u0628\u064A\u0639 \u0647\u0630\u0627 \u0627\u0644\u063A\u0631\u0636");
  const total = market.quote(r.id, r.qty, "buy");
  if (w.money < total) return fail("money", "\u0631\u0635\u064A\u062F\u0643 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D");
  if (!canAdd(w.inv, r.id, r.qty)) return fail("full", "\u0627\u0644\u062D\u0642\u064A\u0628\u0629 \u0645\u0645\u062A\u0644\u0626\u0629");
  addItem(w.inv, r.id, r.qty);
  w.money -= total;
  market.record(r.id, r.qty);
  return { ok: true, total, message: `\u0627\u0634\u062A\u0631\u064A\u062A ${r.qty} \xD7 ${ITEMS[r.id].name} \u0628\u0640 ${total} \u062F\u064A\u0646\u0627\u0631` };
}
function sell(w, shop, itemId, qty, market) {
  const r = parse(itemId, qty);
  if (!r) return fail("bad_request", "\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  if (!shop.buys.includes(ITEMS[r.id].kind)) return fail("not_bought", "\u0647\u0630\u0627 \u0627\u0644\u0645\u062A\u062C\u0631 \u0644\u0627 \u064A\u0634\u062A\u0631\u064A \u0647\u0630\u0627 \u0627\u0644\u063A\u0631\u0636");
  if ((w.inv[r.id] ?? 0) < r.qty) return fail("missing", "\u0644\u0627 \u062A\u0645\u0644\u0643 \u0647\u0630\u0647 \u0627\u0644\u0643\u0645\u064A\u0629");
  const total = market.quote(r.id, r.qty, "sell");
  if (w.money + total > MAX_MONEY) return fail("max_money", "\u062A\u062C\u0627\u0648\u0632\u062A \u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 \u0644\u0644\u0631\u0635\u064A\u062F");
  removeItem(w.inv, r.id, r.qty);
  w.money += total;
  market.record(r.id, -r.qty);
  return { ok: true, total, message: `\u0628\u0639\u062A ${r.qty} \xD7 ${ITEMS[r.id].name} \u0628\u0640 ${total} \u062F\u064A\u0646\u0627\u0631` };
}
function listing(shop, inv, market) {
  return {
    sells: shop.sells.map((id) => ({ id, price: market.buyPrice(id), v: market.pressureOf(id) })),
    buys: Object.keys(inv).filter((id) => shop.buys.includes(ITEMS[id].kind)).map((id) => ({ id, price: market.sellPrice(id), v: market.pressureOf(id) }))
  };
}

// store_system.mjs: FARM & ANIMAL SUPPLY STORE (يستخدم نفس ITEMS والمخزون والسوق)
var STORE_LAYOUT = loadLayout(join3(dirname(fileURLToPath(import.meta.url)), "store_layout.json"));
var ANIMAL_CFG = loadAnimalConfig(join3(dirname(fileURLToPath(import.meta.url)), "animal_config.json"));
var STORE = createStoreSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID,
  animalCfg: ANIMAL_CFG, layout: STORE_LAYOUT, rng: () => randomBytes(4).readUInt32LE(0) / 4294967296 });
(function placeStore() {
  // المتجر القديم (9×7) يُزال: نقطة التفاعل = الكشك، ومربع تصادمه = مجسم الكشك. بقية التصادمات (المبنى والـNPC) في STORE_COLLIDERS.
  const farm = SHOPS.find((x) => x.id === STORE_SHOP_ID), k = worldOf(STORE_LAYOUT, STORE_LAYOUT.kiosk.lx, STORE_LAYOUT.kiosk.lz);
  const kc = buildColliders(STORE_LAYOUT).find((c) => c.name === "kiosk");
  Object.assign(farm, { x: k.x, z: k.z, w: kc.hw * 2, d: kc.hd * 2, rot: 0 });
})();
var STORE_COLLIDERS = buildColliders(STORE_LAYOUT, ["kiosk"]);
// متجر FARM & BUILDING SUPPLY (build_store_system.mjs): وحدة مستقلة؛ تصادماتها تُضاف لنفس قائمة التصادم، وتسوية أرضها تُسلسَل مع تسوية المتجر القديم
var BUILD_CFG = loadBuildConfig(join3(dirname(fileURLToPath(import.meta.url)), "build_store_config.json"));
var BUILD = createBuildSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID, cfg: BUILD_CFG,
  quoteBuy: (id, price, qty, v) => quoteFromPressure(id, qty, "buy", v, price) });
var BUILD_PAD = BUILD.padHeight;
STORE_COLLIDERS.push(...BUILD.colliders);
// معرض السيارات (dealership_system.mjs): وحدة مستقلة؛ تصادماتها وتسوية أرضها تُضاف لنفس القوائم، والمالية على p.money الموجود
var DEAL_CFG = DL.loadDealerConfig(join3(dirname(fileURLToPath(import.meta.url)), "dealership_config.json"), join3(dirname(fileURLToPath(import.meta.url)), "dealership_layout.json"));
var DEAL_PAD = DL.padHeightFn(DEAL_CFG);
STORE_COLLIDERS.push(...DEAL_CFG.derived.colliders);
// محطة الوقود (fuel_system.mjs): تصادماتها وتسوية أرضها في نفس القوائم؛ الوقود حقل في سجل المركبة نفسه
var FUEL_CFG = FUEL.loadFuelConfig(process.env.FUEL_CONFIG || join3(dirname(fileURLToPath(import.meta.url)), "fuel_config.json"), join3(dirname(fileURLToPath(import.meta.url)), "fuel_layout.json"), DEAL_CFG);
var FUEL_PAD = FUEL_CFG.padHeight;
STORE_COLLIDERS.push(...FUEL_CFG.derived.colliders);
var STORE_SELL_RECT = sellZoneRect(STORE_LAYOUT);
// المرحلة 3: أين يجوز وضع حافظة الماء وكيس العلف؟ داخل حظيرة الاستلام (بهامش عن السياج) أو داخل أرض يملكها اللاعب
var STORE_PEN_RECT = (() => {
  const P = STORE_LAYOUT.animalPen, i = ANIMAL_CFG.objects.penInset, a = worldOf(STORE_LAYOUT, P.x0 + i, P.z0 + i), b = worldOf(STORE_LAYOUT, P.x1 - i, P.z1 - i);
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
})();
var FARM_OBJ_OPS = new Set(["store.cargo", "store.shoot", "store.box", "store.dropTool", "store.grabTool", "store.grab", "store.release", "store.collectEgg", "store.butcher", "store.collectMeat", "store.place", "store.fill", "store.objPickup", "store.fillBucket", "store.pour", "store.milk", "store.pourMilk", "store.takeMilk", "store.dumpMilk", "store.shear", "store.hold"]);   // تعمل قرب الكائن نفسه لا قرب الجهاز
function farmZoneOf(room, p, x, z) {
  if (inRect(STORE_PEN_RECT, x, z)) return "pickup";
  for (const [id, o] of room.plots) {
    if (o.ownerId !== p.userId) continue;
    const plot = allPlots().get(id);
    if (plot && PG_dist(PG_prep(plot), x, z) === 0) return "farm";
  }
  return null;
}
function farmBlockedAt(room, p, x, z) {   // جدران المتجر وسياجات الأراضي (لا نضع شيئاً داخلها)
  const M = 0.8;
  for (const c of STORE_COLLIDERS) if (Math.abs(x - c.x) <= c.hw + M && Math.abs(z - c.z) <= c.hd + M) return true;
  for (const [id] of room.plots) {
    const plot = allPlots().get(id); if (!plot) continue;
    const g = PG_prep(plot);
    if (x < g.minx - M || x > g.maxx + M || z < g.minz - M || z > g.maxz + M) continue;
    for (const s of g.segs) {
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, l2 = dx * dx + dz * dz; let t = l2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
      if (Math.hypot(s.x1 + t * dx - x, s.z1 + t * dz - z) < M) return true;
    }
  }
  return false;
}
var STORE_PAD = (() => {
  const a = worldOf(STORE_LAYOUT, STORE_LAYOUT.yard.x0, STORE_LAYOUT.yard.z0), b = worldOf(STORE_LAYOUT, STORE_LAYOUT.yard.x1, STORE_LAYOUT.yard.z1);
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), blend: STORE_LAYOUT.yard.blend, flat: STORE_LAYOUT.yard.flat, padH: STORE_LAYOUT.padH };
})();
function pushStore(room, p) {
  try { const w = { money: p.money, inv: { ...p.inv }, farm: STORE.farmOf(p.extra) }; p.conn.send(JSON.stringify({ t: "store", shop: STORE_SHOP.id, name: STORE_SHOP.name, ...STORE.listing(STORE_SHOP, w, room.market) })); } catch {}
}
// المرحلة 8: كل لاعب يرى مزارع الآخرين (عرض فقط؛ أي عملية عليها يرفضها الخادم لأنها ليست في مزرعته)
function publicFarm(p) {
  const f = STORE.farmOf(p.extra), now = Date.now();
  return { now: Date.now(), owner: p.userId, name: p.name, held: f.held || null, animals: f.animals.map((a) => STORE.animal.describe(a, now)), objects: f.objects.map((o) => STORE.animal.needs.describeObject(o)), eggs: f.eggs.map((e) => ({ id: e.id, x: e.x, z: e.z })), meat: f.meat };
}
// ---- متجر مواد البناء: بضائع اللاعب ومناشيره (قائمته الخاصة + عرض الآخرين للقراءة فقط) ----
var BOOK_DIR = dirname(fileURLToPath(import.meta.url));
var BOOK = loadBook(join3(BOOK_DIR, "build_book_config.json"), join3(BOOK_DIR, "book_assets/geometry.json"));
function pushBook(room, p) {
  try { const b = BOOK.bookOf(p.extra); p.conn.send(JSON.stringify({ t: "book", sites: b.sites, have: BOOK.have(b, p.inv, BUILD.buildOf(p.extra).goods) })); } catch (e) { console.error("pushBook failed", e); }
}
function pushBookNet(room) {
  const all = [...room.players.values()].filter((p) => p.extra);
  for (const p of room.players.values()) p.conn.send(JSON.stringify({ t: "booknet", list: all.filter((o) => o !== p).map((o) => ({ owner: o.userId, sites: BOOK.bookOf(o.extra).sites })) }));
}
function pushBuild(room, p) {
  try {
    const stock = (room.buildStock ??= BUILD.newStock());
    const w = { inv: p.inv, build: BUILD.buildOf(p.extra) };
    p.conn.send(JSON.stringify({ t: "build", ...BUILD.listing(w, room.market, stock) }));
  } catch (e) { console.error("pushBuild failed", e); }
}
function pushBuildNet(room) {
  const pubs = [...room.players.values()].filter((p) => p.extra).map((p) => [p, { owner: p.userId, name: p.name, ...BUILD.publicView(p.extra) }]);
  for (const p of room.players.values()) {
    const list = pubs.filter(([o]) => o !== p).map(([, v]) => v);
    p.conn.send(JSON.stringify({ t: "buildnet", list }));
  }
}
function buildTickRoom(room) {
  const now = Date.now();
  for (const p of room.players.values()) {
    if (!p.extra) continue;
    const ev = BUILD.tick(p.extra, now);
    if (ev.length) { p.dirty = true; room.buildDirty = true; pushBuild(room, p); }
  }
  if (room.buildDirty) { room.buildDirty = false; pushBuildNet(room); }
}
function pushFarms(room) {
  const all = [...room.players.values()].filter((p) => p.extra).map((p) => [p, publicFarm(p)]);
  for (const p of room.players.values()) p.conn.send(JSON.stringify({ t: "farms", list: all.filter(([o]) => o !== p).map(([, v]) => v) }));
}
function animalTick(room) {      // محاكاة المزرعة للاعبين المتصلين؛ يُدفع التحديث عند وقوع حدث وكل دقيقة تقريباً
  room._animTicks = (room._animTicks ?? 0) + 1; const now = Date.now();
  for (const p of room.players.values()) {
    if (!p.extra) continue; const ev = STORE.tick(p.extra, now);
    const changed = ev.some((e) => !e.t.endsWith("_blocked"));
    if (changed) p.dirty = true;
    if (changed || room._animTicks % 2 === 0) pushStore(room, p);
  }
  if (room.players.size > 1) pushFarms(room);
}
function storePadHeight(x, z, h) {
  if (typeof BUILD_PAD === "function") h = BUILD_PAD(x, z, h);
  if (typeof DEAL_PAD === "function") h = DEAL_PAD(x, z, h);
  if (typeof FUEL_PAD === "function") h = FUEL_PAD(x, z, h);
  const P = STORE_PAD; if (!P) return h;
  const dx = Math.max(P.x0 - x, 0, x - P.x1), dz = Math.max(P.z0 - z, 0, z - P.z1), d = Math.max(0, Math.hypot(dx, dz) - P.flat);
  if (d >= P.blend) return h;
  const t = d / P.blend, k = t * t * (3 - 2 * t);
  return h + (P.padH - h) * (1 - k);
}
import { ensureTrees, treeOp, treeMsg, regrow } from "./tree_system.mjs";
var STORE_SHOP = STORE.applyToShops(SHOPS);

// server/src/game/validate.ts
var MAX_SPEED = 8.5;
var MOVE_BURST_SEC = 2.5;              // أقصى ما يتراكم بعد انقطاع الشبكة (تجنّباً لارتداد اللاعب الشريف)
// مسار الحركة لا يخترق جدران المتجر الرفيعة (الفحص النقطي وحده يسمح بالقفز عبر جدار 0.3 م بخطوة 0.9 م)
function segHitsBox(x0, z0, x1, z1, cx, cz, hw, hd) {
  const eps = 0.02; hw -= eps; hd -= eps;
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x0, x1 - x0, cx - hw, cx + hw], [z0, z1 - z0, cz - hd, cz + hd]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; }
    else { let a = (lo - p) / d, b = (hi - p) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 >= t1) return false; }
  }
  return true;
}
function storeSweepBlocked(prev, next) {
  if (!STORE_COLLIDERS || !Number.isFinite(prev.x) || !Number.isFinite(prev.z)) return false;
  const farm = SHOPS.find((x) => x.id === STORE_SHOP_ID);
  const boxes = farm ? [...STORE_COLLIDERS, { x: farm.x, z: farm.z, hw: farm.w / 2, hd: farm.d / 2 }] : STORE_COLLIDERS;
  for (const b of boxes) {
    const hw = b.hw + 0.05, hd = b.hd + 0.05; // جسم الجدار فقط (لا نمنع الاقتراب، فقط العبور)
    if (Math.abs(prev.x - b.x) < hw && Math.abs(prev.z - b.z) < hd) continue; // البداية داخل الصندوق أصلاً: نسمح بالخروج
    if (segHitsBox(prev.x, prev.z, next.x, next.z, b.x, b.z, hw, hd)) return true;
  }
  return false;
}
// المدير: صاحب البريد المضبوط في ADMIN_EMAIL (التعريف نفسه المستعمل في admin_system.mjs)
function isAdminUser(u) {
  const admin = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  return !!admin && String(u?.email).toLowerCase() === admin;
}
function validateMove(prev, next, dtSec, maxSpeed = MAX_SPEED, slack = 0.35, budget = Infinity) {
  if (![next.x, next.y, next.z].every(Number.isFinite)) return { ok: false, reason: "invalid" };
  const lim = WORLD_HALF - 20;
  if (Math.abs(next.x) > lim || Math.abs(next.z) > lim) return { ok: false, reason: "bounds" };
  const dt = clamp(dtSec, 0.02, 1);
  const dist = Math.hypot(next.x - prev.x, next.z - prev.z);
  if (dist > maxSpeed * dt + 0.6 || dist > budget + 0.6) return { ok: false, reason: "speed" };   // حدّ الرسالة الواحدة + حدّ المعدّل المتراكم
  if (storeSweepBlocked(prev, next)) return { ok: false, reason: "collision" };
  const g = heightAt(next.x, next.z);
  if (next.y > Math.max(g, WATER_LEVEL) + 2.6 || next.y < Math.min(g, WATER_LEVEL) - 1.5) return { ok: false, reason: "height" };
  const p = { x: next.x, z: next.z };
  resolveCollisions(p);
  if (Math.hypot(p.x - next.x, p.z - next.z) > slack) return { ok: false, reason: "collision" };
  return { ok: true };
}

// ---- proximity voice chat: signalling relay (audio itself is peer-to-peer WebRTC, never through this server)
var VOICE_SIGNAL_RANGE = 85;           // metres: players further apart than this cannot signal each other
var VOICE_MAX_BYTES = 8000;
var RTC_KINDS = /* @__PURE__ */ new Set(["offer", "answer", "ice", "bye"]);
var ICE_SERVERS = (() => {
  // optional TURN: ICE_SERVERS='[{"urls":"stun:..."},{"urls":"turn:host:3478","username":"u","credential":"p"}]'
  try {
    const v = JSON.parse(process.env.ICE_SERVERS ?? "null");
    if (Array.isArray(v) && v.length) return v;
  } catch {
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
})();
function rtcRelay(room, p, msg) {
  if (typeof msg.to !== "string" || !msg.d || typeof msg.d !== "object" || !RTC_KINDS.has(msg.d.k)) return false;
  const target = room.players.get(msg.to);
  if (!target || target === p || target.conn.closed) return false;
  if (room.world?.settings?.voice === false) return false;
  if (msg.d.k !== "bye" && Math.hypot(p.x - target.x, p.z - target.z) > VOICE_SIGNAL_RANGE) return false;
  let body;
  try {
    body = JSON.stringify(msg.d);
  } catch {
    return false;
  }
  if (body.length > VOICE_MAX_BYTES) return false;
  target.conn.send(JSON.stringify({ t: "rtc", from: p.userId, d: msg.d }));
  return true;
}

// server/src/game/gameServer.ts
var HARD_MAX_PLAYERS = 100;
var WORLD_VERSION = 3;
var SNAP_MS = 100;
var SAVE_MS = 2e4;
var STATES = /* @__PURE__ */ new Set(["idle", "walk", "run", "air", "sit", "swim", "bend", "crouchwalk"]);
var GameServer = class {
  repo;
  auth;
  rooms = /* @__PURE__ */ new Map();
  timers = [];
  constructor(repo2, auth) {
    this.repo = repo2;
    this.auth = auth;
    this.timers.push(setInterval(() => { try { this.broadcastSnaps(); } catch (e) { console.error("snap failed", e); } }, SNAP_MS), setInterval(() => { for (const room of this.rooms.values()) { try { this.vehTick(room); } catch (e) { console.error("veh tick failed", e); } } }, DEAL_CFG.net.snapMs), setInterval(() => void this.saveAll(), SAVE_MS), setInterval(() => { for (const room of this.rooms.values()) { try { buildTickRoom(room); } catch (e) { console.error("build tick failed", e); } } }, Number(process.env.BUILD_TICK_MS) || 1000), setInterval(() => { for (const room of this.rooms.values()) { try { animalTick(room); if (regrow(this.repo, room, (x, z) => farmBlockedAt(room, null, x, z) || inFootprint(room.players.values(), BOOK.geo, x, z))) this.sendAll(room, JSON.parse(treeMsg(room))); } catch (e) { console.error("animal tick failed", e); } } }, Number(process.env.ANIMAL_TICK_MS) || 30000));
    for (const t of this.timers) t.unref();
  }
  online(worldId) {
    return this.rooms.get(worldId)?.players.size ?? 0;
  }
  /** يُستدعى لكل اتصال جديد: أول رسالة يجب أن تكون hello. */
  handleConnection(conn) {
    let player = null, room = null, joining = false, added = null;
    const helloTimer = setTimeout(() => {
      if (!player && !added) conn.close(4e3, "hello timeout");
    }, 8e3);
    helloTimer.unref();
    const onText = (text) => {
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (!player) {
        if (msg.t === "hello" && !joining) {
          joining = true;
          void this.join(conn, msg, (r, p) => (added = { room: r, player: p })).then((r) => {
            if (r) {
              player = r.player;
              room = r.room;
            } else joining = false;
          }).catch((e) => {                                   // تعثّر قاعدة البيانات أثناء الدخول لا يُسقط الخادم
            console.error("join failed", e);
            this.err(conn, "server", "تعذّر الدخول إلى العالم، حاول مرة أخرى");
          });
        }
        return;
      }
      this.onClientMessage(room, player, msg);
    };
    conn.onMessage = (text) => {                              // رسالة مشوّهة من لاعب واحد لا تُسقط الخادم
      try { onText(text); } catch (e) { console.error("bad client message", e); }
    };
    conn.onClose = () => {
      clearTimeout(helloTimer);
      // اللاعب يدخل الغرفة قبل اكتمال الدخول: يجب إخراجه حتى لو انقطع أثناءه
      if (added) void this.leave(added.room, added.player).catch((e) => console.error("leave failed", e));
    };
  }
  err(conn, code, message) {
    conn.send(JSON.stringify({ t: "error", code, message }));
    conn.close(4001, code);
  }
  joinQueue = /* @__PURE__ */ new Map();
  // قفل لكل (عالم، حساب): دخولان متزامنان لا يُنشئان نسختين حيّتين من اللاعب
  async lockJoin(key) {
    let release;
    const mine = new Promise((r) => (release = r));
    const prev = this.joinQueue.get(key) ?? Promise.resolve();
    const tail = prev.then(() => mine);
    this.joinQueue.set(key, tail);
    await prev;
    return () => { release(); if (this.joinQueue.get(key) === tail) this.joinQueue.delete(key); };
  }
  async join(conn, msg, onAdded) {
    const user = await this.auth.userFromToken(typeof msg.token === "string" ? msg.token : null);
    if (!user) {
      this.err(conn, "auth", "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629\u060C \u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u0646 \u062C\u062F\u064A\u062F");
      return null;
    }
    const worldId = typeof msg.worldId === "string" ? msg.worldId : "";
    const world = await this.repo.worldById(worldId);
    if (!world) {
      this.err(conn, "no_world", "\u0627\u0644\u0639\u0627\u0644\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      return null;
    }
    if (await this.repo.isBanned(world.id, user.id)) {
      this.err(conn, "banned", "\u062A\u0645 \u062D\u0638\u0631\u0643 \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u0639\u0627\u0644\u0645");
      return null;
    }
    const member = await this.repo.member(world.id, user.id) ?? (isAdminUser(user) ? { role: "member", visitor: true } : null);   // المدير يدخل زائراً دون أن يُضاف عضواً
    if (!member) {
      this.err(conn, "not_member", "\u0644\u0633\u062A \u0639\u0636\u0648\u0627\u064B \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0639\u0627\u0644\u0645");
      return null;
    }
    if (!world.settings.allowEnter && member.role === "member" && !member.visitor) {
      this.err(conn, "closed", "\u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u063A\u0644\u0642 \u062D\u0627\u0644\u064A\u0627\u064B \u0645\u0646 \u0642\u0628\u0644 \u0645\u0634\u0631\u0641\u064A \u0627\u0644\u0639\u0627\u0644\u0645");
      return null;
    }
    if (!this.rooms.has(world.id)) await this.reconcileLegacy(world.id);
    const plotRecs = await this.repo.loadPlots(world.id);
    let room = this.rooms.get(world.id);
    if (!room) {
      room = { world, players: /* @__PURE__ */ new Map(), plots: new Map(plotRecs.map((r) => [r.id, { ownerId: r.ownerId, ownerName: r.ownerName }])), market: new Market() };
      this.rooms.set(world.id, room);
    }
    room.world = world;
    room.pending = (room.pending ?? 0) + 1;                  // لا تُحذف الغرفة أثناء دخول جارٍ
    const unlock = await this.lockJoin(world.id + ":" + user.id);
    try {
      return await this.enterRoom(conn, room, world, user, member, onAdded);
    } finally {
      room.pending--;
      unlock();
      this.dropIfEmpty(room);
    }
  }
  async enterRoom(conn, room, world, user, member, onAdded) {
    const old = room.players.get(user.id);
    if (old) {
      old.conn.send(JSON.stringify({ t: "kicked", reason: "replaced" }));
      old.conn.close(4002, "replaced");
      room.players.delete(user.id);
      old.replaced = true;
      await old.chain;
      await this.savePlayer(room, old).catch((e) => console.error("save failed", e));
    }
    await this.leaving.get(world.id + ":" + user.id);
    const max = Math.min(world.settings.maxPlayers, HARD_MAX_PLAYERS);
    if (room.players.size >= max) {
      this.err(conn, "full", `\u0627\u0644\u0639\u0627\u0644\u0645 \u0645\u0645\u062A\u0644\u0626 (${max} \u0644\u0627\u0639\u0628\u0627\u064B)`);
      this.dropIfEmpty(room);
      return null;
    }
    const save = await this.repo.loadPlayer(world.id, user.id);
    const saved = save && save.data.worldVersion === WORLD_VERSION && Number.isFinite(save.x) && Number.isFinite(save.z) && Math.abs(save.x) < WORLD_HALF - 40 && Math.abs(save.z) < WORLD_HALF - 40;
    let sx = saved ? save.x : SPAWN.x + (Math.random() - 0.5) * 4, sz = saved ? save.z : SPAWN.z + (Math.random() - 0.5) * 4;
    {
      const q = { x: sx, z: sz };
      resolveCollisions(q);
      sx = q.x;
      sz = q.z;
    }
    const now = Date.now();
    const p = {
      userId: user.id,
      name: user.name,
      appearance: user.appearance,
      conn,
      x: sx,
      y: heightAt(sx, sz),
      z: sz,
      yaw: saved ? save.yaw : Math.PI,
      state: "idle",
      lastMove: now,
      dirty: !saved,
      tokens: 60,
      lastRefill: now,
      strikes: [],
      money: Number.isInteger(save?.data.money) ? save.data.money : START_MONEY,
      inv: sanitizeInventory(save?.data.inv),
      extra: { ...save?.data ?? {}, worldVersion: WORLD_VERSION },
      chain: Promise.resolve()
    };
    if (conn.closed) return null;
    room.players.set(user.id, p);
    onAdded?.(room, p);
    const others = [...room.players.values()].filter((o) => o !== p).map((o) => this.describe(o));
    conn.send(JSON.stringify({
      t: "welcome",
      you: { id: user.id, name: user.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, role: member.role, money: p.money, inv: p.inv, slots: INV_SLOTS },
      plots: [...room.plots].map(([id, o]) => ({ id, ownerId: o.ownerId, ownerName: o.ownerName })),
      world: { id: world.id, name: world.name, maxPlayers: max, pvp: world.settings.pvp },
      players: others,
      ice: ICE_SERVERS,
      serverTime: now
    }));
    this.sendAll(room, { t: "join", p: this.describe(p) }, p);
    pushFarms(room);
    if (p.extra) { try { const yard = (room.buildYard ??= BUILD.newYard()); BUILD.tick(p.extra, Date.now()); yard.sync(BUILD.cfg, p.userId, BUILD.buildOf(p.extra).goods); pushBuild(room, p); room.buildDirty = true; pushBook(room, p); pushBookNet(room); } catch (e) { console.error("build join failed", e); } }
    await ensureTrees(this.repo, room);
    conn.send(treeMsg(room));
    this.sendLogs(p);
    this.sendGround(room);
    try { await this.vehJoin(room, p); } catch (e) { console.error("veh join failed", e); }
    return { player: p, room };
  }
  reconciling = /* @__PURE__ */ new Map();
  /** الأراضي المشتراة في العالم القديم (معرّفات شبكة) تُلغى ويُردّ ثمنها لأصحابها، لأن الخريطة تغيّرت. */
  reconcileLegacy(worldId) {
    let pr = this.reconciling.get(worldId);
    if (!pr) {
      pr = (async () => {
        for (const rec of await this.repo.loadPlots(worldId)) {
          if (allPlots().has(rec.id) || !isLegacyPlotId(rec.id)) continue;
          const refund = legacyPlotPrice(rec.id), old = await this.repo.loadPlayer(worldId, rec.ownerId);
          const money = (Number.isInteger(old?.data.money) ? old.data.money : START_MONEY) + refund;
          const ok = await this.repo.releasePlot(worldId, rec.id, rec.ownerId, { x: old?.x ?? SPAWN.x, y: old?.y ?? 0, z: old?.z ?? SPAWN.z, yaw: old?.yaw ?? 0, data: { ...old?.data ?? {}, money }, updatedAt: Date.now() });
          console.log(`\u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0623\u0631\u0636 \u0642\u062F\u064A\u0645\u0629 ${rec.id}: ${refund} \u062F\u064A\u0646\u0627\u0631 \u0625\u0644\u0649 ${rec.ownerName} (${ok ? "\u062A\u0645" : "\u0641\u0634\u0644"})`);
        }
      })().finally(() => this.reconciling.delete(worldId));
      this.reconciling.set(worldId, pr);
    }
    return pr;
  }
  describe(p) {
    return { id: p.userId, name: p.name, app: stripPrefs(p.appearance), x: p.x, y: p.y, z: p.z, yaw: p.yaw, s: p.state };
  }
  onClientMessage(room, p, msg) {
    if (room.players.get(p.userId) !== p) return;            // جلسة مُستبدلة أو خرجت: تُهمل رسائلها
    const now = Date.now();
    p.tokens = Math.min(60, p.tokens + (now - p.lastRefill) / 1e3 * 40);
    p.lastRefill = now;
    if (p.tokens >= 1) p.tokens -= 1;
    else if ((msg.t === "session.leave" || msg.t === "veh.exit") && now - (p.lastUrgent ?? 0) > 1000) p.lastUrgent = now;   // الخروج لا يُسقط
    else return;
    if (msg.t === "shop.open" || msg.t === "buy" || msg.t === "sell" || msg.t === "plot.buy" || msg.t === "plot.sell" || typeof msg.t === "string" && (msg.t.startsWith("store.") || msg.t.startsWith("build.") || msg.t.startsWith("book.") || msg.t.startsWith("veh."))) {
      p.chain = p.chain.then(() => this.economyOp(room, p, msg)).catch((e) => console.error("economy error", e));
      return;
    }
    if (msg.t === "rtc") {
      rtcRelay(room, p, msg);
      return;
    }
    if (msg.t === "session.leave") {      // خروج آمن: ينزل من المركبة ويحفظ كل شيء ويرد بنجاح أو فشل حقيقي (بلا نجاح كاذب)
      p.chain = p.chain.then(() => this.sessionLeave(room, p)).catch((e) => console.error("session.leave error", e));
      return;
    }
    if (msg.t !== "move") return;
    const num = (v) => (typeof v === "number" ? v : NaN);
    const x = num(msg.x), y = num(msg.y), z = num(msg.z), yaw = num(msg.yaw);
    if (p.riding) {
      // الراكب يتبع المركبة؛ لا يحدد موضعه بنفسه
      const car = room.veh?.v[p.riding];
      if (car && car.st === "out") { p.x = car.x; p.z = car.z; p.y = heightAt(car.x, car.z); p.state = "sit"; p.lastMove = now; p.dirty = true; return; }
      p.riding = null; this.pushVehNet(room); return;
    }
    const drv = p.driving ? room.veh?.v[p.driving] : null;      // السائق: حدود السرعة لمركبته (والمركبة تتبعه)
    let vmax = MAX_SPEED;
    if (drv) { vmax = DL.maxSpeedOf(DEAL_CFG, drv.type); const sc = FUEL.speedCap(FUEL_CFG, drv, now); if (sc !== null) vmax = Math.min(vmax, sc); }      // بلا محرك/وقود: تنزلق المركبة ثم تتوقف
    const prevX = p.x, prevZ = p.z, prevMove = p.lastMove;
    // ميزانية مسافة تتراكم بالزمن الحقيقي: سماحية كل رسالة وحدها كانت تسمح بالسير بأضعاف السرعة بكثرة الرسائل
    p.moveBudget = Math.min(vmax * MOVE_BURST_SEC, (p.moveBudget ?? vmax) + vmax * Math.max(0, now - (p.budgetAt ?? now)) / 1e3);
    p.budgetAt = now;
    const stepLen = Math.hypot(x - p.x, z - p.z);
    const res = validateMove({ x: p.x, z: p.z }, { x, y, z }, (now - p.lastMove) / 1e3, vmax, drv ? 1.6 : 0.35, p.moveBudget);      // جسم المركبة أعرض من اللاعب: مقعد السائق قد يقترب من الجدار أكثر
    // جدران مباني اللاعبين: تصحيح دون احتساب مخالفة (قد يتأخر وصول المبنى أو حالة الباب للعميل)
    if (res.ok && crossesWall(solidSites(room.players.values(), BOOK.geo, p, { x, z }), p, { x, z })) {
      p.conn.send(JSON.stringify({ t: "correct", x: p.x, y: p.y, z: p.z, reason: "collision" }));
      return;
    }
    if (!res.ok || !Number.isFinite(yaw)) {
      p.strikes = p.strikes.filter((t) => now - t < 1e4);
      p.strikes.push(now);
      p.conn.send(JSON.stringify({ t: "correct", x: p.x, y: p.y, z: p.z, reason: res.ok ? "invalid" : res.reason }));
      if (p.strikes.length > 40) {
        p.conn.send(JSON.stringify({ t: "kicked", reason: "cheat" }));
        p.conn.close(4003, "cheat");
      }
      return;
    }
    p.moveBudget -= stepLen;
    p.x = x;
    p.y = y;
    p.z = z;
    p.yaw = yaw;
    p.lastMove = now;
    p.dirty = true;
    if (typeof msg.s === "string" && STATES.has(msg.s)) p.state = msg.s;
    if (drv) {
      DL.driverMoved(DEAL_CFG, drv, x, z, yaw); drv.at = now; room.vehMoved = true; room.vehDirty = true;
      const dtm = Math.min(1, Math.max(0.02, (now - prevMove) / 1e3)), dist = Math.hypot(x - prevX, z - prevZ), spd = dist / dtm;
      drv.sp = spd; drv.spAt = now;
      const u = FUEL.consume(FUEL_CFG, DEAL_CFG, drv, dist, dtm, spd, now);             // استهلاك الوقود حسب المسافة والسرعة (الخادم هو المرجع)
      if (u.empty) { p.conn.send(JSON.stringify({ t: "vehres", op: "engine", ok: true, on: false, empty: true, fuel: 0 })); this.result(p, false, "نفد الوقود! توقف المحرك، اذهب إلى محطة الوقود", "no_fuel"); }
    }
  }
  state(p) {
    p.conn.send(JSON.stringify({ t: "state", money: p.money, inv: p.inv }));
  }
  result(p, ok, message, code = "") {
    p.conn.send(JSON.stringify({ t: "result", ok, message, code }));
  }
  // كل عملية اقتصادية = معاملة: إن فشل حفظ اللاعب تعود الذاكرة (اللاعب والسوق والمخزون والمركبة والجذوع) كما كانت
  async economyOp(room, p, msg) {
    if (p.conn.closed) return;
    const tx = p.tx = { committed: false, undo: [] };
    const before = { money: p.money, inv: structuredClone(p.inv), extra: structuredClone(p.extra) };
    try { await this.dispatchOp(room, p, msg); }
    catch (e) {
      console.error(e.saveFailed ? "save failed, rolling back" : "economy op failed", msg.t, e);
      if (tx.committed) return;                       // حُفظت العملية فعلاً: لا تراجع
      p.money = before.money; p.inv = before.inv; p.extra = before.extra; p.dirty = true;
      for (const undo of tx.undo.reverse()) { try { undo(); } catch (u) { console.error("undo failed", u); } }
      this.result(p, false, e.saveFailed ? "تعذّر الحفظ، لم تتم العملية" : "تعذّر تنفيذ العملية", e.saveFailed ? "save_failed" : "error");
      this.resync(room, p);
    } finally { p.tx = null; }
  }
  async commit(room, p) {
    try { await this.savePlayer(room, p); }
    catch (e) { e.saveFailed = true; throw e; }
    if (p.tx) p.tx.committed = true;
  }
  onRollback(p, fn) { p.tx?.undo.push(fn); }
  txMarket(room, p) {
    const m = room.market;
    return Object.assign(Object.create(m), { record: (id, q) => { m.record(id, q); this.onRollback(p, () => m.record(id, -q)); } });
  }
  resync(room, p) {
    const steps = [
      () => this.state(p), () => pushStore(room, p),
      () => { room.buildYard?.sync(BUILD.cfg, p.userId, BUILD.buildOf(p.extra).goods); pushBuild(room, p); room.buildDirty = true; },
      () => { pushBook(room, p); pushBookNet(room); }, () => pushFarms(room),
      () => { if (room.veh) { this.pushVeh(room, p); this.pushVehNet(room); } },
      () => { if (room.trees) this.sendAll(room, JSON.parse(treeMsg(room))); }, () => this.sendLogs(p), () => this.sendGround(room)
    ];
    for (const s of steps) { try { s(); } catch (e) { console.error("resync failed", e); } }
  }
  async dispatchOp(room, p, msg) {
    if (msg.t === "plot.buy" || msg.t === "plot.sell") return this.plotOp(room, p, msg);
    if (msg.t.startsWith("store.")) return this.storeOp(room, p, msg);
    if (msg.t.startsWith("build.")) return msg.t === "build.sawFeed" ? this.feedFromHands(room, p, msg) : this.buildOp(room, p, msg);
    if (msg.t.startsWith("book.")) return this.bookOp(room, p, msg);
    if (msg.t.startsWith("veh.")) return this.vehOp(room, p, msg);
    const shop = typeof msg.shop === "string" ? shopById(msg.shop) : void 0;
    if (!shop) return this.result(p, false, "\u0627\u0644\u0645\u062A\u062C\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", "no_shop");
    if (Math.hypot(p.x - shop.x, p.z - shop.z) > SHOP_RANGE) return this.result(p, false, "\u0627\u0628\u062A\u0639\u062F\u062A \u0639\u0646 \u0627\u0644\u0645\u062A\u062C\u0631", "far");
    if (msg.t === "shop.open") {
      p.conn.send(JSON.stringify({ t: "shop", shop: shop.id, name: shop.name, ...listing(shop, p.inv, room.market) }));
      this.state(p);
      return;
    }
    if (typeof msg.rid !== "string" || !msg.rid || msg.rid.length > 64) return this.result(p, false, "طلب غير صالح، حدّث الصفحة", "bad_request");
    const rids = Array.isArray(p.extra.rids) ? p.extra.rids : [];
    if (rids.includes(msg.rid)) return this.result(p, false, "تمت معالجة هذا الطلب مسبقاً", "dup");
    const w = { money: p.money, inv: { ...p.inv } }, market = this.txMarket(room, p);
    const r = msg.t === "buy" ? buy(w, shop, msg.item, msg.qty, market) : sell(w, shop, msg.item, msg.qty, market);
    if (!r.ok) return this.result(p, false, r.message, r.code);
    p.money = w.money;
    p.inv = w.inv;
    p.extra.rids = [...rids.slice(-49), msg.rid];
    await this.commit(room, p);
    this.result(p, true, r.message);
    this.state(p);
    p.conn.send(JSON.stringify({ t: "shop", shop: shop.id, name: shop.name, ...listing(shop, p.inv, room.market) }));
  }
  async bookOp(room, p, msg) {
    BOOK.bookOf(p.extra);
    const build = structuredClone(BUILD.buildOf(p.extra)), book = structuredClone(p.extra.book);
    const w = { book, inv: { ...p.inv }, goods: build.goods, pos: { x: p.x, z: p.z },
      inOwnPlot: (x, z) => farmZoneOf(room, p, x, z) === "farm", blockedAt: (x, z) => farmBlockedAt(room, p, x, z), heightAt,
      others: [...room.players.values()].filter((o) => o !== p && o.extra).flatMap((o) => BOOK.footprints(o.extra)) };
    const r = BOOK.handle(msg, w);
    if (!r.ok) return this.result(p, false, r.message, r.code);
    if (!r.silent) {
      p.inv = w.inv; p.extra.build = build; p.extra.book = book;
      await this.commit(room, p);
      if (!r.silentMsg) this.result(p, true, r.message);
      this.state(p);
      pushBuild(room, p); room.buildDirty = true;
    }
    pushBook(room, p); pushBookNet(room);
  }
  // ---- معرض السيارات والمركبات ----
  vehDriver(room, vid) { for (const o of room.players.values()) if (o.driving === vid && !o.conn.closed) return o.userId; return null; }
  vehBlockedAt(x, z) { const q = { x, z }; resolveCollisions(q); return Math.hypot(q.x - x, q.z - z) > 0.05; }
  async regOf(room) { const reg = await DL.ensureRegistry(this.repo, room); if (!room.fuelMig) { room.fuelMig = true; if (FUEL.migrate(FUEL_CFG, reg)) room.vehDirty = true; } return reg; }
  fuelLocks(room) { return (room.fuelLocks ??= FUEL.newLocks()); }
  vehNetList(room) { return Object.values(room.veh?.v ?? {}).map((r) => ({ ...DL.publicVehicle(room.veh, r, this.vehDriver(room, r.id)), ...FUEL.fuelView(FUEL_CFG, r) })); }
  vehNetText(room) { return JSON.stringify({ t: "vehnet", list: this.vehNetList(room).map((o) => ({ ...o, locked: !!room.veh?.v[o.id]?.locked, rider: [...room.players.values()].find((q) => q.riding === o.id)?.userId ?? null })), pumps: FUEL.pumpsView(FUEL_CFG, this.fuelLocks(room)) }); }
  pushVeh(room, p) {
    try { p.conn.send(JSON.stringify({ t: "veh", me: p.userId, cat: DL.catalogView(DEAL_CFG, room.veh, p).map((c) => ({ ...c, tank: FUEL.tankOf(FUEL_CFG, c.id), fuel: c.vid && room.veh.v[c.vid] ? FUEL.fuelView(FUEL_CFG, room.veh.v[c.vid]).fuel : 0 })), garage: !!p.garage, driving: p.driving || null })); } catch (e) { console.error("pushVeh failed", e); }
  }
  pushVehNet(room) { const text = this.vehNetText(room); for (const o of room.players.values()) o.conn.send(text); }
  vehTeleport(p, tp) {
    p.x = tp.x; p.z = tp.z; p.y = heightAt(tp.x, tp.z); p.lastMove = Date.now(); p.dirty = true;
    if (Number.isFinite(tp.yaw)) p.yaw = tp.yaw;
    p.conn.send(JSON.stringify({ t: "correct", x: p.x, y: p.y, z: p.z, reason: "teleport" }));
  }
  async vehJoin(room, p) {
    const reg = await this.regOf(room);
    if (DL.reconcile(DEAL_CFG, reg, p).length) { FUEL.migrate(FUEL_CFG, reg); await DL.saveRegistry(this.repo, room); p.dirty = true; }
    this.pushVeh(room, p); this.pushVehNet(room);
  }
  async vehLeave(room, p) {
    const reg = room.veh; p.garage = false;
    if (FUEL.releaseFor(this.fuelLocks(room), p.userId)) this.pushVehNet(room);
    if (!reg || !p.driving) return;
    const rec = reg.v[p.driving]; p.driving = null; if (rec) FUEL.engineOff(rec, Date.now(), 0);
    if (rec) { const e = DL.exitSpot({ cfg: DEAL_CFG, blockedAt: (x, z) => this.vehBlockedAt(x, z) }, rec); p.x = e.x; p.z = e.z; p.y = heightAt(e.x, e.z); rec.at = Date.now(); }
    await DL.saveRegistry(this.repo, room); this.pushVehNet(room);
  }
  vehTick(room) {
    if (!room.veh) return;
    if (room.vehMoved) {
      room.vehMoved = false;
      const l = [];
      for (const o of room.players.values()) if (o.driving) { const r = room.veh.v[o.driving]; if (r) l.push([r.id, +r.x.toFixed(2), +r.z.toFixed(2), +r.yaw.toFixed(3), r.lights ? 1 : 0, +o.y.toFixed(2), +r.fuel.toFixed(1), r.eng ? 1 : 0]); }
      if (l.length) { const text = JSON.stringify({ t: "vsnap", l }); for (const o of room.players.values()) o.conn.send(text); }
    }
    if (room.fuelLocks && FUEL.expireLocks(FUEL_CFG, room.fuelLocks, Date.now())) this.pushVehNet(room);
    if (room.vehDirty && Date.now() - (room.vehSavedAt ?? 0) >= DEAL_CFG.net.saveMs) { room.vehSavedAt = Date.now(); void DL.saveRegistry(this.repo, room); }
  }
  async vehOp(room, p, msg) {
    const reg = await this.regOf(room);
    const ctx = { cfg: DEAL_CFG, reg, p, now: Date.now(), maxMoney: MAX_MONEY, uuid: randomUUID, blockedAt: (x, z) => this.vehBlockedAt(x, z), driverOf: (vid) => this.vehDriver(room, vid) };
    const bad = (r) => this.result(p, false, r.message, r.code);
    let r;
    switch (msg.t) {
      case "veh.sync": DL.reconcile(DEAL_CFG, reg, p); this.pushVeh(room, p); p.conn.send(this.vehNetText(room)); return;
      case "veh.talk":
        r = DL.talkToClerk(ctx); if (!r.ok) return bad(r);
        p.garage = true; this.vehTeleport(p, r.teleport); this.pushVeh(room, p);
        p.conn.send(JSON.stringify({ t: "vehres", op: "talk", ok: true, teleport: r.teleport })); return;
      case "veh.close": p.garage = false; this.pushVeh(room, p); return;
      case "veh.buy": case "veh.sell": case "veh.claim": case "veh.park": {
        const prior = typeof msg.vid === "string" && Object.hasOwn(reg.v, msg.vid) ? structuredClone(reg.v[msg.vid]) : null;
        r = ({ "veh.buy": DL.buy, "veh.sell": DL.sell, "veh.claim": DL.claim, "veh.park": DL.park })[msg.t](ctx, msg);
        if (!r.ok) return bad(r);
        if (r.silent) { this.pushVeh(room, p); this.state(p); return; }        // طلب مكرر: لا شيء يتغير
        if (r.rec) FUEL.ensureFuel(FUEL_CFG, r.rec);                              // كل مركبة جديدة لها خزان بنسبة البداية
        this.onRollback(p, () => {                                               // لم يُحفظ الدفع: نعيد سجل المركبة أيضاً
          if (msg.t === "veh.buy") delete reg.v[r.rec.id]; else if (prior) reg.v[prior.id] = prior;
          room.vehDirty = true;
        });
        await this.commit(room, p);
        await DL.saveRegistry(this.repo, room);
        if (r.teleport && msg.t === "veh.claim") this.vehTeleport(p, r.teleport);
        this.result(p, true, r.message); this.state(p); this.pushVeh(room, p); this.pushVehNet(room);
        p.conn.send(JSON.stringify({ t: "vehres", op: msg.t.slice(4), ok: true, vid: r.rec?.id ?? r.gone ?? null, teleport: msg.t === "veh.claim" ? r.teleport : null })); return;
      }
      case "veh.enter": {
        if (p.riding) return bad({ message: "انزل من السيارة أولاً", code: "riding" });
        if (p.extra.farm?.held) return bad({ message: "فك الحبل أولاً قبل القيادة", code: "holding" });
        r = DL.enter(ctx, msg); if (!r.ok) return bad(r);
        p.driving = r.rec.id; p.garage = false; this.vehTeleport(p, r.seat); p.state = "sit";
        FUEL.ensureFuel(FUEL_CFG, r.rec); FUEL.releaseVehicle(this.fuelLocks(room), r.rec.id); if (r.rec.fuel > 0.001) FUEL.engineOn(FUEL_CFG, r.rec, Date.now());      // المحرك يعمل عند الركوب إن وُجد وقود
        this.result(p, true, r.message); this.pushVeh(room, p); this.pushVehNet(room);
        p.conn.send(JSON.stringify({ t: "vehres", op: "enter", ok: true, vid: r.rec.id, seat: r.seat, ...FUEL.fuelView(FUEL_CFG, r.rec) })); return;
      }
      case "veh.exit": {
        const rec = p.driving ? reg.v[p.driving] : null; if (!rec) return bad({ message: "لست داخل مركبة", code: "not_driving" });
        r = DL.leave(ctx, rec); p.driving = null; p.state = "idle"; rec.at = Date.now(); FUEL.engineOff(rec, rec.at, 0);
        this.vehTeleport(p, r.teleport); await DL.saveRegistry(this.repo, room); await this.savePlayer(room, p).catch((e) => console.error("exit save failed", e));
        this.result(p, true, r.message); this.pushVeh(room, p); this.pushVehNet(room);
        p.conn.send(JSON.stringify({ t: "vehres", op: "exit", ok: true, vid: rec.id, teleport: r.teleport })); return;
      }
      case "veh.lock": {
        const rec = typeof msg.vid === "string" && Object.hasOwn(reg.v, msg.vid) ? reg.v[msg.vid] : null;
        if (!rec || rec.owner !== p.userId) return bad({ message: "لا تملك هذه المركبة", code: "not_owner" });
        rec.locked = !!msg.on; await DL.saveRegistry(this.repo, room); this.pushVehNet(room);
        return this.result(p, true, rec.locked ? "تم قفل السيارة" : "تم فتح السيارة");
      }
      case "veh.ride": {
        const rec = typeof msg.vid === "string" && Object.hasOwn(reg.v, msg.vid) ? reg.v[msg.vid] : null;
        if (p.driving || p.riding || !rec || rec.st !== "out" || Math.hypot(p.x - rec.x, p.z - rec.z) > 6) return bad({ message: "لا يمكنك الركوب الآن", code: "no_ride" });
        if (rec.locked) return bad({ message: "السيارة مقفلة", code: "locked" });
        if ([...room.players.values()].some((o) => o.riding === rec.id)) return bad({ message: "المقعد مشغول", code: "seat_taken" });
        p.riding = rec.id; p.state = "sit"; this.pushVehNet(room); return this.result(p, true, "ركبت السيارة");
      }
      case "veh.unride": {
        const rec = p.riding ? reg.v[p.riding] : null; p.riding = null; p.state = "idle";
        if (rec) this.vehTeleport(p, DL.exitSpot({ cfg: DEAL_CFG, blockedAt: (x, z) => this.vehBlockedAt(x, z) }, rec));
        this.pushVehNet(room); return;
      }
      case "veh.lights": {
        const rec = p.driving ? reg.v[p.driving] : null; if (!rec) return;
        DL.setLights(rec, msg.on); room.vehMoved = true; room.vehDirty = true; this.pushVehNet(room); return;
      }
      case "veh.engine": {
        const rec = p.driving ? reg.v[p.driving] : null; if (!rec) return bad({ message: "لست داخل مركبة", code: "not_driving" });
        if (msg.on) { const e = FUEL.engineOn(FUEL_CFG, rec, ctx.now); if (!e.ok) return bad(e); } else FUEL.engineOff(rec, ctx.now, rec.sp || 0);
        room.vehMoved = true; room.vehDirty = true;
        p.conn.send(JSON.stringify({ t: "vehres", op: "engine", ok: true, on: !!rec.eng, ...FUEL.fuelView(FUEL_CFG, rec) })); return;
      }
      case "veh.fuel.open": {
        const fctx = { ...ctx, fc: FUEL_CFG, dcfg: DEAL_CFG, locks: this.fuelLocks(room), currency: DEAL_CFG.currency };
        r = FUEL.openPump(fctx, msg); if (!r.ok) return bad(r);
        this.pushVehNet(room); p.conn.send(JSON.stringify({ t: "vehres", op: "fuelopen", ok: true, quote: r.quote })); return;
      }
      case "veh.fuel.close": { if (FUEL.closePump({ locks: this.fuelLocks(room), p })) this.pushVehNet(room); return; }
      case "veh.fuel.buy": {
        const fctx = { ...ctx, fc: FUEL_CFG, dcfg: DEAL_CFG, locks: this.fuelLocks(room), currency: DEAL_CFG.currency };
        const lockSnap = [...fctx.locks.entries()];
        r = FUEL.buyFuel(fctx, msg); if (!r.ok) return bad(r);
        if (r.silent) { this.state(p); return; }
        this.onRollback(p, () => { r.rec.fuel = r.undo.prevFuel; fctx.locks.clear(); for (const [k, v] of lockSnap) fctx.locks.set(k, v); });
        await this.commit(room, p);
        room.vehDirty = true; await DL.saveRegistry(this.repo, room);
        this.result(p, true, r.message); this.state(p); this.pushVeh(room, p); this.pushVehNet(room);
        p.conn.send(JSON.stringify({ t: "vehres", op: "fuelbuy", ok: true, vid: r.rec.id, liters: r.liters, cost: r.cost, ...FUEL.fuelView(FUEL_CFG, r.rec) })); return;
      }
      default: return bad({ message: "طلب غير معروف", code: "bad_request" });
    }
  }
  sendGround(room) {
    for (const q of room.players.values()) q.conn.send(JSON.stringify(groundFor(room.players.values(), q.userId)));
  }
  sendLogs(p) {
    p.conn.send(JSON.stringify({ t: "logs.carry", logs: p.extra.logs ?? [] }));
  }
  // المنشار يأخذ من اليدين أولاً، ثم من خشب الحقيبة القديم
  async feedFromHands(room, p, msg) {
    const hands = p.extra.logs ?? [];
    await this.buildOp(room, p, msg, hands);
    this.sendLogs(p);
  }
  async buildOp(room, p, msg, hands = []) {
    const now = Date.now();
    const yard = (room.buildYard ??= BUILD.newYard()), stock = (room.buildStock ??= BUILD.newStock());
    if (BUILD.tick(p.extra, now).length) p.dirty = true;                                         // محاكاة المناشير قبل أي عملية
    yard.sync(BUILD.cfg, p.userId, BUILD.buildOf(p.extra).goods);
    if (msg.t === "build.checkout") {
      const k = BUILD.kioskWorld();
      if (Math.hypot(p.x - k.x, p.z - k.z) > BUILD_CFG.site.range) return this.result(p, false, "اقترب من جهاز المتجر لإتمام الشراء", "far");
    }
    const n = hands.length, had = p.inv.wood ?? 0;       // جذوع اليدين تُضاف لنسخة العمل فقط، لا لحقيبة اللاعب
    const w = { money: p.money, inv: n ? { ...p.inv, wood: had + n } : { ...p.inv }, build: structuredClone(BUILD.buildOf(p.extra)), pos: { x: p.x, z: p.z }, yard,
      inOwnPlot: (x, z) => farmZoneOf(room, p, x, z) === "farm", blockedAt: (x, z) => farmBlockedAt(room, p, x, z) };
    const txStock = { ...stock, take: (id, q) => { stock.take(id, q); this.onRollback(p, () => stock.give(id, q)); } };
    const r = BUILD.handle(msg, w, this.txMarket(room, p), txStock, now);
    if (!r.ok) { if (r.code === "dup") pushBuild(room, p); return this.result(p, false, r.message, r.code); }
    if (n) {                                              // المنشار يأخذ من اليدين أولاً ثم من خشب الحقيبة
      const used = had + n - (w.inv.wood ?? 0), fromHands = Math.min(n, used), left = had - (used - fromHands);
      p.extra.logs = hands.slice(fromHands);
      if (left > 0) w.inv.wood = left; else delete w.inv.wood;
    }
    p.money = w.money; p.inv = w.inv; p.extra.build = w.build;
    yard.sync(BUILD.cfg, p.userId, w.build.goods);
    room.buildDirty = true;
    if (!r.silent) {
      await this.commit(room, p);
      this.result(p, true, r.message);
    }
    this.state(p);
    pushBuild(room, p);
  }
  async storeOp(room, p, msg) {
    if (p.extra.farm?.boxes?.some((b) => b.carried) && /^store\.(chop|takeLog)/.test(msg.t)) return this.result(p, false, "ضع ما تحمله أولاً");
    if (msg.t === "store.cargo") {
      const rec = (await this.regOf(room)).v[msg.vid], mine = rec && !DL.ownRec({ cfg: DEAL_CFG, reg: await this.regOf(room), p }, msg.vid).err;
      msg = { t: msg.t, act: msg.act, _veh: mine ? rec : null, _driven: !!(mine && this.vehDriver(room, rec.id)), _blocked: (x, z) => this.vehBlockedAt(x, z) };
    }
    if (msg.t === "store.box" && msg.act === "pour") {
      const reg = await this.regOf(room), mine = !DL.ownRec({ cfg: DEAL_CFG, reg, p }, msg.vid).err, rec = mine ? reg.v[msg.vid] : null;
      msg = { t: msg.t, act: msg.act, box: msg.box, rid: msg.rid, _veh: rec, _driven: !!(rec && this.vehDriver(room, rec.id)) };
    } else if (msg.t === "store.box") { delete msg._veh; }
    if (msg.t === "store.grab" && p.driving) return this.result(p, false, "انزل من المركبة أولاً");
    if (p.extra.logs?.length && /^store\.(chop|shoot|butcher|grab|milk(?!.*sell)|shear)/i.test(msg.t)) return this.result(p, false, "أفلت الجذوع أولاً");
    if (msg.t === "store.chop" || msg.t === "store.takeLog" || msg.t === "store.dropLogs") {
      await ensureTrees(this.repo, room);
      const r = await treeOp(msg, p, room, { undo: (fn) => this.onRollback(p, fn), repo: this.repo, trees: TREES, radius: (t) => TREE_INFO[t].radius, addItem });
      if (!r.ok) return this.result(p, false, r.message);
      if (r.silent) return;
      if (msg.t !== "store.chop") { await this.commit(room, p); await r.after?.(); this.state(p); this.sendLogs(p); }
      this.result(p, true, r.message);
      for (const o of room.players.values()) o.conn.send(treeMsg(room, r.fell));
      return;
    }
    const shop = STORE_SHOP;
    if (STORE.tick(p.extra, Date.now()).some((e) => !e.t.endsWith("_blocked"))) p.dirty = true;                 // محاكاة الزمن (نمو وتكاثر وبيض) قبل أي عملية
    if (msg.t === "store.debugGrant") { // للاختبارات فقط: لا يعمل إلا مع STORE_DEBUG=1
      if (process.env.STORE_DEBUG !== "1") return this.result(p, false, "\u063A\u064A\u0631 \u0645\u062A\u0627\u062D", "bad_request");
      if (typeof msg.item === "string" && Object.hasOwn(ITEMS, msg.item) && Number.isInteger(msg.qty) && msg.qty > 0 && msg.qty <= 999 && addItem(p.inv, msg.item, msg.qty)) { await this.commit(room, p); this.state(p); }
      return;
    }
    const sellPhysical = msg.t === "store.sellPut" || msg.t === "store.sellRemove";
    if (msg.t === "store.sync") { pushStore(room, p); return; }
    if (sellPhysical ? !inRect(STORE_SELL_RECT, p.x, p.z) : !FARM_OBJ_OPS.has(msg.t) && Math.hypot(p.x - shop.x, p.z - shop.z) > (msg.t === "store.claim" ? 30 : STORE_LAYOUT.range)) return this.result(p, false, sellPhysical ? "\u0627\u0630\u0647\u0628 \u0625\u0644\u0649 \u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0628\u064A\u0639" : "\u0627\u0628\u062A\u0639\u062F\u062A \u0639\u0646 \u0627\u0644\u0645\u062A\u062C\u0631", "far");
    const w = { money: p.money, inv: { ...p.inv }, farm: structuredClone(STORE.farmOf(p.extra)), pos: { x: p.x, z: p.z }, zoneOf: (x, z) => farmZoneOf(room, p, x, z), blockedAt: (x, z) => farmBlockedAt(room, p, x, z), lineBlocked: (a, b) => shotBlocked(room, a, b) };
    if (msg.t === "store.checkout") msg = { ...msg, toPickup: true }; // المشتريات تظهر في منطقة الاستلام
    const pourInto = msg.t === "store.box" && msg.act === "pour" ? msg._veh : null;
    if (pourInto) { const prior = structuredClone(pourInto); this.onRollback(p, () => Object.assign(pourInto, prior)); }
    const r = STORE.handle(msg, w, shop, this.txMarket(room, p));
    if (r.ok && r.fx) p.conn.send(JSON.stringify({ t: "fx", ...r.fx }));
    if (/^store\.(box|dropTool|grabTool)$/.test(msg.t)) setTimeout(() => this.sendGround(room), 60);
    if (!r.ok) return this.result(p, false, r.message, r.code);
    p.money = w.money;
    p.inv = w.inv;
    p.extra.farm = w.farm;
    if (msg.t === "store.milk" || msg.t === "store.shear") { p.milkUntil = Date.now() + (msg.t === "store.shear" ? 2300 : 1200); p.milkYaw = Number.isFinite(msg.yaw) ? msg.yaw : null; }   // ليرى بقية اللاعبين وضعية الحلب
    if (r.silent && r.dirty) p.dirty = true;
    if (!r.silent || pourInto) await this.commit(room, p);
    if (pourInto) await DL.saveRegistry(this.repo, room);     // اللاعب أولاً ثم المركبة: لا يتضاعف الوقود
    if (!r.silent) this.result(p, true, r.message);
    this.state(p);
    p.conn.send(JSON.stringify({ t: "store", shop: shop.id, name: shop.name, ...STORE.listing(shop, w, room.market) }));
    if (room.players.size > 1) pushFarms(room);
  }
  async plotOp(room, p, msg) {
    const id = typeof msg.id === "string" ? msg.id : "";
    const plot = allPlots().get(id);
    if (!plot) return this.result(p, false, "\u0627\u0644\u0642\u0637\u0639\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629", "no_plot");
    const near = PG_dist(PG_prep(plot), p.x, p.z) <= PLOT_NEAR_MARGIN;
    if (!near) return this.result(p, false, "\u0627\u0642\u062A\u0631\u0628 \u0645\u0646 \u0627\u0644\u0642\u0637\u0639\u0629 \u0623\u0648\u0644\u0627\u064B", "far");
    const owner = room.plots.get(id);
    if (msg.t === "plot.buy") {
      if (owner) return this.result(p, false, "\u0627\u0644\u0642\u0637\u0639\u0629 \u0645\u0645\u0644\u0648\u0643\u0629 \u0644\u0640 " + owner.ownerName, "taken");
      if (!room.world.settings.allowBuild) return this.result(p, false, "\u0634\u0631\u0627\u0621 \u0627\u0644\u0623\u0631\u0627\u0636\u064A \u0645\u063A\u0644\u0642 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0639\u0627\u0644\u0645", "closed");
      const mine = [...room.plots.values()].filter((o) => o.ownerId === p.userId).length;
      if (mine >= MAX_PLOTS_PER_PLAYER) return this.result(p, false, `\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 ${MAX_PLOTS_PER_PLAYER} \u0642\u0637\u0639 \u0644\u0643\u0644 \u0644\u0627\u0639\u0628`, "limit");
      if (p.money < plot.price) return this.result(p, false, "\u0631\u0635\u064A\u062F\u0643 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D", "money");
      const claimed = await this.orderedSave(p, async () => {
        const save = this.snapshot(p);
        save.data.money = p.money - plot.price;
        const done = await this.repo.claimPlot(room.world.id, id, p.userId, save);
        if (done) p.money -= plot.price;
        return done;
      });
      if (!claimed) {
        const o = (await this.repo.loadPlots(room.world.id)).find((r) => r.id === id);
        if (o) room.plots.set(id, { ownerId: o.ownerId, ownerName: o.ownerName });
        return this.result(p, false, "\u0633\u0628\u0642\u0643 \u0644\u0627\u0639\u0628 \u0622\u062E\u0631 \u0625\u0644\u0649 \u0647\u0630\u0647 \u0627\u0644\u0642\u0637\u0639\u0629", "taken");
      }
      room.plots.set(id, { ownerId: p.userId, ownerName: p.name });
      this.sendAll(room, { t: "plot", id, ownerId: p.userId, ownerName: p.name });
      this.result(p, true, `\u0627\u0634\u062A\u0631\u064A\u062A \u0627\u0644\u0623\u0631\u0636 \u0628\u0640 ${plot.price} \u062F\u064A\u0646\u0627\u0631`);
      this.state(p);
    } else {
      if (!owner || owner.ownerId !== p.userId) return this.result(p, false, "\u0644\u0633\u062A \u0645\u0627\u0644\u0643 \u0647\u0630\u0647 \u0627\u0644\u0642\u0637\u0639\u0629", "not_owner");
      const zone = PG_prep(plot);
      const left = propertyOnPlot({ inside: (x, z) => PG_dist(zone, x, z) === 0, extra: p.extra, geo: BOOK.geo, layout: STORE_LAYOUT });
      if (left.length) return this.result(p, false, describeProperty(left), "occupied");
      const refund = Math.floor(plot.price * PLOT_SELL_REFUND);
      const released = await this.orderedSave(p, async () => {
        const save = this.snapshot(p);
        save.data.money = p.money + refund;
        const done = await this.repo.releasePlot(room.world.id, id, p.userId, save);
        if (done) p.money += refund;
        return done;
      });
      if (!released) return this.result(p, false, "\u062A\u0639\u0630\u0651\u0631 \u0628\u064A\u0639 \u0627\u0644\u0642\u0637\u0639\u0629", "failed");
      room.plots.delete(id);
      this.sendAll(room, { t: "plot", id, ownerId: null, ownerName: null });
      this.result(p, true, `\u0628\u0639\u062A \u0627\u0644\u0623\u0631\u0636 \u0648\u0627\u0633\u062A\u0644\u0645\u062A ${refund} \u062F\u064A\u0646\u0627\u0631`);
      this.state(p);
    }
  }
  sendAll(room, obj, except) {
    const text = JSON.stringify(obj);
    for (const o of room.players.values()) if (o !== except) o.conn.send(text);
  }
  broadcastSnaps() {
    for (const room of this.rooms.values()) {
      if (room.players.size < 2) continue;
      const all = [...room.players.values()];
      // يُبنى سجل كل لاعب ونصّه مرة واحدة للغرفة (بدل مرة لكل مستلم)
      const entry = (o) => [o.userId, +o.x.toFixed(2), +o.y.toFixed(2), +o.z.toFixed(2), ...((o.state === "idle" || o.state === "bend") && o.milkUntil > Date.now() ? [+(o.milkYaw ?? o.yaw).toFixed(2), "milk"] : [+o.yaw.toFixed(2), o.extra?.logs?.length ? o.state + "+log" + o.extra.logs.length : buildCarrySuffix(o) ? o.state + buildCarrySuffix(o) : o.extra?.farm?.boxes?.some((b) => b.carried) ? o.state + "+" + o.extra.farm.boxes.find((b) => b.carried).type : o.extra?.farm?.hand === "pistol" ? o.state + "+pistol" : o.extra?.farm?.hand === "axe" ? (o.chopUntil > Date.now() ? "chop" : o.state) + "+axe" : o.state])];
      const snaps = all.map((o) => JSON.stringify(entry(o)));
      const drags = all.map((o) => o.extra?.farm?.held ? JSON.stringify([o.extra.farm.held, +o.x.toFixed(2), +o.z.toFixed(2)]) : "");
      all.forEach((p, i) => {
        p.conn.send('{"t":"snap","p":[' + snaps.filter((_, j) => j !== i).join(",") + "]}");
        const drag = drags.filter((d, j) => d && j !== i);
        if (drag.length) p.conn.send('{"t":"drag","list":[' + drag.join(",") + "]}");
      });
    }
  }
  // شراء/بيع الأرض يكتب سجل اللاعب: يدخل في ترتيب حفظه نفسه، ويتوقف الحفظ الدوري أثناءه كي لا يكتب رصيداً قديماً فوق الجديد
  async orderedSave(p, write) {
    p.holdSave = true;
    try {
      const job = (p.saving ?? Promise.resolve()).catch(() => {}).then(write);
      p.saving = job.catch(() => {});
      return await job;
    } finally { p.holdSave = false; }
  }
  async savePlayer(room, p) {
    p.dirty = false;
    const snap = structuredClone(this.snapshot(p));
    p.saving = (p.saving ?? Promise.resolve()).catch(() => {}).then(() => this.repo.savePlayer(room.world.id, p.userId, snap)).catch((e) => { p.dirty = true; throw e; });
    return p.saving;
  }
  snapshot(p) {
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, data: { ...p.extra, money: p.money, inv: p.inv }, updatedAt: Date.now() };
  }
  async saveAll() {
    const todo = [];
    for (const room of this.rooms.values()) for (const p of room.players.values()) if (p.dirty && !p.holdSave) todo.push([room, p]);
    for (let i = 0; i < todo.length; i += 6)          // دفعات متوازية (أقل من سعة مجمّع الاتصالات 8)
      await Promise.all(todo.slice(i, i + 6).map(([room, p]) => this.savePlayer(room, p).catch((e) => console.error("save failed", e))));
  }
  leaving = /* @__PURE__ */ new Map();
  async leave(room, p) {
    if (p.replaced) return;
    const key = room.world.id + ":" + p.userId;
    const job = this.finishLeave(room, p);
    this.leaving.set(key, job);
    try { await job; } finally { if (this.leaving.get(key) === job) this.leaving.delete(key); }
  }
  async sessionLeave(room, p) {
    const send = (o) => { try { p.conn.send(JSON.stringify(o)); } catch {} };
    try {
      await this.vehLeave(room, p);                                   // السائق ينزل في مكان آمن والمحرك يُطفأ
      await this.savePlayer(room, p);                                 // الموقع والحالة والممتلكات والمزرعة والحيوانات والمخزون
      if (room.veh) await DL.saveRegistry(this.repo, room);           // المركبات والوقود
      this.state(p);
      send({ t: "leave.ok" });
    } catch (e) {
      console.error("session.leave save failed", e);
      p.dirty = true;
      send({ t: "leave.fail", message: "\u062A\u0639\u0630\u0651\u0631 \u062D\u0641\u0638 \u0628\u064A\u0627\u0646\u0627\u062A\u0643" });
    }
  }
  async finishLeave(room, p) {
    if (room.players.get(p.userId) === p) {
      room.players.delete(p.userId);
      this.sendAll(room, { t: "leave", id: p.userId });
      this.sendGround(room);
      pushFarms(room);
      room.buildYard?.release(p.userId); room.buildDirty = true;
    }
    await p.chain;
    try { await this.vehLeave(room, p); } catch (e) { console.error("veh leave failed", e); }
    await this.savePlayer(room, p).catch((e) => console.error("save failed", e));
    if (room.veh && room.players.size === 0 && room.vehDirty) await DL.saveRegistry(this.repo, room);
    this.dropIfEmpty(room);
  }
  dropIfEmpty(room) {
    if (room.players.size === 0 && !room.pending && this.rooms.get(room.world.id) === room) this.rooms.delete(room.world.id);
  }
  /** طرد لاعب متصل (من واجهة الإدارة). */
  kick(worldId, userId, reason) {
    const p = this.rooms.get(worldId)?.players.get(userId);
    if (!p) return;
    p.conn.send(JSON.stringify({ t: "kicked", reason }));
    p.conn.close(4004, reason);
  }
  /** يحدّث إعدادات عالم قيد التشغيل (مثل الحد الأقصى للاعبين). */
  refreshWorld(w) {
    const r = this.rooms.get(w.id);
    if (r) r.world = w;
  }
  async shutdown() {
    for (const t of this.timers) clearInterval(t);
    for (const room of this.rooms.values()) {
      for (const p of room.players.values()) {
        try { await this.vehLeave(room, p); } catch (e) { console.error("veh shutdown failed", e); }      // السائق ينزل والمحرك يُطفأ قبل الحفظ
        await this.savePlayer(room, p).catch(() => {
        });
        p.conn.close(1001, "shutdown");
      }
      if (room.veh) await DL.saveRegistry(this.repo, room).catch(() => {});      // آخر مواضع المركبات ومستوى الوقود
    }
  }
};

// server/src/http.ts
import { createServer } from "node:http";
import { groundFor } from "./ground_view.mjs";
import { installAdmin } from "./admin_system.mjs";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { extname, join, normalize, resolve } from "node:path";

// server/src/worlds.ts
import { randomBytes as randomBytes2, randomUUID as randomUUID2 } from "node:crypto";
var DEFAULT_MAX_PLAYERS = 20;
var MAX_OWNED_WORLDS = 5;
var NAME_RE2 = /^[\p{L}\p{N}_ \-]{3,30}$/u;
var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var makeCode = () => Array.from(randomBytes2(8), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
var forbid = (m = "\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621") => new AuthError("forbidden", m, 403);
function sanitizeSettings(input, base) {
  const o = input ?? {};
  const s = { ...base };
  if (typeof o.pvp === "boolean") s.pvp = o.pvp;
  if (typeof o.allowBuild === "boolean") s.allowBuild = o.allowBuild;
  if (typeof o.allowEnter === "boolean") s.allowEnter = o.allowEnter;
  if (typeof o.voice === "boolean") s.voice = o.voice;
  if (o.maxPlayers !== void 0) {
    const n = Number(o.maxPlayers);
    if (!Number.isInteger(n) || n < 1 || n > 100) throw new AuthError("bad_settings", "\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 \u0644\u0644\u0627\u0639\u0628\u064A\u0646 \u0628\u064A\u0646 1 \u0648100");
    s.maxPlayers = n;
  }
  return s;
}
var WorldService = class {
  repo;
  constructor(repo2) {
    this.repo = repo2;
  }
  async create(user, name, privacy, settings) {
    if (typeof name !== "string" || !NAME_RE2.test(name.trim())) throw new AuthError("bad_name", "\u0627\u0633\u0645 \u0627\u0644\u0639\u0627\u0644\u0645 \u0645\u0646 3 \u0625\u0644\u0649 30 \u062D\u0631\u0641\u0627\u064B");
    if (privacy !== "invite" && privacy !== "open") throw new AuthError("bad_privacy", "\u0646\u0648\u0639 \u0627\u0644\u062E\u0635\u0648\u0635\u064A\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
    if (await this.repo.countOwnedWorlds(user.id) >= MAX_OWNED_WORLDS) throw new AuthError("limit", `\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 ${MAX_OWNED_WORLDS} \u0639\u0648\u0627\u0644\u0645 \u0644\u0643\u0644 \u062D\u0633\u0627\u0628`, 409);
    const w = {
      id: randomUUID2(),
      name: name.trim(),
      ownerId: user.id,
      privacy,
      inviteCode: makeCode(),
      createdAt: Date.now(),
      settings: sanitizeSettings(settings, { maxPlayers: DEFAULT_MAX_PLAYERS, pvp: false, allowBuild: true, allowEnter: true })
    };
    await this.repo.createWorld(w);
    await this.repo.addMember(w.id, user.id, "owner");
    return w;
  }
  /** الانضمام برمز الدعوة أو بمعرّف عالم مفتوح. */
  async join(user, ref) {
    let w = null;
    if (typeof ref.code === "string") w = await this.repo.worldByCode(ref.code.trim().toUpperCase());
    else if (typeof ref.worldId === "string") {
      w = await this.repo.worldById(ref.worldId);
      if (w && w.privacy !== "open") w = null;
    }
    if (!w) throw new AuthError("not_found", "\u0627\u0644\u0639\u0627\u0644\u0645 \u0623\u0648 \u0631\u0645\u0632 \u0627\u0644\u062F\u0639\u0648\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D", 404);
    if (await this.repo.isBanned(w.id, user.id)) throw forbid("\u062A\u0645 \u062D\u0638\u0631\u0643 \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u0639\u0627\u0644\u0645");
    if (!await this.repo.member(w.id, user.id)) await this.repo.addMember(w.id, user.id, "member");
    return w;
  }
  async need(worldId, user, roles) {
    const world = await this.repo.worldById(worldId);
    const m = world ? await this.repo.member(worldId, user.id) : null;
    if (!world || !m) throw new AuthError("not_found", "\u0627\u0644\u0639\u0627\u0644\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", 404);
    if (!roles.includes(m.role)) throw forbid();
    return { world, role: m.role };
  }
  async members(worldId, user) {
    await this.need(worldId, user, ["owner", "mod", "member"]);
    return this.repo.members(worldId);
  }
  async update(worldId, user, patch) {
    const { world } = await this.need(worldId, user, ["owner"]);
    const upd = {};
    if (patch.name !== void 0) {
      if (typeof patch.name !== "string" || !NAME_RE2.test(patch.name.trim())) throw new AuthError("bad_name", "\u0627\u0633\u0645 \u0627\u0644\u0639\u0627\u0644\u0645 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
      upd.name = patch.name.trim();
    }
    if (patch.privacy !== void 0) {
      if (patch.privacy !== "invite" && patch.privacy !== "open") throw new AuthError("bad_privacy", "\u0646\u0648\u0639 \u0627\u0644\u062E\u0635\u0648\u0635\u064A\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
      upd.privacy = patch.privacy;
    }
    if (patch.settings !== void 0) upd.settings = sanitizeSettings(patch.settings, world.settings);
    await this.repo.updateWorld(worldId, upd);
    return { ...world, ...upd };
  }
  async regenerateCode(worldId, user) {
    await this.need(worldId, user, ["owner"]);
    const code = makeCode();
    await this.repo.updateWorld(worldId, { inviteCode: code });
    return code;
  }
  async setRole(worldId, user, targetId, role) {
    await this.need(worldId, user, ["owner"]);
    if (role !== "mod" && role !== "member") throw new AuthError("bad_role", "\u0627\u0644\u062F\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
    const t = await this.repo.member(worldId, targetId);
    if (!t) throw new AuthError("not_found", "\u0627\u0644\u0639\u0636\u0648 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", 404);
    if (t.role === "owner") throw forbid("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u062F\u0648\u0631 \u0645\u0627\u0644\u0643 \u0627\u0644\u0639\u0627\u0644\u0645");
    await this.repo.setRole(worldId, targetId, role);
  }
  /** طرد/حظر: المالك على الجميع، والمشرف على الأعضاء العاديين فقط. */
  async removeMember(worldId, user, targetId, ban) {
    const { role } = await this.need(worldId, user, ["owner", "mod"]);
    if (targetId === user.id) throw forbid("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u0637\u0631\u062F \u0646\u0641\u0633\u0643");
    const t = await this.repo.member(worldId, targetId);
    if (!t) throw new AuthError("not_found", "\u0627\u0644\u0639\u0636\u0648 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", 404);
    if (t.role === "owner" || t.role === "mod" && role !== "owner") throw forbid("\u0644\u0627 \u062A\u0633\u062A\u0637\u064A\u0639 \u0637\u0631\u062F \u0647\u0630\u0627 \u0627\u0644\u0639\u0636\u0648");
    if (ban) await this.repo.ban(worldId, targetId);
    else await this.repo.removeMember(worldId, targetId);
  }
};

// server/src/http.ts
var MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".glb": "model/gltf-binary", ".webp": "image/webp", ".bin": "application/octet-stream", ".r16": "application/octet-stream" };
function createApp(repo2, game2, staticDir2, opts = {}) {
  const auth = new AuthService(repo2), worlds = new WorldService(repo2);
  const authLimit = new RateLimiter(opts.authAttempts ?? 12, 5 * 60 * 1e3);
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const readBody = (req) => new Promise((ok, bad) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 16384) {
        bad(new AuthError("too_large", "\u0627\u0644\u0637\u0644\u0628 \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B", 413));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        const t = Buffer.concat(chunks).toString("utf8");
        ok(t ? JSON.parse(t) : {});
      } catch {
        bad(new AuthError("bad_json", "\u0635\u064A\u063A\u0629 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"));
      }
    });
    req.on("error", bad);
  });
  const ipOf = (req) => clientIp(req.headers, req.socket.remoteAddress);
  const failLimit = new RateLimiter(opts.accountFailures ?? 20, 15 * 60 * 1e3);
  const bearer = (req) => {
    const h = req.headers.authorization;
    return h?.startsWith("Bearer ") ? h.slice(7) : null;
  };
  const adminApi = installAdmin(repo2, game2, auth);
  const requireUser = async (req) => {
    const u = await auth.userFromToken(bearer(req));
    if (!u) throw new AuthError("auth", "\u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0623\u0648\u0644\u0627\u064B", 401);
    return u;
  };
  const worldView = (w, extra = {}, includeCode = false) => ({
    id: w.id,
    name: w.name,
    privacy: w.privacy,
    settings: w.settings,
    online: game2.online(w.id),
    ...includeCode ? { inviteCode: w.inviteCode } : {},
    ...extra
  });
  async function api(req, res, path) {
    const method = req.method ?? "GET";
    let m;
    if (path === "/api/register" && method === "POST") {
      if (!authLimit.allow("reg:" + ipOf(req))) throw new AuthError("rate", "\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u062D\u0627\u0648\u0644 \u0628\u0639\u062F \u0642\u0644\u064A\u0644", 429);
      const b = await readBody(req);
      return json(res, 201, await auth.register(b.email, b.password, b.name, b.appearance));
    }
    if (path === "/api/login" && method === "POST") {
      if (!authLimit.allow("login:" + ipOf(req))) throw new AuthError("rate", "\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u062D\u0627\u0648\u0644 \u0628\u0639\u062F \u0642\u0644\u064A\u0644", 429);
      const b = await readBody(req);
      // حد ثانٍ لكل حساب: يبقى فعالاً حتى لو غيّر المهاجم عنوانه
      const acct = "acct:" + String(b.email ?? "").trim().toLowerCase().slice(0, 254);
      if (failLimit.full(acct)) throw new AuthError("rate", "محاولات كثيرة، حاول بعد قليل", 429);
      try { return json(res, 200, await auth.login(b.email, b.password)); }
      catch (e) { if (e instanceof AuthError) failLimit.allow(acct); throw e; }
    }
    if (path === "/api/logout" && method === "POST") {
      const t = bearer(req);
      if (t) await auth.logout(t);
      return json(res, 200, { ok: true });
    }
    const user = await requireUser(req);
    if (await adminApi(req, res, path, user, readBody, json)) return;
    if (path === "/api/me" && method === "GET") return json(res, 200, { user: publicUser(user) });
    if (path === "/api/me" && method === "PATCH") {
      const b = await readBody(req);
      const a = validateAppearance(b.appearance);
      await repo2.updateAppearance(user.id, a);
      return json(res, 200, { user: publicUser({ ...user, appearance: a }) });
    }
    if (path === "/api/worlds" && method === "GET") {
      const list2 = await repo2.worldsOfUser(user.id);
      const out = list2.map((w) => worldView(w, { role: w.role }, w.role !== "member"));
      if (isAdminUser(user)) {                               // المدير يرى كل العوالم، دون رموز دعوة عوالم غيره
        const mine = new Set(list2.map((w) => w.id));
        for (const w of await repo2.allWorlds()) if (!mine.has(w.id)) out.push(worldView(w, { role: "member" }));
      }
      return json(res, 200, { worlds: out });
    }
    if (path === "/api/worlds" && method === "POST") {
      const b = await readBody(req);
      const w = await worlds.create(user, b.name, b.privacy, b.settings);
      return json(res, 201, { world: worldView(w, { role: "owner" }, true) });
    }
    if (path === "/api/worlds/public" && method === "GET") {
      return json(res, 200, { worlds: (await repo2.publicWorlds(50)).map((w) => worldView(w)) });
    }
    if (path === "/api/worlds/join" && method === "POST") {
      const b = await readBody(req);
      const w = await worlds.join(user, { code: b.code, worldId: b.worldId });
      const mem = await repo2.member(w.id, user.id);
      return json(res, 200, { world: worldView(w, { role: mem?.role }, mem?.role !== "member") });
    }
    if (m = path.match(/^\/api\/worlds\/([0-9a-f-]{36})(?:\/(.*))?$/)) {
      const id = m[1], rest = m[2] ?? "";
      if (rest === "" && method === "PATCH") {
        const b = await readBody(req);
        const w = await worlds.update(id, user, b);
        game2.refreshWorld(w);
        return json(res, 200, { world: worldView(w, {}, true) });
      }
      if (rest === "members" && method === "GET") return json(res, 200, { members: (await worlds.members(id, user)).map((x) => ({ userId: x.userId, name: x.name, role: x.role })) });
      if (rest === "code" && method === "POST") return json(res, 200, { inviteCode: await worlds.regenerateCode(id, user) });
      let r;
      if ((r = rest.match(/^role\/([0-9a-f-]{36})$/)) && method === "POST") {
        const b = await readBody(req);
        await worlds.setRole(id, user, r[1], b.role);
        return json(res, 200, { ok: true });
      }
      if ((r = rest.match(/^(kick|ban)\/([0-9a-f-]{36})$/)) && method === "POST") {
        await worlds.removeMember(id, user, r[2], r[1] === "ban");
        game2.kick(id, r[2], r[1] === "ban" ? "banned" : "kicked");
        return json(res, 200, { ok: true });
      }
    }
    throw new AuthError("not_found", "\u0627\u0644\u0645\u0633\u0627\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", 404);
  }
  var GZ_TYPES = new Set([".json", ".js", ".html", ".css", ".svg", ".bin", ".r16", ".glb", ".webmanifest"]);
  var GZ_CACHE = new Map();
  function gzFor(file, data) {
    // compressed copy kept in memory (world files are static); re-built if the file changed
    let sig = data.length * 31;
    for (let i = 0; i < data.length; i += Math.max(1, data.length >> 6)) sig = (sig * 33 + data[i]) >>> 0;
    const c = GZ_CACHE.get(file);
    if (c && c.sig === sig) return c.buf;
    const buf = gzipSync(data, { level: 6 });
    GZ_CACHE.delete(file); GZ_CACHE.set(file, { sig, buf });
    let total = 0; for (const e of GZ_CACHE.values()) total += e.buf.length;
    for (const [k, e] of GZ_CACHE) { if (total <= 64 * 1024 * 1024) break; GZ_CACHE.delete(k); total -= e.buf.length; }   // سقف 64MB
    return buf;
  }
  // بصمة من المحتوى: لا تتغير بإعادة النشر ما دام الملف لم يتغير
  const etagFor = (data) => `W/"${data.length.toString(36)}-${createHash("sha1").update(data).digest("base64url")}"`;
  async function serveStatic(res, urlPath, req) {
    if (!staticDir2) {
      res.writeHead(404);
      res.end();
      return;
    }
    const root = resolve(staticDir2);
    let rel = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, "");
    if (rel === "/" || rel === "\\" || rel === ".") rel = "index.html";
    const file = resolve(join(root, rel));
    if (!isPublicPath(root, file)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const data = await readFile(file);
      const ext = extname(file);
      const headers = { "Content-Type": MIME[ext] ?? "application/octet-stream", "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600", "ETag": etagFor(data) };
      // الملف لم يتغير عند المتصفح: نرد 304 دون إعادة إرساله (توفير بيانات الهاتف)
      if (String(req?.headers["if-none-match"] ?? "").split(",").some((t) => t.trim() === headers.ETag)) {
        res.writeHead(304, { "Cache-Control": headers["Cache-Control"], "ETag": headers.ETag, ...(GZ_TYPES.has(ext) ? { "Vary": "Accept-Encoding" } : {}) });
        res.end();
        return;
      }
      if (req && GZ_TYPES.has(ext) && data.length > 1024 && /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) {
        const z = gzFor(file, data);
        res.writeHead(200, { ...headers, "Content-Encoding": "gzip", "Vary": "Accept-Encoding", "Content-Length": z.length });
        res.end(z);
        return;
      }
      res.writeHead(200, { ...headers, ...(GZ_TYPES.has(ext) ? { "Vary": "Accept-Encoding" } : {}) });
      res.end(data);
    } catch {
      try {
        const data = await readFile(join(root, "index.html"));
        res.writeHead(200, { "Content-Type": MIME[".html"] });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("not found");
      }
    }
  }
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (path === "/health") return json(res, 200, { ok: true });
    if (path.startsWith("/api/world/")) {
      // public, read-only world streaming data (identical for every player)
      let m;
      if (path === "/api/world/manifest") return json(res, 200, { v: 2, size: WORLD_HALF * 2, half: WORLD_HALF, tile: 256, tilesPerSide: 32, px: 4, tileSamples: 65, heightScale: HEIGHT_SCALE, coarse: "/world_height_coarse_513.r16", coarseStep: 16 });
      if ((m = path.match(/^\/api\/world\/h\/(\d+)\/(\d+)$/)) && HEIGHT_RAW) {
        const tx = +m[1], tz = +m[2];
        if (tx > 31 || tz > 31) { res.writeHead(404); res.end(); return; }
        const buf = heightTile(tx, tz), gz = /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
        const out = gz ? gzFor("tile:" + tz * 32 + tx, buf) : buf;
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "public, max-age=86400", "Vary": "Accept-Encoding", ...(gz ? { "Content-Encoding": "gzip" } : {}), "Content-Length": out.length });
        res.end(out);
        return;
      }
      res.writeHead(404); res.end(); return;
    }
    if (path.startsWith("/api/")) {
      api(req, res, path).catch((e) => {
        if (e instanceof AuthError) return json(res, e.status, { error: e.code, message: e.message });
        console.error("api error", e);
        json(res, 500, { error: "server", message: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645" });
      });
      return;
    }
    serveStatic(res, path, req).catch(() => {
      res.writeHead(500);
      res.end();
    });
  });
  return { server, auth, worlds };
}

// server/src/repo.ts
var MemoryRepo = class {
  users = /* @__PURE__ */ new Map();
  sessions = /* @__PURE__ */ new Map();
  worlds = /* @__PURE__ */ new Map();
  mem = /* @__PURE__ */ new Map();
  bans = /* @__PURE__ */ new Set();
  saves = /* @__PURE__ */ new Map();
  async init() {
  }
  async createUser(u) {
    for (const o of this.users.values()) if (o.email === u.email || o.name.toLowerCase() === u.name.toLowerCase()) return false;
    this.users.set(u.id, u);
    return true;
  }
  async userByEmail(e) {
    for (const u of this.users.values()) if (u.email === e) return u;
    return null;
  }
  async userById(id) {
    return this.users.get(id) ?? null;
  }
  async updateAppearance(id, a) {
    const u = this.users.get(id);
    if (u) u.appearance = a;
  }
  async createSession(h, userId, exp) {
    this.sessions.set(h, { userId, exp });
  }
  async sessionUser(h, now) {
    const s = this.sessions.get(h);
    return s && s.exp > now ? this.users.get(s.userId) ?? null : null;
  }
  async deleteSession(h) {
    this.sessions.delete(h);
  }
  async createWorld(w) {
    this.worlds.set(w.id, w);
  }
  async worldById(id) {
    return this.worlds.get(id) ?? null;
  }
  async worldByCode(c) {
    for (const w of this.worlds.values()) if (w.inviteCode === c) return w;
    return null;
  }
  async worldsOfUser(uid) {
    const out = [];
    for (const m of this.mem.values()) if (m.userId === uid) {
      const w = this.worlds.get(m.worldId);
      if (w) out.push({ ...w, role: m.role });
    }
    return out;
  }
  async allWorlds() {
    return [...this.worlds.values()];
  }
  async publicWorlds(limit) {
    return [...this.worlds.values()].filter((w) => w.privacy === "open").slice(0, limit);
  }
  async updateWorld(id, patch) {
    const w = this.worlds.get(id);
    if (w) Object.assign(w, patch);
  }
  async countOwnedWorlds(uid) {
    return [...this.worlds.values()].filter((w) => w.ownerId === uid).length;
  }
  async addMember(worldId, userId, role) {
    const u = this.users.get(userId);
    this.mem.set(worldId + ":" + userId, { worldId, userId, role, name: u?.name ?? "" });
  }
  async member(w, u) {
    return this.mem.get(w + ":" + u) ?? null;
  }
  async members(w) {
    return [...this.mem.values()].filter((m) => m.worldId === w);
  }
  async setRole(w, u, role) {
    const m = this.mem.get(w + ":" + u);
    if (m) m.role = role;
  }
  async removeMember(w, u) {
    this.mem.delete(w + ":" + u);
  }
  async ban(w, u) {
    this.bans.add(w + ":" + u);
    this.mem.delete(w + ":" + u);
  }
  async isBanned(w, u) {
    return this.bans.has(w + ":" + u);
  }
  async savePlayer(w, u, p) {
    this.saves.set(w + ":" + u, { ...p });
  }
  async loadPlayer(w, u) {
    const s = this.saves.get(w + ":" + u);
    return s ? { ...s, data: structuredClone(s.data) } : null;
  }
  plots = /* @__PURE__ */ new Map();
  // worldId:plotId -> ownerId
  async loadPlots(w) {
    const out = [];
    for (const [k, owner] of this.plots) if (k.startsWith(w + ":")) out.push({ id: k.slice(w.length + 1), ownerId: owner, ownerName: this.users.get(owner)?.name ?? "" });
    return out;
  }
  async claimPlot(w, id, u, save) {
    const k = w + ":" + id;
    if (this.plots.has(k)) return false;
    this.plots.set(k, u);
    this.saves.set(w + ":" + u, { ...save, data: structuredClone(save.data) });
    return true;
  }
  async releasePlot(w, id, u, save) {
    const k = w + ":" + id;
    if (this.plots.get(k) !== u) return false;
    this.plots.delete(k);
    this.saves.set(w + ":" + u, { ...save, data: structuredClone(save.data) });
    return true;
  }
};

// server/src/pgRepo.ts
var SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, name_lower text UNIQUE NOT NULL,
  pass_hash text NOT NULL, appearance jsonb NOT NULL, created_at bigint NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at bigint NOT NULL);
CREATE TABLE IF NOT EXISTS worlds (
  id uuid PRIMARY KEY, name text NOT NULL, owner_id uuid NOT NULL REFERENCES users(id), privacy text NOT NULL,
  invite_code text UNIQUE NOT NULL, settings jsonb NOT NULL, created_at bigint NOT NULL);
CREATE TABLE IF NOT EXISTS members (
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL, PRIMARY KEY (world_id, user_id));
CREATE TABLE IF NOT EXISTS bans (world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE, user_id uuid NOT NULL, PRIMARY KEY (world_id, user_id));
CREATE TABLE IF NOT EXISTS players (
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  x real NOT NULL, y real NOT NULL, z real NOT NULL, yaw real NOT NULL, data jsonb NOT NULL DEFAULT '{}', updated_at bigint NOT NULL,
  PRIMARY KEY (world_id, user_id));
CREATE TABLE IF NOT EXISTS plots (
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE, plot_id text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id), bought_at bigint NOT NULL, PRIMARY KEY (world_id, plot_id));
CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(expires_at);
`;
var toUser = (r) => ({ id: r.id, email: r.email, name: r.name, passHash: r.pass_hash, appearance: r.appearance, createdAt: Number(r.created_at) });
var toWorld = (r) => ({ id: r.id, name: r.name, ownerId: r.owner_id, privacy: r.privacy, inviteCode: r.invite_code, settings: r.settings, createdAt: Number(r.created_at) });
var PgRepo = class _PgRepo {
  pool;
  url;
  constructor(url) {
    this.url = url;
  }
  async init() {
    const name = "pg";
    let mod;
    try {
      mod = await import(name);
    } catch {
      throw new Error("\u062D\u0632\u0645\u0629 pg \u063A\u064A\u0631 \u0645\u062B\u0628\u062A\u0629\u061B \u0627\u062C\u0639\u0644 Build Command \u0641\u064A Render \u0647\u0648: npm install");
    }
    const Pool = (mod.default ?? mod).Pool;
    this.pool = new Pool({ ...dbConfig(this.url), max: 8 });
    // انقطاع اتصال خامل يطلق حدث error من المجمّع، وبلا معالج تتوقف عملية Node كلها
    this.pool.on("error", (e) => console.error("pg idle client error:", e.message));
    await this.pool.query(SCHEMA);
    // world layout v2 (8192x8192): plot ids/positions were regenerated, so old ownership rows are
    // released exactly once (guarded by layout_meta) instead of pointing at different land.
    await this.pool.query("CREATE TABLE IF NOT EXISTS layout_meta (k text PRIMARY KEY, v text NOT NULL)");
    const lm = await this.pool.query("SELECT v FROM layout_meta WHERE k='plots_layout'");
    if (!lm.rows[0] || lm.rows[0].v !== "v2-8192") {
      await this.pool.query("CREATE TABLE IF NOT EXISTS plots_backup_pre_v2 AS SELECT * FROM plots");   // نسخة للتراجع قبل الحذف
      const del = await this.pool.query("DELETE FROM plots");
      await this.pool.query("INSERT INTO layout_meta(k,v) VALUES('plots_layout','v2-8192') ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v");
      console.log("plots layout v2-8192: released " + del.rowCount + " old plot ownership rows");
    }
  }
  q(text, params = []) {
    return this.pool.query(text, params);
  }
  async createUser(u) {
    const r = await this.q(
      "INSERT INTO users(id,email,name,name_lower,pass_hash,appearance,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
      [u.id, u.email, u.name, u.name.toLowerCase(), u.passHash, JSON.stringify(u.appearance), u.createdAt]
    );
    return r.rowCount === 1;
  }
  async userByEmail(e) {
    const r = await this.q("SELECT * FROM users WHERE email=$1", [e]);
    return r.rows[0] ? toUser(r.rows[0]) : null;
  }
  async userById(id) {
    const r = await this.q("SELECT * FROM users WHERE id=$1", [id]);
    return r.rows[0] ? toUser(r.rows[0]) : null;
  }
  async updateAppearance(id, a) {
    await this.q("UPDATE users SET appearance=$2 WHERE id=$1", [id, JSON.stringify(a)]);
  }
  async createSession(h, userId, exp) {
    await this.q("INSERT INTO sessions VALUES($1,$2,$3)", [h, userId, exp]);
    await this.q("DELETE FROM sessions WHERE expires_at < $1", [Date.now()]);
  }
  async sessionUser(h, now) {
    const r = await this.q("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>$2", [h, now]);
    return r.rows[0] ? toUser(r.rows[0]) : null;
  }
  async deleteSession(h) {
    await this.q("DELETE FROM sessions WHERE token_hash=$1", [h]);
  }
  async createWorld(w) {
    await this.q("INSERT INTO worlds VALUES($1,$2,$3,$4,$5,$6,$7)", [w.id, w.name, w.ownerId, w.privacy, w.inviteCode, JSON.stringify(w.settings), w.createdAt]);
  }
  async worldById(id) {
    const r = await this.q("SELECT * FROM worlds WHERE id=$1", [id]);
    return r.rows[0] ? toWorld(r.rows[0]) : null;
  }
  async worldByCode(c) {
    const r = await this.q("SELECT * FROM worlds WHERE invite_code=$1", [c]);
    return r.rows[0] ? toWorld(r.rows[0]) : null;
  }
  async worldsOfUser(uid) {
    const r = await this.q("SELECT w.*, m.role FROM members m JOIN worlds w ON w.id=m.world_id WHERE m.user_id=$1 ORDER BY w.created_at", [uid]);
    return r.rows.map((x) => ({ ...toWorld(x), role: x.role }));
  }
  async allWorlds() {
    const r = await this.q("SELECT * FROM worlds ORDER BY created_at");
    return r.rows.map(toWorld);
  }
  async publicWorlds(limit) {
    const r = await this.q("SELECT * FROM worlds WHERE privacy='open' ORDER BY created_at DESC LIMIT $1", [limit]);
    return r.rows.map(toWorld);
  }
  async updateWorld(id, p) {
    if (p.name !== void 0) await this.q("UPDATE worlds SET name=$2 WHERE id=$1", [id, p.name]);
    if (p.privacy !== void 0) await this.q("UPDATE worlds SET privacy=$2 WHERE id=$1", [id, p.privacy]);
    if (p.inviteCode !== void 0) await this.q("UPDATE worlds SET invite_code=$2 WHERE id=$1", [id, p.inviteCode]);
    if (p.settings !== void 0) await this.q("UPDATE worlds SET settings=$2 WHERE id=$1", [id, JSON.stringify(p.settings)]);
  }
  async countOwnedWorlds(uid) {
    const r = await this.q("SELECT count(*)::int AS c FROM worlds WHERE owner_id=$1", [uid]);
    return r.rows[0].c;
  }
  async addMember(w, u, role) {
    await this.q("INSERT INTO members VALUES($1,$2,$3) ON CONFLICT (world_id,user_id) DO NOTHING", [w, u, role]);
  }
  async member(w, u) {
    const r = await this.q("SELECT m.*, u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.world_id=$1 AND m.user_id=$2", [w, u]);
    const x = r.rows[0];
    return x ? { worldId: x.world_id, userId: x.user_id, role: x.role, name: x.name } : null;
  }
  async members(w) {
    const r = await this.q("SELECT m.*, u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.world_id=$1", [w]);
    return r.rows.map((x) => ({ worldId: x.world_id, userId: x.user_id, role: x.role, name: x.name }));
  }
  async setRole(w, u, role) {
    await this.q("UPDATE members SET role=$3 WHERE world_id=$1 AND user_id=$2", [w, u, role]);
  }
  async removeMember(w, u) {
    await this.q("DELETE FROM members WHERE world_id=$1 AND user_id=$2", [w, u]);
  }
  async ban(w, u) {
    await this.removeMember(w, u);
    await this.q("INSERT INTO bans VALUES($1,$2) ON CONFLICT DO NOTHING", [w, u]);
  }
  async isBanned(w, u) {
    const r = await this.q("SELECT 1 FROM bans WHERE world_id=$1 AND user_id=$2", [w, u]);
    return r.rowCount > 0;
  }
  async savePlayer(w, u, p) {
    await this.q(`INSERT INTO players VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (world_id,user_id) DO UPDATE SET x=$3,y=$4,z=$5,yaw=$6,data=$7,updated_at=$8`, [w, u, p.x, p.y, p.z, p.yaw, JSON.stringify(p.data), p.updatedAt]);
  }
  async loadPlayer(w, u) {
    const r = await this.q("SELECT * FROM players WHERE world_id=$1 AND user_id=$2", [w, u]);
    const x = r.rows[0];
    return x ? { x: x.x, y: x.y, z: x.z, yaw: x.yaw, data: x.data ?? {}, updatedAt: Number(x.updated_at) } : null;
  }
  async loadPlots(w) {
    const r = await this.q("SELECT p.plot_id, p.owner_id, u.name FROM plots p JOIN users u ON u.id=p.owner_id WHERE p.world_id=$1", [w]);
    return r.rows.map((x) => ({ id: x.plot_id, ownerId: x.owner_id, ownerName: x.name }));
  }
  async tx(fn) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {
      });
      throw e;
    } finally {
      c.release();
    }
  }
  static SAVE = `INSERT INTO players VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (world_id,user_id) DO UPDATE SET x=$3,y=$4,z=$5,yaw=$6,data=$7,updated_at=$8`;
  async claimPlot(w, id, u, p) {
    return this.tx(async (c) => {
      const r = await c.query("INSERT INTO plots VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [w, id, u, Date.now()]);
      if (r.rowCount !== 1) return false;
      await c.query(_PgRepo.SAVE, [w, u, p.x, p.y, p.z, p.yaw, JSON.stringify(p.data), p.updatedAt]);
      return true;
    });
  }
  async releasePlot(w, id, u, p) {
    return this.tx(async (c) => {
      const r = await c.query("DELETE FROM plots WHERE world_id=$1 AND plot_id=$2 AND owner_id=$3", [w, id, u]);
      if (r.rowCount !== 1) return false;
      await c.query(_PgRepo.SAVE, [w, u, p.x, p.y, p.z, p.yaw, JSON.stringify(p.data), p.updatedAt]);
      return true;
    });
  }
};

// server/src/ws.ts
import { createHash as createHash2 } from "node:crypto";
var GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
var MAX_PAYLOAD = 16 * 1024;
function frame(opcode, payload) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([128 | opcode, n]);
  else if (n < 65536) head = Buffer.from([128 | opcode, 126, n >> 8, n & 255]);
  else { head = Buffer.alloc(10); head[0] = 128 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}
var Conn = class {
  onMessage = null;
  onClose = null;
  alive = true;
  closed = false;
  ip;
  buf = Buffer.alloc(0);
  frags = [];
  socket;
  constructor(socket, ip) {
    this.socket = socket;
    this.ip = ip;
    socket.on("data", (d) => this.onData(d));
    socket.on("close", () => this.finish());
    socket.on("error", () => this.finish());
  }
  finish() {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.();
  }
  send(text) {
    if (this.closed) return;
    try { this.socket.write(frame(1, Buffer.from(text))); }
    catch (e) { console.error("ws send failed", e); }      // خطأ في اتصال واحد لا يُسقط الخادم
  }
  ping() {
    if (!this.closed) this.socket.write(frame(9, Buffer.alloc(0)));
  }
  close(code = 1e3, reason = "") {
    if (this.closed) return;
    const r = Buffer.from(reason).subarray(0, 100);
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    this.socket.write(frame(8, p));
    this.socket.end();
    this.finish();
  }
  fail(code) {
    this.close(code);
    this.socket.destroy();
  }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (; ; ) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 128) !== 0, opcode = b0 & 15, masked = (b1 & 128) !== 0;
      let len = b1 & 127, off = 2;
      if (!masked) return this.fail(1002);
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) return this.fail(1009);
      if (len > MAX_PAYLOAD) return this.fail(1009);
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4);
      const payload = Buffer.from(this.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      if (opcode === 8) {
        this.close(1e3);
        return;
      }
      if (opcode === 9) {
        if (!this.closed) this.socket.write(frame(10, payload));
        continue;
      }
      if (opcode === 10) {
        this.alive = true;
        continue;
      }
      if (opcode === 1 || opcode === 0) {
        this.frags.push(payload);
        if (this.frags.reduce((s, f) => s + f.length, 0) > MAX_PAYLOAD) return this.fail(1009);
        if (fin) {
          const text = Buffer.concat(this.frags).toString("utf8");
          this.frags = [];
          this.alive = true;
          this.onMessage?.(text);
        }
      } else if (opcode !== 2) return this.fail(1003);
    }
  }
};
function attachWebSocket(server, path, onConnection) {
  const conns = /* @__PURE__ */ new Set();
  server.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    if (req.url?.split("?")[0] !== path || typeof key !== "string" || req.headers.upgrade?.toLowerCase() !== "websocket") {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const accept = createHash2("sha1").update(key + GUID).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r
Upgrade: websocket\r
Connection: Upgrade\r
Sec-WebSocket-Accept: ${accept}\r
\r
`);
    const fwd = req.headers["x-forwarded-for"];
    const ip = (typeof fwd === "string" ? fwd.split(",")[0].trim() : req.socket.remoteAddress) ?? "unknown";
    const c = new Conn(socket, ip);
    conns.add(c);
    const prev = c.onClose;
    void prev;
    socket.on("close", () => conns.delete(c));
    onConnection(c);
  });
  const timer = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) {
        c.close(1001, "timeout");
        conns.delete(c);
        continue;
      }
      c.alive = false;
      c.ping();
    }
  }, 2e4);
  timer.unref();
  return { closeAll() {
    clearInterval(timer);
    for (const c of conns) c.close(1001, "shutdown");
  } };
}

// server/src/loadData.ts
import { readFileSync } from "node:fs";
import { join as join2 } from "node:path";

// shared/worlddata.ts
function installWorld(f) {
  setWorldData({ height: f.height, zones: f.zones, trees: f.trees });
  setPlots(f.plots);
}

// server/src/loadData.ts
var ab = (p) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
function loadWorldFromDir(dir) {
  installWorld({
    height: ab(join2(dir, "world_height_2049.r16")),
    zones: ab(join2(dir, "world_zones_1024.bin")),
    trees: [1, 2, 3, 4, 5].map((i) => ab(join2(dir, `trees2_Tree_0${i}.bin`))),
    plots: JSON.parse(readFileSync(join2(dir, "world_plots_v2.json"), "utf-8"))
  });
}

// server/src/main.ts
var here = dirname(fileURLToPath(import.meta.url));
var port = Number(process.env.PORT ?? 8080);
var rawDb = process.env.DATABASE_URL?.trim();
var dbUrl = rawDb ? rawDb.match(/postgres(?:ql)?:\/\/[^\s'"]+/)?.[0] : void 0;
if (rawDb && !dbUrl) {
  console.error("\u062E\u0637\u0623: DATABASE_URL \u0644\u0627 \u064A\u0628\u062F\u0648 \u0631\u0627\u0628\u0637 PostgreSQL (\u064A\u062C\u0628 \u0623\u0646 \u064A\u0628\u062F\u0623 \u0628\u0640 postgresql://)");
  process.exit(1);
}
var repo;
if (dbUrl) repo = new PgRepo(dbUrl);
else {
  console.warn("\u062A\u062D\u0630\u064A\u0631: DATABASE_URL \u063A\u064A\u0631 \u0645\u0636\u0628\u0648\u0637\u060C \u0633\u064A\u064F\u0633\u062A\u062E\u062F\u0645 \u062A\u062E\u0632\u064A\u0646 \u0645\u0624\u0642\u062A \u0641\u064A \u0627\u0644\u0630\u0627\u0643\u0631\u0629 \u0648\u062A\u0636\u064A\u0639 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0639\u0646\u062F \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u062A\u0634\u063A\u064A\u0644!");
  repo = new MemoryRepo();
}
try {
  await repo.init();
} catch (e) {
  console.error("\u0641\u0634\u0644 \u062A\u0647\u064A\u0626\u0629 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A:", e instanceof Error ? e.message : e);
  console.error("\u062A\u062D\u0642\u0642 \u0645\u0646: 1) DATABASE_URL \u0635\u062D\u064A\u062D \u0648\u0643\u0627\u0645\u0644  2) \u0645\u0634\u0631\u0648\u0639 Neon \u064A\u0639\u0645\u0644  3) Build Command \u0647\u0648 npm install");
  process.exit(1);
}
var staticDir = process.env.STATIC_DIR ?? [join3(here, "public"), here, join3(here, "../../dist")].find((d) => existsSync(join3(d, "index.html"))) ?? null;
if (!staticDir) {
  console.error("\u062E\u0637\u0623: \u0644\u0645 \u0623\u062C\u062F \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0639\u0627\u0644\u0645 (world_height_1025.r16 ...) \u0628\u062C\u0627\u0646\u0628 server.mjs");
  process.exit(1);
}
try {
  loadWorldFromDir(staticDir);
} catch (e) {
  console.error("\u0641\u0634\u0644 \u062A\u062D\u0645\u064A\u0644 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0639\u0627\u0644\u0645:", e instanceof Error ? e.message : e);
  process.exit(1);
}
var game = new GameServer(repo, new AuthService(repo));
var app = createApp(repo, game, staticDir);
attachWebSocket(app.server, "/ws", (c) => game.handleConnection(c));
app.server.listen(port, () => console.log(`\u0627\u0644\u062E\u0627\u062F\u0645 \u064A\u0639\u0645\u0644 \u0639\u0644\u0649 \u0627\u0644\u0645\u0646\u0641\u0630 ${port} (static: ${staticDir ?? "\u0644\u0627 \u0634\u064A\u0621"})`));
process.on("unhandledRejection", (e) => console.error("unhandled rejection:", e));   // خطأ في عملية واحدة لا يُخرج كل اللاعبين
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, async () => {
    console.log("\u0625\u064A\u0642\u0627\u0641 \u0648\u062D\u0641\u0638 \u0627\u0644\u0644\u0627\u0639\u0628\u064A\u0646...");
    await game.shutdown();
    process.exit(0);
  });
}

// ما يحمله اللاعب من بضاعة متجر البناء كما يراه الآخرون: ألواح مرصوصة أو صندوق
function buildCarrySuffix(o) {
  const c = o.extra?.build?.goods?.filter((g) => g.loc === "carried");
  if (!c?.length) return "";
  const planks = c.filter((g) => String(g.item).startsWith("plank_single")).length;
  return planks ? "+planks" + Math.min(8, planks) : "+crate";
}
