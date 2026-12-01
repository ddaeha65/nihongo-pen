#!/usr/bin/env python3
"""Self-verification: renders the app in Chromium, exercises features, captures screenshots."""
import json, os, re, threading, functools, http.server, socketserver, pathlib, sys, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screens"
SHOTS.mkdir(exist_ok=True)
PORT = 8899

def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

from playwright.sync_api import sync_playwright

results = []
def check(name, ok, extra=""):
    results.append((name, bool(ok), extra))
    print(("PASS " if ok else "FAIL ") + name + ((" · " + str(extra)) if extra else ""))

serve()
base = f"http://127.0.0.1:{PORT}/index.html"

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--font-render-hinting=none"])
    ctx = browser.new_context(viewport={"width": 1024, "height": 768}, device_scale_factor=2)
    page = ctx.new_page()
    errors, warnings = [], []
    page.on("console", lambda m: (errors if m.type == "error" else warnings).append(m.text))
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    page.goto(base, wait_until="networkidle")
    page.wait_for_timeout(1800)
    page.screenshot(path=str(SHOTS / "01-ipad-landscape-empty.png"))

    st = page.evaluate("window.__np.boardState()")
    check("boot: no console errors", len(errors) == 0, errors[:3])
    check("boot: canvas sized", st is not None)

    # ---- sample 1 ----
    page.click('[data-sample="0"]')
    page.wait_for_timeout(1200)
    sample = page.evaluate("window.__np.current()")
    check("sample: analysis rendered", bool(sample and sample["text"]))
    tokens = page.locator(".tok").count()
    check("sample: token cards", tokens >= 6, tokens)
    check("sample: ruby rendered above kanji", page.locator(".sentence ruby rt").count() >= 3)
    check("sample: korean translation", "공부하고" in page.inner_text(".trans p"))
    st = page.evaluate("window.__np.boardState()")
    check("sample: handwriting drawn on canvas", st["inkPixels"] > 200, st["inkPixels"])
    page.screenshot(path=str(SHOTS / "02-ipad-landscape-sample.png"))

    # ---- drawing / undo / redo ----
    box = page.locator("#inkCanvas").bounding_box()
    cx, cy = box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.5
    before = page.evaluate("window.__np.boardState()")["strokes"]
    page.mouse.move(cx, cy)
    page.mouse.down()
    for i in range(24):
        page.mouse.move(cx + i * 7, cy + (i % 5) * 4 - 8)
    page.mouse.up()
    page.wait_for_timeout(200)
    after = page.evaluate("window.__np.boardState()")
    check("draw: stroke captured", after["strokes"] == before + 1, after["strokes"])
    page.click("#btnUndo")
    page.wait_for_timeout(150)
    check("undo: stroke removed", page.evaluate("window.__np.boardState()")["strokes"] == before)
    page.click("#btnRedo")
    page.wait_for_timeout(150)
    check("redo: stroke restored", page.evaluate("window.__np.boardState()")["strokes"] == before + 1)

    # ---- guides ----
    page.click('[data-guide="genko"]')
    page.wait_for_timeout(200)
    check("guide: switched to genko", page.evaluate("window.__np.boardState()")["guide"] == "genko")
    page.screenshot(path=str(SHOTS / "03-ipad-genko-guide.png"))
    page.click('[data-guide="ruled"]')

    # ---- pen only toggle ----
    page.click("#btnPenOnly")
    check("palm rejection: toggle on", page.evaluate("window.__np.boardState()")["penOnly"] is True)
    n1 = page.evaluate("window.__np.boardState()")["strokes"]
    page.mouse.move(cx, cy)
    page.mouse.down(); page.mouse.move(cx + 40, cy + 10); page.mouse.up()
    n2 = page.evaluate("window.__np.boardState()")["strokes"]
    check("palm rejection: finger/mouse ignored when on", n1 == n2, (n1, n2))
    page.click("#btnPenOnly")

    # ---- clear ----
    page.click("#btnClear")
    page.wait_for_timeout(200)
    check("clear: canvas emptied", page.evaluate("window.__np.boardState()")["strokes"] == 0)
    page.click("#btnUndo")
    check("clear: undo restores", page.evaluate("window.__np.boardState()")["strokes"] >= 1)
    page.click("#btnClear")

    # ---- history ----
    page.click("#btnHistory")
    page.wait_for_timeout(500)
    check("history: drawer opens", page.locator("#drawer.show").count() == 1)
    check("history: saved entry", page.locator(".h-item").count() >= 1)
    page.screenshot(path=str(SHOTS / "04-ipad-history.png"))
    page.click("#btnCloseDrawer")


    # ---- real pointer types: pen draws, first pen input turns on palm rejection, finger ignored ----
    page.evaluate("localStorage.setItem('nihongoPen.penOnlySaved','false'); localStorage.setItem('nihongoPen.penOnly','false')")
    page.reload(wait_until="networkidle"); page.wait_for_timeout(1000)
    page.evaluate("window.__np.showSample(0)")
    page.wait_for_timeout(500)
    page.evaluate("""() => {
      const c = document.querySelector('#inkCanvas');
      const r = c.getBoundingClientRect();
      const ev = (type, pointerType, x, y, pressure) => new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 41, pointerType,
        clientX: r.x + x, clientY: r.y + y, pressure: pressure, isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1
      });
      const cx = r.width * 0.5, cy = r.height * 0.5;
      c.dispatchEvent(ev('pointerdown', 'pen', cx, cy, 0.42));
      for (let i = 1; i <= 12; i++) c.dispatchEvent(ev('pointermove', 'pen', cx + i * 6, cy + Math.sin(i) * 6, 0.35 + i * 0.03));
      c.dispatchEvent(ev('pointerup', 'pen', cx + 72, cy, 0));
    }""")
    page.wait_for_timeout(300)
    st = page.evaluate("window.__np.boardState()")
    check("pen: pressure stroke recorded", st["strokes"] == 2, st["strokes"])
    check("pen: palm rejection auto-enabled on first pen stroke", st["penOnly"] is True)
    n_before = st["strokes"]
    page.evaluate("""() => {
      const c = document.querySelector('#inkCanvas');
      const r = c.getBoundingClientRect();
      const ev = (type, pointerType, x, y) => new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 42, pointerType,
        clientX: r.x + x, clientY: r.y + y, pressure: 0.5, isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1
      });
      c.dispatchEvent(ev('pointerdown', 'touch', 40, 40));
      c.dispatchEvent(ev('pointermove', 'touch', 120, 60));
      c.dispatchEvent(ev('pointerup', 'touch', 120, 60));
    }""")
    page.wait_for_timeout(200)
    check("palm rejection: finger rejected after auto-enable", page.evaluate("window.__np.boardState()")["strokes"] == n_before)

    # ---- history: favourite, reload an entry, delete ----
    page.evaluate("localStorage.setItem('nihongoPen.history', JSON.stringify([])); localStorage.setItem('nihongoPen.penOnly','false'); localStorage.setItem('nihongoPen.penOnlySaved','true')")
    page.reload(wait_until="networkidle"); page.wait_for_timeout(1200)
    page.evaluate("window.__np.showSample(0)"); page.wait_for_timeout(500)
    page.evaluate("window.__np.showSample(2)"); page.wait_for_timeout(500)
    check("history: two distinct entries", len(page.evaluate("window.__np.history()")) == 2)
    page.click("#btnHistory"); page.wait_for_timeout(400)
    page.locator(".h-item").first.locator("button[data-act='fav']").click()
    page.wait_for_timeout(300)
    check("history: favourite persisted", any(x["fav"] for x in page.evaluate("window.__np.history()")))
    page.locator(".h-item").first.click()
    page.wait_for_timeout(900)
    check("history: entry reloads into panel", page.locator(".tok").count() >= 5, page.locator(".tok").count())
    check("history: drawer closes after load", page.locator("#drawer.show").count() == 0)
    st = page.evaluate("window.__np.boardState()")
    check("history: reload draws sentence on paper", st["inkPixels"] > 200, st["inkPixels"])
    page.click("#btnHistory"); page.wait_for_timeout(400)
    page.locator(".h-item").first.locator("button[data-act='del']").click()
    page.wait_for_timeout(300)
    check("history: delete removes entry", len(page.evaluate("window.__np.history()")) == 1)
    page.screenshot(path=str(SHOTS / "13-ipad-history-filled.png"))
    page.click("#btnCloseDrawer")

    # ---- settings ----
    page.click("#btnSettings")
    page.wait_for_timeout(400)
    check("settings: modal opens", page.locator("#modalWrap.show").count() == 1)

    # ---- model list (2026-12 model switch) ----
    opts = page.evaluate("[...document.querySelectorAll('#model option')].map(o=>[o.value,o.textContent.trim()])")
    check("model: new gemini 3 family listed", [o[0] for o in opts] == ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"], opts)
    check("model: 3.5 flash-lite is the default selection", page.evaluate("document.querySelector('#model').value") == "gemini-3.5-flash-lite")
    check("model: legacy 2.5 flash no longer offered", not any(o[0] in ("gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash") for o in opts), opts)
    ph = page.get_attribute("#apiKey", "placeholder")
    check("key hint: placeholder shows AQ. format", "AQ" in ph, ph)
    steps = page.inner_text(".steps")
    check("key hint: setup steps mention AQ key", "AQ" in steps, steps[:80].replace("\n", " "))

    # ---- 404 on a model -> friendly replacement guidance ----
    page.fill("#apiKey", "AQtest_key_for_connection_probe_0123456789")
    page.route(re.compile(r".*/v1beta/models/gemini-3\.8-flash.*"),
               lambda r: r.fulfill(status=404, content_type="application/json",
                                   body=json.dumps({"error": {"code": 404, "status": "NOT_FOUND", "message": "models/gemini-3.8-flash is not found for API version v1beta"}})))
    page.select_option("#model", "gemini-3.8-flash")
    page.wait_for_timeout(1500)
    t404 = page.inner_text("#testOut")
    check("settings: 404 names the replacement models", ("gemini-3.5-flash-lite" in t404 and "gemini-3.8-flash" in t404), t404[:140])
    page.screenshot(path=str(SHOTS / "06c-ipad-model-404.png"))
    page.unroute(re.compile(r".*/v1beta/models/gemini-3\.8-flash.*"))
    page.select_option("#model", "gemini-3.5-flash-lite")
    page.screenshot(path=str(SHOTS / "05-ipad-settings.png"))
    page.fill("#apiKey", "AIzaSyTESTKEY_not_real_0123456789")
    page.click("#btnSave")
    page.wait_for_timeout(300)
    check("settings: key persisted", "TESTKEY" in page.evaluate("localStorage.getItem('nihongoPen.apiKey')"))
    check("settings: model persisted", "gemini-3.5-flash-lite" in page.evaluate("localStorage.getItem('nihongoPen.model')"))
    check("settings: status pill live", page.locator("#statusPill.live").count() == 1)

    # ---- legacy model migration ----
    page.evaluate("localStorage.setItem('nihongoPen.model', JSON.stringify('gemini-2.5-flash'))")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(900)
    migrated = page.evaluate("localStorage.getItem('nihongoPen.model')")
    check("migration: stored 2.5-flash becomes 3.5 flash-lite", (migrated or "").find("gemini-3.5-flash-lite") >= 0, migrated)
    page.click("#btnSettings")
    page.wait_for_timeout(400)
    check("migration: settings select follows the migration", page.evaluate("document.querySelector('#model').value") == "gemini-3.5-flash-lite", page.evaluate("document.querySelector('#model').value"))
    page.click("#btnCancel")
    page.wait_for_timeout(200)

    # ---- analyze without ink ----
    page.evaluate("window.__np.boardState()")
    page.click("#btnAnalyze")
    page.wait_for_timeout(300)
    check("analyze: empty canvas guarded", page.locator("#modalWrap.show").count() == 0)

    # ---- analyze with fake key -> error state (network call is rejected by API) ----
    page.evaluate("window.__np.showSample(2)")
    page.wait_for_timeout(800)
    page.click("#btnAnalyze")
    page.wait_for_timeout(6000)
    err_txt = page.inner_text("#panelInner")
    check("analyze: api failure surfaced gracefully", ("문제가 생겼" in err_txt) or ("재미있었" in err_txt), err_txt[:80].replace("\n", " "))
    page.screenshot(path=str(SHOTS / "06-ipad-api-error.png"))


    # ---- analyze with mocked Gemini success ----
    canned = {
        "original": "私は毎日日本語を勉強しています。",
        "reading": "わたしは まいにち にほんごを べんきょうしています。",
        "translation": "저는 매일 일본어를 공부하고 있습니다.",
        "romanization": "watashi wa mainichi nihongo o benkyou shite imasu.",
        "ruby": [{"b":"私","r":"わたし"},{"b":"は","r":""},{"b":"毎日","r":"まいにち"},{"b":"日本語","r":"にほんご"},{"b":"を","r":""},{"b":"勉強","r":"べんきょう"},{"b":"しています","r":""},{"b":"。","r":""}],
        "tokens": [
            {"surface":"私","ruby":"わたし","dictionary":"私","pos":"명사","posKey":"noun","grammar":"1인칭","meaning":"나","note":"테스트 명사"},
            {"surface":"は","ruby":"は","dictionary":"は","pos":"조사","posKey":"particle","grammar":"주제","meaning":"은/는","note":"테스트 조사"},
            {"surface":"勉強しています","ruby":"べんきょうしています","dictionary":"勉強する","pos":"동사","posKey":"verb","grammar":"3그룹 · て형+います","meaning":"공부하고 있습니다","note":"테스트 동사"}
        ],
        "points": [{"title":"～ています","body":"진행을 나타냅니다."}],
        "examples": [{"jp":"彼は読んでいます。","rd":"かれは よんでいます。","ko":"그는 읽고 있습니다."}]
    }
    captured = {}
    def fake_gemini(route):
        captured["body"] = route.request.post_data
        captured["url"] = route.request.url
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"candidates":[{"content":{"parts":[{"text":json.dumps(canned, ensure_ascii=False)}]}}]}))
    page.route("**/generativelanguage.googleapis.com/**", fake_gemini)
    page.evaluate("window.__np.showSample(0)")
    page.wait_for_timeout(600)
    page.click("#btnAnalyze")
    page.wait_for_timeout(2500)
    body = json.loads(captured.get("body") or "{}")
    parts = body.get("contents", [{}])[0].get("parts", [])
    has_img = any("inline_data" in x or "inlineData" in x for x in parts)
    has_prompt = any(len(x.get("text", "")) > 100 for x in parts)
    check("gemini: single request carries image + prompt", has_img and has_prompt, [list(x.keys()) for x in parts])
    check("gemini: structured output schema sent", "responseSchema" in json.dumps(body))
    check("gemini: default model is gemini-3.5-flash-lite", "gemini-3.5-flash-lite:generateContent" in (captured.get("url") or ""), captured.get("url"))
    gen = body.get("generationConfig", {})
    check("gemini: no deprecated temperature for gemini 3", "temperature" not in gen, list(gen.keys()))
    check("gemini: output budget raised for thinking models", gen.get("maxOutputTokens") == 8192, gen.get("maxOutputTokens"))
    check("gemini: response rendered", page.locator(".tok").count() == 3, page.locator(".tok").count())
    check("gemini: translation from api shown", "공부하고" in page.inner_text(".trans p"))
    check("gemini: history auto-saved", len(page.evaluate("window.__np.history()")) >= 1)
    page.screenshot(path=str(SHOTS / "06b-ipad-api-mock.png"))
    page.unroute("**/generativelanguage.googleapis.com/**")

    # reset to demo state
    # clear key back to demo mode
    page.evaluate("localStorage.setItem('nihongoPen.apiKey','\"\"'); localStorage.setItem('nihongoPen.history','[]')")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1200)

    # ---- dark mode ----
    page.click("#btnTheme")
    page.wait_for_timeout(500)
    page.evaluate("window.__np.showSample(1)")
    page.wait_for_timeout(1000)
    check("theme: dark applied", page.evaluate("document.documentElement.dataset.theme") == "dark")
    check("theme: ink switched to light tone", page.evaluate("window.__np.boardState().color").lower() == "#f2f4f8")
    page.screenshot(path=str(SHOTS / "07-ipad-dark.png"))

    # ---- dark mode: 분석용 이미지는 흰 종이 + 어두운 잉크로 다시 그린다 ----
    import base64, io
    from PIL import Image
    png = page.evaluate("window.__np.exportPNG()")
    im = Image.open(io.BytesIO(base64.b64decode(png.split(',')[1]))).convert('L')
    px = list(im.getdata())
    light_ratio = sum(1 for v in px if v > 200) / len(px)
    dark_ratio = sum(1 for v in px if v < 110) / len(px)
    check("dark export: white paper + dark ink for Gemini", light_ratio > 0.8 and 0.0005 < dark_ratio < 0.5,
          (round(light_ratio, 3), round(dark_ratio, 4)))
    page.click("#btnTheme")
    check("theme: ink back to dark tone", page.evaluate("window.__np.boardState().color").lower() == "#14161c")

    # ---- overflow ----
    ow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("layout: no horizontal overflow (ipad)", ow <= 1, ow)
    check("toolbar: floats over the sheet with glass blur", page.evaluate("getComputedStyle(document.querySelector('.tools')).backdropFilter") != "none" and page.evaluate("getComputedStyle(document.querySelector('.tools')).position") == "absolute")
    check("segments: three short samples", page.evaluate("[...document.querySelectorAll('#sampleChips .chip span')].map(s=>s.textContent).join('|')") == "일상|여행|감상", page.evaluate("[...document.querySelectorAll('#sampleChips .chip')].map(s=>s.innerText.replace(/\\s+/g,' ').trim())"))

    # ---- mobile ----
    m = ctx.new_page()
    m.set_viewport_size({"width": 390, "height": 844})
    merr = []
    m.on("pageerror", lambda e: merr.append(str(e)))
    m.on("console", lambda x: merr.append(x.text) if x.type == "error" else None)
    m.goto(base, wait_until="networkidle")
    m.wait_for_timeout(1500)
    m.screenshot(path=str(SHOTS / "08-iphone-empty.png"))
    m.click('[data-sample="1"]')
    m.wait_for_timeout(1200)
    m.screenshot(path=str(SHOTS / "09-iphone-sample.png"))
    ow2 = m.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("layout: no horizontal overflow (mobile)", ow2 <= 1, ow2)
    check("mobile: canvas tall enough", m.evaluate("document.querySelector('#sheet').getBoundingClientRect().height") >= 200)
    m.screenshot(path=str(SHOTS / "10-iphone-scroll.png"), full_page=True)
    m.goto(base, wait_until="networkidle")
    m.wait_for_timeout(800)
    m.click("#btnHistory")
    m.wait_for_timeout(500)
    m.screenshot(path=str(SHOTS / "11-iphone-drawer.png"))
    check("mobile: no errors", len(merr) == 0, merr[:3])

    # ---- iPad portrait ----
    t = ctx.new_page()
    t.set_viewport_size({"width": 820, "height": 1180})
    t.goto(base, wait_until="networkidle")
    t.wait_for_timeout(1200)
    t.evaluate("window.__np.showSample(0)")
    t.wait_for_timeout(900)
    t.screenshot(path=str(SHOTS / "12-ipad-portrait.png"))
    ow3 = t.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("layout: no horizontal overflow (portrait)", ow3 <= 1, ow3)

    # ---- tap target sizes ----
    small = t.evaluate("""() => [...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect(); return r.width>0 && (r.width<28||r.height<28)}).map(b=>b.getAttribute('aria-label')||b.className).slice(0,6)""")
    check("a11y: tap targets >= 28px", len(small) == 0, small)

    browser.close()

print("\n=== SUMMARY ===")
fails = [r for r in results if not r[1]]
print(f"{len(results)-len(fails)}/{len(results)} passed")
for n, ok, ex in fails:
    print("  FAILED:", n, ex)
sys.exit(1 if fails else 0)
