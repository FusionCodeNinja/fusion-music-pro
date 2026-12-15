"""Fusion Music Pro 1.3.0 checks (mixing fixes, Brake, ready-made lists), over
CDP against the real exe on the Windows test VM, after tests/ui_test.py has set up
the library (run on its own against that profile)."""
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
with sync_playwright() as p:
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9337")
    page = [x for c in b.contexts for x in c.pages if "fmp.localhost" in x.url][0]
    page.set_viewport_size({"width": 1440, "height": 900})
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    def setmix(m): ev(f"{F}.setPrefs(null, {json.dumps(m)})")
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    def play(titles): ev(f"{F}.playList({json.dumps([ids[t] for t in titles])}, 0, {{keepOrder: true}})")
    def ready(): return wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
    def go_to_mix(lead=2.5):
        at = ev(f"{F}.plan.style === 'gapless' || {F}.plan.style === 'cut' ? {F}.plan.endPt : {F}.plan.at")
        ev(f"{F}.seekTo({at} - {lead})")
        return at
    # ---------- 1.3.0: review fixes and new transitions
    setmix({"style": "smart", "bars": 8, "beatmatch": True, "maxTempo": 6, "easeBack": 4, "bassSwap": True, "mixPoint": "end", "entry": "beat", "harmonic": "off", "lyrics": False, "adapt": False, "endless": False, "albums": False})
    bpm = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.bpm]))")
    # A at 124, then two songs at 128: the second mix must not inherit the first one's tempo match.
    a124 = "Night Drive"
    b128, c128 = [t for t, v in bpm.items() if v and abs(v - 128) < 0.01 and not t.startswith("Sing")][:2]
    play([a124, b128, c128]); ready()
    go_to_mix(); wait(lambda: ev(f"!!{F}.trans"), 6, 0.05)
    wait(lambda: ev(f"!{F}.trans && {F}.qi === 1"), 30, 0.1)
    wait(lambda: ev(f"!!{F}.plan"), 15)
    r2 = ev(f"{F}.plan && {F}.plan.rate")
    check("second mix is planned at the tempo the song eases back to (A1)", r2 is not None and abs(r2 - 1) < 0.002, r2)
    check("nudge reset after the mix (A3)", ev(f"{F}.curSlot().nudge") == 1)
    # Repeat pressed mid-mix used to wipe the incoming song (A5).
    go_to_mix(); wait(lambda: ev(f"!!{F}.trans"), 6, 0.05)
    page.keyboard.press("r"); page.keyboard.press("r"); page.keyboard.press("r")
    time.sleep(0.5)
    check("Repeat during a mix keeps the incoming song playing", ev(f"{F}.trans && {F}.otherSlot().rep.playing"))
    wait(lambda: ev(f"!{F}.trans"), 30, 0.1)
    check("...and it carries on after the mix", ev(f"{F}.playing && {F}.curSlot().rep.playing && {F}.curSlot().track.title") == c128, ev(f"{F}.curSlot().track.title"))
    # Brake: the old song slows to a stop, the next drops in on its downbeat.
    play(["Night Drive", "Low Tide"]); ready()
    ev(f"{F}.queue[1].ov = {{style: 'brake'}}")
    ev(f"{F}.setPrefs(null, {{}})")  # re-plans with the override
    wait(lambda: ev(f"{F}.plan && {F}.plan.style === 'brake'"), 10)
    check("Brake transition planned", ev(f"{F}.plan && {F}.plan.style") == "brake", ev(f"{F}.plan && {F}.plan.style"))
    go_to_mix(1.0)
    wait(lambda: ev(f"!!{F}.trans"), 6, 0.05)
    time.sleep(0.8)
    rr = ev(f"{F}.trans && {F}.trans.a.rate")
    check("...the old song slows down", rr is not None and rr < 0.8, rr)
    wait(lambda: ev(f"!{F}.trans"), 10, 0.1)
    check("...and the next one plays", ev(f"{F}.curSlot().track.title") == "Low Tide" and ev(f"{F}.curSlot().rep.playing"))
    # Ready-made smart list from the singing map.
    page.click("#side h5 .hb button[title='New smart playlist']"); time.sleep(0.3)
    page.locator("#menu button:has-text('Focus: no singing')").click(); time.sleep(0.8)
    foc = ev(f"(() => {{ const p = {F}.playlists.find(p => p.name === 'Focus'); return p && p.rules; }})()")
    check("Focus list made from the singing map", foc and foc.get("singing") == "none", foc)
    page.click("#side .src:has-text('Focus')"); time.sleep(0.8)
    names = ev("[...document.querySelectorAll('.trow')].map(r => r.textContent)")
    check("...with no singing songs in it", len(names) >= 1 and not any("Sing Along" in n or "Late Chorus" in n for n in names), len(names))
    page.screenshot(path=f"{SHOTS}/35-focus.png")
    # Folder browser: the music folders as they are on disk.
    side = ev("[...document.querySelectorAll('#side .fsrc')].map(b => b.querySelector('.nm').textContent + '=' + b.querySelector('small').textContent)")
    check("sidebar lists the music folders with song counts", "Music=13" in side and "Versions=4" in side, side)
    # The sidebar is rebuilt when background analysis reports in; click again if it was.
    for _ in range(4):
        if ev("document.querySelectorAll('#side .fsrc').length") > 2: break
        page.locator("#side .fsrc", has_text="Music").first.locator(".tw").click(); time.sleep(0.6)
    side = ev("[...document.querySelectorAll('#side .fsrc')].map(b => b.querySelector('.nm').textContent + '=' + b.querySelector('small').textContent)")
    check("a folder opens to show its sub-folders", all(x in side for x in ["House=8", "Film=1", "Albums=2", "Vocals=2"]), side)
    page.locator("#side .fsrc:has-text('Albums')").click(); time.sleep(0.8)
    check("a folder lists its songs, sub-folders included", page.locator(".trow").count() == 2 and ev(f"{F}.list.every(t => t.path.includes('Test Album'))"))
    check("its sub-folders show as buttons", page.locator("#viewhead .fchip:has-text('Test Album')").count() == 1)
    check("the path shows where it is", ev("document.querySelector('#viewhead .crumbs').textContent").replace(" ", "") == "C:\\FMPTest\\Music›Albums")
    page.screenshot(path=f"{SHOTS}/36-folder.png")
    page.locator("#viewhead .fchip:has-text('Test Album')").click(); time.sleep(0.8)
    check("sub-folder opens, path grows", ev("document.querySelector('#viewhead .crumbs').textContent").endswith("Test Album") and page.locator(".trow").count() == 2)
    page.locator("#viewhead .crumbs button:has-text('Music')").click(); time.sleep(0.8)
    check("clicking the path goes back up", page.locator(".trow").count() == 13)
    page.locator("#viewhead button:has-text('Only this folder')").click(); time.sleep(0.5)
    check("'Only this folder' shows just the songs right in it", page.locator(".trow").count() == 0)
    page.locator("#viewhead button:has-text('Include sub-folders')").click(); time.sleep(0.5)
    check("...and back", page.locator(".trow").count() == 13)
    page.screenshot(path=f"{SHOTS}/37-folder-root.png")
    check("no page errors", not errs, "; ".join(errs[:5]))
    ev(f"{F}.playing && {F}.togglePlay()")
print(f"\n{sum(r[1] for r in res)}/{len(res)} passed")
