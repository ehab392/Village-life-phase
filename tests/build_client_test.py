import asyncio, json, sys, http.server, threading, functools, os
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/tests/build_client_test.html"
ok = fail = 0
def chk(n, c, d=""):
    global ok, fail
    if c: ok += 1; print("PASS", n)
    else: fail += 1; print("FAIL", n, d)
CAT = [{"id": p["id"], "name": p["name"], "desc": p["desc"], "cat": p["category"], "weight": p["weight"], "base": p["price"], "v": 0, "price": p["price"], "stock": 50, "thumb": p["thumb"], "tier": "hand", "kind": p["kind"]} for p in json.load(open(ROOT + "/build_store_config.json"))["products"]]
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); out = {}
        for name, vp in (("desktop", {"width": 1280, "height": 720}), ("phone", {"width": 390, "height": 760})):
            pg = await b.new_page(viewport=vp, device_scale_factor=1); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            await pg.goto(URL); await pg.wait_for_timeout(300)
            await pg.evaluate("""(cat)=>{const S=PG_Store;S.camera={getWorldDirection:(v)=>v.set(1,0,0)};const conn={send:(m)=>window.sent.push(m)};
              S.attach(new THREE.Group(),THREE,()=>64.26);S.hook(conn);
              S.onNet({t:'build',catalog:cat,goods:[['g1',5,70.5,-2,0,0],['g2',6,90,0,0,0]],carried:[],carry:{kg:0,mode:'none',mul:1,count:0},saws:[],counts:{goods:2,yard:2,saws:0},logs:2});}""", CAT)
            await pg.wait_for_timeout(600)
            chk(name + " sync sent", await pg.evaluate("sent.some(m=>m.t==='build.sync')"))
            chk(name + " no page errors", not errs, errs)
            chk(name + " colliders added", await pg.evaluate("PG_Store.colliders.length")>=8)
            # HUD: قرب بضاعة g1 (يبعد 0.5م) + قرب الكشك؟
            hud = await pg.evaluate("document.getElementById('pgb-hud').innerText")
            chk(name + " hud pickup button", "التقط" in hud, hud)
            await pg.evaluate("PG_Build.open()"); await pg.wait_for_timeout(100)
            cats = await pg.evaluate("[...document.querySelectorAll('#pgb .cat')].map(e=>e.innerText)")
            chk(name + " six categories", len(cats) == 6, cats)
            chk(name + " rtl", await pg.evaluate("getComputedStyle(document.getElementById('pgb')).direction")=="rtl")
            cards = await pg.evaluate("document.querySelectorAll('#pgb .card').length"); chk(name + " cards for first category", cards >= 1, cards)
            await pg.screenshot(path=f"/tmp/build_ui_{name}.png")
            # أضف للسلة، + ، تأكيد
            await pg.click("#pgb .card .add"); await pg.wait_for_timeout(50)
            tot = await pg.evaluate("document.querySelector('#pgb .tot b').innerText"); chk(name + " total shows", "60" in tot or "٦٠" in tot, tot)
            await pg.click("#pgb .cart .ln .qb:last-of-type") if False else None
            await pg.click("#pgb .ok"); await pg.wait_for_timeout(50)
            co = await pg.evaluate("sent.filter(m=>m.t==='build.checkout')")
            chk(name + " checkout msg w/ rid", len(co) == 1 and co[0].get("rid") and co[0]["lines"][0]["id"] == "axe" and co[0]["lines"][0]["qty"] == 1, co)
            await pg.click("#pgb .ok", force=True, timeout=500) if False else None
            await pg.evaluate("PG_Store.onResult({t:'result',ok:true,message:'تمت العملية',code:''})"); await pg.wait_for_timeout(50)
            chk(name + " cart cleared after success", await pg.evaluate("PG_Build._test.U.cart.size")==0)
            await pg.evaluate("PG_Build.close()")
            # حمل ثقيل: سرعة اللاعب
            await pg.evaluate("PG_Store.onNet({t:'build',catalog:[],goods:[],carried:[{id:'c1',item:8}],carry:{kg:100,mode:'drag',mul:0.5,count:1},saws:[],counts:{},logs:0})"); await pg.wait_for_timeout(300)
            chk(name + " speed mul applied", await pg.evaluate("window.PG_SPEEDMUL")==0.5)
            hud = await pg.evaluate("document.getElementById('pgb-hud').innerText"); chk(name + " carry bar", "ضع هنا" in hud and "الحقيبة" not in hud and "للساحة" in hud, hud)
            await pg.evaluate("PG_Build._test.dropAll()"); dr = await pg.evaluate("sent.filter(m=>m.t==='build.drop')"); chk(name + " drop msg", len(dr) == 1 and dr[0]["id"] == "c1", dr)
            # منشار
            await pg.evaluate("PG_Store.onNet({t:'build',catalog:[],goods:[],carried:[],carry:{kg:0,mode:'none',mul:1,count:0},saws:[{id:'s1',item:11,x:70,z:-2,yaw:0,queue:1,cap:2,run:true,eta:20,out:0,made:0}],counts:{},logs:3})"); await pg.wait_for_timeout(400)
            await pg.evaluate("PG_Build._test.openSaw('s1')"); await pg.wait_for_timeout(50)
            st = await pg.evaluate("document.getElementById('pgb-saw').innerText"); chk(name + " saw panel", "تعمل" in st and "جذع كل" in st, st)
            await pg.click("#pgb-saw button:nth-of-type(1)"); sw = await pg.evaluate("sent.filter(m=>m.t==='build.sawFeed')"); chk(name + " saw feed msg", len(sw) == 1 and sw[0]["saw"] == "s1")
            chk(name + " no overflow x", await pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
            await pg.evaluate("PG_Build.open()"); await pg.screenshot(path=f"/tmp/build_ui_{name}2.png"); chk(name + " final no errors", not errs, errs)
            await pg.close()
        await b.close()
    print(f"\n{ok} passed, {fail} failed"); sys.exit(1 if fail else 0)
asyncio.run(main())
