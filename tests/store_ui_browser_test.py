import subprocess,time,json,urllib.request,os,sys
from playwright.sync_api import sync_playwright
P=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); port=18900
srv=subprocess.Popen(['node','server.mjs'],cwd=P,env={**os.environ,'PORT':str(port),'DATABASE_URL':''},stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
time.sleep(2.5)
def api(path,body=None,tok=None):
    req=urllib.request.Request(f'http://127.0.0.1:{port}{path}',data=json.dumps(body).encode() if body else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+tok} if tok else {})})
    with urllib.request.urlopen(req) as r: return json.load(r)
tok=api('/api/register',{'email':'ui@test.com','password':'Passw0rd!xyz','name':'Tester','appearance':{'shirt':'#aa3333','pants':'#223344','skin':'#e0b090'}})['token']
wid=api('/api/worlds',{'name':'world-ui','privacy':'invite'},tok)['world']['id']
HARNESS='''
window.__q=[];window.__st=null;
window.__connect=async(tok,wid,port)=>{
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws'); window.__ws=ws; window.__you=null; window.__corr=0;
  ws.onmessage=(e)=>{const l=JSON.parse(e.data); window.__q.push(l.t);
    if(l.t==='welcome')window.__you=l.you; if(l.t==='correct'){window.__you.x=l.x;window.__you.z=l.z}
    if(l.t==='state')PG_Store.onState(l); if(l.t==='store')PG_Store.onStore(l); if(l.t==='result')PG_Store.onResult(l);};
  await new Promise(r=>ws.onopen=r); ws.send(JSON.stringify({t:'hello',token:tok,worldId:wid}));
  for(let i=0;i<50&&!window.__you;i++)await new Promise(r=>setTimeout(r,100));
  return window.__you;};
window.__walk=async(tx,tz,stop=4)=>{let {x,y,z}=window.__you;for(let i=0;i<200;i++){const dx=tx-x,dz=tz-z,d=Math.hypot(dx,dz);if(d<stop)break;const st=Math.min(d,1.2);x+=dx/d*st;z+=dz/d*st;window.__ws.send(JSON.stringify({t:'move',x,y,z,yaw:0,s:'walk'}));await new Promise(r=>setTimeout(r,110));}window.__you.x=x;window.__you.z=z;};
window.__conn={send:(o)=>window.__ws.send(JSON.stringify(o))};
'''
logs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    pg=b.new_page(viewport={'width':1100,'height':700})
    pg.on('console',lambda m:logs.append(m.type+': '+m.text[:200])); pg.on('pageerror',lambda e:logs.append('PAGEERROR '+str(e)[:300]))
    pg.set_content('<html><body style="margin:0;background:#556"></body></html>')
    pg.add_script_tag(path=P+'/store_layout.js'); pg.add_script_tag(path=P+'/store_client.js'); pg.evaluate(HARNESS)
    you=pg.evaluate(f"__connect('{tok}','{wid}',{port})"); print('joined',you['money'] if you else None)
    pg.evaluate("(async()=>{const L=PG_STORE_LAYOUT;const W=(lx,lz)=>[L.root.x+lz,L.root.z-lx];const D=L.door.lx,K=L.kiosk;for(const [a,b] of [W(D,9),W(D,3.4),W(D,0.6),W(K.lx-0.6,0.2)])await __walk(a,b,0.6)})()")
    pg.evaluate("PG_Store.hook(__conn)"); pg.wait_for_timeout(500)
    print('store list received on join without opening the tablet:', pg.evaluate("!!PG_Store.data"))
    print('client item tables get the new ids:', pg.evaluate("(()=>{const oe={},Rt={},Uo={};PG_Store.registerItems(oe,Rt,Uo);return !!(oe.shears&&oe.feed_bag&&oe.milk_cow&&Rt.feed&&Rt.product&&Rt.placeable&&Uo.product)})()"))
    pg.evaluate("PG_Store.open(__conn)"); pg.wait_for_timeout(600)
    pg.screenshot(path='/home/claude/ui_buy_animals.png')
    print('tab title:',pg.inner_text('#pgst .top h1'),'| balance:',pg.inner_text('#pgst .bal'),'| cards:',pg.locator('#pgst .card').count())
    # tools category: add shears twice and a feed bag
    pg.click('#pgst .cat:has-text("الأدوات")'); pg.wait_for_timeout(200)
    card=pg.locator('#pgst .card:has-text("مقص صوف")'); card.locator('button').click(); card.locator('button').click()
    pg.click('#pgst .cat:has-text("مستلزمات المزرعة")'); pg.wait_for_timeout(200)
    pg.locator('#pgst .card:has-text("كيس علف")').locator('button').click()
    pg.click('#pgst .cat:has-text("الحيوانات")'); pg.locator('#pgst .card:has-text("بقرة")').first.locator('button').click()
    pg.wait_for_timeout(200); pg.screenshot(path='/home/claude/ui_cart.png')
    print('cart total:',pg.inner_text('#pgst .tot'))
    before=pg.evaluate("PG_Store.money")
    pg.click('#pgst .cart .btn'); pg.wait_for_timeout(900)
    after=pg.evaluate("PG_Store.money"); print('money',before,'->',after,'| inv',pg.evaluate("JSON.stringify(PG_Store.inv)"),'| status:',pg.inner_text('#pgst .msg'),'| cart lines left:',pg.locator('#pgst .cart .ln').count())
    pg.click('#pgst .tab:has-text("الاستلام")'); pg.wait_for_timeout(300); pg.screenshot(path='/home/claude/ui_pickup.png')
    print('pickup rows:',pg.locator('#pgst .row').count(), pg.inner_text('#pgst .main .grid')[:120].replace('\n',' | '))
    # sell tab (empty), then fake sell data to exercise UI + server rejection
    pg.click('#pgst .tab:has-text("بيع")'); pg.wait_for_timeout(200); print('sell empty text:',pg.inner_text('#pgst .main .grid')[:60].replace('\n',' '))
    pg.evaluate("""(()=>{const d=JSON.parse(JSON.stringify(PG_Store.data));d.meta.egg={name:'بيضة',icon:'🥚',kind:'product',desc:'',base:4};d.sell=[{id:'egg',qty:10,unit:2,total:15,v:0}];PG_Store.onStore(d)})()""")
    pg.locator('#pgst .row .btn:has-text("تحديد الكل")').click(); pg.wait_for_timeout(200); pg.screenshot(path='/home/claude/ui_sell.png')
    print('sell bar:',pg.inner_text('#pgst .sbar'))
    pg.click('#pgst .sbar .btn'); pg.wait_for_timeout(700); print('sell status (server must reject, area empty):',pg.inner_text('#pgst .msg'))
    # mobile layout
    pg.set_viewport_size({'width':390,'height':800}); pg.click('#pgst .tab:has-text("شراء")'); pg.wait_for_timeout(300); pg.screenshot(path='/home/claude/ui_mobile.png')
    # Escape closes and does not leak keys
    pg.evaluate("window.__leak=0;window.addEventListener('keydown',()=>window.__leak++)"); pg.keyboard.press('KeyW'); print('key leaked to game while open:',pg.evaluate("__leak")>0)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); print('closed on Escape:',not pg.evaluate("PG_Store.isOpen()"))
    b.close()
srv.kill(); print('\n'.join(l for l in logs if 'favicon' not in l)[:600] or 'no console errors')
