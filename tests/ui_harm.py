"""Harmonic mixing, cue points and the mashup builder (1.6.0), over CDP on
the Windows test VM with the demo library in C:\\FMPTest\\Music."""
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
    F = "window.__fmp"; HU = "window.__fmp.harm"; H = "window.Harmonic"
    time.sleep(2)
    if ev(f"{F}.tracks.size") == 0 and page.query_selector(".welcome .primary"):
        page.click(".welcome .primary")
    check("library analysed", wait(lambda: ev(f"{F}.tracks.size") >= 13 and ev(f"[...{F}.tracks.values()].every(t => t.analysed)"), 400, 1), ev(f"{F}.tracks.size"))
    check("version is 1.6.0 files", ev(f"!!{H} && !!{HU}"))
    T = ev(f"[...{F}.tracks.values()].map(t => ({{id: t.id, title: t.title, bpm: t.bpm, camelot: t.camelot, energy: t.energy, duration: t.duration}}))")
    keyed = [t for t in T if t["camelot"] and t["bpm"]]
    check("songs have key, tempo and energy", len(keyed) >= 10 and all(1 <= (t["energy"] or 0) <= 10 for t in keyed), len(keyed))
    ev(f"{F}.setPrefs({{waveView: 'whole'}}, {{endless: false}})")

    # ---- harmonic mixing view
    page.click("#side .src:has-text('Harmonic mixing')")
    check("harmonic view opens from the sidebar", wait(lambda: ev(f"{F}.view.kind") == "harmonic" and page.query_selector(".camwheel")))
    check("wheel has 24 keys", ev("document.querySelectorAll('.camwheel .seg').length") == 24)
    counts = ev("[...document.querySelectorAll('.camwheel .seg .wc')].reduce((a, e) => a + (+e.textContent || 0), 0)")
    check("wheel counts add up to the songs with a key", counts == len([t for t in T if t["camelot"]]), f"{counts} vs {len([t for t in T if t['camelot']])}")
    # A base with the most matches.
    ALL = lambda b: f"{HU}.others({F}.tracks.get('{b}'), [...{F}.tracks.values()])"
    best = ev(f"(() => {{ const all = [...{F}.tracks.values()]; let b = null, n = -1; for (const t of all) {{ const m = {H}.matches(t, {HU}.others(t, all)).length; if (m > n) {{ n = m; b = t.id; }} }} return [b, n]; }})()")
    base, nm = best
    ev(f"{HU}.open('{base}')")
    rows = wait(lambda: ev("document.querySelectorAll('#harmList .hrow').length"), 10)
    check("matches are listed for a song", rows == nm and nm >= 2, f"{rows} rows, {nm} expected")
    order = ev("[...document.querySelectorAll('#harmList .hrow')].map(r => r.dataset.id)")
    exp = ev(f"{H}.matches({F}.tracks.get('{base}'), {ALL(base)}).map(m => m.t.id)")
    fams = ev(f"(() => {{ const f = {F}.fam(); return Object.fromEntries([...{F}.tracks.keys()].map(id => [id, String(f.same(id))])); }})()")
    twins = [t["id"] for t in T if t["id"] != base and fams[t["id"]] == fams[base]]
    check("other versions of the same song are left out", all(t not in order for t in twins), f"{len(twins)} other version(s) of the base in the library")
    check("list order is the match order", order == exp)
    check("the song itself is not in its list", base not in order)
    bk = ev(f"{F}.tracks.get('{base}').camelot")
    check("the song's key is marked on the wheel", ev(f"document.querySelector('.camwheel .seg.rel-same').dataset.key") == bk, bk)
    check("keys that fit are lit and others dimmed", ev("document.querySelectorAll('.camwheel .seg.far').length") == 24 - 7 and ev("document.querySelectorAll('.camwheel .seg[class*=rel-]').length") == 7)
    check("each row says how it fits", ev("[...document.querySelectorAll('#harmList .hrow .hfit')].every(e => e.textContent.length > 3)"))
    page.screenshot(path=f"{SHOTS}/h1-harmonic.png")
    # Wheel filter.
    some = next(t["camelot"] for t in keyed if t["id"] != base)
    page.click(f".camwheel .seg[data-key='{some}']")
    n_in = len([t for t in T if t["camelot"] == some and t["id"] != base])  # the key list shows every song in that key
    check("clicking a key lists its songs", wait(lambda: ev("document.querySelectorAll('#harmList .hrow').length") == n_in, 5) and some in page.inner_text("#harmNote"), f"{some}: {n_in}")
    page.click(f".camwheel .seg[data-key='{some}']")
    check("clicking it again goes back to the matches", wait(lambda: ev("document.querySelectorAll('#harmList .hrow').length") == nm, 5))
    # Limits.
    page.select_option(".hside .hopt:nth-of-type(2) select", "0")
    n0 = ev(f"{H}.matches({F}.tracks.get('{base}'), {ALL(base)}, {{maxTempo: 8, maxShift: 0}}).length")
    check("no pitching option shows only songs that fit as they are", wait(lambda: ev("document.querySelectorAll('#harmList .hrow').length") == n0, 5) and ev("document.querySelectorAll('#harmList .hkey i').length") == 0, f"{n0} of {nm}")
    page.select_option(".hside .hopt:nth-of-type(2) select", "2")
    # Play next from a row.
    ev(f"{F}.playList(['{base}'], 0, {{keepOrder: true}})")
    wait(lambda: ev(f"{F}.playing"), 30)
    time.sleep(2)  # the queue settles a moment after the sound starts
    first = order[0]
    page.click(f"#harmList .hrow[data-id='{first}'] .hacts button:has-text('Play next')")
    check("Play next puts the match after the playing song", wait(lambda: ev(f"(() => {{ const q = {F}.queue[{F}.qi + 1]; return q && (q.id || q) === '{first}'; }})()"), 5), ev(f"JSON.stringify({F}.queue.slice(0, 3))")[:120])
    # Song menu entries.
    page.click("#side .src:has-text('Songs')")
    wait(lambda: page.query_selector(".rows .trow, .rows [data-id]"), 10)
    row = page.query_selector(".rows [data-id]")
    row.click(button="right")
    mi = wait(lambda: page.inner_text("#menu"), 5) or ""
    check("song menu offers matching and mashup", "Find songs that mix with this" in mi and "Make a mashup with this" in mi)
    page.keyboard.press("Escape")

    # ---- cue points
    cues = wait(lambda: ev(f"(() => {{ const c = {HU}.cuesOf({F}.curSlot().track); return c.filter(Boolean).length ? c : null; }})()"), 30)
    check("the playing song gets automatic cues", cues and cues[0] and cues[0]["kind"] == "start", [c and c["label"] for c in (cues or [])])
    chips = wait(lambda: ev("document.querySelectorAll('#cueBar .cue').length") == 8 and ev("[...document.querySelectorAll('#cueBar .cue')].map(e => e.textContent)"), 5)
    check("eight cue buttons on the waveform", chips and len(chips) == 8 and chips[0].startswith("1"), chips)
    filled = [i for i, c in enumerate(cues) if c]
    last = filled[-1]
    page.keyboard.press(str(last + 1))
    check("a number key jumps to its cue", wait(lambda: abs(ev(f"{F}.spos({F}.curSlot())") - cues[last]["t"]) < 1.5, 5), f"cue {last + 1} at {cues[last]['t']}, now {ev(f'{F}.spos({F}.curSlot())'):.2f}")
    page.click("#cueBar .cue[data-cue='0']")
    check("clicking a cue jumps to it", wait(lambda: abs(ev(f"{F}.spos({F}.curSlot())") - cues[0]["t"]) < 1.5, 5))
    ev(f"{F}.seekTo(20)"); time.sleep(0.6)
    page.click("#cueBar .cue[data-cue='7']", modifiers=["Shift"])
    saved = wait(lambda: ev(f"{F}.tracks.get('{base}').cues"), 5)
    check("Shift+click saves a cue of your own", saved and saved[7] is not None and 19.5 < saved[7] < 23, saved)
    check("the other cues are kept when one is set", saved and all((saved[i] is not None) == (cues[i] is not None) for i in range(7)), saved)
    check("the new cue shows on its button", wait(lambda: "Cue" in ev("document.querySelector('#cueBar .cue[data-cue=\"7\"]').textContent"), 5))
    ev(f"{F}.seekTo(40)"); time.sleep(0.3)
    page.keyboard.press("8")
    check("key 8 jumps to the saved cue", wait(lambda: abs(ev(f"{F}.spos({F}.curSlot())") - saved[7]) < 1.5, 5))
    page.screenshot(path=f"{SHOTS}/h2-cues.png")
    page.click("#cueBar .cue[data-cue='7']", button="right")
    page.click("#menu button:has-text('Go back to the automatic cues')")
    check("back to automatic clears the saved cues", wait(lambda: ev(f"({F}.tracks.get('{base}').cues || []).every(c => c == null)"), 5) and wait(lambda: ev(f"{HU}.cuesOf({F}.tracks.get('{base}'))[0].own") is False, 5))
    page.fill("#search", "a"); page.focus("#search"); page.keyboard.press("1")
    check("typing a number in search does not jump", ev("document.getElementById('search').value") == "a1")
    page.fill("#search", ""); page.keyboard.press("Escape")

    # ---- mashup
    pair = ev(f"(() => {{ const m = {H}.matches({F}.tracks.get('{base}'), {ALL(base)}, {{maxTempo: 12, maxShift: 3}}); const x = m.find(y => y.semis !== 0 && Math.abs(y.tempo.pct) > 0.3) || m.find(y => Math.abs(y.tempo.pct) > 0.3) || m[0]; return {{id: x.t.id, semis: x.semis, rate: x.tempo.rate, pct: x.tempo.pct}}; }})()")
    ev(f"{HU}.openMash('{base}', null)")
    check("mashup opens with song A and a list of songs that fit", wait(lambda: page.query_selector("#mashDlg:not([hidden]) #mPicks .mpick"), 10) and page.is_disabled("#mPlay"))
    check("the player stays as it was until the mashup plays", ev(f"{F}.playing") is True)
    page.click(f"#mPicks .mpick[data-id='{pair['id']}']")
    check("both songs load", wait(lambda: ev(f"{HU}.mash.A.dur > 0 && {HU}.mash.B.dur > 0"), 90) and wait(lambda: not page.is_disabled("#mPlay"), 5))
    check("song B is pitched to fit by default", ev(f"{HU}.mash.semis") == pair["semis"] and ev("+document.getElementById('mSemis').value") == pair["semis"], pair)
    check("the keys are shown as fitting", ev("document.getElementById('mRel').className") == "good", page.inner_text("#mRel"))
    check("the tempo change is shown", "BPM" in page.inner_text("#mTempo"), page.inner_text("#mTempo"))
    stA, stB = ev(f"[{HU}.mash.A.start, {HU}.mash.B.start]")
    onbar = ev(f"(() => {{ const ok = (s) => {{ const t = s.t, bar = 240 / t.bpm; const k = (s.start - (t.grid || 0)) / bar; return Math.abs(k - Math.round(k)) < 0.01; }}; return ok({HU}.mash.A) && ok({HU}.mash.B); }})()")
    check("both songs start on a bar line", onbar, [stA, stB])
    page.screenshot(path=f"{SHOTS}/h3-mashup.png")
    page.click("#mPlay")
    check("playing the mashup pauses the player", wait(lambda: ev(f"{HU}.mash.playing") and ev(f"{F}.playing") is False, 10))
    time.sleep(3)
    pa, pb, want, rB = ev(f"(() => {{ const a = {HU}.posOf({HU}.mash.A); return [a, {HU}.posOf({HU}.mash.B), {HU}.posBFor(a), {HU}.mash.B.rate]; }})()")
    check("both songs are moving", pa > stA + 2 and pb > stB + 1.5, [round(pa, 2), round(pb, 2)])
    check("song B runs at song A's tempo", abs(rB - pair["rate"]) < 1e-6, [rB, pair["rate"]])
    check("song B stays lined up with song A", abs(pb - want) < 0.08, f"off by {abs(pb - want) * 1000:.0f} ms")
    time.sleep(4)
    pa, pb, want = ev(f"(() => {{ const a = {HU}.posOf({HU}.mash.A); return [a, {HU}.posOf({HU}.mash.B), {HU}.posBFor(a)]; }})()")
    check("still lined up 4 seconds later", abs(pb - want) < 0.08, f"off by {abs(pb - want) * 1000:.0f} ms")
    lvl = ev(f"(() => {{ const a = {F}.analyser; if (!a) return -1; const d = new Float32Array(a.fftSize); a.getFloatTimeDomainData(d); let s = 0; for (const v of d) s += v * v; return Math.sqrt(s / d.length); }})()")
    check("sound is coming out", lvl > 0.005, round(lvl, 4))
    page.select_option("#mSemis", "3")
    check("changing the pitch while playing keeps it playing", ev(f"{HU}.mash.semis") == 3 and ev(f"{HU}.mash.playing") and page.query_selector("#mFit button:has-text('Best fit')") is not None)
    page.click("#mFit button:has-text('Best fit')")
    check("Best fit goes back to the suggested pitch", ev(f"{HU}.mash.semis") == pair["semis"])
    page.click("#mFit button:has-text('beat ▶')")
    time.sleep(1)
    pa, pb, want, sh = ev(f"(() => {{ const a = {HU}.posOf({HU}.mash.A); return [a, {HU}.posOf({HU}.mash.B), {HU}.posBFor(a), {HU}.mash.shiftMs]; }})()")
    check("nudging by a beat moves song B and keeps it in step", sh > 200 and abs(pb - want) < 0.08, [round(sh), f"{abs(pb - want) * 1000:.0f} ms"])
    page.click("#mFit button:has-text('Reset')")
    page.check("#mCut")
    check("bass cut switches on", wait(lambda: ev(f"{HU}.mash.B.hp.frequency.value") > 100, 3), ev(f"{HU}.mash.B.hp.frequency.value"))
    page.keyboard.press("Space")
    check("Space stops the mashup", wait(lambda: ev(f"{HU}.mash.playing") is False, 5) and ev(f"{F}.playing") is False)
    # Start point from the waveform.
    box = page.query_selector("#mWaveB").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + 10)
    nb = ev(f"{HU}.mash.B.start")
    durB = ev(f"{HU}.mash.B.dur")
    check("clicking the small waveform moves the start, on a bar", abs(nb - durB / 2) < 5 and nb != stB and ev(f"(() => {{ const s = {HU}.mash.B, bar = 240 / s.t.bpm, k = (s.start - (s.t.grid || 0)) / bar; return Math.abs(k - Math.round(k)) < 0.01; }})()"), round(nb, 2))
    # Record.
    page.click("#mRec")
    check("recording starts the mashup from the start", wait(lambda: ev(f"{HU}.mash.playing && {HU}.mash.recording"), 10))
    time.sleep(5)
    page.click("#mRec")
    saved_toast = wait(lambda: (lambda t: t if "Saved" in t else None)(page.inner_text("#toast")), 15)
    check("stopping saves the recording", saved_toast and ev(f"{HU}.mash.recording") is False and ev(f"{HU}.mash.playing") is False, saved_toast)
    page.click("#mashDlg button:has-text('Swap A and B')")
    check("Swap exchanges the songs", wait(lambda: ev(f"{HU}.mash.A.t.id") == pair["id"] and ev(f"{HU}.mash.B.t.id") == base, 5))
    page.keyboard.press("Escape")
    check("Escape closes the mashup", page.is_hidden("#mashDlg"))
    page.keyboard.press("Space")
    check("after closing, Space works the player again", wait(lambda: ev(f"{F}.playing") is True, 5))
    page.keyboard.press("Space")
    page.screenshot(path=f"{SHOTS}/h4-after.png")
    check("no page errors", not errs, errs[:3])
bad = [n for n, ok in res if not ok]
print(f"\n{len(res) - len(bad)}/{len(res)} passed"); sys.exit(1 if bad else 0)
