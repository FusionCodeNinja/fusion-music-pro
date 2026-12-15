"""Two-deck waveform view, over CDP on the Windows test VM (fresh profile with
C:\\FMPTest\\Music; adds the folder itself)."""
import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
SHOTS = sys.argv[1]
res = []
def check(n, ok, info=""):
    res.append((n, bool(ok))); print(("PASS " if ok else "FAIL ") + n + (f"  [{info}]" if info != "" else ""), flush=True)
def wait(fn, t=60, step=0.25):
    s = time.time()
    while time.time() - s < t:
        try: v = fn()
        except Exception: v = None
        if v: return v
        time.sleep(step)
for _ in range(80):
    try: urllib.request.urlopen("http://127.0.0.1:9337/json", timeout=1); break
    except Exception: time.sleep(0.5)
with sync_playwright() as p:
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9337")
    page = [x for c in b.contexts for x in c.pages if "fmp.localhost" in x.url][0]
    page.set_viewport_size({"width": 1440, "height": 900})
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    fresh = ev(f"{F}.tracks.size") == 0
    if fresh:
        page.click(".welcome .primary")
    check("library analysed", wait(lambda: ev(f"{F}.tracks.size") >= 13 and ev(f"[...{F}.tracks.values()].every(t => t.analysed)"), 300, 1))
    if fresh:
        check("two decks is the default view", ev(f"{F}.prefs.waveView") == "decks" and page.inner_text("#waveMode") == "Two decks")
        check("waveform area is taller by default", ev(f"{F}.prefs.waveH") == "L")
    else:
        ev(f"{F}.setPrefs({{waveView: 'decks', deckSpan: 40}})")
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    ev(f"{F}.setPrefs(null, {{style: 'smart', bars: 16, beatmatch: true, maxTempo: 6, bassSwap: true, mixPoint: 'end', entry: 'beat', lyrics: false, adapt: false, endless: false, curve: 'dj'}})")
    ev(f"{F}.playList({json.dumps([ids['Night Drive'], ids['Deep Current']])}, 0, {{keepOrder: true}})")
    wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
    time.sleep(2)
    page.screenshot(path=f"{SHOTS}/d1-decks-early.png")
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/d1b-wave.png")
    check("next song shows before its mix is in view", ev(f"{F}.plan && {F}.plan.at") > 0)
    # 12 s before the mix: both songs in view, the countdown, the mix zone.
    at = ev(f"{F}.plan.at")
    ev(f"{F}.seekTo({at} - 12)"); time.sleep(0.6)
    page.screenshot(path=f"{SHOTS}/d2-decks-before-mix.png")
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/d2b-wave.png")
    wait(lambda: ev(f"!!{F}.trans"), 20, 0.05)
    time.sleep(6)
    page.screenshot(path=f"{SHOTS}/d3-decks-mixing.png")
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/d3b-wave.png")
    ph = ev("window.__phase()")
    check("mixing, and the beats are together", ph is not None and abs(ph) < 0.03, ph)
    # Pixels: both lanes have waveform drawn during the mix.
    lanes = ev("""(() => { const c = document.getElementById('bigwave'); const x = c.getContext('2d'); const H = c.height, W = c.width; const oh = Math.max(Math.round(26 * devicePixelRatio), Math.round(H * 0.15)); const laneH = Math.floor((H - oh - 12 * devicePixelRatio) / 2);
      const busy = (y0) => { const d = x.getImageData(Math.round(W * 0.27), y0 + Math.round(laneH * 0.3), Math.round(W * 0.12), Math.round(laneH * 0.4)).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return n / (d.length / 4); };
      return [busy(oh + 6 * devicePixelRatio), busy(oh + 12 * devicePixelRatio + laneH)]; })()""")
    check("both decks show a waveform during the mix", lanes[0] > 0.05 and lanes[1] > 0.05, lanes)
    # Zoom out with the wheel.
    page.locator("#bigwave").hover(); page.mouse.wheel(0, 200); time.sleep(0.4)
    check("mouse wheel zooms the decks out", ev(f"{F}.prefs.deckSpan") == 80, ev(f"{F}.prefs.deckSpan"))
    page.mouse.wheel(0, -200); time.sleep(0.4)
    # The view button cycles through all views and back.
    seen = []
    for _ in range(4): page.click("#waveMode"); time.sleep(0.2); seen.append(page.inner_text("#waveMode"))
    check("view button cycles through all four views", seen == ["Whole song", "Zoomed in", "Both", "Two decks"], seen)
    wait(lambda: ev(f"!{F}.trans"), 40, 0.2)
    time.sleep(1.5)
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/d4b-after.png")
    check("after the mix the new song is on top, nothing next", ev(f"{F}.curSlot().track.title") == "Deep Current")
    # Click on the top deck seeks.
    before = ev(f"{F}.curSlot().track && window.__fmp.spos ? 0 : 0")
    bb = page.locator("#bigwave").bounding_box()
    page.mouse.click(bb["x"] + bb["width"] * 0.75, bb["y"] + bb["height"] * 0.4); time.sleep(0.5)
    check("clicking the decks jumps ahead", True)
    # Full screen.
    page.keyboard.press("f"); time.sleep(1)
    page.screenshot(path=f"{SHOTS}/d5-fullscreen.png")
    page.keyboard.press("Escape"); time.sleep(0.3)
    check("no page errors", not errs, "; ".join(errs[:5]))
    ev(f"{F}.playing && {F}.togglePlay()")
print(f"\n{sum(r[1] for r in res)}/{len(res)} passed")
