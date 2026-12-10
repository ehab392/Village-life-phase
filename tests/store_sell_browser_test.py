# دورة البيع الكاملة في متصفح حقيقي وخادم حقيقي: منح منتجات (STORE_DEBUG)، الوقوف في منصة البيع، وضعها من اللوحة، ثم بيع المحدد منها من الجهاز.
import subprocess, time, json, urllib.request, os
from playwright.sync_api import sync_playwright
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); port = 18950
srv = subprocess.Popen(['node', 'server.mjs'], cwd=P, env={**os.environ, 'PORT': str(port), 'DATABASE_URL': '', 'STORE_DEBUG': '1'}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
time.sleep(2.5)
def api(path, body=None, tok=None):
    req = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=json.dumps(body).encode() if body else None, headers={'content-type': 'application/json', **({'authorization': 'Bearer ' + tok} if tok else {})})
    with urllib.request.urlopen(req) as r: return json.load(r)
tok = api('/api/register', {'email': 'sell@test.com', 'password': 'Passw0rd!xyz', 'name': 'Tester', 'appearance': {'shirt': '#aa3333', 'pants': '#223344', 'skin': '#e0b090'}})['token']
wid = api('/api/worlds', {'name': 'world-sell', 'privacy': 'invite'}, tok)['world']['id']
HARNESS = '''
window.__you=null;
window.__connect=async(tok,wid,port)=>{const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');window.__ws=ws;
 ws.onmessage=(e)=>{const l=JSON.parse(e.data);if(l.t==='welcome')window.__you=l.you;if(l.t==='correct'){window.__you.x=l.x;window.__you.z=l.z}
  if(l.t==='state')PG_Store.onState(l);if(l.t==='store')PG_Store.onStore(l);if(l.t==='result')PG_Store.onResult(l);};
 await new Promise(r=>ws.onopen=r);ws.send(JSON.stringify({t:'hello',token:tok,worldId:wid}));for(let i=0;i<50&&!window.__you;i++)await new Promise(r=>setTimeout(r,100));
 setInterval(()=>{PG_Store.pos={x:window.__you.x,z:window.__you.z}},100);return window.__you;};
window.__walk=async(tx,tz,stop=0.6)=>{let {x,y,z}=window.__you;for(let i=0;i<400;i++){const dx=tx-x,dz=tz-z,d=Math.hypot(dx,dz);if(d<stop)break;const st=Math.min(d,1.2);x+=dx/d*st;z+=dz/d*st;window.__ws.send(JSON.stringify({t:'move',x,y,z,yaw:0,s:'walk'}));await new Promise(r=>setTimeout(r,110));}window.__you.x=x;window.__you.z=z;};
window.__conn={send:(o)=>window.__ws.send(JSON.stringify(o))};'''
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 700}); logs = []
    pg.on('pageerror', lambda e: logs.append(str(e)[:300]))
    pg.set_content('<body style="margin:0"><canvas style="display:block;width:100vw;height:100vh;background:#468"></canvas></body>'); pg.add_script_tag(path=P + '/store_layout.js'); pg.add_script_tag(path=P + '/store_client.js'); pg.evaluate(HARNESS)
    pg.evaluate(f"__connect('{tok}','{wid}',{port})"); pg.evaluate("PG_Store.hook(__conn)")
    for it, q in [('egg', 10), ('wool', 5), ('milk_cow', 3)]: pg.evaluate(f"__conn.send({{t:'store.debugGrant',item:'{it}',qty:{q}}})")
    pg.wait_for_timeout(700); print('products granted to the bag:', pg.evaluate("JSON.stringify(PG_Store.inv)"))
    pg.evaluate("__walk(100,-95)"); pg.evaluate("(()=>{const r=PG_Store?PG_STORE_LAYOUT.derived.sellRect:0;return __walk((r.x0+r.x1)/2,(r.z0+r.z1)/2)})()"); pg.wait_for_timeout(800)
    print('floating "put products" button appears inside the sell zone:', pg.is_visible('#pgst-put'))
    box = pg.evaluate("(()=>{const e=document.getElementById('pgst-put'),r=e.getBoundingClientRect();return {pos:getComputedStyle(e).position,x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight}})()")
    print('button is fixed and inside the screen:', box['pos']=='fixed' and 0<=box['x'] and box['x']+box['w']<=box['vw'] and 0<=box['y'] and box['y']+box['h']<=box['vh'], box)
    pg.click('#pgst-put'); pg.wait_for_timeout(500); print('panel rows (products in bag):', pg.locator('#pgst-sell .r').count())
    pg.screenshot(path='/home/claude/sell_panel.png')
    pg.locator('#pgst-sell .r:has-text("بيضة") button:has-text("ضع")').click(); pg.wait_for_timeout(500)
    pg.locator('#pgst-sell .r:has-text("صوف") .q button >> nth=1').click(); pg.locator('#pgst-sell .r:has-text("صوف") .q button >> nth=1').click(); pg.wait_for_timeout(200)
    pg.locator('#pgst-sell .r:has-text("صوف") button:has-text("ضع")').click(); pg.wait_for_timeout(600)
    print('sell area (server):', pg.evaluate("JSON.stringify(PG_Store.data.sell.map(e=>[e.id,e.qty]))"), '| bag:', pg.evaluate("JSON.stringify(PG_Store.inv)"))
    pg.click('#pgst-sell h2 button'); pg.wait_for_timeout(200)
    # the tablet must be inside the store: walk through the real door
    pg.evaluate("""(async()=>{const L=PG_STORE_LAYOUT,W=(lx,lz)=>[L.root.x+lz,L.root.z-lx];const D=L.door.lx,K=L.kiosk;
      for(const [a,c] of [[80,-100],W(D,9),W(D,3.4),W(D,0.6),W(K.lx-0.6,0.2)])await __walk(a,c,0.6)})()""")
    pg.evaluate("PG_Store.open(__conn)"); pg.wait_for_timeout(600); pg.click('#pgst .tab:has-text("بيع")'); pg.wait_for_timeout(300)
    print('tablet sell tab rows:', pg.locator('#pgst .main .row').count()); pg.screenshot(path='/home/claude/sell_tab.png')
    money0 = pg.evaluate("PG_Store.money")
    pg.locator('#pgst .row:has-text("بيضة") button:has-text("تحديد الكل")').click(); pg.wait_for_timeout(200)
    print('bar:', pg.inner_text('#pgst .sbar').replace('\n', ' | '))
    pg.click('#pgst .sbar .btn'); pg.wait_for_timeout(800)
    money1 = pg.evaluate("PG_Store.money")
    print('money', money0, '->', money1, '| remaining in area:', pg.evaluate("JSON.stringify(PG_Store.data.sell.map(e=>[e.id,e.qty]))"), '| status:', pg.inner_text('#pgst .msg'))
    b.close()
srv.kill(); print('errors:', logs or 'none')
