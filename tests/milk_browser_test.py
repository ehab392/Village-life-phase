# واجهة التفاعل بالنقر (بدل الأزرار) + الأداة في اليد، في متصفح حقيقي (THREE مبسّط). اختيار الهدف بالشعاع يُستبدل بـ pick مُحاكى.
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
    for f in ('farm_client.js', 'animal_move_client.js', 'milk_client.js', 'hand_client.js', 'tap_client.js'): pg.add_script_tag(path=P + '/' + f)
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
    visible_buttons = "[...document.querySelectorAll('button')].filter(b => b.offsetParent !== null).length"
    pg.evaluate("at(3.5, 3)"); pg.wait_for_timeout(500)
    check('لا أزرار على الشاشة قرب حيوان بيده فارغة', pg.evaluate(visible_buttons) == 0, pg.evaluate(visible_buttons))
    check('سطر تلميح (ليس زراً) يشرح ما تفعله النقرة', pg.evaluate("(() => { const h = PG_Store.tap.hint; return h.style.display === 'block' && /لربطها بالحبل/.test(h.textContent) && h.tagName !== 'BUTTON'; })()"))
    check('شارة اليد مخفية حين لا أداة', pg.evaluate("document.getElementById('pg-hand').style.display") == 'none')
    # --- إمساك الأداة من الحقيبة ---
    r = pg.evaluate("""() => { const tip = document.createElement('div'); let closed = 0; PG_Store.invTip('milk_bucket_small', tip, () => closed++); const bs = [...tip.querySelectorAll('button')].map(x => x.textContent); const hb = [...tip.querySelectorAll('button')].find(x => /إمساك/.test(x.textContent)); sent.length = 0; hb.click(); return [bs.length, !!hb, JSON.stringify(sent), closed]; }""")
    check('بطاقة الدلو في الحقيبة فيها «إمساك» يرسل store.hold', r[1] and r[2] == '[{"t":"store.hold","item":"milk_bucket_small"}]' and r[3] == 1, r)
    r = pg.evaluate("""() => { const tip = document.createElement('div'); PG_Store.invTip('butcher_knife', tip, () => {}); return [...tip.querySelectorAll('button')].map(x => x.textContent); }""")
    check('السكين أيضاً قابلة للإمساك', len(r) == 1 and 'إمساك' in r[0], r)
    r = pg.evaluate("""() => { const tip = document.createElement('div'); PG_Store.invTip('axe', tip, () => {}); return tip.querySelectorAll('button').length; }""")
    check('عنصر غير قابل للإمساك لا يحصل على زر', r == 0, r)
    pg.evaluate("setHand('milk_bucket_small')"); pg.wait_for_timeout(450)
    check('الشارة تُظهر الأداة في اليد', pg.evaluate("(() => { const c = document.getElementById('pg-hand'); return c.style.display === 'block' && /الدلو الصغير/.test(c.textContent); })()"))
    check('مجسم الأداة يظهر بجانب اللاعب', pg.evaluate("!!PG_Store.heldTool.model && PG_Store.heldTool.model.visible"))
    pg.evaluate("sent.length = 0; document.getElementById('pg-hand').click()"); check('لمس الشارة يفلت الأداة', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.hold","item":null}]')
    pg.evaluate("setHand(null)")
    # --- حيوانات ---
    pg.evaluate("sent.length = 0; act('animal','cow1')"); check('اليد فارغة + نقر بقرة ← ربط الحبل', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.grab","animal":"cow1"}]')
    pg.evaluate("PG_Store.data.pickup.held = 'cow1'; sent.length = 0; act('animal','cow1')"); check('نقر البقرة المربوطة ← فك الحبل', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.release"}]'); pg.evaluate("PG_Store.data.pickup.held = null")
    pg.evaluate("at(60.5, 3); sent.length = 0; act('animal','hen1')"); check('اليد فارغة + نقر دجاجة ← حملها', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.grab","animal":"hen1"}]')
    pg.evaluate("at(3.5, 3); sent.length = 0; act('animal','bull1')"); check('حيوان بعيد: لا إرسال وتنبيه بالاقتراب', pg.evaluate("sent.length") == 0 and 'اقترب' in pg.evaluate("toastText()"))
    pg.evaluate("setHand('milk_bucket_small'); at(20.5, 3); sent.length = 0; act('animal','bull1')"); check('الدلو في اليد + ثور: لا حلب ولا ربط (رسالة)', pg.evaluate("sent.length") == 0 and 'الذكور' in pg.evaluate("toastText()"))
    pg.evaluate("at(40.5, 3); sent.length = 0; act('animal','calf1')"); check('الدلو في اليد + عجلة صغيرة: لا حلب (رسالة)', pg.evaluate("sent.length") == 0 and 'صغيرة' in pg.evaluate("toastText()"))
    # --- الحلب بالنقر ---
    pg.evaluate("at(3.5, 3); sent.length = 0; act('animal','cow1')"); pg.wait_for_timeout(1300)
    n = pg.evaluate("sent.filter(s => s.t === 'store.milk' && s.animal === 'cow1').length")
    check('نقر البقرة والدلو في اليد يبدأ الحلب المتكرر', n >= 3 and pg.evaluate("!!PG_Store.milk.active"), n)
    check('سطر حالة الحلب ظاهر وليس زراً', pg.evaluate("PG_Store.milk.line.style.display === 'block' && PG_Store.milk.line.tagName === 'DIV'") and pg.evaluate(visible_buttons) == 0)
    check('مجسم الدلو تحت الحيوان داخل العالم', pg.evaluate("(() => { const b = PG_Store.root.children.find(c => c.children && c.children.length >= 1 && Math.hypot(c.position.x - cow.x, c.position.z - cow.z) < 1.2); return !!b && b.visible; })()"))
    pg.evaluate("sent.length = 0; act('animal','cow1')"); b0 = pg.evaluate("sent.length"); pg.wait_for_timeout(900)
    check('نقر البقرة ثانية يوقف الحلب', pg.evaluate("!PG_Store.milk.active && sent.length") == b0 or (not pg.evaluate("!!PG_Store.milk.active")))
    pg.evaluate("act('animal','cow1')"); pg.wait_for_timeout(200); pg.evaluate("setHand(null)"); pg.wait_for_timeout(450)
    check('إفلات الدلو أثناء الحلب يوقفه', pg.evaluate("!PG_Store.milk.active"))
    pg.evaluate("setHand('milk_bucket_small'); act('animal','cow1')"); pg.wait_for_timeout(200)
    pg.evaluate("PG_Store.onResult({ ok: false, message: 'لا يوجد حليب كافٍ الآن' })"); pg.wait_for_timeout(100)
    check('رفض الخادم يوقف الحلب ويعرض الرسالة', pg.evaluate("!PG_Store.milk.active") and 'لا يوجد حليب' in pg.evaluate("toastText()"))
    pg.evaluate("act('animal','cow1')"); pg.wait_for_timeout(200); pg.evaluate("at(30, 3)"); pg.wait_for_timeout(450)
    check('الابتعاد أثناء الحلب يوقفه', pg.evaluate("!PG_Store.milk.active"))
    # --- السكين ---
    pg.evaluate("setHand('butcher_knife'); at(3.5, 3); sent.length = 0; act('animal','cow1')")
    check('السكين في اليد + نقر البقرة ← نافذة تأكيد بلا إرسال بعد', pg.evaluate("!!document.getElementById('pg-confirm') && sent.length === 0"))
    pg.evaluate("[...document.querySelectorAll('#pg-confirm button')].find(x => x.textContent === 'إلغاء').click()")
    check('إلغاء التأكيد لا يرسل شيئاً', pg.evaluate("!document.getElementById('pg-confirm') && sent.length === 0"))
    pg.evaluate("act('animal','cow1'); [...document.querySelectorAll('#pg-confirm button')].find(x => x.textContent === 'تجهيز').click()")
    check('تأكيد التجهيز يرسل store.butcher', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.butcher","animal":"cow1"}]')
    pg.evaluate("setHand(null)")
    # --- الأجسام الموضوعة ---
    pg.evaluate("""() => { const a = PG_Store.worldOf(80, 3); window.__a = a; PG_Store.pos = { x: a.x, y: 10, z: a.z - 1.5 };
      PG_Store.onFarm({ objects: [
        { id: 'T1', type: 'water_tank', x: a.x, z: a.z, yaw: 0, where: 'pickup', level: 30, cap: 100 },
        { id: 'B1', type: 'water_bucket', x: a.x + 1.5, z: a.z, yaw: 0, where: 'pickup', level: 2, cap: 10 },
        { id: 'C1', type: 'milk_can', x: a.x - 1.5, z: a.z, yaw: 0, where: 'pickup', level: 12, cap: 49, milkType: 'cow' },
        { id: 'F1', type: 'feed', x: a.x, z: a.z + 1.5, yaw: 0, where: 'pickup', level: 10, cap: 25 }] }); }""")
    pg.wait_for_timeout(500)
    S = lambda js: pg.evaluate("sent.length = 0; " + js + "; JSON.stringify(sent)")
    check('الحافظة + يد فارغة ← تعبئة الحافظة', S("act('obj','T1')") == '[{"t":"store.fill","obj":"T1"}]')
    pg.evaluate("setHand('milk_bucket_small')")
    check('الحافظة + الدلو في اليد ← ملء الدلو بالماء', S("act('obj','T1')") == '[{"t":"store.fillBucket","obj":"T1"}]')
    pg.evaluate("PG_Store.data.carry.water = 8")
    check('الدلو الموضوع + دلو بماء في اليد ← صبّ الماء', S("act('obj','B1')") == '[{"t":"store.pour","obj":"B1"}]')
    pg.evaluate("setHand(null)")
    check('الدلو الموضوع + يد فارغة ← رفعه بالنقر', S("act('obj','B1')") == '[{"t":"store.objPickup","obj":"B1"}]')
    pg.evaluate("setHand('milk_bucket_small'); PG_Store.data.carry.water = 0; PG_Store.data.carry.milk = 4; PG_Store.data.carry.milkType = 'cow'")
    check('الدلو الكبير + حليب في دلوك ← تفريغ الحليب', S("act('obj','C1')") == '[{"t":"store.pourMilk","obj":"C1"}]')
    check('حليب الدلو ولا يُصبّ في دلو الماء (رسالة)', S("act('obj','B1')") == '[]' and 'الدلو الكبير' in pg.evaluate("toastText()"))
    pg.evaluate("PG_Store.data.carry.milk = 0; setHand(null)")
    check('الدلو الكبير فيه حليب + يد فارغة ← أخذ الحليب للحقيبة', S("act('obj','C1')") == '[{"t":"store.takeMilk","obj":"C1"}]')
    pg.evaluate("PG_Store.onFarm({ objects: [{ id: 'C1', type: 'milk_can', x: __a.x - 1.5, z: __a.z, yaw: 0, where: 'pickup', level: 0, cap: 49, milkType: null }, { id: 'T1', type: 'water_tank', x: __a.x, z: __a.z, yaw: 0, where: 'pickup', level: 100, cap: 100 }, { id: 'F1', type: 'feed', x: __a.x, z: __a.z + 1.5, yaw: 0, where: 'pickup', level: 10, cap: 25 }] })"); pg.wait_for_timeout(400)
    check('الدلو الكبير الفارغ ← رفعه بالنقر', S("act('obj','C1')") == '[{"t":"store.objPickup","obj":"C1"}]')
    check('الحافظة الممتلئة بيد فارغة: لا إرسال (تلميح للضغط المطوّل)', S("act('obj','T1')") == '[]')
    check('الضغط المطوّل على الحافظة ← رفعها', S("act('obj','T1', true)") == '[{"t":"store.objPickup","obj":"T1"}]')
    check('الضغط المطوّل على العلف: لا رفع', S("act('obj','F1', true)") == '[]')
    pg.evaluate("at(40, 3)"); check('جسم بعيد: لا إرسال', S("act('obj','T1', true)") == '[]' and 'اقترب' in pg.evaluate("toastText()"))
    # --- خط الأحداث الحقيقي: نقرة وضغط مطوّل وسحب ---
    pg.evaluate("at(3.5, 3); PG_Store.data.carry.hand = null; window.__pickTarget = null; PG_Store.tap.pick = () => window.__pickTarget && cand(window.__pickTarget[0], window.__pickTarget[1]);")
    pg.evaluate("window.__pickTarget = ['animal','cow1']; sent.length = 0"); pg.mouse.move(450, 300); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(100)
    check('نقرة حقيقية على الشاشة تنفّذ الفعل', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.grab","animal":"cow1"}]')
    pg.evaluate("sent.length = 0"); pg.mouse.move(450, 300); pg.mouse.down(); pg.mouse.move(520, 340, steps=4); pg.mouse.up(); pg.wait_for_timeout(100)
    check('سحب الكاميرا ليس نقرة', pg.evaluate("sent.length") == 0)
    pg.evaluate("at(80.5, 1.5); window.__pickTarget = ['obj','T1']; sent.length = 0"); pg.mouse.move(450, 300); pg.mouse.down(); pg.wait_for_timeout(850); pg.mouse.up(); pg.wait_for_timeout(100)
    check('ضغط مطوّل حقيقي على حافظة يرفعها مرة واحدة فقط', pg.evaluate("JSON.stringify(sent)") == '[{"t":"store.objPickup","obj":"T1"}]')
    pg.evaluate("window.__pickTarget = ['animal','cow1']; at(3.5,3); sent.length = 0"); pg.mouse.move(450, 300); pg.mouse.down(); pg.wait_for_timeout(850); pg.mouse.up(); pg.wait_for_timeout(100)
    check('ضغط مطوّل على حيوان ليس رفعاً ولا ربطاً', pg.evaluate("sent.length") == 0)
    # --- دقة اللمس ---
    pg.evaluate("window.__pickTarget = ['animal','cow1']; at(3.5,3); sent.length = 0")
    pg.mouse.move(60, 560); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(100)
    check('لمسة في منطقة عصا الحركة لا تُحسب نقرة على العالم', pg.evaluate("sent.length") == 0)
    pg.mouse.move(450, 300); pg.mouse.down(); pg.wait_for_timeout(450); pg.mouse.up(); pg.wait_for_timeout(100)
    check('لمسة أطول من 0.35 ث على حيوان ليست نقرة', pg.evaluate("sent.length") == 0)
    pg.evaluate("at(30, 3); window.__pickTarget = ['animal','bull1']; sent.length = 0; document.getElementById('pgfm-toast') && (document.getElementById('pgfm-toast').textContent = '')")
    pg.mouse.move(450, 300); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(100)
    check('لمسة تقريبية على هدف بعيد لا تُنتج تحذيراً ولا إرسالاً', pg.evaluate("sent.length") == 0 and pg.evaluate("toastText()") == '')
    pg.evaluate("PG_Store.tap.pick = () => Object.assign(cand('animal','bull1'), { precise: true })"); pg.mouse.move(450, 300); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(100)
    check('لمسة دقيقة على هدف بعيد تنبّه بالاقتراب', 'اقترب' in pg.evaluate("toastText()"))
    # --- التخطيط: التلميح والتنبيه في الأسفل ---
    pos = pg.evaluate("(() => { const h = getComputedStyle(PG_Store.tap.hint), t = getComputedStyle(document.getElementById('pgfm-toast')); return [h.bottom, h.top, t.top, t.bottom]; })()")
    check('التلميح في أسفل الشاشة وليس في وسطها', pos[0] == '8px', pos)
    check('التنبيهات في الأسفل (لا في أعلى/وسط الشاشة)', pos[2] == 'auto' or float(pos[3].replace('px','')) > 90, pos)
    # --- يد واحدة ---
    r = pg.evaluate("""() => { setHand('milk_bucket_small'); PG_Store.startPlacement('milk_bucket_large'); return [PG_Store._placing.on, /يد واحدة/.test(toastText())]; }""")
    check('الدلو في اليد: لا يمكن بدء وضع شيء آخر من الحقيبة', r == [False, True], r)
    r = pg.evaluate("""() => { setHand('milk_bucket_small'); PG_Store.startPlacement('milk_bucket_small'); return PG_Store._placing.on; }""")
    pg.wait_for_timeout(300); check('وضع الأداة الممسوكة نفسها مسموح', pg.evaluate("PG_Store._placing.on"))
    pg.evaluate("PG_Store.cancelPlacement(); setHand(null)")
    check('لا أزرار ظاهرة في أي وقت (عدا نوافذ التأكيد)', pg.evaluate(visible_buttons) == 0)
    check('لا أخطاء في الصفحة', not errs, errs)
    b.close()
print('PASS' if ok else 'FAIL'); raise SystemExit(0 if ok else 1)
