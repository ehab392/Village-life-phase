/* زر «بيع الأرض» يظهر فقط عند الاقتراب من لافتة أرضك والضغط عليها، ويختفي عند الابتعاد. */
(function () {
  "use strict";
  const NEAR = 6, TAP_PX = 110;
  let cur = null, openId = null, down = null;
  const dist = (g) => { const S = window.PG_Store; return S && S.pos ? Math.hypot(S.pos.x - g.x, S.pos.z - g.z) : Infinity; };
  window.PG_SignTapped = function (id, gate) {
    cur = { id, gate, at: Date.now() };
    if (openId === id && dist(gate) > NEAR) openId = null;
    return openId === id;
  };
  function onSign(x, y) {
    const S = window.PG_Store;
    if (!cur || Date.now() - cur.at > 1000 || !S || !S.camera || !S.heightFn || dist(cur.gate) > NEAR) return false;
    const V = S.camera.position.constructor, ground = S.heightFn(cur.gate.x, cur.gate.z);
    return [0.8, 1.8, 2.8].some((h) => {
      const p = new V(cur.gate.x, ground + h, cur.gate.z).project(S.camera);
      return p.z < 1 && Math.hypot(((p.x + 1) / 2) * innerWidth - x, ((1 - p.y) / 2) * innerHeight - y) <= TAP_PX;
    });
  }
  addEventListener("pointerdown", (e) => { if (e.target && e.target.id === "game") down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
  addEventListener("pointerup", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14 && Date.now() - down.t < 600; down = null;
    if (tap && onSign(e.clientX, e.clientY)) openId = cur.id;   // السحب لتدوير الكاميرا لا يُعدّ ضغطاً
  }, true);
})();
