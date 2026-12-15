"""Captures a real mix for the website's live decks: the hero screenshot, the
same moment with the decks and their times hidden (the plate the site draws
on), and the data the site needs to redraw the decks moving: both songs'
waveforms, beats, phrases, singing, the mix plan and the app's colours.
Run against the test-hooks build on the Windows test VM (CDP on 9337)."""
import sys, time, json, base64, urllib.request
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
    size = lambda: cdp.send("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False})
    size()
    ev = lambda js: page.evaluate(js)
    F = "window.__fmp"
    time.sleep(2)
    if ev(f"{F}.tracks.size") == 0:
        page.click(".welcome .primary")
    ok = wait(lambda: ev(f"{F}.tracks.size") == 15 and ev(f"[...{F}.tracks.values()].every(t => t.analysed && t.vx && t.fpv)"), 900, 2)
    print("analysed:", ok, ev(f"{F}.tracks.size"))
    ids = ev(f"Object.fromEntries([...{F}.tracks.values()].map(t => [t.title, t.id]))")
    def shot(name):
        r = cdp.send("Page.captureScreenshot", {"format": "png", "clip": {"x": 0, "y": 0, "width": 1440, "height": 900, "scale": 2}})
        open(f"{OUT}/{name}.png", "wb").write(base64.b64decode(r["data"]))
    for t, r in [("Golden Hour", 5), ("Deep Current", 4), ("Night Drive", 5), ("Sing Along (Clean)", 4), ("Open Skies", 3)]:
        ev(f"{F}.call('update', {{id: {json.dumps(ids[t])}, patch: {{rating: {r}, loved: {str(r == 5).lower()}}}}})")
    ev(f"{F}.setPrefs({{waveView: 'decks', deckSpan: 40, waveH: 'L'}}, {{preset: 'club', style: 'smart', bars: 16, curve: 'dj', mixPoint: 'outro', entry: 'beat', beatmatch: true, bassSwap: true, harmonic: 'shorten', lyrics: true, leave: 'lyrics', noClash: true, phrases: true, adapt: true, endless: true}})")
    ev("location.reload()"); time.sleep(4)
    size()
    page.click("#side .src:has-text('Songs')"); time.sleep(1)
    ev(f"{F}.playList({json.dumps([ids['Golden Hour'], ids['Into the Blue'], ids['Night Drive']])}, 0, {{keepOrder: true}})")
    wait(lambda: ev(f"{F}.playing && !!{F}.plan"), 30)
    time.sleep(1.5)
    at = ev(f"{F}.plan.at")
    print("plan:", ev(f"{F}.plan.notes"))
    ev(f"{F}.seekTo({at} - 9)"); time.sleep(2.2)
    wait(lambda: ev(f"!!{F}.trans"), 15, 0.05)
    time.sleep(9)
    # The data and the plate at the same moment.
    data = ev("""async () => {
      const F = window.__fmp, a = F.curSlot(), tr = F.trans, p = tr.p, b = tr.b;
      const cs = getComputedStyle(document.documentElement), css = (n) => cs.getPropertyValue(n).trim();
      const song = async (sl) => {
        const t = sl.track;
        const buf = new Uint8Array(await (await fetch(`wave/${t.id}`)).arrayBuffer());
        // 150 columns a second -> 75, keeping each pair's louder column.
        const n = buf.length / 3, m = Math.floor(n / 2), out = new Uint8Array(m * 3);
        for (let k = 0; k < m; k++) {
          const i = 2 * k, j = 2 * k + 1;
          const s1 = buf[i*3] + buf[i*3+1] + buf[i*3+2], s2 = j < n ? buf[j*3] + buf[j*3+1] + buf[j*3+2] : -1;
          const src = s2 > s1 ? j : i;
          out.set(buf.subarray(src * 3, src * 3 + 3), k * 3);
        }
        let ph = null;
        try { ph = MixPlan.phraseOffset(MixPlan.bars(t, buf)); } catch (e) {}
        let bin = ""; for (const x of out) bin += String.fromCharCode(x);
        return { title: t.title, bpm: t.bpm, grid: t.grid || 0, camelot: t.camelot || "", vocals: t.vocals || [], dur: sl.dur || t.duration, color: F.songColor(t), phraseOffset: ph ? ph.offset : 0, wave: btoa(bin), cols: 75 };
      };
      const r = (el) => { const q = el.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; };
      const span = (id) => { const e = document.getElementById(id), s = getComputedStyle(e); return { text: e.textContent, rect: r(e), font: s.font, color: s.color, align: s.textAlign }; };
      const posA = F.spos(a), ra = a.rate || 1;
      return {
        posA, ra, rb: b.rate || 1, posB: F.spos(b),
        plan: { style: p.style, len: p.len, curve: p.curve, bassSwap: !!p.bassSwap, nextStart: p.nextStart, at: p.at },
        a: await song(a), b: await song(b),
        colors: { low: css("--w-low"), mid: css("--w-mid"), high: css("--w-high"), ink: css("--ink"), muted: css("--muted"), accent: css("--accent"), playhead: css("--playhead"), mixzone: css("--mixzone") || css("--accent"), vocal: css("--vocal") || css("--accent"), line: css("--line") },
        prefs: { waveDetail: F.prefs.waveDetail || "fine", waveStyle: F.prefs.waveStyle || "", showVocals: F.prefs.showVocals !== false, deckSpan: F.prefs.deckSpan || 40 },
        canvas: r(document.getElementById("bigwave")),
        times: { pos: span("tPos"), mix: span("tMix"), rem: span("tRem") },
        viewport: { w: innerWidth, h: innerHeight },
      };
    }""")
    ev("document.getElementById('bigwave').style.visibility='hidden'; document.querySelector('.wtimes').style.visibility='hidden'")
    shot("plate")
    ev("document.getElementById('bigwave').style.visibility=''; document.querySelector('.wtimes').style.visibility=''")
    time.sleep(0.05)
    shot("hero")
    json.dump(data, open(f"{OUT}/live.json", "w"))
    print("mix:", data["plan"], "posA", data["posA"], "canvas", data["canvas"], {k: v["text"] for k, v in data["times"].items()})
    print("vocals A", data["a"]["vocals"], "B", data["b"]["vocals"], "phrase", data["a"]["phraseOffset"], data["b"]["phraseOffset"])
