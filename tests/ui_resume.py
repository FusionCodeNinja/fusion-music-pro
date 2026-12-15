"""Fusion Music Pro UI test over CDP against the real exe on the Windows test VM."""
import os, subprocess, sys, time, re, json, urllib.request
from playwright.sync_api import sync_playwright
SHOTS = sys.argv[1]
res = []
def check(n, ok, info=""):
    res.append((n, bool(ok))); print(("PASS " if ok else "FAIL ") + n + (f"  [{info}]" if info != "" else ""), flush=True)
def ssh(ps): return subprocess.run(["ssh", os.environ.get("FMP_TEST_HOST", "fmp-test-vm"), f"powershell -NoProfile -Command \"{ps}\""], capture_output=True, text=True).stdout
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
    page.on("dialog", lambda d: d.accept("Road trip") if d.type == "prompt" else d.accept())
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    def setmix(m): ev(f"{F}.setPrefs(null, {json.dumps(m)})")
    def play(titles): ev(f"{F}.playList({json.dumps([ids[t] for t in titles])}, 0, {{keepOrder: true}})")
    def ready(): return wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
    def go_to_mix(lead=2.5):
        at = ev(f"{F}.plan.style === 'gapless' || {F}.plan.style === 'cut' ? {F}.plan.endPt : {F}.plan.at")
        ev(f"{F}.seekTo({at} - {lead})")
        return at
    def setdj(d): ev(f"Object.assign({F}.prefs.dj, {json.dumps(d)})")
    def qtitles(): return ev(f"{F}.queue.map(x => {F}.tracks.get(x.id).title)")
    setmix({"style": "crossfade", "seconds": 4, "endless": False, "adapt": True})
    setdj({"versions": "clean", "skipVersions": True, "source": "list", "artistGap": 3, "repeatHours": 3})
    setdj({"skipVersions": True})
    play(["Sing Along"]); time.sleep(1.5)
    ev(f"{F}.playNext([{json.dumps(ids['Sing Along (Clean)'])}])"); time.sleep(2.5)
    check("a version added later is skipped on the way", qtitles() == ["Sing Along"], qtitles())
    page.screenshot(path=f"{SHOTS}/30-version-skipped.png")
    # The DJ picks.
    setmix({"endless": True})
    setdj({"source": "library", "repeatHours": 0, "artistGap": 3})
    play(["Late Chorus"])
    ok = wait(lambda: ev(f"{F}.queue.length >= 2 && !!{F}.plan"), 20)
    q = ev(f"{F}.queue.map(x => [{F}.tracks.get(x.id).title, x.dj ? x.dj.why : null])")
    check("when Up next runs out the DJ picks a song", ok and q[1][1], q)
    check("it's not another version or the remix", q[1][0] not in ("track07", "Late Chorus (Club Remix)"), q[1][0])
    nxt = page.inner_text("#npNext")
    check("the player says why", "DJ picked it:" in nxt and ("BPM" in nxt or "key" in nxt), nxt)
    page.screenshot(path=f"{SHOTS}/31-dj-picked.png")
    picked = []
    for i in range(6):
        cur = ev(f"{F}.curSlot().track.title")
        picked.append(cur)
        ev(f"{F}.next()")
        wait(lambda: ev(f"!{F}.trans && {F}.curSlot().track.title !== {json.dumps(cur)}"), 12, 0.1)
        wait(lambda: ev(f"!!{F}.plan"), 15, 0.2)
    rec = ev(f"{F}.djRecent.map(id => {F}.tracks.get(id).title)")
    fams = ev(f"{F}.djRecent.map(id => {F}.fam().same(id))")
    check("a 7-song DJ set never repeats a song or a version", len(set(fams)) == len(fams), rec)
    arts = ev(f"{F}.djRecent.map(id => {F}.tracks.get(id).artist)")
    backtoback = sum(1 for a, b in zip(arts, arts[1:]) if a == b)
    print("set:", rec, arts)
    check("skips are learned", ev(f"{F}.tracks.get({F}.djRecent[1]).skips") >= 1 and len(ev(f"{F}.prefs.dj.badPairs")) >= 1, ev(f"{F}.prefs.dj.badPairs.length"))
    page.screenshot(path=f"{SHOTS}/32-dj-set.png")
    setmix({"endless": False})
    # Songs that don't blend leave on an echo.
    setmix({"style": "smart", "bars": 8, "beatmatch": True, "maxTempo": 6, "adapt": True, "lyrics": False, "harmonic": "shorten"})
    play(["Slow Burn", "Warehouse"]); ready()
    pl = ev(f"{F}.plan")
    check("100 -> 132 BPM gets an echo-out", pl["style"] == "echo" and any("echo out" in n for n in pl["notes"]), [pl["style"], pl["notes"]])
    go_to_mix(1.5)
    check("echo-out starts", wait(lambda: ev(f"!!{F}.trans"), 5, 0.05))
    time.sleep(pl["len"] * 0.35)
    es = ev(f"{F}.trans ? {F}.trans.a.n.echoSend.gain.value : null")
    check("the old song is echoing", es is not None and es > 0.3, es)
    ok = wait(lambda: ev(f"!{F}.trans && {F}.curSlot().track.title === 'Warehouse'"), 10, 0.1)
    check("then the new song carries on", ok)
    setmix({"adapt": False})
    play(["Slow Burn", "Warehouse"]); ready()
    pl = ev(f"{F}.plan")
    check("positive control: without it, a plain mix", pl["style"] == "smart", [pl["style"], pl["notes"]])
    setmix({"adapt": True, "lyrics": True})
    # DJ order drops extra versions.
    setdj({"skipVersions": False})
    play(["Low Tide", "Sing Along", "Sing Along (Dirty)", "Pulse", "Late Chorus", "track07"]); ready()
    setdj({"skipVersions": True})
    ev(f"{F}.djOrder('steady')")
    q = qtitles()
    check("DJ order leaves out the extra versions", len(q) == 4 and q[0] == "Low Tide" and sum(t.startswith("Sing Along") for t in q) == 1 and sum(t in ("Late Chorus", "track07") for t in q) == 1, q)
    # Screens.
    page.click("#side .src:has-text('Duplicates')"); time.sleep(1)
    nv = page.locator(".vset").count()
    check("versions view shows the songs with versions, and which one plays", nv >= 2 and page.locator(".vpick").count() == nv, nv)
    page.screenshot(path=f"{SHOTS}/33-versions.png")
    page.click("#setBtn"); time.sleep(0.4)
    page.click("#setTabs button[data-tab=dj]"); time.sleep(0.4)
    check("Smart DJ settings tab", page.locator("#setPane select").count() >= 6 and "clean" in page.inner_text("#setPane").lower())
    page.screenshot(path=f"{SHOTS}/34-settings-dj.png")
    page.keyboard.press("Escape")
    check("no page errors", not errs, "; ".join(errs[:5]))
    ev(f"{F}.togglePlay()")
    b.close()
print(f"\n{sum(r[1] for r in res)}/{len(res)} passed")
