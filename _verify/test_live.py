#!/usr/bin/env python3
"""Verify the live GitHub Pages deployment in a real browser."""
import pathlib, sys
from playwright.sync_api import sync_playwright

URL = "https://ddaeha65.github.io/nihongo-pen/"
SHOTS = pathlib.Path(__file__).resolve().parent.parent / "screens"
SHOTS.mkdir(exist_ok=True)
results = []
def check(name, ok, extra=""):
    results.append((name, bool(ok), extra))
    print(("PASS " if ok else "FAIL ") + name + ((" · " + str(extra)) if extra else ""))

with sync_playwright() as p:
    b = p.chromium.launch(args=["--font-render-hinting=none"])
    ctx = b.new_context(viewport={"width": 1024, "height": 768}, device_scale_factor=2)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    resp = page.goto(URL, wait_until="networkidle", timeout=45000)
    check("live: HTTP 200", resp and resp.status == 200, resp.status if resp else None)
    check("live: correct app title", "니혼고 펜" in page.title(), page.title())
    page.wait_for_timeout(2500)

    fonts = page.evaluate("""async () => {
      const cases = [['"Klee One"','私は毎日日本語'], ['"Noto Sans JP"','私の文'], ['"Noto Sans KR"','문법 노트'], ['"Inter"','Nihongo Pen']];
      const out = {};
      for (const [f, t] of cases) {
        try { const r = await document.fonts.load(`20px ${f}`, t); out[f] = r.length > 0 && document.fonts.check(`20px ${f}`, t); }
        catch (e) { out[f] = false; }
      }
      return out;
    }""")
    check("live: handwriting font available", fonts.get('"Klee One"') is True, fonts)
    check("live: sans fonts available", fonts.get('"Noto Sans JP"') is True and fonts.get('"Noto Sans KR"') is True, fonts)

    # ---- 새 디자인 확인 ----
    brand = page.inner_text(".brand h1")
    check("live: brand mark is Nihongo Pen", "Nihongo" in brand and "Pen" in brand, brand)
    check("live: old red seal removed", page.locator(".seal").count() == 0)
    chips = page.evaluate("[...document.querySelectorAll('#sampleChips .chip')].map(c=>c.innerText.replace(/\\s+/g,' ').trim())")
    check("live: 3 short sample segments", len(chips) == 3 and all(len(c) <= 8 for c in chips), chips)
    check("live: floating glass toolbar", page.evaluate("getComputedStyle(document.querySelector('.tools')).backdropFilter") != "none")

    check("live: no console errors", len(errs) == 0, errs[:3])

    page.click('[data-sample="0"]')
    page.wait_for_timeout(1500)
    check("live: sample analysis renders", page.locator(".tok").count() >= 6, page.locator(".tok").count())
    st = page.evaluate("window.__np.boardState()")
    check("live: handwriting drawn on paper", st["inkPixels"] > 200, st["inkPixels"])
    page.screenshot(path=str(SHOTS / "20-live-ipad-landscape.png"))

    box = page.locator("#inkCanvas").bounding_box()
    page.mouse.move(box["x"] + 200, box["y"] + 260)
    page.mouse.down()
    for i in range(20):
        page.mouse.move(box["x"] + 200 + i * 9, box["y"] + 260 + (i % 4) * 5)
    page.mouse.up()
    page.wait_for_timeout(200)
    check("live: drawing works", page.evaluate("window.__np.boardState()")["strokes"] >= 2)
    page.click("#btnUndo"); page.wait_for_timeout(150)
    check("live: undo works", page.evaluate("window.__np.boardState()")["strokes"] == 1)

    page.click("#btnHistory"); page.wait_for_timeout(500)
    check("live: history saved", page.locator(".h-item").count() >= 1)
    page.screenshot(path=str(SHOTS / "21-live-history.png"))
    page.click("#btnCloseDrawer")

    page.click("#btnTheme"); page.wait_for_timeout(500)
    check("live: dark ink switched to light", page.evaluate("window.__np.boardState().color").lower() == "#f2f4f8")
    page.screenshot(path=str(SHOTS / "22-live-dark.png"))
    page.click("#btnTheme")

    m = ctx.new_page()
    m.set_viewport_size({"width": 390, "height": 844})
    m.goto(URL, wait_until="networkidle", timeout=45000)
    m.wait_for_timeout(1800)
    m.click('[data-sample="1"]')
    m.wait_for_timeout(1400)
    m.screenshot(path=str(SHOTS / "23-live-iphone.png"))
    ow = m.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("live: mobile no horizontal overflow", ow <= 1, ow)
    check("live: mobile token cards", m.locator(".tok").count() >= 6, m.locator(".tok").count())

    b.close()

fails = [r for r in results if not r[1]]
print(f"\n=== LIVE SUMMARY: {len(results)-len(fails)}/{len(results)} passed ===")
for n, ok, ex in fails:
    print("  FAILED:", n, ex)
sys.exit(1 if fails else 0)
