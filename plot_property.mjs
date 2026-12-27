// ما يملكه اللاعب فوق قطعة أرض: يُمنع بيعها ما دام عليها شيء (لا نحذف ولا ننقل أي ممتلكات).
import { toWorld } from "./build_book_system.mjs";
import { worldOf } from "./store_system.mjs";

export function propertyOnPlot({ inside, extra, geo, layout }) {
  const farm = extra.farm ?? {}, build = extra.build ?? {}, out = [];
  const local = (o) => { const w = worldOf(layout, o.x, o.z); return inside(w.x, w.z); };   // إحداثيات المتجر المحلية
  const world = (o) => inside(o.x, o.z);
  const count = (label, list, test) => { const n = (list ?? []).filter(test).length; if (n) out.push({ label, n }); };
  const onPlot = (s) => {
    const g = geo[s.item];
    if (!g) return world(s);
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const q = toWorld(s, g.min[0] + (i / 4) * (g.max[0] - g.min[0]), g.min[2] + (j / 4) * (g.max[2] - g.min[2]));
      if (inside(q.x, q.z)) return true;
    }
    return false;
  };
  count("مبانٍ مكتملة", extra.book?.sites, (s) => s.done && onPlot(s));
  count("مخططات بناء", extra.book?.sites, (s) => !s.done && onPlot(s));
  count("حيوانات", farm.animals, (a) => a.where === "farm" && a.pos && local(a.pos));
  count("بيض", farm.eggs, local);
  count("أكياس لحم أو صوف", farm.meat, local);
  count("صناديق", farm.boxes, (b) => !b.carried && local(b));
  count("أدوات على الأرض", farm.dropped, local);
  count("حافظات ودلاء وعلف", farm.objects, world);
  count("بضائع بناء", build.goods, (g) => g.loc === "ground" && world(g));
  count("مناشير", build.saws, world);
  return out;
}

export function describeProperty(list) {
  const items = list.map((x) => `${x.label} (${x.n})`).join("، ");
  const note = list.some((x) => x.label === "مبانٍ مكتملة") ? " اهدم المباني المكتملة أولاً (زر «هدم المبنى» بجانبها)." : "";
  return `لا يمكن بيع الأرض وعليها ممتلكاتك: ${items}. انقلها أو أزلها أولاً.${note}`;
}
