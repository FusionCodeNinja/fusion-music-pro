"""Files dropped from the computer onto Fusion Music Pro, over CDP against the
real exe on the Windows test VM. Uses Chrome's own drag input (Input.dispatchDragEvent)
with real file paths, so the page gets real File objects, as from Explorer.
Needs C:\\FMPTest\\Drop (see the setup in the session) and an empty profile."""
import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
SHOTS = sys.argv[1]
D = r"C:\FMPTest\Drop"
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
    cdp = page.context.new_cdp_session(page)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
    page.on("response", lambda r: errs.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("dialog", lambda d: d.accept("Dropped mix") if d.type == "prompt" else d.accept())
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    ev("""(() => { window.__drops = 0; window.__posts = 0; document.addEventListener('drop', () => window.__drops++, true);
      const pm = chrome.webview.postMessageWithAdditionalObjects.bind(chrome.webview);
      chrome.webview.postMessageWithAdditionalObjects = (m, f) => { window.__posts++; return pm(m, f); }; })()""")

    def centre(sel):
        # The sidebar is rebuilt as background analysis reports in: wait it out.
        # (Scrolled into view first, as a person dragging would see it.)
        try: page.locator(sel).first.scroll_into_view_if_needed(timeout=3000)
        except Exception: pass
        bb = wait(lambda: page.locator(sel).first.bounding_box(), 10, 0.2)
        return bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2

    retries = [0]
    # The hint as the page showed it on the last dragover (read right after
    # the page's own handler; reading it later raced the hide timer).
    ev("""(() => { document.addEventListener('dragover', () => setTimeout(() => { const t = document.querySelector('.droptip'); window.__tip = t && !t.hidden ? t.textContent : ''; }, 0), true); })()""")
    def drag_files(files, sel, shot=None, drop=True):
        ev("window.__tip = ''")
        x, y = centre(sel)
        data = {"items": [], "files": files, "dragOperationsMask": 1}
        for attempt in range(4):
            before = ev("window.__drops")
            cdp.send("Input.dispatchDragEvent", {"type": "dragEnter", "x": x, "y": y, "data": data})
            cdp.send("Input.dispatchDragEvent", {"type": "dragOver", "x": x, "y": y, "data": data})
            # Read at once: a real drag repeats dragover, a synthetic one sends
            # it once, and the page hides the hint 450 ms after the last one.
            tip = ev("window.__tip || ''")
            if not drop:
                cdp.send("Input.dispatchDragEvent", {"type": "dragCancel", "x": x, "y": y, "data": data})
                return tip
            cdp.send("Input.dispatchDragEvent", {"type": "dragOver", "x": x, "y": y, "data": data})
            cdp.send("Input.dispatchDragEvent", {"type": "drop", "x": x, "y": y, "data": data})
            # A synthetic drag now and then never fires the page's drop event
            # (no drop at all, so nothing the app could act on): do it again.
            if wait(lambda: ev("window.__drops") > before, 1.5, 0.1): return tip
            retries[0] += 1
        return tip
    shots = []
    def toast(): return ev("document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent")
    def pl(name): return ev(f"(window.__fmp.playlists || []).find(p => p.name === {json.dumps(name)})")
    def by_path(path): return ev(f"[...{F}.tracks.values()].find(t => t.path.toLowerCase() === {json.dumps(path.lower())})")

    check("starts empty (welcome card)", page.locator(".welcome").is_visible())
    check("welcome card mentions dragging songs in", "drag songs" in page.locator(".welcome").inner_text())
    # A playlist to drop onto: made with + (the prompt answers "Dropped mix").
    page.click("#side h5 button[title='New playlist']")
    check("empty playlist made", wait(lambda: pl("Dropped mix"), 5))
    target = "#side .src[data-pl='Dropped mix']"
    # ---- one mp3 onto the playlist
    f1 = D + r"\Loose\Sing Along (Clean).mp3"
    tip = drag_files([f1], target, "d01-over-playlist")
    check("hint says where it goes", tip == 'Add to "Dropped mix"', tip)
    ok = wait(lambda: pl("Dropped mix") and len(pl("Dropped mix")["ids"]) == 1, 15)
    check("dropped mp3 is in the playlist", ok, pl("Dropped mix"))
    t = by_path(f1)
    check("and in the library, at its real location", t and t["path"].lower() == f1.lower(), t and t["path"])
    check("toast says what happened", "Dropped mix" in (toast() or "") and "new to your library" in toast(), toast())
    check("tags read in the background", wait(lambda: (by_path(f1) or {}).get("duration"), 30), by_path(f1))
    check("analysed in the background", wait(lambda: (by_path(f1) or {}).get("analysed"), 120, 1))
    page.click(target); time.sleep(1)
    check("playlist view shows the song", page.locator(".trow").count() == 1)
    page.screenshot(path=f"{SHOTS}/d02-playlist.png")
    # ---- two more, one of them already in; plus a text file
    f2 = D + r"\Loose\track07.mp3"
    drag_files([f1, f2, D + r"\Loose\notes.txt"], target)
    ok = wait(lambda: len(pl("Dropped mix")["ids"]) == 2, 15)
    check("no duplicate when a song is dropped again", ok, pl("Dropped mix")["ids"])
    check("non-music file reported", "weren't music" in (toast() or ""), toast())
    # ---- a folder onto the song list while viewing the playlist
    tip = drag_files([D + r"\Album"], "#main", "d03-over-main")
    check("hint over the list of an open playlist", tip == 'Add to "Dropped mix"', tip)
    ok = wait(lambda: len(pl("Dropped mix")["ids"]) == 4, 15)
    check("a dropped folder's songs go in, in name order", ok and [by_path(D + rf"\Album\0{i} Album Song {i}.mp3")["id"] for i in (1, 2)] == pl("Dropped mix")["ids"][2:], pl("Dropped mix")["ids"])
    check("the dropped folder is now watched", wait(lambda: any(f.lower() == (D + r"\Album").lower() for f in ev(f"{F}.folders || []")), 5), ev(f"{F}.folders"))
    # ---- an M3U onto empty sidebar space: a new playlist named after it
    tip = drag_files([D + r"\Road Trip.m3u8"], "#side h5[data-drop='newpl']", "d04-over-newpl")
    check("hint over the Playlists heading", tip == "Make a new playlist of these", tip)
    ok = wait(lambda: pl("Road Trip"), 15)
    check("M3U becomes a playlist named after it", ok and len(pl("Road Trip")["ids"]) == 2, pl("Road Trip"))
    # ---- onto Up next and onto the player
    tip = drag_files([D + r"\Loose\Late Chorus (Club Remix).mp3"], "#np", "d05-over-player")
    check("hint over the player", tip == "Play now", tip)
    check("dropping on the player plays it", wait(lambda: ev(f"{F}.playing && {F}.curSlot().track && {F}.curSlot().track.title.includes('Late Chorus')"), 20))
    if not page.locator("#queue").is_visible(): page.click("#queueBtn"); time.sleep(0.6)
    tip = drag_files([f2], "#queue", "d06-over-queue")
    check("hint over Up next", tip == "Add to Up next", tip)
    check("dropping on Up next queues it", wait(lambda: ev(f"{F}.queue.length >= 2 && {F}.queue[{F}.queue.length - 1].id === {json.dumps(by_path(f2)['id'])}"), 10), ev(f"{F}.queue.length"))
    # ---- a drag that's cancelled leaves nothing behind
    drag_files([f1], target, drop=False)
    time.sleep(0.8)
    check("cancelled drag clears the hint", ev("document.querySelector('.droptip').hidden && !document.body.classList.contains('filedrag')"))
    # ---- the songs' own drag and drop inside the app still works
    page.click("#side .src:has-text('Songs')"); time.sleep(0.8)
    page.locator(".trow").first.drag_to(page.locator("#side .src[data-pl='Road Trip']"))
    time.sleep(1)
    check("dragging a song onto a playlist still works", len(pl("Road Trip")["ids"]) >= 2 and "Road Trip" in (toast() or ""), toast())
    page.click("#side .src:has-text('Folders')"); time.sleep(1)
    page.screenshot(path=f"{SHOTS}/d07-folders.png")
    check("storage view shows the loose songs' folder", (D + r"\Loose").lower() in page.locator("#view").inner_text().lower())
    check("no page errors", not errs, errs[:3])
    print("synthetic drags redone:", retries[0])
    print("drops seen by the page:", ev("window.__drops"), "posts:", ev("window.__posts"))
    print(f"{sum(1 for _, ok in res if ok)}/{len(res)} passed")
