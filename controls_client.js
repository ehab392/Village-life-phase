/* زرّا «انحناء» و«وضع» بجانب أزرار الحركة (لوحة المفاتيح: Z للانحناء، G للوضع) */
(function () {
  "use strict";
  const PG = window.PG_Store, box = document.getElementById("btns"); if (!box) return;
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const make = (id, label, icon) => {
    const b = document.createElement("button");
    b.id = id; b.type = "button"; b.className = "gbtn"; b.setAttribute("aria-label", label);
    b.innerHTML = svg(icon) + `<span class="lb">${label}</span>`;
    box.append(b); return b;
  };
  const bend = make("btn-bend", "انحناء", '<circle cx="16" cy="8" r="2.2"/><path d="M14 10 8 12v9"/><path d="M12 11v7"/>');
  const put = make("btn-put", "وضع", '<path d="M12 3v11"/><path d="M7.5 9.5 12 14l4.5-4.5"/><path d="M4 20h16"/>');
  put.style.display = "none";

  // ما الذي يمكن وضعه الآن؟ طائر محمول أو حيوان مربوط، أو الدلو الصغير في اليد
  function target() {
    if (!PG || !PG.data || (PG.isOpen && PG.isOpen()) || document.querySelector("#modal:not([hidden]), #confirm") || (PG._placing && PG._placing.on)) return null;
    const held = PG.data.pickup && PG.data.pickup.held;
    if (held) {
      const o = PG._animals && PG._animals.get(held), bird = o && ["hen", "rooster", "chick"].includes(o.meta.type);
      return { label: bird ? "وضع" : "فكّ", run: () => PG.conn && PG.conn.send({ t: "store.release" }) };
    }
    if (PG.hand && PG.hand() === "milk_bucket_small" && PG.startPlacement && !(PG.milk && PG.milk.active))
      return { label: "وضع", run: () => PG.startPlacement("milk_bucket_small") };
    return null;
  }
  const doPut = () => { const t = target(); if (t) t.run(); };
  const doBend = () => { window.PG_BEND = !window.PG_BEND; };
  const press = (b, f) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); f(); });
  press(bend, doBend); press(put, doPut);
  window.addEventListener("keydown", (e) => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "")) return;
    if (e.code === "KeyZ") doBend(); else if (e.code === "KeyG") doPut();
  });
  setInterval(() => {
    const t = target();
    put.style.display = t ? "" : "none";
    if (t) { put.querySelector(".lb").textContent = t.label; put.setAttribute("aria-label", t.label); }
    bend.setAttribute("aria-pressed", String(!!window.PG_BEND));
    bend.style.borderColor = window.PG_BEND ? "var(--gold2)" : "";
  }, 150);
})();
