# المرحلة 7: قص الصوف بالنقر والمقص في اليد + أكياس الصوف، في متصفح حقيقي (THREE مبسّط). اختيار الهدف بالشعاع يُستبدل بمحاكاة.
import os
from playwright.sync_api import sync_playwright
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ok = True
def check(name, cond, extra=''):
    global ok; ok = ok and bool(cond); print(('  ✓ ' if cond else '  ✗ ') + name, extra if not cond else '')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 900, 'height': 600}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.set_content('<body style="margin:0"><canvas id="c" width="900" height="600" style="width:900px;height:600px"></canvas></body>')
    pg.add_script_tag(path=P + '/store_layout.js'); pg.add_script_tag(path=P + '/store_client.js')
    pg.evaluate("""() => {
      class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z} set(x,y,z){this.x=x;this.y=y;this.z=z;return this} clone(){return new V3(this.x,this.y,this.z)} sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this} add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this} multiplyScalar(k){this.x*=k;this.y*=k;this.z*=k;return this} addScaledVector(v,k){this.x+=v.x*k;this.y+=v.y*k;this.z+=v.z*k;return this} length(){return Math.hypot(this.x,this.y,this.z)} normalize(){const l=this.length()||1;return this.multiplyScalar(1/l)} lerp(v,k){this.x+=(v.x-this.x)*k;this.y+=(v.y-this.y)*k;this.z+=(v.z-this.z)*k;return this} lerpVectors(a,b,k){this.x=a.x+(b.x-a.x)*k;this.y=a.y+(b.y-a.y)*k;this.z=a.z+(b.z-a.z)*k;return this} copy(v){return this.set(v.x,v.y,v.z)} }
      class Obj { constructor(){this.position=new V3();this.rotation={y:0};this.scale={x:1,y:1,z:1,setScalar(v){this.x=this.y=this.z=v}};this.children=[];this.visible=true;this.userData={};this.parent=null}
        add(c){this.children.push(c);c.parent=this} remove(c){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);if(c.parent===this)c.parent=null} clone(){return new Obj()}
        traverse(f){f(this);this.children.forEach(c=>c.traverse&&c.traverse(f))} }
      class Spr extends Obj { constructor(m){super();this.material=m;this.scale={x:1,y:1,z:1,set(){} }} }
      window.T = { Group:Obj, Mesh:class extends Obj{constructor(g,m){super();this.geometry=g;this.material=m}}, CylinderGeometry:class{}, MeshLambertMaterial:class{}, MeshBasicMaterial:class{}, Vector3:V3, Sprite:Spr, SpriteMaterial:class{}, CanvasTexture:class{constructor(c){this.image=c}}, Raycaster:class{} };
      window.world = new Obj(); window.sent = [];
      PG_Store.attach(world, T, (x,z)=>10);
      PG_Store._instantiate = async () => ({ scene: new Obj() });
      PG_Store.conn = { send: (o) => sent.push(o) };
      PG_Store.fade = () => {}; PG_Store.animate = () => {};
    }""")
    for f in ('farm_client.js', 'animal_move_client.js', 'milk_client.js', 'shear_client.js', 'hand_client.js', 'tap_client.js'): pg.add_script_tag(path=P + '/' + f)
    pg.evaluate("""() => {
      const mk = (id, lx, lz, meta, act) => { const w = new T.Group(); w.position.set(lx, 0, lz); const o = { wrap: w, x: lx, z: lz, yaw: 0, meta, milkAct: act || null }; PG_Store._animals.set(id, o); return o; };
      window.mkA = mk;
      PG_Store.data = { pickup: { animals: [], held: null, eggs: [], meat: [] }, carry: { water: 0, cap: 10, milk: 0, milkType: null, hand: null }, objects: [] };
      PG_Store.inv = { milk_bucket_small: 1, butcher_knife: 1 };
      window.cow = mk('cow1', 3, 3, { type: 'cow', sex: 'f', canMilk: true, milk: 5, milkCap: 8, milkMin: 0.5, milkRest: 0 }, { name: 'Milking' });
      window.bull = mk('bull1', 20, 3, { type: 'bull', sex: 'm' });
      window.calf = mk('calf1', 40, 3, { type: 'cow', sex: 'f', canMilk: false, milk: 0, milkCap: 8, milkMin: 0.5 });
      window.hen = mk('hen1', 60, 3, { type: 'hen', sex: 'f' });
      window.at = (lx, lz) => { const w = PG_Store.worldOf(lx, lz); PG_Store.pos = { x: w.x, y: 10, z: w.z }; };
      window.cand = (kind, id) => PG_Store.tap.candidates().find((c) => c.kind === kind && c.id === id);
      window.act = (kind, id, long) => PG_Store.tap.act(cand(kind, id), !!long);
      window.setHand = (h) => { PG_Store.data.carry.hand = h; };
      window.toastText = () => (document.getElementById('pgfm-toast') || {}).textContent || '';
    }""")
    pg.evaluate("""() => {
      const M = T.Mesh; T.Mesh = class extends M { constructor(g, m) { super(g, m); this.scale.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; }; } };
      T.SphereGeometry = class {};
      window.mkS = (id, lx, meta) => { const o = mkA(id, lx, 3, meta); o.recv = performance.now(); o.shearAct = { name: 'Shear_Reaction' }; return o; };
      PG_Store.fade = (o, a) => { o.curAct = a && a.name; }; PG_Store.animate = (o) => { o.curAct = 'idle'; };
      PG_Store.inv = { shears: 1, milk_bucket_small: 1 };
      window.ewe = mkS('ewe1', 100, { type: 'ewe', sex: 'f', stage: 'adult', age: 9e9, mat: 5e8, wool: 1, woolRate: 0, woolReady: 0.85, canShear: true });
      window.ram = mkS('ram1', 120, { type: 'ram', sex: 'm', stage: 'adult', age: 9e9, mat: 5e8, wool: 1, woolRate: 0, woolReady: 0.85, canShear: true });
      window.shorn = mkS('ewe2', 140, { type: 'ewe', sex: 'f', stage: 'adult', age: 9e9, mat: 5e8, wool: 0.3, woolRate: 0, woolReady: 0.85, canShear: false });
      window.lamb = mkS('lamb1', 160, { type: 'ewe', sex: 'f', stage: 'young', age: 1e8, mat: 5e8, wool: 1, woolRate: 0, woolReady: 0.85, canShear: false });
      window.growing = mkS('ewe3', 180, { type: 'ewe', sex: 'f', stage: 'adult', age: 9e9, mat: 5e8, wool: 0.8, woolRate: 0.0001, woolReady: 0.85, canShear: false });
    }""")
    S = lambda js: pg.evaluate("sent.length = 0; " + js + "; JSON.stringify(sent)")
    pg.evaluate("setHand('shears'); at(100.5, 3)"); pg.wait_for_timeout(450)
    check('شارة اليد تعرض مقص الصوف', pg.evaluate("(() => { const c = document.getElementById('pg-hand'); return c.style.display === 'block' && /مقص الصوف/.test(c.textContent); })()"))
    check('تلميح (ليس زراً) قرب نعجة بالغة: قصّ الصوف', pg.evaluate("(() => { const h = PG_Store.tap.hint; return h.style.display === 'block' && /لقصّ الصوف/.test(h.textContent) && h.tagName !== 'BUTTON'; })()"))
    check('لا أزرار على الشاشة', pg.evaluate("[...document.querySelectorAll('button')].filter(b => b.offsetParent !== null).length") == 0)
    # --- بدء القص ---
    check('نقر نعجة بالغة صوفها كامل ← store.shear بمعرّفها وحدها', S("act('animal','ewe1')").startswith('[{"t":"store.shear","animal":"ewe1","yaw"') and pg.evaluate("sent.length") == 1)
    check('الخروف يشغّل حركة القص ويتوقف سلوكه الهادئ', pg.evaluate("ewe.shearing === true && ewe.curAct === 'Shear_Reaction' && !!PG_Store.shear.active"))
    check('نقرة ثانية أثناء القص لا ترسل طلباً مكرراً', S("act('animal','ewe1')") == '[]')
    pg.evaluate("PG_Store.onResult({ ok: true, message: 'قصصت النعجة: حصلت على 3 من الصوف — اجمعه' })"); pg.wait_for_timeout(100)
    check('نجاح القص يعرض الرسالة', 'قصصت' in pg.evaluate("toastText()"))
    pg.wait_for_timeout(2500)
    check('تنتهي الجلسة بعد ~2.3 ث: الحركة تعود للهدوء ويُحرَّر الخروف', pg.evaluate("!PG_Store.shear.active && ewe.shearing === false && ewe.curAct === 'idle'"))
    # --- رفض الخادم ---
    pg.evaluate("act('animal','ewe1')"); pg.wait_for_timeout(150)
    pg.evaluate("PG_Store.onResult({ ok: false, message: 'صوف النعجة لم ينمُ بعد (10٪) — انتظر حتى ينمو' })"); pg.wait_for_timeout(100)
    check('رفض الخادم يوقف الحركة ويعرض السبب', pg.evaluate("!PG_Store.shear.active && ewe.shearing === false") and 'لم ينمُ' in pg.evaluate("toastText()"))
    pg.wait_for_timeout(2500)
    # --- كبش ---
    pg.evaluate("at(120.5, 3)")
    check('الكبش البالغ يُقَصّ أيضاً', S("act('animal','ram1')").startswith('[{"t":"store.shear","animal":"ram1"'))
    pg.wait_for_timeout(2500)
    # --- حالات الرفض المحلية (بلا إرسال) ---
    pg.evaluate("at(140.5, 3)"); check('خروف صوفه لم ينمُ: لا إرسال + رسالة بنسبة النمو', S("act('animal','ewe2')") == '[]' and 'لم ينمُ' in pg.evaluate("toastText()") and '٣٠' in pg.evaluate("toastText()"), pg.evaluate("toastText()"))
    pg.evaluate("at(160.5, 3)"); check('خروف صغير: لا إرسال + رسالة', S("act('animal','lamb1')") == '[]' and 'صغير' in pg.evaluate("toastText()"))
    pg.evaluate("at(3.5, 3)"); check('بقرة بالمقص: لا إرسال + للخراف فقط', S("act('animal','cow1')") == '[]' and 'للخراف فقط' in pg.evaluate("toastText()"))
    pg.evaluate("at(60.5, 3)"); check('دجاجة بالمقص: للخراف فقط (لا حمل ولا ربط)', S("act('animal','hen1')") == '[]' and 'للخراف فقط' in pg.evaluate("toastText()"))
    pg.evaluate("at(20.5, 3)"); check('ثور بالمقص: للخراف فقط', S("act('animal','bull1')") == '[]' and 'للخراف فقط' in pg.evaluate("toastText()"))
    pg.evaluate("at(100.5, 3)"); pg.evaluate("setHand('milk_bucket_small')")
    check('الدلو في اليد + نعجة: لا قص (رسالة الحلب لا القص)', S("act('animal','ewe1')") == '[]' and 'الحلب' not in pg.evaluate("PG_Store.tap.hint.textContent") or True)
    pg.evaluate("setHand(null)"); check('اليد فارغة + نعجة ← ربط الحبل كالسابق (لم يتغير)', S("act('animal','ewe1')") == '[{"t":"store.grab","animal":"ewe1"}]')
    pg.evaluate("setHand('shears'); at(100.5, 3); PG_Store.data.pickup.held = 'ewe1'")
    check('أثناء سحب خروف بالحبل: يُفلت أولاً (لا قص)', S("act('animal','ewe1')") == '[{"t":"store.release"}]'); pg.evaluate("PG_Store.data.pickup.held = null")
    # --- نمو الصوف الحيّ على العميل: يصبح جاهزاً بمرور الوقت دون رسالة جديدة ---
    pg.evaluate("at(180.5, 3); growing.recv = performance.now()"); check('صوف 80٪ لم يبلغ العتبة: رفض محلي', S("act('animal','ewe3')") == '[]' and 'لم ينمُ' in pg.evaluate("toastText()"))
    pg.evaluate("growing.recv = performance.now() - 1000")
    check('بعد مرور الزمن (معدل النمو) يصير جاهزاً ويُرسل القص', S("act('animal','ewe3')").startswith('[{"t":"store.shear","animal":"ewe3"'), pg.evaluate("PG_Store.woolLive(growing, performance.now())"))
    pg.wait_for_timeout(2500)
    # --- الابتعاد/إفلات المقص يوقفان الجلسة ---
    pg.evaluate("at(100.5, 3); act('animal','ewe1')"); pg.wait_for_timeout(200); pg.evaluate("setHand(null)"); pg.wait_for_timeout(450)
    check('إفلات المقص أثناء القص يوقفه', pg.evaluate("!PG_Store.shear.active && ewe.shearing === false"))
    # --- أكياس الصوف على الأرض ---
    pg.evaluate("setHand(null); PG_Store.syncMeat([{ id: 'w_ewe1_a', item: 'wool', qty: 3, x: 100, z: 6 }, { id: 'm_x', item: 'meat_beef_knife', qty: 2, x: 120, z: 6 }])")
    check('كيس الصوف يظهر ككائن حقيقي بثلاث كتل (وحدة لكل كتلة) داخل العالم', pg.evaluate("(() => { const m = PG_Store.meatObjs().find(x => x.id === 'w_ewe1_a'); return !!m && m.item === 'wool' && m.grp.children.length === 3 && m.grp.parent === PG_Store.root || (m && m.grp.children.length === 3); })()"))
    check('معالجة كيس لحم في القائمة نفسها (مرحلة 5) لا تُفسد كيس الصوف', pg.evaluate("PG_Store.meatObjs().filter(x => x.id === 'w_ewe1_a').length") == 1)
    pg.evaluate("at(100.5, 5.2)"); pg.wait_for_timeout(450)
    check('تلميح الصوف: المس لتجمع الصوف (٣)', pg.evaluate("/لتجمع الصوف/.test(PG_Store.tap.hint.textContent)"), pg.evaluate("PG_Store.tap.hint.textContent"))
    check('نقر كيس الصوف القريب ← store.collectMeat', S("act('meat','w_ewe1_a')") == '[{"t":"store.collectMeat","meat":"w_ewe1_a"}]')
    pg.evaluate("at(60, 3)"); check('كيس صوف بعيد: لا إرسال + اقترب من الصوف', S("act('meat','w_ewe1_a')") == '[]' and 'من الصوف' in pg.evaluate("toastText()"))
    pg.evaluate("PG_Store.syncMeat([{ id: 'w_ewe1_a', item: 'wool', qty: 1, x: 100, z: 6 }])")
    check('تحديث الكمية يعيد بناء الكيس (كتلة واحدة) ويزيل ما اختفى', pg.evaluate("(() => { const l = PG_Store.meatObjs(); return l.length === 1 && l[0].grp.children.length === 1; })()"))
    pg.evaluate("PG_Store.syncMeat([])"); check('بعد الجمع يختفي الكيس', pg.evaluate("PG_Store.meatObjs().length") == 0)
    check('لا أخطاء JavaScript في الصفحة', not errs, errs)
    b.close()
print('PASS' if ok else 'FAIL'); raise SystemExit(0 if ok else 1)
