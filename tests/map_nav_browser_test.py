"""اختبار الخريطة المطورة (المرحلتان 1 و2) في Chromium الحقيقي على بيانات العالم الفعلية.
يستخرج دالة PG_createMap الفعلية من index.html ويشغّلها مع بيانات العالم الحقيقية (طرق/مناطق/ارتفاعات/أراضٍ)."""
import asyncio, json, http.server, threading, functools, os, re, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, "index.html"), encoding="utf8").read()
main = re.findall(r"<script>(.*?)</script>", src, re.S)[-1]
def grab(start_pat, open_ch="{"):
    i = main.index(start_pat); j = main.index(open_ch, i); d = 0
    for k in range(j, len(main)):
        if main[k] == open_ch: d += 1
        elif main[k] == "}": d -= 1
        if d == 0: return main[i:k + 1]
fns = "\n".join(grab(f) for f in ("function PG_prep", "function PG_dist", "function PG_size", "function PG_createMap", "function Mt(", "function ke("))
vt = re.search(r"var Vt=\{.*?\},W=", main, re.S).group(0)[:-3] + ";"
we = re.search(r"var we=\{.*?\};", main, re.S).group(0) + re.search(r"var ct=\.7,zt=6,ht=2\.2,Ae=8,Le=5,ze=14,xe=\[\],Ro=new Map;", main).group(0).replace("xe=[],Ro=new Map","xe=[],Ro=new Map") + "var Ho=3.5,kt=.2,at=new Map,lt=new Map;"
style = re.search(r"<style>(.*?)</style>", src, re.S).group(1)
body = re.search(r"<div id=\"hud\" hidden>.*?<div id=\"modal\" hidden></div>", src, re.S).group(0)
HTML = f"""<!doctype html><html dir=rtl><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><style>{style}</style></head><body>
<canvas id=game></canvas>{body}
<script>
var vo=["wild","forest","mountain","village","farmland","lake","river"],Qe=null,et=null;{vt}{we}
var V={{x:118,z:-66}},PG_STORE_LAYOUT=null;
{fns}
window.PG_Extras={{houses:[],drawMapRoads(){{}},drawMapHouse(){{}}}};
</script>
<script src="/store_layout.js"></script><script src="/dealership_config.js"></script><script src="/fuel_config.js"></script><script src="/build_store_config.js"></script>
<script src="/map_nav.js"></script></body></html>"""
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass
    def do_GET(s):
        if s.path.startswith("/__t.html"):
            b = HTML.encode(); s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/__t.html"
ok = fail = 0
def chk(n, c, d=""):
    global ok, fail
    if c: ok += 1; print("PASS", n)
    else: fail += 1; print("FAIL", n, d)
