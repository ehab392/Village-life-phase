# اختبار منطق "لمس الشاشة": نقرة قصيرة على الكشك فقط تفتح الجهاز، السحب لا يفتح، والبعد يعطي تنبيهاً (THREE مبسّط، متصفح حقيقي)
import os, sys
from playwright.sync_api import sync_playwright
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1000, 'height': 600}); logs = []
    pg.on('pageerror', lambda e: logs.append(str(e)[:200]))
    pg.set_content('<body style="margin:0"><canvas id="c" width="1000" height="600" style="position:absolute;left:0;top:0;width:1000px;height:600px"></canvas><div id="touch" style="position:absolute;left:0;top:0;width:1000px;height:600px"></div></body>')
    # طبقة لمس شفافة فوق اللوحة مثل لعبتك، تمنع انتشار الحدث (stopPropagation)
    pg.evaluate("['pointerdown','pointerup','click'].forEach(t=>document.getElementById('touch').addEventListener(t,e=>e.stopPropagation()))")
    pg.add_script_tag(path=P + '/store_layout.js'); pg.add_script_tag(path=P + '/store_client.js')
    pg.evaluate("""() => {
      class O { constructor(){this.position={set(){},x:0,y:0,z:0};this.rotation={};this.scale={};this.children=[]} add(){} remove(){} }
      const T={Group:O,Raycaster:class{setFromCamera(n){this.n=n}intersectObject(){return Math.abs(this.n.x)<0.2&&Math.abs(this.n.y)<0.2?[1]:[]}intersectObjects(l){return Math.abs(this.n.x-0.5)<0.1?[{object:l[0]}]:[]}}};
      PG_Store.attach(new O(),T);
      window.__sent=[]; PG_Store.conn={send:(o)=>window.__sent.push(o.t)}; PG_Store.kioskObj={}; PG_Store.camera={};
      PG_Store.kioskWorld={x:100,z:100}; PG_Store.pos={x:101,z:100};
    }""")
    def tap(x, y, dx=0):
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + dx, y); pg.mouse.up(); pg.wait_for_timeout(150)
    tap(500, 300); print('tap on the kiosk opens the tablet:', pg.evaluate("PG_Store.isOpen()"))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    tap(100, 100); print('tap elsewhere does not open:', not pg.evaluate("PG_Store.isOpen()"))
    tap(500, 300, dx=60); print('dragging (camera look) does not open:', not pg.evaluate("PG_Store.isOpen()"))
    pg.evaluate("PG_Store.pos={x:130,z:100}"); tap(500, 300); print('too far: not opened + hint shown:', not pg.evaluate("PG_Store.isOpen()"), '|', pg.evaluate("document.getElementById('pgst-toast')&&document.getElementById('pgst-toast').textContent"))
    print('canvas text flipped for glTF screens only:', pg.evaluate("(()=>{class CT{constructor(){this.flipY=true}};const T={CanvasTexture:CT};const a=PG_Store._signTexture(T,[{t:'x'}],{gltfUV:true}),b=PG_Store._signTexture(T,[{t:'x'}],{});return a.flipY===false&&b.flipY===true})()"))
    pg.evaluate("PG_Store.eggObjs=()=>[{userData:{eggId:'egg-1'}}]; window.__sent.length=0")
    tap(750, 300); print('tap on an egg sends a collect request:', pg.evaluate("JSON.stringify(window.__sent)"))
    pg.evaluate("window.__sent.length=0; PG_Store.pos={x:101,z:100}"); tap(500, 300); print('kiosk still opens when no egg is hit:', pg.evaluate("PG_Store.isOpen()"))
    print('errors:', logs or 'none'); b.close()
