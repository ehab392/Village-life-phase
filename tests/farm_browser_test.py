# اختبار واجهة المرحلة 3 في متصفح حقيقي (THREE مبسّط): زر استخدام في الحقيبة، وضع تحديد المكان، الكائنات، لوحة التعبئة، أشرطة الحيوانات
import os, json
from playwright.sync_api import sync_playwright
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ok = True
def check(name, cond, extra=''):
    global ok; ok = ok and bool(cond); print(('  ✓ ' if cond else '  ✗ ') + name, extra if not cond else '')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 900, 'height': 600}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.set_content('<body style="margin:0"><canvas id="c" width="900" height="600"></canvas></body>')
    pg.add_script_tag(path=P + '/store_layout.js'); pg.add_script_tag(path=P + '/store_client.js')
    pg.evaluate("""() => {
      class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z} set(x,y,z){this.x=x;this.y=y;this.z=z;return this} }
      class Obj { constructor(){this.position=new V3();this.rotation={y:0};this.scale={x:1,y:1,z:1,setScalar(v){this.x=this.y=this.z=v}};this.children=[];this.visible=true;this.userData={}}
        add(c){this.children.push(c)} remove(c){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1)} clone(){const o=new Obj();o.isMesh=false;return o}
        traverse(f){f(this);this.children.forEach(c=>c.traverse&&c.traverse(f))} }
      class Spr extends Obj { constructor(m){super();this.material=m;this.scale={x:1,y:1,z:1,set(){} }} }
      window.T = { Group:Obj, Vector3:V3, Sprite:Spr, SpriteMaterial:class{}, CanvasTexture:class{constructor(c){this.image=c}}, Raycaster:class{} };
      window.world = new Obj(); window.sent = [];
      PG_Store.attach(world, T, (x,z)=>10);
      PG_Store._instantiate = async () => ({ scene: new Obj() });         // بلا تحميل GLB حقيقي
      PG_Store.conn = { send: (o) => sent.push(o) };
    }""")
    pg.add_script_tag(path=P + '/farm_client.js')
    pg.evaluate("""() => { const L = PG_STORE_LAYOUT; const pen = L.animalPen, a = PG_Store.worldOf((pen.x0+pen.x1)/2, 0);
      PG_Store.pos = { x: a.x, y: 65, z: a.z - 3 }; PG_Store.camera = { getWorldDirection(v){ v.x = 0; v.y = 0; v.z = 1; } }; window.__a = a; }""")
    # 1) زر الاستخدام
    r = pg.evaluate("""() => { const mk = (id) => { const tip = document.createElement('div'); let closed = 0; PG_Store.invTip(id, tip, () => closed++); return { btn: !!tip.querySelector('.pgfm-use'), tip, closed: () => closed }; };
      const f = mk('feed_bag'), t = mk('water_tank'), a = mk('axe'), m = mk('milk_cow'); window.__f = f; return [f.btn, t.btn, a.btn, m.btn]; }""")
    check('زر «استخدام» يظهر للعلف والحافظة فقط', r == [True, True, False, False], r)
    pg.evaluate("__f.tip.querySelector('.pgfm-use').click()"); pg.wait_for_timeout(200)
    check('الضغط على استخدام يغلق الحقيبة ويدخل وضع التحديد', pg.evaluate("__f.closed() === 1 && PG_Store._placing.on && PG_Store._placing.type === 'feed'"))
    check('المجسم الشفاف يظهر أمام اللاعب', pg.evaluate("Math.abs(PG_Store._placing.z - (__a.z - 3 + 2.6)) < 0.01 && world.children.includes(PG_Store._placing.ghost)"))
    pg.keyboard.press('r'); check('R تدوّر المجسم', pg.evaluate("Math.abs(PG_Store._placing.yaw - Math.PI/4) < 1e-6"))
    pg.evaluate("sent.length = 0"); pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
    m = pg.evaluate("sent.find(s => s.t === 'store.place')")
    check('Enter يرسل طلب الوضع بالمكان والاتجاه والمعرّف', m and m['item'] == 'feed_bag' and 'rid' in m and abs(m['yaw'] - 0.785) < 0.01, m)
    pg.evaluate("PG_Store.onResult({ ok: false, message: 'المكان بعيد عنك' })"); check('فشل الوضع يُبقي وضع التحديد', pg.evaluate("PG_Store._placing.on"))
    pg.evaluate("PG_Store.onResult({ ok: true, message: 'وضعت العلف على الأرض' })"); check('نجاح الوضع ينهي وضع التحديد ويزيل المجسم الشفاف', pg.evaluate("!PG_Store._placing.on && !world.children.some(c => c === PG_Store._placing.ghost)"))
    pg.evaluate("sent.length = 0; __f.tip.querySelector('.pgfm-use').click()"); pg.wait_for_timeout(100); pg.keyboard.press('Escape')
    check('Esc يلغي دون إرسال شيء', pg.evaluate("!PG_Store._placing.on && sent.length === 0"))
    # 2) الكائنات في العالم
    pg.evaluate("""() => { const a = __a; PG_Store.onFarm({ objects: [
      { id: 'T1', type: 'water_tank', x: a.x, z: a.z - 2, yaw: 0, where: 'pickup', level: 12, cap: 20 },
      { id: 'F1', type: 'feed', x: a.x + 8, z: a.z, yaw: 0, where: 'pickup', level: 25, cap: 25 } ] }); }""")
    pg.wait_for_timeout(400)
    check('الكائنات الموضوعة تظهر في العالم', pg.evaluate("PG_Store.farmObjects.size === 2 && [...PG_Store.farmObjects.values()].every(o => o.grp && world.children.includes(o.grp))"))
    pg.wait_for_timeout(300)
    check('لوحة القرب تظهر بجانب الحافظة وفيها زرا التعبئة والرفع', pg.evaluate("(() => { const e = document.getElementById('pgfm-near'); return !!e && e.style.display === 'block' && /١٢/.test(e.textContent) && e.querySelectorAll('button').length === 2; })()"))
    pg.evaluate("sent.length = 0; document.querySelectorAll('#pgfm-near button')[0].click(); document.querySelectorAll('#pgfm-near button')[1].click()")
    check('زر التعبئة والرفع يرسلان الطلبين الصحيحين', pg.evaluate("JSON.stringify(sent.map(s => [s.t, s.obj]))") == '[["store.fill","T1"],["store.objPickup","T1"]]')
    pg.evaluate("PG_Store.onFarm({ objects: [ { id: 'T1', type: 'water_tank', x: __a.x, z: __a.z - 2, yaw: 0, where: 'pickup', level: 0, cap: 20 } ] })"); pg.wait_for_timeout(400)
    check('تحديث الكمية وإزالة الكومة المنتهية من العالم', pg.evaluate("PG_Store.farmObjects.size === 1 && PG_Store.farmObjs[0].level === 0"))
    pg.evaluate("PG_Store.pos = { x: __a.x + 40, y: 65, z: __a.z }"); pg.wait_for_timeout(300)
    check('لوحة القرب تختفي عند الابتعاد', pg.evaluate("document.getElementById('pgfm-near').style.display === 'none'"))
    # 2b) الدلو: يملأ من الحافظة، يوضع، يُصبّ فيه
    r = pg.evaluate("""() => { const tip = document.createElement('div'); PG_Store.data = { carry: { water: 4, cap: 10 } }; PG_Store.inv = { milk_bucket_small: 1 };
      PG_Store.invTip('milk_bucket_small', tip, () => {}); return [!!tip.querySelector('.pgfm-use'), /4\\/10/.test(tip.textContent)]; }""")
    check('زر استخدام للدلو يعرض ماء الدلو المحمول', r == [True, True], r)
    pg.evaluate("""() => { PG_Store.pos = { x: __a.x, y: 65, z: __a.z }; PG_Store.onFarm({ objects: [
      { id: 'T2', type: 'water_tank', x: __a.x, z: __a.z - 1.5, yaw: 0, where: 'pickup', level: 18, cap: 20 },
      { id: 'B2', type: 'water_bucket', x: __a.x + 40, z: __a.z, yaw: 0, where: 'pickup', level: 3, cap: 10 } ] }); }""")
    pg.wait_for_timeout(500)
    check('عند الحافظة ومعك دلو: تظهر أزرار تعبئة الحافظة وملء الدلو والرفع', pg.evaluate("[...document.querySelectorAll('#pgfm-near button')].map(b => b.textContent).join('|')") == '💧 تعبئة الحافظة|🪣 ملء الدلو|رفع الحافظة')
    pg.evaluate("sent.length = 0; document.querySelectorAll('#pgfm-near button')[1].click()")
    check('زر ملء الدلو يرسل store.fillBucket', pg.evaluate("sent[0] && sent[0].t === 'store.fillBucket' && sent[0].obj === 'T2'"))
    pg.evaluate("PG_Store.pos = { x: __a.x + 40, y: 65, z: __a.z + 1 }"); pg.wait_for_timeout(500)
    check('عند الدلو الموضوع: صبّ ورفع', pg.evaluate("[...document.querySelectorAll('#pgfm-near button')].map(b => b.textContent).join('|')") == '💧 صبّ الماء|رفع الدلو')
    pg.evaluate("sent.length = 0; document.querySelectorAll('#pgfm-near button')[0].click(); document.querySelectorAll('#pgfm-near button')[1].click()")
    check('صبّ ورفع الدلو يرسلان الطلبين الصحيحين', pg.evaluate("JSON.stringify(sent.map(s => [s.t, s.obj]))") == '[["store.pour","B2"],["store.objPickup","B2"]]')
    pg.evaluate("PG_Store.inv = {}"); pg.wait_for_timeout(400)
    check('بلا دلو في الحقيبة: لا زر صبّ', pg.evaluate("[...document.querySelectorAll('#pgfm-near button')].map(b => b.textContent).join('|')") == 'رفع الدلو')
    pg.evaluate("PG_Store.pos = { x: __a.x, y: 65, z: __a.z }")
    # 3) أشرطة الجوع والعطش فوق الحيوانات
    pg.evaluate("""() => { PG_Store.pos = { x: __a.x, y: 65, z: __a.z }; const w = new T.Group(); w.scale = { x: 1 };
      PG_Store._animals.set('c1', { wrap: w, x: 0, z: 0, meta: { type: 'cow', hunger: 20, thirst: 90, health: 100 } });
      PG_Store._animals.set('far', { wrap: new T.Group(), x: 0, z: 0, meta: { type: 'cow', hunger: 90, thirst: 90, health: 100 } }); PG_Store._animals.get('far').x = 200; }""")
    pg.wait_for_timeout(400)
    check('شريطا الجوع والعطش يظهران فوق الحيوان القريب فقط', pg.evaluate("PG_Store._bars.has('c1') && !PG_Store._bars.has('far')"))
    pg.evaluate("PG_Store._animals.get('c1').meta = { type: 'cow', hunger: 95, thirst: 10, health: 100 }"); pg.wait_for_timeout(400)
    check('الشريط يتحدث مع تغير الحالة', pg.evaluate("PG_Store._bars.get('c1').userData.key === '95,10,100'"))
    check('لا أخطاء في الصفحة', not errs, errs)
    b.close()
print('PASS' if ok else 'FAIL'); raise SystemExit(0 if ok else 1)
