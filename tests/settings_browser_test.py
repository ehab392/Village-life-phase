"""اختبار قائمة الإعدادات (المراحل 4–6) في Chromium الحقيقي: إضاءة، رسوميات، تخصيص الأزرار، حفظ، خروج آمن."""
import asyncio, http.server, threading, os, re, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, "index.html"), encoding="utf8").read()
style = "\n".join(re.findall(r"<style>(.*?)</style>", src, re.S))
body = re.search(r"<div id=\"hud\" hidden>.*?<div id=\"modal\" hidden></div>", src, re.S).group(0)
tu = re.search(r"<div id=\"touch-ui\".*?</div>\s*</div>", src, re.S)
HTML = f"""<!doctype html><html dir=rtl><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>{style}</style></head><body>
<canvas id=game></canvas>{body}
<div id="pgd-drive" style="position:fixed;inset:0;display:none;pointer-events:none;z-index:55"><div class=spd id=pgd-spd>0</div>
<div class="pad l" style="position:absolute;bottom:22px;left:18px;display:flex;gap:12px;pointer-events:auto"><div class=b id=pgd-L style="width:74px;height:74px">◀</div><div class=b id=pgd-R style="width:74px;height:74px">▶</div></div>
<div class="pad r" style="position:absolute;bottom:22px;right:18px;display:flex;flex-direction:column;gap:12px;pointer-events:auto"><div class=b id=pgd-G style="width:74px;height:74px">▲</div><div class=b id=pgd-B style="width:74px;height:74px">▼</div></div>
<div class=side style="position:absolute;left:18px;bottom:112px;display:flex;gap:12px;pointer-events:auto"><div class=b id=pgd-LT style="width:60px;height:60px">💡</div><div class=b id=pgd-EX style="width:60px;height:60px">🚪</div><div class=b id=pgf-EN style="width:60px;height:60px">🔑</div></div><div id=pgf-gauge style="position:fixed;top:50px;left:calc(50% + 8px);width:196px;height:48px;display:none;background:#000b;color:#fff">⛽ 40/60</div></div>
<script>window.__gfx=[];</script>
<script src="/graphics_settings.js"></script><script src="/settings_client.js"></script>
<script>
 PG_GFX.bind({{get:()=>1,set:(a,b)=>window.__gfx.push([a,b]),def:2,names:["منخفضة","متوسطة","عالية"]}});
 window.__sent=[]; window.PG_Conn={{ws:{{readyState:1,close(){{}}}},send:(o)=>window.__sent.push(o)}};
 for(const id of ['btn-bend','btn-put']){{const b=document.createElement('button');b.id=id;b.className='gbtn';b.innerHTML='<span class=lb>x</span>';document.getElementById('btns').appendChild(b)}}
 document.getElementById('hud').hidden=false; document.getElementById('touch-ui').hidden=false;
</script></body></html>"""
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass
    def do_GET(s):
        if s.path.startswith("/__s.html"):
            b = HTML.encode(); s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/__s.html"
ok = fail = 0
def chk(n, c, d=""):
    global ok, fail
    if c: ok += 1; print("PASS", n)
    else: fail += 1; print("FAIL", n, d)
