// ما وضعه اللاعبون الآخرون على الأرض (للعرض فقط: لا يلتقطه غير صاحبه)
export function groundFor(players, selfId) {
  const boxes = [], tools = [];
  for (const p of players) {
    if (p.userId === selfId) continue;
    const f = p.extra?.farm;
    for (const b of f?.boxes ?? []) if (!b.carried) boxes.push({ id: b.id, type: b.type, item: b.item, open: b.open, x: b.x, z: b.z, yaw: b.yaw, h: b.h, tilt: b.tilt, liters: b.liters, items: b.items.map(() => 0) });
    tools.push(...(f?.dropped ?? []));
  }
  return { t: "ground", boxes, tools };
}
