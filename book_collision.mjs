// تصادم مباني اللاعبين المكتملة على الخادم، من نفس صناديق geometry.json التي يصطدم بها المتصفح.
// قاعدة الأمان: الخادم أكثر تساهلاً من العميل دائماً (الجدار الفعلي دون نصف قطر الجسم)،
// ومن كان داخل جدار أصلاً يُسمح له بالخروج، فلا يعلق أحد.
export function inWall(site, geo, x, z) {
  const dx = x - site.x, dz = z - site.z, c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return geo.boxes.some(([cx, cz, hw, hd, door]) => !(door && site.doors?.[door]) && Math.abs(lx - cx) <= hw && Math.abs(lz - cz) <= hd);
}

// المباني المكتملة القريبة من القطعة a→b
export function solidSites(players, geo, a, b) {
  const out = [], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
  for (const p of players) for (const s of p.extra?.book?.sites ?? []) {
    const g = geo[s.item];
    if (!s.done || !g) continue;
    const reach = Math.hypot(Math.max(Math.abs(g.min[0]), Math.abs(g.max[0])), Math.max(Math.abs(g.min[2]), Math.abs(g.max[2])));
    if (Math.hypot(s.x - mx, s.z - mz) <= reach + half + 0.5) out.push({ s, g });
  }
  return out;
}

// هل النقطة داخل مساحة أي مبنى أو مخطط (لمنع نمو الأشجار فيه)
export function inFootprint(players, geo, x, z, margin = 0.6) {
  for (const p of players) for (const s of p.extra?.book?.sites ?? []) {
    const g = geo[s.item];
    if (!g) continue;
    const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), sn = Math.sin(s.yaw), lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    if (lx >= g.min[0] - margin && lx <= g.max[0] + margin && lz >= g.min[2] - margin && lz <= g.max[2] + margin) return true;
  }
  return false;
}

// هل تدخل الحركة a→b في جدار من خارجه؟
export function crossesWall(sites, a, b) {
  const len = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(len / 0.05));
  return sites.some(({ s, g }) => {
    let inside = inWall(s, g, a.x, a.z);
    for (let i = 1; i <= steps; i++) {
      const now = inWall(s, g, a.x + (b.x - a.x) * i / steps, a.z + (b.z - a.z) * i / steps);
      if (now && !inside) return true;
      inside = now;
    }
    return false;
  });
}
