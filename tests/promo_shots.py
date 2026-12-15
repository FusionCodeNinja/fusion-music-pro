"""Screenshots of Fusion Music Pro in action for the website, at 2x, over CDP
on the Windows test VM with the demo library in C:\\FMPTest\\Music."""
import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
OUT = sys.argv[1]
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
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False})
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    if ev(f"{F}.tracks.size") == 0:
        page.click(".welcome .primary")
    ok = wait(lambda: ev(f"{F}.tracks.size") == 15 and ev(f"[...{F}.tracks.values()].every(t => t.analysed && t.vx && t.fpv)"), 600, 2)
    print("analysed:", ok, ev(f"{F}.tracks.size"))
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    import base64
    def shot(name, el=None):
        # Rendered at 2x by Chrome itself (WebView2 ignores a device-scale override).
        if el:
            bb = page.locator(el).bounding_box()
            clip = {"x": bb["x"], "y": bb["y"], "width": bb["width"], "height": bb["height"], "scale": 2}
        else:
            clip = {"x": 0, "y": 0, "width": 1440, "height": 900, "scale": 2}
        r = cdp.send("Page.captureScreenshot", {"format": "png", "clip": clip})
        open(f"{OUT}/{name}.png", "wb").write(base64.b64decode(r["data"]))
    # A lived-in library: some loved, some rated, a playlist.
    for t, r in [("Golden Hour", 5), ("Deep Current", 4), ("Night Drive", 5), ("Sing Along (Clean)", 4), ("Open Skies", 3)]:
        ev(f"{F}.call('update', {{id: {json.dumps(ids[t])}, patch: {{rating: {r}, loved: {str(r == 5).lower()}}}}})")
    ev(f"{F}.call('crate', {{op: 'create', name: 'Friday Night', ids: {json.dumps([ids[t] for t in ['Golden Hour', 'Into the Blue', 'Night Drive', 'Pulse']])}}}).catch(() => 0)")
    ev(f"{F}.call('crate', {{op: 'create', name: 'Sunday Morning', ids: {json.dumps([ids[t] for t in ['Slow Burn', 'Sunrise Groove', 'Low Tide']])}}}).catch(() => 0)")
    ev(f"{F}.setPrefs({{waveView: 'decks', deckSpan: 40, waveH: 'L'}}, {{preset: 'club', style: 'smart', bars: 16, curve: 'dj', mixPoint: 'outro', entry: 'beat', beatmatch: true, bassSwap: true, harmonic: 'shorten', lyrics: true, leave: 'lyrics', noClash: true, phrases: true, adapt: true, endless: true}})")
    ev("location.reload()"); time.sleep(4)
    cdp.send("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False})
    page.click("#side .src:has-text('Songs')"); time.sleep(1)
    # 1. Mixing Golden Hour into Into the Blue, phrase to phrase.
    ev(f"{F}.playList({json.dumps([ids['Golden Hour'], ids['Into the Blue'], ids['Night Drive']])}, 0, {{keepOrder: true}})")
    wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
    time.sleep(1.5)
    at = ev(f"{F}.plan.at")
    print("plan:", ev(f"{F}.plan.notes"))
    ev(f"{F}.seekTo({at} - 9)"); time.sleep(2.2)
    shot("02-decks-before-mix", "#bigwave")
    wait(lambda: ev(f"!!{F}.trans"), 15, 0.05)
    time.sleep(9)
    shot("01-hero-mixing")
    shot("03-decks-mixing", "#bigwave")
    shot("04-player", "#np")
    # 2. Full screen.
    page.keyboard.press("f"); time.sleep(1.5)
    shot("05-fullscreen")
    page.keyboard.press("Escape"); time.sleep(0.5)
    wait(lambda: ev(f"!{F}.trans"), 40, 0.2)
    # 3. Smart DJ picking songs when Up next runs out.
    ev(f"{F}.playList({json.dumps([ids['Night Drive']])}, 0, {{keepOrder: true}})")
    wait(lambda: ev(f"{F}.queue.length >= 2 && !!{F}.plan"), 30)
    time.sleep(2)
    page.click("#side .src[data-pl='Friday Night']"); time.sleep(1)
    shot("06-smart-dj")
    # 4. Versions.
    page.click("#side .src:has-text('Duplicates')"); time.sleep(1.2)
    shot("07-versions")
    # 5. Folder browser.
    for _ in range(4):
        if ev("document.querySelectorAll('#side .fsrc').length") > 1: break
        page.locator("#side .fsrc", has_text="Music").first.locator(".tw").click(); time.sleep(0.6)
    page.locator("#side .fsrc", has_text="Music").first.click(); time.sleep(1)
    ev("document.getElementById('side').scrollTop = 9999"); time.sleep(0.4)
    shot("08-folders")
    # 6. Insights.
    page.click("#side .src:has-text('Insights')"); time.sleep(1.5)
    shot("09-insights")
    # 7. Albums.
    page.click("#side .src:has-text('Albums')"); time.sleep(1.2)
    shot("10-albums")
    # 8. Settings: the mixing options.
    page.click("#setBtn"); time.sleep(0.6)
    page.click("#setTabs button[data-tab=mix]"); time.sleep(0.6)
    shot("11-settings-mixing")
    ev("document.getElementById('setPane').scrollTop = 900"); time.sleep(0.5)
    shot("12-settings-singing")
    page.click("#setTabs button[data-tab=dj]"); time.sleep(0.6)
    shot("13-settings-smart-dj")
    page.keyboard.press("Escape"); time.sleep(0.4)
    # 9. Ready-made smart playlists.
    page.click("#side .src:has-text('Songs')"); time.sleep(0.8)
    ev("document.getElementById('side').scrollTop = 0")
    bb = page.locator("#side h5 .hb button[title='New smart playlist']").bounding_box()
    page.click("#side h5 .hb button[title='New smart playlist']"); time.sleep(0.6)
    shot("14-smart-lists")
    page.keyboard.press("Escape"); time.sleep(0.3)
    # 10. Dropping a file from the computer onto a playlist (the hint).
    ev("""(() => { document.addEventListener('dragover', () => setTimeout(() => {}, 0), true); })()""")
    tb = page.locator("#side .src[data-pl='Friday Night']").bounding_box()
    x, y = tb["x"] + tb["width"] / 2, tb["y"] + tb["height"] / 2
    data = {"items": [], "files": [r"C:\FMPTest\Music\Downloads\track07.mp3"], "dragOperationsMask": 1}
    cdp.send("Input.dispatchDragEvent", {"type": "dragEnter", "x": x, "y": y, "data": data})
    cdp.send("Input.dispatchDragEvent", {"type": "dragOver", "x": x, "y": y, "data": data})
    time.sleep(0.15)
    shot("15-drag-drop")
    cdp.send("Input.dispatchDragEvent", {"type": "dragCancel", "x": x, "y": y, "data": data})
    # 11. Light theme hero for variety.
    ev(f"{F}.playing && {F}.togglePlay()")
    cdp.send("Emulation.clearDeviceMetricsOverride")
print("done")
