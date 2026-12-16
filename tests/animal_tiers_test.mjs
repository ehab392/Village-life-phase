// Distance tiers of the animal client loop (extracted from store_client.js): near = every frame, medium = every 3rd,
// far = ~every 30th without animation, invisible = hidden and ~every 120th. No animal is ever removed or teleported.
import fs from "node:fs";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const S = fs.readFileSync("store_client.js", "utf8");
const a = S.indexOf("    const me = inv2(PG.pos.x, PG.pos.z), K ="), b = S.indexOf("  })(last);", a);
const body = S.slice(a, b);
function make(K) {
  const animals = new Map(); const PG = { pos: { x: 0, z: 0 } }; const win = { PG_AI_SCALE: K };
  const dists = [10, 60, 150, 400]; const log = dists.map(() => ({ mixer: 0, amb: 0, wool: 0, scale: 0, maxStep: 0, simTime: 0 }));
  dists.forEach((d, i) => animals.set("a" + i, { mixer: { update: (st) => { log[i].mixer++ } }, wrap: { position: { x: d, z: 0 }, visible: true, scale: { setScalar: () => { log[i].scale++ } } }, amb: {}, meta: {}, _i: i }));
  const tierCount = [0, 0, 0, 0], ticks = [0, 0, 0, 0];
  const fn = new Function("animals", "PG", "inv2", "window", "tierCount", "ticks", "updateWool", "ambientTick", "visualOf", "liveAge", "log",
    `let frame = 0; return (dt, now) => { ${body.replace(/ambientTick\(o, st, now\)/, "(ambientTick(o, st, now), log[o._i].maxStep = Math.max(log[o._i].maxStep, st), log[o._i].simTime += st)")} }`);
  const step = fn(animals, PG, (x, z) => ({ lx: x, lz: z }), win, tierCount, ticks, (o) => { log[o._i].wool++ }, (o) => { log[o._i].amb++ }, () => ({ scale: 1 }), () => 0, log);
  return { animals, step, log, tierCount, ticks };
}
let t = make(1); const FRAMES = 600; for (let f = 0; f < FRAMES; f++) t.step(1 / 60, f * 16.7);
const [n0, n1, n2, n3] = t.log.map((l) => l.amb);
ok(n0 === FRAMES, `near animal (10 m): AI + animation every frame (${n0}/${FRAMES})`);
ok(Math.abs(n1 - FRAMES / 3) <= 2 && t.log[1].mixer === n1, `medium animal (60 m): every 3rd frame (${n1}), animation updated at the same rate`);
ok(n2 >= 18 && n2 <= 22 && t.log[2].mixer === 0, `far animal (150 m): ~${n2} updates in ${FRAMES} frames, no animation updates (static pose)`);
ok(n3 >= 4 && n3 <= 6 && t.log[3].mixer === 0 && t.log[3].scale === 0, `invisible animal (400 m): ~${n3} decision/position updates, no visual work`);
ok(t.animals.get("a3").wrap.visible === false && t.animals.get("a0").wrap.visible && t.animals.get("a2").wrap.visible, "animals beyond 260 m are hidden, the others visible");
ok(t.log[0].maxStep <= 0.1 + 1e-9 && t.log[1].maxStep <= 0.6 + 1e-9, `simulation steps stay bounded (near <= 0.1 s, others <= 0.6 s)`);
ok(t.animals.size === 4 && [...t.animals.values()].every((o) => o.wrap.position.x === [10, 60, 150, 400][o._i]), "no animal removed or moved by the tier logic itself");
const total = t.log.reduce((s, l) => s + l.amb + l.mixer, 0), naive = 4 * FRAMES * 2;
ok(total < naive * 0.45, `animal update work ${total} vs ${naive} if every animal were fully updated every frame (${Math.round(100 * (1 - total / naive))}% less)`);
// the player walks toward the far animal: it switches to a closer tier and ticks more often
const t2 = make(1); for (let f = 0; f < 300; f++) t2.step(1 / 60, f * 16.7); const before = t2.log[3].amb;
t2.animals.get("a3").wrap.position.x = 8; for (let f = 0; f < 300; f++) t2.step(1 / 60, f * 16.7);
ok(t2.log[3].amb - before === 300 && t2.animals.get("a3").wrap.visible, "when the player gets close the animal is visible again and fully updated (state kept)");
// low graphics tier shrinks the distances (PG_AI_SCALE .55): the 60 m animal is already 'far'
const t3 = make(0.55); for (let f = 0; f < FRAMES; f++) t3.step(1 / 60, f * 16.7);
ok(t3.log[1].amb < FRAMES / 3 * 0.5, `low tier (scale .55): the 60 m animal is updated less often (${t3.log[1].amb} vs ${n1})`);
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
