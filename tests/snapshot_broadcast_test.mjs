// رسائل snap/drag: كل لاعب يستقبل الآخرين فقط، بالحالة الصحيحة. تُنفَّذ الدالة الحقيقية من server.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
const body = src.match(/\n  broadcastSnaps\(\) \{\n([\s\S]*?)\n  \}\n/)[1];
const run = new Function("buildCarrySuffix", body);
const mk = (id, extra = {}, state = "walk") => ({ userId: id, x: 1.234, y: 0, z: 2, yaw: 1, state, extra, out: [], get conn() { return { send: (m) => this.out.push(JSON.parse(m)) }; } });
const players = [mk("a"), mk("b", { logs: [1, 1] }), mk("c", { farm: { held: "cow1" } }), mk('d"\\', { farm: { hand: "pistol" } }, "idle")];
run.call({ rooms: new Map([["r", { players: new Map(players.map((p) => [p.userId, p])) }]]) }, () => "");
for (const p of players) assert.deepEqual(p.out[0].p.map((e) => e[0]), players.filter((o) => o !== p).map((o) => o.userId));
const seen = Object.fromEntries(players[0].out[0].p.map((e) => [e[0], e]));
assert.deepEqual(seen.b, ["b", 1.23, 0, 2, 1, "walk+log2"]);
assert.equal(seen['d"\\'][5], "idle+pistol");
assert.deepEqual(players[0].out[1], { t: "drag", list: [["cow1", 1.23, 2]] });
assert.equal(players[2].out.length, 1, "ممسك الحبل لا يستقبل سحبه هو");
console.log("  ✓ بث المواقع: المحتوى صحيح");