RECT = "(sel)=>{const r=document.querySelector(sel).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}}"
async def drag(pg, sx, sy, ex, ey, hold=330):
    await pg.mouse.move(sx, sy); await pg.mouse.down(); await pg.wait_for_timeout(hold)
    await pg.mouse.move((sx + ex) / 2, (sy + ey) / 2, steps=4); await pg.mouse.move(ex, ey, steps=4); await pg.mouse.up(); await pg.wait_for_timeout(80)
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        for name, vp, touch in (("phone", {"width": 390, "height": 760}, True), ("phone-land", {"width": 800, "height": 380}, True), ("desktop", {"width": 1280, "height": 720}, False)):
            ctx = await b.new_context(viewport=vp, has_touch=touch); pg = await ctx.new_page(); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            await pg.goto(URL); await pg.wait_for_timeout(300)
            chk(name + " زر الإعدادات ظاهر مع واجهة اللعب", await pg.evaluate("getComputedStyle(document.getElementById('pg-gear')).display!=='none'"))
            g = await pg.evaluate(RECT, "#pg-gear"); m = await pg.evaluate(RECT, "#btn-map")
            chk(name + " الترس لا يتداخل مع زر الخريطة", abs(g["y"] - m["y"]) > (g["h"] + m["h"]) / 2 - 2 or abs(g["x"] - m["x"]) > (g["w"] + m["w"]) / 2, (g, m))
            await pg.click("#pg-gear"); await pg.wait_for_timeout(150)
            chk(name + " النافذة تفتح بالأقسام السبعة", await pg.evaluate("document.querySelectorAll('#pg-set .sec').length")==7)
            chk(name + " اتجاه RTL", await pg.evaluate("getComputedStyle(document.getElementById('pg-set')).direction")=="rtl")
            # الإضاءة
            await pg.click("#pg-set .sec[data-id=light] .sh"); await pg.wait_for_timeout(80)
            await pg.screenshot(path=f"/tmp/set_{name}.png")
            a = await pg.evaluate("[PG_LIGHT.sunI(1.5),PG_LIGHT.ambI(.5)]")
            await pg.evaluate("(()=>{const i=document.querySelectorAll('#pg-set .sec[data-id=light] input[type=range]')[0];i.value=140;i.dispatchEvent(new Event('input'))})()")
            b2 = await pg.evaluate("[PG_LIGHT.sunI(1.5),PG_LIGHT.ambI(.5)]")
            chk(name + " رفع السطوع يرفع الإضاءة فوراً", b2[0] > a[0] and b2[1] > a[1], (a, b2))
            await pg.evaluate("document.querySelectorAll('#pg-set .sec[data-id=light] input[type=range]').forEach(i=>{i.value=i.max;i.dispatchEvent(new Event('input'))})")
            mx = await pg.evaluate("[PG_LIGHT.sunI(1.55),PG_LIGHT.ambI(.62)]")
            chk(name + " سقف يمنع الاحتراق (شمس<=1.9، محيطة<=0.95)", mx[0] <= 1.9 + 1e-9 and mx[1] <= 0.95 + 1e-9, mx)
            lo = await pg.evaluate("document.querySelectorAll('#pg-set .sec[data-id=light] input[type=range]').forEach(i=>{i.value=i.min;i.dispatchEvent(new Event('input'))}),[PG_LIGHT.sunI(1.5),PG_LIGHT.ambI(.5)]")
            chk(name + " خفض الإضاءة يعمل", lo[0] < a[0] and lo[1] < a[1], lo)
            chk(name + " النافذة تبقى مفتوحة أثناء تحريك الأشرطة", await pg.evaluate("document.getElementById('pg-set').classList.contains('on')"))
            chk(name + " الإضاءة محفوظة", await pg.evaluate("JSON.parse(localStorage.pg_prefs_v1).light.bri")==50)
            # الرسوميات
            await pg.click("#pg-set .sec[data-id=gfx] .sh"); await pg.wait_for_timeout(80)
            chk(name + " أربعة خيارات للجودة بأوصاف", await pg.evaluate("document.querySelectorAll('#pg-set .opt').length")==4)
            await pg.click("#pg-set .opt[data-k='0']"); await pg.wait_for_timeout(80)
            chk(name + " اختيار منخفضة يصل للمحرك ويُحفظ", await pg.evaluate("window.__gfx.some(x=>x[0]===0)") and await pg.evaluate("localStorage.getItem('pg_gfx_v1')||localStorage.getItem(Object.keys(localStorage).find(k=>k.includes('gfx')))")=="0")
            # الصوت
            await pg.click("#pg-set .sec[data-id=audio] .sh"); await pg.evaluate("(()=>{const c=document.querySelector('#pg-set .sec[data-id=audio] input[type=checkbox]');c.click()})()")
            chk(name + " إيقاف المؤثرات يصل إلى PG_SFX", await pg.evaluate("PG_SFX.on===false"))
            # محرر أزرار الشخصية
            await pg.click("#pg-set .sec[data-id=char] .sh"); await pg.click("#pg-set .sec[data-id=char] .btn.gold"); await pg.wait_for_timeout(200)
            await pg.screenshot(path=f"/tmp/edit_{name}.png")
            n = await pg.evaluate("document.querySelectorAll('#pg-edit .px').length")
            chk(name + " المحرر يعرض كل أزرار الشخصية (9)", n == 9, n)
            before = await pg.evaluate(RECT, "#btn-jump")
            px = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]")
            await pg.mouse.move(px["x"], px["y"]); await pg.mouse.down(); await pg.mouse.move(px["x"] - 80, px["y"] - 120, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(100)
            px2 = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]")
            chk(name + " السحب بلا ضغط مطوّل لا يحرّك الزر", abs(px2["x"] - px["x"]) < 2 and abs(px2["y"] - px["y"]) < 2, (px, px2))
            tx, ty = vp["width"] * 0.5, vp["height"] * 0.45
            await drag(pg, px["x"], px["y"], tx, ty)
            px3 = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]")
            chk(name + " ضغط مطوّل + سحب يحرّك الزر", abs(px3["x"] - tx) < 30 and abs(px3["y"] - ty) < 30, (px3, tx, ty))
            await drag(pg, px3["x"], px3["y"], -500, -500)
            px4 = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]"); vp2 = vp
            chk(name + " لا يخرج الزر عن حدود الشاشة", px4["x"] - px4["w"] / 2 >= -1 and px4["y"] - px4["h"] / 2 >= -1 and px4["x"] + px4["w"] / 2 <= vp2["width"] + 1, px4)
            # لا تداخل: اسحب زر القفز فوق زر المنظور
            vw = await pg.evaluate(RECT, "#pg-edit .px[data-id=view]"); jp = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]")
            await drag(pg, jp["x"], jp["y"], vw["x"], vw["y"])
            jp = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]"); vw = await pg.evaluate(RECT, "#pg-edit .px[data-id=view]")
            d = ((jp["x"] - vw["x"]) ** 2 + (jp["y"] - vw["y"]) ** 2) ** .5
            chk(name + " لا تتداخل الأزرار بعد الإفلات", d >= (jp["w"] + vw["w"]) / 2 * 0.9, d)
            # الحجم
            await pg.mouse.click(jp["x"], jp["y"]); w0 = (await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]"))["w"]
            await pg.evaluate("(()=>{const i=document.querySelector('#pg-edit .sz input');i.value=140;i.dispatchEvent(new Event('input'))})()")
            w1 = (await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]"))["w"]
            chk(name + " تغيير حجم الزر", w1 > w0 * 1.2, (w0, w1))
            final = await pg.evaluate(RECT, "#pg-edit .px[data-id=jump]")
            # حفظ وتطبيق على الزر الحقيقي
            await pg.click("#pg-edit .bt .gold"); await pg.wait_for_timeout(200)
            chk(name + " الحفظ يغلق المحرر ويعود للإعدادات", await pg.evaluate("!document.getElementById('pg-edit').classList.contains('on') && document.getElementById('pg-set').classList.contains('on')"))
            real = await pg.evaluate(RECT, "#btn-jump")
            chk(name + " الزر الحقيقي انتقل إلى المكان المحفوظ", abs(real["x"] - final["x"]) < 3 and abs(real["y"] - final["y"]) < 3 and abs(real["w"] - final["w"]) < 3, (real, final))
            chk(name + " الأزرار الأخرى بلا تغيير في الوظيفة (ما زال العنصر نفسه)", await pg.evaluate("!!document.getElementById('btn-jump') && document.getElementById('btn-jump').parentElement.id==='btns'"))
            veh = await pg.evaluate("document.getElementById('pg-layout-style').textContent")
            chk(name + " تخطيط السيارة مستقل (لا قواعد pgd في تخطيط الشخصية)", "#pgd-" not in veh and "#btn-jump" in veh, veh[:120])
            # حفظ بعد إعادة التحميل
            await pg.reload(); await pg.wait_for_timeout(300)
            await pg.evaluate("document.getElementById('hud').hidden=false;document.getElementById('touch-ui').hidden=false")
            real2 = await pg.evaluate(RECT, "#btn-jump")
            chk(name + " التخطيط محفوظ بعد إعادة التحميل", abs(real2["x"] - real["x"]) < 3 and abs(real2["y"] - real["y"]) < 3, (real, real2))
            # محرر السيارة
            await pg.click("#pg-gear"); await pg.click("#pg-set .sec[data-id=veh] .sh"); await pg.click("#pg-set .sec[data-id=veh] .btn.gold"); await pg.wait_for_timeout(200)
            nv = await pg.evaluate("document.querySelectorAll('#pg-edit .px').length")
            chk(name + " محرر السيارة يعرض 9 عناصر (7 أزرار + عدّاد الوقود + عدّاد السرعة)", nv == 9, nv)
            ga0 = await pg.evaluate(RECT, "#pg-edit .px[data-id=GA]")
            under = await pg.evaluate("(()=>{const r=document.querySelector('#pg-edit .px[data-id=GA]').getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!(e&&e.closest('.bt'))})()")
            if under:
                await pg.click("#pg-edit .bt button:has-text('⇅')"); await pg.wait_for_timeout(100)
            chk(name + " عدّاد الوقود قابل للإمساك بعد تبديل موضع الشريط (⇅)", not await pg.evaluate("(()=>{const r=document.querySelector('#pg-edit .px[data-id=GA]').getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!(e&&e.closest('.bt'))})()"))
            await drag(pg, ga0["x"], ga0["y"], vp["width"] * 0.5, vp["height"] * 0.55)
            ga1 = await pg.evaluate(RECT, "#pg-edit .px[data-id=GA]")
            chk(name + " سحب عدّاد الوقود", abs(ga1["y"] - ga0["y"]) > 20 or abs(ga1["x"] - ga0["x"]) > 20, (ga0, ga1))
            g0 = await pg.evaluate(RECT, "#pg-edit .px[data-id=G]")
            await drag(pg, g0["x"], g0["y"], g0["x"] - 140, g0["y"] - 160)
            g1 = await pg.evaluate(RECT, "#pg-edit .px[data-id=G]")
            await pg.click("#pg-edit .bt .gold"); await pg.wait_for_timeout(200)
            await pg.evaluate("document.getElementById('pgd-drive').style.display='block'")
            gr = await pg.evaluate(RECT, "#pgd-G")
            await pg.evaluate("document.getElementById('pgf-gauge').style.display='block'")
            gr2 = await pg.evaluate(RECT, "#pgf-gauge")
            chk(name + " عدّاد الوقود الحقيقي انتقل إلى المكان المحفوظ", abs(gr2["x"] - ga1["x"]) < 6 and abs(gr2["y"] - ga1["y"]) < 6, (gr2, ga1))
            await pg.evaluate("document.getElementById('pgf-gauge').style.display='none'")
            chk(name + " زر التسارع الحقيقي انتقل", abs(gr["x"] - g1["x"]) < 3 and abs(gr["y"] - g1["y"]) < 3, (gr, g1))
            chk(name + " أزرار السيارة لم تؤثر على الشخصية", abs((await pg.evaluate(RECT, "#btn-jump"))["x"] - real["x"]) < 3)
            await pg.evaluate("document.getElementById('pgd-drive').style.display='none'")
            # إعادة ضبط قسم السيارة فقط
            await pg.click("#pg-set .sec[data-id=veh] .btn:not(.gold)"); await pg.wait_for_timeout(80)
            lay = await pg.evaluate("JSON.parse(localStorage.pg_prefs_v1).layout")
            chk(name + " إعادة ضبط السيارة لا تمسّ الشخصية", not any(k.startswith("veh") for k in lay) and any(k.startswith("char") for k in lay), lay)
            await pg.click("#pg-set .sec[data-id=reset] .sh")
            btn = pg.locator("#pg-set .sec[data-id=reset] .btn").nth(1); await btn.click(); await btn.click(); await pg.wait_for_timeout(80)
            chk(name + " إعادة ضبط كل التحكم", await pg.evaluate("Object.keys(JSON.parse(localStorage.pg_prefs_v1).layout).length")==0)
            real3 = await pg.evaluate(RECT, "#btn-jump"); chk(name + " الزر عاد لمكانه الافتراضي", abs(real3["x"] - before["x"]) < 3 and abs(real3["y"] - before["y"]) < 3, (real3, before))
            # الخروج
            await pg.click("#pg-set .sec[data-id=exit] .sh"); await pg.click("#pg-set .sec[data-id=exit] .btn.red"); await pg.wait_for_timeout(100)
            txt = await pg.evaluate("document.getElementById('pg-exit').innerText")
            chk(name + " نافذة تأكيد الخروج بالنص المطلوب", "هل أنت متأكد أنك تريد الخروج من هذا العالم؟" in txt and "البقاء في العالم" in txt and "الخروج من العالم" in txt, txt)
            await pg.click("#pg-exit-stay"); chk(name + " البقاء يغلق النافذة", await pg.evaluate("!document.getElementById('pg-exit').classList.contains('on')") and await pg.evaluate("window.__sent.length===0"))
            await pg.click("#pg-set .sec[data-id=exit] .btn.red"); await pg.click("#pg-exit-go"); await pg.wait_for_timeout(100)
            chk(name + " الخروج يرسل session.leave للخادم ولا يخرج قبل التأكيد", await pg.evaluate("window.__sent.some(x=>x.t==='session.leave')") and await pg.evaluate("document.getElementById('pg-exit').classList.contains('on')"))
            await pg.evaluate("PG_Settings.onLeave({t:'leave.fail',message:'تعذّر حفظ بياناتك'})")
            etxt = await pg.evaluate("document.getElementById('pg-exit').innerText")
            chk(name + " فشل الحفظ: رسالة خطأ صادقة وإعادة المحاولة بلا نجاح كاذب", "تعذّر" in etxt and "لم يتم الخروج" in etxt and "إعادة المحاولة" in etxt and "تم الحفظ" not in etxt, etxt)
            await pg.click("#pg-exit-go"); await pg.wait_for_timeout(80)
            chk(name + " إعادة المحاولة ترسل طلباً جديداً", await pg.evaluate("window.__sent.filter(x=>x.t==='session.leave').length")==2)
            async with pg.expect_navigation(timeout=5000):
                await pg.evaluate("PG_Settings.onLeave({t:'leave.ok'})")
            chk(name + " بعد تأكيد الحفظ يعود إلى القائمة (إعادة تحميل الصفحة)", True)
            # عدم تكرار العناصر
            await pg.wait_for_timeout(300)
            await pg.evaluate("document.getElementById('hud').hidden=false")
            for _ in range(5): await pg.evaluate("PG_Settings.open();PG_Settings.close()")
            chk(name + " لا تكرار لعناصر الواجهة عند الفتح والإغلاق", await pg.evaluate("document.querySelectorAll('#pg-set').length")==1 and await pg.evaluate("document.querySelectorAll('#pg-gear').length")==1)
            chk(name + " لا أخطاء JavaScript", not errs, errs[:3])
            await ctx.close()
        await b.close()
asyncio.run(main())
print(f"\n{ok} PASS / {fail} FAIL"); sys.exit(1 if fail else 0)
