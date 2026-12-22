from playwright.sync_api import sync_playwright
import os
src = open(os.path.join(os.path.dirname(__file__), "..", "wheel_client.js")).read()
with sync_playwright() as p:
    g = p.chromium.launch().new_page(viewport={"width": 380, "height": 700})
    g.set_content('<meta charset="utf-8"><button id="btn-inv" style="position:fixed;right:20px;bottom:20px;width:60px;height:60px">bag</button>')
    g.evaluate("""window.sent=[];window.bag=0;document.getElementById('btn-inv').addEventListener('pointerdown',()=>bag++);
      window.PG_HOLD={axe:{name:'الفأس',icon:'A'},pistol:{name:'المسدس',icon:'P'}};window.PG_Store={inv:{axe:1},conn:{send:m=>sent.push(m)}}""")
    g.add_script_tag(content=src)
    g.mouse.move(330, 650); g.mouse.down(); g.mouse.up()
    assert g.evaluate("[bag,sent.length]") == [1, 0]
    def pick(i):
        g.mouse.move(330, 650); g.mouse.down(); g.wait_for_timeout(400)
        b = g.locator(f'[data-i="{i}"]').bounding_box()
        g.mouse.move(b["x"] + 18, b["y"] + 18, steps=5); g.screenshot(path="/tmp/wheel.png"); g.mouse.up()
    pick(1); assert g.evaluate("sent") == [{"t": "store.hold", "item": "axe"}]
    pick(2); assert g.evaluate("[sent.length,bag]") == [1, 1]
    print("wheel: all passed")
