"""Phrase engine in the real app, over CDP on the Windows test VM: songs with a known
structure (tests/make_phrase_songs.js) in C:\\FMPTest\\Phrase."""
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
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    ev(r"""window.__fmp.call('add_folder', {path: 'C:\\FMPTest\\Phrase'}).catch(() => 0)""")
    names = ["Phrase A", "Phrase B", "Phrase C"]
    ok = wait(lambda: ev(f"(() => {{ const t = [...{F}.tracks.values()].filter(t => t.title.startsWith('Phrase')); return t.length === 3 && t.every(x => x.analysed && x.vx); }})()"), 400, 2)
    check("songs analysed, singing found", ok)
    info = ev(f"[...{F}.tracks.values()].filter(t => t.title.startsWith('Phrase')).map(t => [t.title, t.bpm, t.grid, t.vocalIn, t.vocalOut, (t.vocals || []).length])")
    print("songs:", info)
    T = {r[0]: r for r in info}
    bar = lambda title: 240 / T[title][1]
    barOf = lambda title, sec: (sec - T[title][2]) / bar(title)
    check("A's singing ends near bar 56", abs(barOf("Phrase A", T["Phrase A"][4]) - 56) < 1.5, barOf("Phrase A", T["Phrase A"][4]))
    check("B's singing starts near bar 16", abs(barOf("Phrase B", T["Phrase B"][3]) - 16) < 1.0, barOf("Phrase B", T["Phrase B"][3]))
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    ev(f"{F}.setPrefs(null, {{style: 'smart', bars: 16, beatmatch: true, maxTempo: 6, lyrics: true, leave: 'lyrics', noClash: true, phrases: true, adapt: true, endless: false, curve: 'dj', bassSwap: true, trim: true}})")
    def plan_for(a, bb):
        ev(f"{F}.playList({json.dumps([ids[a], ids[bb]])}, 0, {{keepOrder: true}})")
        wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
        time.sleep(1)
        return ev(f"(() => {{ const p = {F}.plan; return {{ ph: p.phrased || null, at: p.at, ns: p.nextStart, len: p.len, notes: p.notes, style: p.style }}; }})()")
    pl = plan_for("Phrase A", "Phrase B")
    print("A->B:", pl)
    ph = pl["ph"]
    check("A into B: 16 bars, phrase to phrase", ph and ph["n"] == 16, ph)
    check("...starting at A's outro (bar 56)", ph and ph["iBar"] == 56, ph and ph["iBar"])
    check("...with B from its first bar, so its singing lands as the mix ends", ph and ph["jBar"] == 0, ph and ph["jBar"])
    check("...and it says why", "16 bars, phrase to phrase" in pl["notes"] and "its singing comes in as the mix ends" in pl["notes"], pl["notes"])
    # Play the mix and check the beats line up.
    ev(f"{F}.seekTo({pl['at']} - 3)")
    wait(lambda: ev(f"!!{F}.trans"), 10, 0.05)
    time.sleep(8)
    ph8 = ev("window.__phase()")
    check("beats together in the mix", ph8 is not None and abs(ph8) < 0.03, ph8)
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/p1-phrase-mix.png")
    # Short outro: wait for the last words, then a shorter mix.
    pl = plan_for("Phrase C", "Phrase B")
    print("C->B:", pl)
    ph = pl["ph"]
    check("C into B: waits for C's last words (bar 64)", ph and ph["iBar"] >= 64, ph)
    check("...an 8-bar mix in C's 8 clean bars", ph and ph["n"] == 8, ph)
    check("...B starts 8 bars before its singing", ph and ph["jBar"] == 8, ph)
    ev(f"{F}.seekTo({pl['at']} - 10)"); time.sleep(1.5)
    page.locator("#bigwave").screenshot(path=f"{SHOTS}/p2-short-outro.png")
    # Positive control: the engine off gives the old plan.
    ev(f"{F}.setPrefs(null, {{phrases: false}})"); time.sleep(0.5)
    off = ev(f"({F}.plan && {F}.plan.phrased) || null")
    check("with phrase matching off, the old planner runs", off is None, off)
    ev(f"{F}.setPrefs(null, {{phrases: true}})")
    check("no page errors", not errs, errs[:3])
    ev(f"{F}.playing && {F}.togglePlay()")
print(f"\n{sum(r[1] for r in res)}/{len(res)} passed")
