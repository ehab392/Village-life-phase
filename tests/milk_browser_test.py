# اختبار واجهة المرحلة 6 في متصفح حقيقي (THREE مبسّط): زر الحلب بالضغط المطوّل، ظهوره للإناث البالغة فقط، الدلو تحت الحيوان، الدلو الكبير
import os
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
      class Obj { constructor(){this.position=new V3();this.rotation={y:0};this.scale={x:1,y:1,z:1,setScalar(v){this.x=this.y=this.z=v}};this.children=[];this.visible=true;this.userData={};this.parent=null}
        add(c){this.children.push(c);c.parent=this} remove(c){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);if(c.parent===this)c.parent=null} clone(){const o=new Obj();o.isMesh=false;return o}
        traverse(f){f(this);this.children.forEach(c=>c.traverse&&c.traverse(f))} }
      class Spr extends Obj { constructor(m){super();this.material=m;this.scale={x:1,y:1,z:1,set(){} }} }
      window.T = { Group:Obj, Mesh:class extends Obj{constructor(g,m){super();this.geometry=g;this.material=m}}, CylinderGeometry:class{}, MeshLambertMaterial:class{}, Vector3:V3, Sprite:Spr, SpriteMaterial:class{}, CanvasTexture:class{constructor(c){this.image=c}}, Raycaster:class{} };
      window.world = new Obj(); window.sent = []; window.fades = [];
      PG_Store.attach(world, T, (x,z)=>10);
      PG_Store._instantiate = async () => ({ scene: new Obj() });
      PG_Store.conn = { send: (o) => sent.push(o) };
      PG_Store.fade = (o, a) => fades.push(a);
      PG_Store.animate = (o) => { o.animated = (o.animated || 0) + 1; };
    }""")
    pg.add_script_tag(path=P + '/farm_client.js'); pg.add_script_tag(path=P + '/milk_client.js')
    pg.evaluate("""() => {
      const mkAnimal = (id, lx, lz, meta, act) => { const w = new T.Group(); w.position.set(lx, 0, lz); const o = { wrap: w, x: lx, z: lz, yaw: 0, meta, milkAct: act || null }; PG_Store._animals.set(id, o); return o; };
      window.mk = mkAnimal;
      PG_Store.data = { pickup: { animals: [], held: null, eggs: [], meat: [] }, carry: { water: 0, cap: 10, milk: 0, milkType: null }, objects: [] };
      PG_Store.inv = { milk_bucket_small: 1 };
      window.cow = mkAnimal('cow1', 3, 3, { type: 'cow', canMilk: true, milk: 5, milkCap: 8, milkMin: 0.5, milkRest: 0 }, { name: 'Milking' });
      window.bull = mkAnimal('bull1', 20, 3, { type: 'bull' });
      window.calf = mkAnimal('calf1', 40, 3, { type: 'cow', canMilk: false, milk: 0, milkCap: 8, milkMin: 0.5 });
      window.goat = mkAnimal('goat1', 60, 3, { type: 'goat_doe', canMilk: true, milk: 0.1, milkCap: 2.4, milkMin: 0.2, milkRest: 0 }, { name: 'Milking_Loop' });
      const at = (lx, lz) => { const w = PG_Store.worldOf(lx, lz); PG_Store.pos = { x: w.x, y: 10, z: w.z }; }; window.at = at;
    }""")
    panel = "document.getElementById('pgml')"
    pg.evaluate("at(20.5, 3)"); pg.wait_for_timeout(450)
    check('قرب الثور: لا زر حلب', pg.evaluate(f"{panel}.style.display === 'none'"))
    pg.evaluate("at(40.5, 3)"); pg.wait_for_timeout(450)
    check('قرب العجل الصغير: لا زر حلب', pg.evaluate(f"{panel}.style.display === 'none'"))
    pg.evaluate("at(3.5, 3)"); pg.wait_for_timeout(450)
    check('قرب البقرة البالغة: يظهر زر الحلب مع حالة الضرع والدلو', pg.evaluate(f"{panel}.style.display === 'block' && /حلب/.test(PG_Store.milk.btn.textContent) && /٥/.test({panel}.textContent) && /٨/.test({panel}.textContent)"))
    pg.evaluate("PG_Store.inv = {}"); pg.wait_for_timeout(300)
    check('بلا دلو: الزر يطلب الدلو ولا يُرسل شيئاً عند الضغط', pg.evaluate("(() => { sent.length = 0; PG_Store.milk.start('cow1'); return /الدلو/.test(PG_Store.milk.btn.textContent) && sent.length === 0 && !PG_Store.milk.active; })()"))
    pg.evaluate("PG_Store.inv = { milk_bucket_small: 1 }"); pg.wait_for_timeout(300)
    # ضغط مطوّل حقيقي
    pg.evaluate("sent.length = 0; fades.length = 0")
    box = pg.evaluate("(() => { const r = PG_Store.milk.btn.getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2]; })()")
    pg.mouse.move(box[0], box[1]); pg.mouse.down(); pg.wait_for_timeout(1300)
    n = pg.evaluate("sent.filter(s => s.t === 'store.milk' && s.animal === 'cow1').length")
    check('الضغط المطوّل يرسل store.milk فوراً ثم بتكرار', n >= 3, n)
    check('الحيوان يشغّل حركة الحلب ويتجمد سلوكه المحيطي', pg.evaluate("cow.milking === true && fades.length >= 1 && fades[0].name === 'Milking'"))
    check('مجسم الدلو يظهر تحت الحيوان فعلاً داخل العالم', pg.evaluate("(() => { const b = PG_Store.root.children.find(c => c.children && c.children.length >= 1 && Math.hypot(c.position.x - cow.x, c.position.z - cow.z) < 1.2); return !!b && b.visible; })()"))
    pg.evaluate("PG_Store.data.carry = { water: 0, cap: 10, milk: 5, milkType: 'cow' }"); pg.wait_for_timeout(400)
    check('سطح الحليب في الدلو يرتفع مع كمية الدلو', pg.evaluate("(() => { const b = PG_Store.root.children.find(c => c.children && Math.hypot(c.position.x - cow.x, c.position.z - cow.z) < 1.2); const s = b.children.find(c => c.geometry); return s && s.visible && s.position.y > 0.2; })()"))
    pg.mouse.up(); pg.wait_for_timeout(100)
    before = pg.evaluate("sent.length"); pg.wait_for_timeout(900)
    check('ترك الزر يوقف الإرسال والحركة', pg.evaluate("sent.length") == before and pg.evaluate("cow.milking === false && !PG_Store.milk.active"))
    # خطأ من الخادم يوقف الحلب
    pg.mouse.move(box[0], box[1]); pg.mouse.down(); pg.wait_for_timeout(200)
    pg.evaluate("PG_Store.onResult({ ok: false, message: 'لا يوجد حليب كافٍ الآن — انتظر حتى يمتلئ الضرع' })"); pg.wait_for_timeout(100)
    b1 = pg.evaluate("sent.length"); pg.wait_for_timeout(1000)
    check('رفض الخادم يوقف الحلب ويعرض الرسالة', pg.evaluate("sent.length") == b1 and pg.evaluate("!PG_Store.milk.active && /لا يوجد حليب/.test(document.getElementById('pgfm-toast').textContent)"))
    pg.mouse.up()
    # الابتعاد أثناء الحلب
    pg.evaluate("PG_Store.milk.start('cow1')"); pg.wait_for_timeout(300)
    pg.evaluate("at(30, 3)"); pg.wait_for_timeout(500)
    check('الابتعاد أثناء الحلب يوقفه ويخفي اللوحة', pg.evaluate(f"!PG_Store.milk.active && {panel}.style.display === 'none'"))
    # الماعز: ضرع شبه فارغ
    pg.evaluate("at(60.5, 3)"); pg.wait_for_timeout(450)
    check('الماعز: الزر يتعطل بصرياً إن لم يكفِ الحليب', pg.evaluate("PG_Store.milk.btn.className === 'off' && /لا حليب/.test(PG_Store.milk.btn.textContent)"))
    # الدلو الكبير
    pg.evaluate("""() => { const a = PG_Store.worldOf(80, 3); window.__a = a; PG_Store.pos = { x: a.x, y: 10, z: a.z - 1.5 };
      PG_Store.data.carry = { water: 0, cap: 10, milk: 4, milkType: 'cow' };
      PG_Store.onFarm({ objects: [{ id: 'C1', type: 'milk_can', x: a.x, z: a.z, yaw: 0, where: 'pickup', level: 12, cap: 49, milkType: 'cow' }] }); }""")
    pg.wait_for_timeout(600)
    check('الدلو الكبير يظهر في العالم', pg.evaluate("PG_Store.farmObjects.size === 1 && [...PG_Store.farmObjects.values()][0].grp"))
    txt = pg.evaluate("document.getElementById('pgfm-near').textContent")
    check('لوحة القرب: كمية الحليب ونوعه وحليب دلوي', pg.evaluate("document.getElementById('pgfm-near').style.display") == 'block' and 'بقر' in txt and '١٢' in txt, txt)
    pg.evaluate("sent.length = 0; for (const bt of document.querySelectorAll('#pgfm-near button')) bt.click()")
    got = pg.evaluate("JSON.stringify(sent.map(s => [s.t, s.obj, s.qty ?? null]))")
    check('أزرار التفريغ وأخذ الكل وأخذ ١٠ ترسل الطلبات الصحيحة', got == '[["store.pourMilk","C1",null],["store.takeMilk","C1",null],["store.takeMilk","C1",10]]', got)
    pg.evaluate("PG_Store.data.carry = { water: 0, cap: 10, milk: 0, milkType: null }; PG_Store.onFarm({ objects: [{ id: 'C1', type: 'milk_can', x: __a.x, z: __a.z, yaw: 0, where: 'pickup', level: 0, cap: 49, milkType: null }] })"); pg.wait_for_timeout(500)
    bts = pg.evaluate("[...document.querySelectorAll('#pgfm-near button')].map(b => b.textContent)")
    check('الدلو الكبير الفارغ: يُعرض «رفع الدلو» فقط', bts == ['رفع الدلو'], bts)
    pg.evaluate("""() => { const tip = document.createElement('div'); window.__closed = 0; PG_Store.invTip('milk_bucket_large', tip, () => window.__closed++); window.__has = !!tip.querySelector('.pgfm-use'); tip.querySelector('.pgfm-use').click(); }"""); pg.wait_for_timeout(400)
    r = pg.evaluate("[__has, __closed, PG_Store._placing.on && PG_Store._placing.type]")
    check('«استخدام» للدلو الكبير يدخل وضع الوضع بنوع milk_can', r == [True, 1, 'milk_can'], r)
    check('لا أخطاء في الصفحة', not errs, errs)
    b.close()
print('PASS' if ok else 'FAIL'); raise SystemExit(0 if ok else 1)
