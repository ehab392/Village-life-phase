(() => {
  const api = async (p, method = "GET", body) => {
    const r = await fetch("/api/" + p, { method, headers: { Authorization: "Bearer " + localStorage.getItem("vls_token"), "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const d = await r.json(); if (!r.ok) throw new Error(d.message); return d;
  };
  const el = (tag, text, css, click) => { const e = document.createElement(tag); e.textContent = text || ""; e.style.cssText = css || ""; if (click) e.onclick = click; return e; };
  const btn = "min-height:40px;margin:4px;padding:6px 12px;border-radius:8px;border:1px solid #888;background:#fff;color:#111";
  const panel = el("div", "", "position:fixed;inset:0;z-index:99999;overflow:auto;background:#17231b;color:#fff;padding:16px;direction:rtl;display:none");
  async function show() {
    let admin, mine;
    try { mine = (await api("worlds")).worlds.filter((w) => w.role === "owner"); } catch (e) { return alert(e.message); }
    try { admin = await api("admin/list"); } catch {}
    panel.replaceChildren(el("button", "إغلاق", btn, () => (panel.style.display = "none")));
    panel.style.display = "block";
    const run = (f) => async () => { try { await f(); await show(); } catch (e) { alert(e.message); } };
    const remove = (w) => el("button", "حذف نهائي", btn + ";color:#b00", run(async () => {
      const name = prompt("الحذف نهائي ولا يمكن التراجع عنه. اكتب اسم العالم: " + w.name);
      if (name !== null) await api("worlds/" + w.id, "DELETE", { confirm: name });
    }));
    const row = (text, ...buttons) => { const d = el("div", "", "border-bottom:1px solid #456;padding:8px 0"); d.append(el("div", text), ...buttons); return d; };
    const toggle = (kind, x) => el("button", x.off ? "إعادة تفعيل" : "إيقاف مؤقت", btn, run(() => api("admin/suspend", "POST", { kind, id: x.id, off: !x.off })));
    const pass = el("input", "", "width:100%;padding:10px;margin:8px 0"); pass.type = "password"; pass.placeholder = "كلمة مرورك لحذف حسابك";
    const me = el("div", "", "border:1px solid #b55;border-radius:8px;padding:8px;margin:16px 0");
    me.append(pass, el("button", "حذف حسابي نهائياً", btn + ";color:#b00", async () => {
      if (!confirm("سيُحذف حسابك وكل عوالمك وبياناتك ولا يمكن التراجع. متابعة؟")) return;
      try { await api("account/delete", "POST", { password: pass.value }); localStorage.removeItem("vls_token"); location.reload(); } catch (e) { alert(e.message); }
    }));
    const date = (t) => new Date(Number(t)).toLocaleDateString("ar");
    if (!admin) return panel.append(el("h3", "عوالمي"), ...mine.map((w) => row(w.name, remove(w))), me);
    const search = el("input", "", "width:100%;padding:10px;margin:8px 0"); search.placeholder = "بحث بالاسم أو البريد";
    const box = el("div");
    const draw = () => {
      const q = search.value.trim().toLowerCase(), hit = (s) => s.toLowerCase().includes(q);
      box.replaceChildren(el("h3", "الحسابات"), ...admin.users.filter((u) => hit(u.name + " " + u.email)).map((u) =>
        row(`${u.name} — ${u.email} — ${date(u.createdAt)} — عوالم: ${u.worlds} — آخر نشاط: ${u.lastSeen ? new Date(u.lastSeen).toLocaleString("ar") : "غير مسجل"}${u.online ? " — متصل" : ""}${u.off ? " — موقوف" : ""}`, toggle("u", u), el("button", "حذف الحساب", btn + ";color:#b00", run(async () => {
          const email = prompt(`حذف نهائي للحساب وعوالمه (${u.worlds}) وكل بياناته. اكتب بريده للتأكيد: ${u.email}`);
          if (email !== null) await api("admin/delete-user", "POST", { id: u.id, email });
        })))),
        el("h3", "العوالم"), ...admin.worlds.filter((w) => hit(w.name + " " + w.owner)).map((w) =>
        row(`${w.name} — ${w.owner} — أعضاء: ${w.members} (${w.memberNames.join("، ")}) — متصلون: ${w.online} — ${w.privacy} — ${date(w.createdAt)}${w.off ? " — موقوف" : ""} — ${w.id}`, toggle("w", w), remove(w))));
    };
    search.oninput = draw; draw(); panel.append(search, box, me);
  }
  // يظهر الزر خارج اللعب فقط حتى لا يغطي أزرار التحكم
  const open = el("button", "إدارة العوالم · 27", btn + ";position:fixed;top:calc(8px + env(safe-area-inset-top,0px));left:8px;z-index:9999", show);
  document.body.append(panel, open);
  open.hidden = true;
  setInterval(() => { open.hidden = !localStorage.getItem("vls_token") || document.getElementById("hud")?.hidden === false; }, 1000);
})();