SETUP = """async()=>{
 const J=async u=>(await fetch(u)).json(), B=async u=>new Uint8Array(await (await fetch(u)).arrayBuffer());
 const h=await (await fetch('/world_height_coarse_513.r16')).arrayBuffer(); const e=new Uint16Array(h); Qe=new Float32Array(e.length); for(let i=0;i<e.length;i++)Qe[i]=e[i]/65535*400-100;
 et=await B('/world_zones_1024.bin');
 const plots=await J('/world_plots_v2.json'); window.he=()=>plots;
 const bm=await createImageBitmap(await (await fetch('/world_albedo_2048.jpg')).blob()); const cv=document.createElement('canvas'); cv.width=bm.width; cv.height=bm.height; const cx=cv.getContext('2d'); cx.drawImage(bm,0,0);
 window.ue=[{id:'farm',name:'FARM & ANIMAL SUPPLY STORE',hidden:true,x:70,z:-116.4,w:.5,d:.6,rot:0},{id:'build',name:'متجر مواد البناء',x:145,z:-102,w:9,d:7,rot:1}];
 PG_STORE_LAYOUT=window.PG_STORE_LAYOUT;
 window.P={pos:{x:118,y:0,z:-60},yaw:Math.PI};
 window.UI={modalOpen:false,mapOpen:false,view:'none',onModalChange(){}};
 window.MAP=PG_createMap({albedo:cx.getImageData(0,0,cv.width,cv.height),player:P,plots:{owners:new Map(),myId:'me'},ui:UI,started:()=>true});
 document.getElementById('hud').hidden=false; return true}"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        for name, vp in (("desktop", {"width": 1280, "height": 720}), ("phone", {"width": 390, "height": 760}), ("phone-land", {"width": 800, "height": 360})):
            pg = await b.new_page(viewport=vp); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            await pg.goto(URL); await pg.wait_for_timeout(300)
            chk(name + " التحميل", await pg.evaluate(SETUP))
            facs = await pg.evaluate("PG_MapX.facilities().map(f=>({id:f.id,kind:f.kind,name:f.name,x:f.x,z:f.z}))")
            kinds = {f["kind"] for f in facs}
            chk(name + " المنشآت الأربع موجودة (متجر المزرعة/البناء/المعرض/المحطة)", kinds >= {"farm", "build", "car", "fuel"}, facs)
            bs = [f for f in facs if f["id"] == "buildstore"]
            chk(name + " متجر المعدات ومواد البناء الحقيقي (64,-2) على الخريطة بجانب المتجر القديم", len(bs) == 1 and bs[0]["x"] == 64 and bs[0]["z"] == -2 and any(f["id"] == "shop_build" for f in facs), facs)
            real = await pg.evaluate("({s:PG_STORE_LAYOUT.root,d:PG_DEAL_CFG.site.root,f:PG_FUEL_CFG.station.root})")
            byk = {f["kind"]: f for f in facs}
            chk(name + " إحداثيات المنشآت = إحداثيات الجذر الحقيقي", byk["farm"]["x"] == real["s"]["x"] and byk["car"]["z"] == real["d"]["z"] and byk["fuel"]["x"] == real["f"]["x"], (facs, real))
            await pg.evaluate("MAP.frame({map:true})"); await pg.wait_for_timeout(500)
            chk(name + " الخريطة تفتح", await pg.evaluate("MAP.isOpen"))
            chk(name + " الطرق حُمّلت وبُني الرسم البياني", await pg.evaluate("!!PG_MapX.graph && PG_MapX.graph.X.length>1000"))
            # تقريب على منطقة المتاجر ثم لقطة
            sc = f"/tmp/map_{name}.png"
            await pg.evaluate("document.getElementById('map-me').click()"); await pg.wait_for_timeout(200)
            for z in (4, 5): await pg.evaluate("document.getElementById('map-zin').click()")
            await pg.wait_for_timeout(300); await pg.screenshot(path=sc)
            # عدم تداخل الأسماء عند عدة مستويات تكبير
            overlaps = []
            for k in range(6):
                await pg.evaluate("document.getElementById('map-zout').click()"); await pg.wait_for_timeout(120)
                bx = await pg.evaluate("PG_MapX._boxes")
                allb = [("L:" + x["name"], x) for x in bx["facLabels"]] + [("Z", x) for x in bx["zoneLabels"]] + [("I", x) for x in bx["icons"]]
                for i in range(len(allb)):
                    for j in range(i + 1, len(allb)):
                        a, c = allb[i][1], allb[j][1]
                        if allb[i][0] == "I" and allb[j][0] == "I": continue
                        if abs(a["x"] - c["x"]) * 2 < a["w"] + c["w"] and abs(a["y"] - c["y"]) * 2 < a["h"] + c["h"]: overlaps.append((k, allb[i][0], allb[j][0]))
            await pg.evaluate("document.getElementById('map-all').click()"); await pg.wait_for_timeout(250); 
            for _ in range(14): await pg.evaluate("document.getElementById('map-zout').click()")
            await pg.wait_for_timeout(250); await pg.screenshot(path=f"/tmp/mapout_{name}.png")
            chk(name + " لا تداخل بين الأسماء/الأيقونات على 6 مستويات تكبير", not overlaps, overlaps[:5])
            # الضغط على أيقونة المتجر
            await pg.evaluate("document.getElementById('map-all').click()")
            await pg.evaluate("(()=>{const f=PG_MapX.facilities().find(f=>f.kind==='car');MAP; const c=document.getElementById('map-canvas');})()")
            # ضع العرض على المعرض وانقر على أيقونته
            await pg.evaluate("document.getElementById('map-me').click()"); await pg.wait_for_timeout(100)
            for _ in range(3): await pg.evaluate("document.getElementById('map-zin').click()")
            await pg.wait_for_timeout(150)
            async def click_world(x, z):
                pos = await pg.evaluate(f"(()=>{{const T=PG_MapX.T,r=document.getElementById('map-canvas').getBoundingClientRect();return [r.left+T.sx({x}),r.top+T.sz({z}),T.W,T.H]}})()")
                return pos
            # اجعل المركز على المعرض عبر النقر على 'موقعي' بعد نقل اللاعب
            await pg.evaluate("P.pos.x=76;P.pos.z=80;PG_MapX.tick(P);document.getElementById('map-me').click()"); await pg.wait_for_timeout(200)
            pos = await click_world(76, 90); await pg.mouse.click(pos[0], pos[1]); await pg.wait_for_timeout(200)
            popup = await pg.evaluate("(()=>{const p=document.getElementById('pg-mx-pop');return p&&!p.hidden?p.innerText:null})()")
            chk(name + " نافذة المنشأة تظهر بالاسم والنوع والمسافة وزر التحديد", popup and "معرض" in popup and "المسافة" in popup and "تحديد الوجهة" in popup, popup)
            await pg.screenshot(path=f"/tmp/mappop_{name}.png")
            await pg.click("#pg-mx-go"); await pg.wait_for_timeout(500)
            chk(name + " تحديد الوجهة يغلق الخريطة ويحفظ الوجهة", (await pg.evaluate("!MAP.isOpen && !!PG_MapX.dest && PG_MapX.dest.fac==='dealer'")))
            await pg.evaluate("PG_MapX.tick(P)"); await pg.wait_for_timeout(100)
            hud = await pg.evaluate("(()=>{const h=document.getElementById('pg-nav');return h&&!h.hidden?h.innerText:null})()")
            chk(name + " واجهة الإرشاد تظهر مع المسافة", hud and "م" in hud, hud)
            await pg.screenshot(path=f"/tmp/hud_{name}.png")
            # مسار على الطرق لا خط مستقيم
            rd = await pg.evaluate("PG_MapX.routeData")
            chk(name + " المسار يعتمد شبكة الطرق", rd and rd["road"] and len(rd["pts"]) > 10, rd and {k: rd[k] for k in rd if k != "pts"})
            # تغير المسافة مع الحركة
            d1 = await pg.evaluate("PG_MapX.state.dist")
            await pg.evaluate("P.pos.x=76;P.pos.z=60;PG_MapX.tick(P)")
            d2 = await pg.evaluate("PG_MapX.state.dist")
            chk(name + " المسافة تتحدث أثناء الحركة", abs(d1 - d2) > 5, (d1, d2))
            # الابتعاد عن المسار يعيد التوجيه
            t0 = await pg.evaluate("PG_MapX.routeData.at")
            await pg.evaluate("P.pos.x=-300;P.pos.z=300;PG_MapX.tick(P)")
            t1 = await pg.evaluate("PG_MapX.routeData.at")
            chk(name + " إعادة حساب المسار عند الابتعاد", t1 != t0)
            # اقتراب ووصول
            await pg.evaluate("P.pos.x=76;P.pos.z=50;PG_MapX.tick(P)")
            toast = await pg.evaluate("document.getElementById('pg-nav-toast').textContent")
            chk(name + " تنبيه الاقتراب", "اقتربت" in toast, toast)
            await pg.evaluate("P.pos.x=76;P.pos.z=88;PG_MapX.tick(P)")
            toast = await pg.evaluate("document.getElementById('pg-nav-toast').textContent")
            chk(name + " رسالة الوصول", "وصلت" in toast, toast)
            await pg.wait_for_timeout(3800)
            chk(name + " إزالة العلامة بعد الوصول (حسب الخيار)", await pg.evaluate("PG_MapX.dest===null"))
            # وضع علامة على نقطة حرة (جبل/غابة/بحيرة) وتأكيدها
            await pg.evaluate("P.pos.x=118;P.pos.z=-60;PG_MapX.tick(P);MAP.frame({map:true})"); await pg.wait_for_timeout(300)
            zonepts = await pg.evaluate("""(()=>{const out={};const N=1024;for(let i=0;i<N*N;i+=997){const n=vo[et[i]];if(!out[n]&&['forest','mountain','lake','farmland'].includes(n)){out[n]=[(i%N)*8-4096+4,((i/N)|0)*8-4096+4]}}return out})()""")
            chk(name + " نقاط اختبار من الغابة والجبل والبحيرة والأراضي", len(zonepts) >= 3, zonepts)
            for zn, (zx, zz) in list(zonepts.items())[:4]:
                await pg.evaluate(f"document.getElementById('map-all').click()")
                await pg.evaluate(f"(()=>{{const T=PG_MapX.T;}})()")
                # مركّز الخريطة على النقطة بدل حساب الإزاحات: نقر مباشر عبر PG_MapX.click بإحداثيات الشاشة
                scr = await pg.evaluate(f"(()=>{{const T=PG_MapX.T;return [T.sx({zx}),T.sz({zz})]}})()")
                r = await pg.evaluate("(()=>{const r=document.getElementById('map-canvas').getBoundingClientRect();return [r.left,r.top]})()")
                await pg.mouse.click(r[0] + scr[0], r[1] + scr[1]); await pg.wait_for_timeout(150)
                pop = await pg.evaluate("(()=>{const p=document.getElementById('pg-mx-pop');return p&&!p.hidden?p.innerText:null})()")
                chk(name + f" علامة على نقطة حرة ({zn}) مع نافذة تأكيد", pop and "تأكيد الوجهة" in pop and "إلغاء الاختيار" in pop, pop)
                if zn == "mountain":
                    await pg.click("#pg-mx-go"); await pg.wait_for_timeout(300)
                    chk(name + " تأكيد وجهة جبلية: وجهة واحدة نشطة", await pg.evaluate("!!PG_MapX.dest && PG_MapX.dest.fac===null"))
                    rd = await pg.evaluate("PG_MapX.routeData"); chk(name + " مسار الوجهة الجبلية: طريق ثم المقطع المتبقي", rd and rd["road"] and abs(rd["pts"][-2] - zx) < 80, rd and {k: rd[k] for k in rd if k != "pts"})
                    await pg.evaluate("MAP.frame({map:true})"); await pg.wait_for_timeout(200)
                else:
                    await pg.click("#pg-mx-no"); await pg.wait_for_timeout(100)
                    chk(name + f" إلغاء الاختيار ({zn}) لا يغيّر الوجهة", await pg.evaluate("!!PG_MapX.pin===false"))
            # تغيير الوجهة: وجهة جديدة تحل محل القديمة
            await pg.evaluate("PG_MapX.setDestination({x:188,z:-186,name:'محطة الوقود',fac:'fuel'})")
            chk(name + " وجهة رئيسية واحدة فقط (التغيير يستبدل)", await pg.evaluate("PG_MapX.dest.fac==='fuel'"))
            await pg.evaluate("PG_MapX.clearDestination('x')"); chk(name + " إلغاء الوجهة", await pg.evaluate("PG_MapX.dest===null && document.getElementById('pg-nav').hidden"))
            # الإبقاء على الوجهة عند إغلاق الخريطة وحفظها
            await pg.evaluate("PG_MapX.setDestination({x:188,z:-186,name:'محطة الوقود',fac:'fuel'})")
            await pg.evaluate("if(MAP.isOpen)document.getElementById('map-close').click()")
            chk(name + " الوجهة تبقى بعد إغلاق الخريطة", await pg.evaluate("!!PG_MapX.dest"))
            chk(name + " الوجهة محفوظة محلياً", await pg.evaluate("!!JSON.parse(localStorage.getItem('pg_nav_v1')).dest"))
            chk(name + " لا أخطاء JavaScript", not errs, errs[:3])
            await pg.close()
        await b.close()
asyncio.run(main())
print(f"\n{ok} PASS / {fail} FAIL"); sys.exit(1 if fail else 0)
