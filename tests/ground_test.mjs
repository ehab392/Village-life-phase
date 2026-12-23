import assert from "node:assert"; import { groundFor } from "../ground_view.mjs";
const mk = (userId) => ({ userId, extra: { farm: { boxes: [{ id: userId + "b", type: "egg_basket", carried: false, items: [{ id: "secret" }] }, { id: "c", carried: true, items: [] }], dropped: [{ id: userId + "t", item: "axe" }] } } });
const m = groundFor([mk("a"), mk("b"), { userId: "n", extra: {} }], "a");
assert.deepEqual(m.boxes.map((b) => b.id), ["bb"]); assert.deepEqual(m.tools.map((t) => t.id), ["bt"]); assert.deepEqual(m.boxes[0].items, [0]);
console.log("ground: all passed");
