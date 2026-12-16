# واجهة العميل في متصفح حقيقي مع بديل مبسّط لـ three.js (لا يختبر الرسم)
import json,subprocess,time
from playwright.sync_api import sync_playwright
STUB='''
class V{constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z}set(x,y,z){Object.assign(this,{x,y,z});return this}clone(){return new V(this.x,this.y,this.z)}}
class O{constructor(){this.children=[];this.position=new V();this.rotation=new V();this.scale=new V(1,1,1);this.visible=true;this.name=""}add(...a){a.forEach(c=>{c.parent=this;this.children.push(c)})}remove(c){this.children=this.children.filter(x=>x!==c)}traverse(f){f(this);this.children.forEach(c=>c.traverse(f))}updateMatrixWorld(){}worldToLocal(v){return v}getWorldPosition(){return new V()}attach(c){this.add(c)}}
const M=class{constructor(o){Object.assign(this,o);this.color={setHex(){}}}};
window.T={Group:O,Vector3:V,MeshBasicMaterial:M,SpriteMaterial:M,CanvasTexture:M,DoubleSide:2,Sprite:class extends O{},Box3:class{setFromObject(){this.min=new V();return this}getCenter(v){return v}}};
window.sent=[];window.PG_Store={colliders:[],pos:{x:0,y:0,z:0},camera:{getWorldDirection(v){v.set(0,0,-1)}},heightFn:()=>0,
 _instantiate:async u=>{const r=await fetch(u);if(!r.ok)throw u;const s=new O();for(let i=0;i<4;i++){const m=new O();m.isMesh=true;m.name="Wall_"+i;s.add(m)}return{scene:s}},attach(){},hook(){},onNet(){},onResult(){}};
'''
srv=subprocess.Popen(['python3','-m','http.server','8765'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1)
open('_ui.html','w').write('<meta charset=utf-8><body><script>'+STUB+'</script><script src="build_book_client.js"></script><script>PG_Store.attach(new T.Group(),T);PG_Store.hook({send:m=>sent.push(m)})</script>')
try:
  with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':844,'height':390});errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type in('error','warning') and errs.append(m.text))
    pg.goto('http://localhost:8765/_ui.html');pg.wait_for_timeout(600)
    pg.keyboard.press('b');tabs=['البيوت السكنية','بيوت الدجاج','حضائر','الأسوار','المعدات','المنشآت'];n=locked=0
    cfg=json.load(open('build_book_config.json'))
    for t in tabs:
      if not pg.get_by_text('✕',exact=True).is_visible(): pg.keyboard.press('b')
      pg.locator('button',has_text=t).click()
      ids=pg.eval_on_selector_all('[data-item]','e=>e.map(x=>[x.dataset.item,x.disabled])')
      if t=='بيوت الدجاج': pg.screenshot(path='/tmp/book_ui.png')
      for i,dis in ids:
        if dis: locked+=1;continue
        if not pg.get_by_text('✕',exact=True).is_visible(): pg.keyboard.press('b');pg.locator('button',has_text=t).click()
        pg.locator(f'[data-item={i}]').click();pg.wait_for_timeout(200)
        a=pg.evaluate('({...PG_Book.ghost.p})');pg.keyboard.press('r');pg.locator('button',has_text='أبعد').click();pg.wait_for_timeout(100);c=pg.evaluate('({...PG_Book.ghost.p})')
        assert a['yaw']!=c['yaw'] and a['z']!=c['z'],i
        k=pg.evaluate('sent.length');pg.locator('button',has_text='تأكيد').click();assert pg.evaluate('sent.at(-1)')['item']==i and pg.evaluate('sent.length')==k+1
        pg.keyboard.press('Escape');assert pg.evaluate('PG_Book.ghost')is None;n+=1
    s={'id':'a','item':'Farmhouse_PH2','x':0,'y':0,'z':0,'yaw':0,'got':{'wood':12,'concrete':60},'done':False,'doors':{}}
    pg.evaluate('s=>PG_Store.onNet({t:"book",sites:[s],have:{wood:0,concrete:0,metal:0}})',s);pg.wait_for_timeout(900)
    assert pg.get_by_text('الألواح الخشبية: 12 / 23').is_visible()
    assert pg.evaluate('PG_Book.objects.get("a").built')>0
    pg.screenshot(path='/tmp/panel.png')
    s.update(done=True,got={'wood':23,'concrete':80,'metal':15});pg.evaluate('s=>PG_Store.onNet({t:"book",sites:[s],have:{}})',s);pg.wait_for_timeout(500)
    assert pg.evaluate('PG_Book.objects.get("a").ghost.scene.visible')is False and pg.evaluate('PG_Store.colliders.length')>0
    print('UI OK: selectable',n,'locked',locked,'errors',errs[:5])
    b.close()
finally: srv.kill()
