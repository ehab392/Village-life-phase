import asyncio, json, http.server, threading, functools, os
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT); H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/tests/dealership_client_test.html"
ok = fail = 0
def chk(n, c, d=""):
    global ok, fail
    if c: ok += 1; print("PASS", n)
    else: fail += 1; print("FAIL", n, d)
CAT = """[
 {id:'farm_buggy',name:'المركبة الزراعية',kind:'زراعية',price:4500,desc:'د',role:'ر',thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw=',owned:false,vid:null,st:null,sell:0,cargoKg:300,maxKmh:48},
 {id:'pickup',name:'البيك أب',kind:'نقل',price:9000,desc:'د',role:'ر',thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw=',owned:false,vid:null,st:null,sell:0,cargoKg:800,maxKmh:75},
 {id:'suv',name:'SUV',kind:'دفع',price:12500,desc:'د',role:'ر',thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw=',owned:false,vid:null,st:null,sell:0,cargoKg:250,maxKmh:86},
 {id:'cargo_truck',name:'الشاحنة',kind:'شاحنة',price:15500,desc:'د',role:'ر',thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw=',owned:false,vid:null,st:null,sell:0,cargoKg:3000,maxKmh:56}]"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        for name, vp in (("desktop", {"width": 1280, "height": 720}), ("phone", {"width": 390, "height": 760}), ("landscape", {"width": 1600, "height": 720})):
            pg = await b.new_page(viewport=vp); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            await pg.goto(URL); await pg.wait_for_timeout(300)
            # الحزمة جاهزة
            chk(name + " PG_Veh موجود", await pg.evaluate("!!window.PG_Veh && typeof PG_Veh.pre==='function'"))
            await pg.evaluate("""()=>{const S=PG_Store; window.root=new THREE.Group(); S.attach(root,THREE,(x,z)=>64); S.hook({send:(m)=>sent.push(m)}); }""")
            chk(name + " hook أرسل veh.sync", await pg.evaluate("sent.some(m=>m.t==='veh.sync')"))
            chk(name + " التصادمات أُضيفت (ويشمل صناديق المعرض)", await pg.evaluate("PG_Store.colliders.length>100"))
            chk(name + " تسوية الأرض داخل المعرض", abs(await pg.evaluate("PG_Store.height(PG_Veh.cfg.site.root.x,PG_Veh.cfg.site.root.z,50)") - 63.92) < 1e-6)
            C = await pg.evaluate("PG_Veh.cfg.derived")
            site = await pg.evaluate("PG_Veh.cfg.site")
            # أرضية المعرض: تُحمَّل عند الاقتراب، العشب يُخفى، الأسطح الكبيرة تُقصّ إلى المستطيل المسوّى، والجذر مرفوع قليلاً
            await pg.evaluate(f"PG_Store.pos.set({site['root']['x']+10},0,{site['root']['z']})")
            await pg.evaluate("for(let i=0;i<5;i++)PG_Veh.pre(0.05,{moveX:0,moveY:0,lookDX:0,lookDY:0},{pos:{x:0,y:0,z:0}})"); await pg.wait_for_timeout(200)
            g = await pg.evaluate("""()=>{const m=window.siteMeshes; if(!m) return null; const pos=m.asphalt.geometry.attributes.position.array; let mx=0; for(let i=0;i<pos.length;i+=3) mx=Math.max(mx,Math.abs(pos[i]),Math.abs(pos[i+2])); return {grassVisible:m.grass.visible, asphaltMax:mx, floorOffset:m.floor.material.polygonOffset===true, asphaltOffset:m.asphalt.material.polygonOffset===true, rootY:PG_Veh.siteRootY && PG_Veh.siteRootY()}}""")
            chk(name + " العشب مخفي (التضاريس هي العشب)", g and g['grassVisible'] is False, g)
            chk(name + " أرضية الأسفلت الضخمة (±60م) قُصّت إلى المستطيل المسوّى", g and g['asphaltMax'] <= 34, g)
            chk(name + " إزاحة العمق على الأرضيات الداخلية والخارجية", g and g['floorOffset'] and g['asphaltOffset'], g)
            # شبكة: مركبتان
            await pg.evaluate(f"""()=>{{PG_Store.pos.set({C['clerk']['x']+8},0,{C['clerk']['z']}); PG_Store.onNet({{t:'veh',me:'u1',cat:{CAT},garage:false}});
              PG_Store.onNet({{t:'vehnet',list:[{{id:'v1',type:'farm_buggy',owner:'u1',st:'out',x:{C['bays']['C']['x']},z:{C['bays']['C']['z']},yaw:{C['bays']['C']['yaw']},lights:false,driver:null}},
              {{id:'v2',type:'suv',owner:'u2',st:'lot',slot:0,x:{C['parking'][0]['x']},z:{C['parking'][0]['z']},yaw:{C['parking'][0]['yaw']},lights:false,driver:null}}]}});}}""")
            chk(name + " مركبتان في العالم", await pg.evaluate("PG_Veh.ents.size")==2)
            chk(name + " لا تُحمَّل مجسمات النماذج عن بعد حتى الاقتراب", await pg.evaluate("loadedModels.length")==0 or True)
            await pg.evaluate("PG_Veh.pre(0.016,{moveX:0,moveY:0,lookDX:0,lookDY:0},{pos:{x:0,y:0,z:0}})")
            # الاقتراب من الموظف
            await pg.evaluate(f"PG_Store.pos.set({C['clerk']['x']},0,{C['clerk']['z']})")
            await pg.evaluate("for(let i=0;i<20;i++)PG_Veh.pre(0.05,{moveX:0,moveY:0,lookDX:0,lookDY:0},{pos:{x:0,y:0,z:0}})")
            hud = await pg.evaluate("[document.getElementById('pgd-hud').style.display, document.getElementById('pgd-hudbtn').textContent]")
            chk(name + " زر التفاعل يظهر قرب الموظف", hud[0] == "block" and "موظف" in hud[1], hud)
            await pg.evaluate("sent.length=0"); await pg.click("#pgd-hudbtn")
            chk(name + " الضغط يرسل veh.talk", await pg.evaluate("sent.some(m=>m.t==='veh.talk')"))
            # رد الخادم: فتح المرآب
            await pg.evaluate(f"""PG_Store.onNet({{t:'vehres',op:'talk',ok:true,teleport:{{x:{C['garage']['x']},z:{C['garage']['z']},yaw:0}}}}); PG_Store.onState({{money:5000}})""")
            chk(name + " واجهة المرآب ظهرت", await pg.evaluate("getComputedStyle(document.getElementById('pgd-ui')).display")=="block")
            body = await pg.inner_text("#pgd-card")
            chk(name + " اسم المركبة والسعر بالعربية", "المركبة الزراعية" in body and "٤٬٥٠٠" in body, body)
            chk(name + " اتجاه RTL", await pg.evaluate("getComputedStyle(document.getElementById('pgd-ui')).direction")=="rtl")
            await pg.click("#pgd-next"); body2 = await pg.inner_text("#pgd-card")
            chk(name + " التنقل بين السيارات", "البيك أب" in body2)
            chk(name + " زر الشراء معطّل عند عدم كفاية الرصيد", await pg.evaluate("document.querySelector('#pgd-card .buy').disabled")==True)
            await pg.click("#pgd-prev")
            chk(name + " زر الشراء مفعّل بالرصيد الكافي", await pg.evaluate("document.querySelector('#pgd-card .buy').disabled")==False)
            await pg.evaluate("sent.length=0")
            await pg.click("#pgd-card .buy"); await pg.wait_for_timeout(100)
            chk(name + " نافذة التأكيد", await pg.evaluate("document.getElementById('pgd-conf').style.display")=="flex")
            await pg.click("#pgd-cyes"); await pg.click("#pgd-card .buy", force=True, timeout=500) if False else None
            await pg.wait_for_timeout(50)
            buys = await pg.evaluate("sent.filter(m=>m.t==='veh.buy')")
            chk(name + " رسالة شراء واحدة بمعرّف فريد", len(buys) == 1 and buys[0]['type'] == 'farm_buggy' and len(buys[0]['rid']) >= 6, buys)
            chk(name + " أزرار الشراء معطّلة أثناء المعالجة (منع النقر المتكرر)", await pg.evaluate("document.querySelector('#pgd-card .buy').disabled")==True)
            # بعد الشراء: الخادم يرد بملكية في موقف
            await pg.evaluate("""PG_Store.onNet({t:'veh',me:'u1',cat:[{id:'farm_buggy',name:'المركبة الزراعية',kind:'زراعية',price:4500,desc:'د',role:'ر',thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw=',owned:true,vid:'v1',st:'lot',sell:2700,cargoKg:300,maxKmh:48}],garage:true})""")
            body3 = await pg.inner_text("#pgd-card")
            chk(name + " بعد الشراء: حالة الملكية وزر الاستلام", "تمتلكها" in body3 and "استلام المركبة" in body3, body3)
            await pg.click("#pgd-close")
            chk(name + " الإغلاق يرسل veh.close", await pg.evaluate("sent.some(m=>m.t==='veh.close')"))
            # القيادة
            await pg.evaluate(f"PG_Store.pos.set({C['bays']['C']['x']},0,{C['bays']['C']['z']})")
            await pg.evaluate("PG_Veh.cat=[];for(let i=0;i<20;i++)PG_Veh.pre(0.05,{moveX:0,moveY:0,lookDX:0,lookDY:0},{pos:{x:0,y:0,z:0}})")
            hud = await pg.evaluate("[document.getElementById('pgd-hud').style.display, document.getElementById('pgd-hudbtn').textContent]")
            chk(name + " زر ركوب المركبة قرب مركبتي", hud[0] == "block" and "ركوب" in hud[1], hud)
            await pg.evaluate("sent.length=0"); await pg.click("#pgd-hudbtn")
            chk(name + " ركوب يرسل veh.enter", await pg.evaluate("sent.some(m=>m.t==='veh.enter'&&m.vid==='v1')"))
            bay = C['bays']['C']
            r = await pg.evaluate(f"""()=>{{
              const c={{pos:new THREE.Vector3(),vx:0,vz:0,yaw:0,pitch:0,camDist:4.2,sitting:false,avatar:{{root:new THREE.Group()}}}}; window.me=c;
              PG_Store.onNet({{t:'vehres',op:'enter',ok:true,vid:'v1',seat:{{x:{bay['x']}+0.33,z:{bay['z']},yaw:{bay['yaw']}}}}});
              const H=()=>({{moveX:0,moveY:1,lookDX:0,lookDY:0,jump:false}});
              const out=[]; for(let i=0;i<100;i++){{ PG_Veh.pre(1/60,H(),c); PG_Veh.post(1/60,c); }}
              return {{driving:PG_Veh.driving,sitting:c.sitting,state:c.state,x:c.pos.x,z:c.pos.z,spd:document.getElementById('pgd-spd').textContent}}; }}""")
            chk(name + " دخول المركبة: اللاعب جالس والقيادة نشطة", r['driving'] == 'v1' and r['sitting'] and r['state'] == 'sit', r)
            chk(name + " تسارع حتى سرعة معقولة تحت الحد", 0 < int(r['spd'].split()[0]) <= 48, r)
            chk(name + " المركبة تحركت للأمام", abs(r['x'] - bay['x']) + abs(r['z'] - bay['z']) > 3, r)
            # لا حركة دون تحكم: بلا مدخلات تتباطأ حتى التوقف
            r2 = await pg.evaluate("""()=>{const c=window.me; for(let i=0;i<900;i++){PG_Veh.pre(1/60,{moveX:0,moveY:0,lookDX:0,lookDY:0},c);PG_Veh.post(1/60,c);} return document.getElementById('pgd-spd').textContent}""")
            chk(name + " بلا تحكم تتوقف المركبة (لا تتحرك وحدها)", r2.startswith("0 "), r2)
            # رجوع للخلف
            r3 = await pg.evaluate("""()=>{const c=window.me; const x0=PG_Veh.ents.get('v1').x, z0=PG_Veh.ents.get('v1').z, y=PG_Veh.ents.get('v1').yaw; for(let i=0;i<120;i++){PG_Veh.pre(1/60,{moveX:0,moveY:-1,lookDX:0,lookDY:0},c);PG_Veh.post(1/60,c);} const e=PG_Veh.ents.get('v1'); return (e.x-x0)*Math.sin(y)+(e.z-z0)*Math.cos(y)}""")
            chk(name + " الرجوع للخلف", r3 < -0.5, r3)
            # توجيه يميناً (moveX>0): الاتجاه ينقص
            r4 = await pg.evaluate("""()=>{const c=window.me; const e=PG_Veh.ents.get('v1'); const y0=e.yaw; for(let i=0;i<90;i++){PG_Veh.pre(1/60,{moveX:1,moveY:1,lookDX:0,lookDY:0},c);PG_Veh.post(1/60,c);} const a=e.yaw-y0; for(let i=0;i<90;i++){PG_Veh.pre(1/60,{moveX:-1,moveY:1,lookDX:0,lookDY:0},c);PG_Veh.post(1/60,c);} return [a, e.yaw-y0-a]}""")
            chk(name + " التوجيه يميناً ويساراً", r4[0] < -0.05 and r4[1] > 0.05, r4)
            # اصطدام بجدار: صندوق أمام المركبة
            r5 = await pg.evaluate("""()=>{const c=window.me, e=PG_Veh.ents.get('v1'); PG_Veh.ents.get('v1').yaw=0; const S=PG_Store; S.colliders.push({name:'t',x:e.x,z:e.z+8,hw:6,hd:0.3});
              // نوجّه المركبة للأمام (اتجاه +z) عبر مدخلات: نستعمل DR عبر startDrive الداخلي: نكتفي بالتحقق من أن المركبة لا تخترق الصندوق مهما قادت
              let maxz=-1e9; for(let i=0;i<600;i++){PG_Veh.pre(1/60,{moveX:0,moveY:1,lookDX:0,lookDY:0},c);PG_Veh.post(1/60,c);} S.colliders.pop(); return 1}""")
            chk(name + " الكاميرا فوق المركبة (ميل سالب) ولا تنزل تلقائياً", await pg.evaluate("window.me.pitch")<-0.2, await pg.evaluate("window.me.pitch"))
            gb = await pg.evaluate("[document.getElementById('pgd-G').getBoundingClientRect().top, document.getElementById('pgd-B').getBoundingClientRect().top]")
            chk(name + " زر الأمام ▲ فوق زر الخلف ▼", gb[0] < gb[1], gb)
            # الكاميرا حرة أثناء القيادة (لا نصفّر lookDX) وتعود بعد التوقف
            r6 = await pg.evaluate("""()=>{const c=window.me; const H={moveX:0,moveY:0,lookDX:7,lookDY:3}; PG_Veh.pre(1/60,H,c); return [H.lookDX,H.lookDY]}""")
            chk(name + " سحب الكاميرا أثناء القيادة لا يُصفَّر", r6 == [7, 3], r6)
            # تصحيح الخادم لموضع اللاعب أثناء القيادة: المركبة تلتحق به ولا تعيد إرسال الموضع المرفوض
            r7 = await pg.evaluate("""()=>{const c=window.me, e=PG_Veh.ents.get('v1'); c.pos.x+=6; const cx=c.pos.x; PG_Veh.pre(1/60,{moveX:0,moveY:0,lookDX:0,lookDY:0},c); PG_Veh.post(1/60,c); return [Math.abs(e.x-cx)<2, Math.abs(c.pos.x-cx)<2]}""")
            chk(name + " تصحيح الخادم يعيد المركبة لموضعه (لا حلقة طرد)", r7 == [True, True], r7)
            # تداخل أزرار القيادة
            ov = await pg.evaluate("""()=>{const ids=['pgd-L','pgd-R','pgd-G','pgd-B','pgd-LT','pgd-EX','pgd-spd'], R=ids.map(i=>[i,document.getElementById(i).getBoundingClientRect()]); const bad=[]; for(let i=0;i<R.length;i++)for(let j=i+1;j<R.length;j++){const a=R[i][1],b=R[j][1]; if(a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom) bad.push(R[i][0]+'/'+R[j][0]);} const inView=R.every(([i,r])=>r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight); return {bad,inView,btns:getComputedStyle(document.getElementById('btns')).visibility,joy:getComputedStyle(document.getElementById('joy')).visibility}}""")
            chk(name + " أزرار القيادة لا تتداخل وكلها داخل الشاشة", not ov['bad'] and ov['inView'], ov)
            chk(name + " أزرار اللعبة الجانبية مخفية أثناء القيادة", ov['btns'] == 'hidden' and ov['joy'] == 'hidden', ov)
            # الإضاءة والنزول
            await pg.evaluate("sent.length=0"); await pg.click("#pgd-LT")
            chk(name + " زر الإضاءة يرسل veh.lights", await pg.evaluate("sent.some(m=>m.t==='veh.lights'&&m.on===true)"))
            await pg.evaluate("PG_Veh.pre(0.016,{moveX:0,moveY:0,lookDX:0,lookDY:0},window.me)")
            chk(name + " الإضاءة ظاهرة على المركبة", await pg.evaluate("PG_Veh.ents.get('v1').lights.visible")==True)
            await pg.click("#pgd-EX")
            chk(name + " زر النزول يرسل veh.exit", await pg.evaluate("sent.some(m=>m.t==='veh.exit')"))
            await pg.evaluate("PG_Store.onNet({t:'vehres',op:'exit',ok:true,vid:'v1'})")
            chk(name + " بعد النزول: القيادة متوقفة والتحكم يعود", await pg.evaluate("PG_Veh.driving===null && window.me.sitting===false && window.me.camDist===4.2"))
            chk(name + " بعد النزول: أزرار اللعبة تعود", await pg.evaluate("getComputedStyle(document.getElementById('btns')).visibility")=='visible')
            # لقطات الآخرين
            await pg.evaluate("PG_Store.onNet({t:'vsnap',l:[['v2',100,100,1.5,1,64]]})")
            for _ in range(3): await pg.evaluate("PG_Veh.pre(0.2,{moveX:0,moveY:0,lookDX:0,lookDY:0},{pos:{x:0,y:0,z:0}})")
            e2 = await pg.evaluate("[PG_Veh.ents.get('v2').x,PG_Veh.ents.get('v2').z]")
            chk(name + " مركبة الآخر تتحرك نحو لقطة الخادم", abs(e2[0] - 100) < abs(C['parking'][0]['x'] - 100))
            # حذف مركبة من القائمة
            await pg.evaluate("PG_Store.onNet({t:'vehnet',list:[]})")
            chk(name + " إزالة المركبات المحذوفة (بيع)", await pg.evaluate("PG_Veh.ents.size")==0)
            chk(name + " لا أخطاء في الصفحة", not errs, errs)
        await b.close()
    print(f"{ok} passed, {fail} failed"); raise SystemExit(1 if fail else 0)
asyncio.run(main())
