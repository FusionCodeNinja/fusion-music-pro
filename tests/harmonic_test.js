// node tests/harmonic_test.js  - harmonic matching and cue points, no app needed.
const H = require("../web/harmonic.js");
const M = require("../web/mixplan.js");
let fails = 0, n = 0;
const check = (name, ok, info = "") => { n++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info !== "" ? `  [${JSON.stringify(info)}]` : ""}`); };
const T = (id, bpm, camelot, extra = {}) => ({ id, title: id, analysed: true, bpm, camelot, energy: 6, duration: 240, ...extra });

// ---- keys
check("A minor is 8A", H.fromKey(9, true) === "8A" && H.name("8A") === "A minor");
check("C major is 8B", H.fromKey(0, false) === "8B" && H.name("8B") === "C major");
check("up a semitone from 8A is 3A", H.shift("8A", 1) === "3A", H.shift("8A", 1));
check("down a semitone from 8A is 1A", H.shift("8A", -1) === "1A", H.shift("8A", -1));
check("twelve semitones is home", H.shift("5B", 12) === "5B" && H.shift("5B", -12) === "5B");
check("bad code is left alone", H.shift("zz", 2) === "zz" && H.parse("13A") === null && H.parse("0B") === null);
// ---- relations
const r = (a, b) => H.relation(a, b).id;
check("same key", r("8A", "8A") === "same");
check("relative", r("8A", "8B") === "relative" && r("8B", "8A") === "relative");
check("neighbours", r("8A", "9A") === "up1" && r("8A", "7A") === "down1");
check("wheel wraps 12 to 1", r("12A", "1A") === "up1" && r("1B", "12B") === "down1");
check("diagonal", r("8A", "9B") === "diagonal" && r("8B", "7A") === "diagonal");
check("not every A/B neighbour is diagonal", r("8A", "7B") === "clash" && r("8B", "9A") === "clash");
check("energy boost", r("8A", "10A") === "boost");
check("semitone lift", r("8A", "3A") === "semitone");
check("far keys clash", r("8A", "2A") === "clash" && H.relation("8A", "2A").score === 0);
check("unknown key", r("8A", "") === "unknown");
check("scores are ordered", H.relation("8A", "8A").score > H.relation("8A", "9A").score - 2 && H.relation("8A", "9A").score > H.relation("8A", "10A").score && H.relation("8A", "10A").score > 0);
// ---- pitch shift
check("no shift when already close", H.bestShift("8A", "9A").semis === 0);
check("clash one semitone off is fixed by one semitone", (() => { const b = H.bestShift("8A", "3A"); return b.semis === -1 && b.rel.id === "same"; })(), H.bestShift("8A", "3A"));
check("shift lands on a good key", (() => { for (let a = 1; a <= 12; a++) for (let b = 1; b <= 12; b++) for (const x of "AB") for (const y of "AB") { const s = H.bestShift(`${a}${x}`, `${b}${y}`, 6); if (H.relation(`${a}${x}`, H.shift(`${b}${y}`, s.semis)).id !== s.rel.id) return false; if (x === y && s.rel.score < 9) return false; } return true; })());
check("max shift is respected", Math.abs(H.bestShift("8A", "2A", 1).semis) <= 1);
// ---- tempo
check("same tempo", H.tempoFit(128, 128).pct === 0);
check("faster base speeds b up", Math.abs(H.tempoFit(130, 125).pct - 4) < 0.01 && H.tempoFit(130, 125).mult === 1);
check("half time counts", (() => { const f = H.tempoFit(140, 70); return f.mult === 2 && Math.abs(f.pct) < 0.01 && Math.abs(f.rate - 1) < 1e-9; })());
check("double time counts", (() => { const f = H.tempoFit(70, 141); return f.mult === 0.5 && Math.abs(f.pct) < 1; })());
check("no tempo, no fit", H.tempoFit(0, 120) === null);
// ---- matches
const base = T("base", 124, "8A");
const lib = [base, T("same", 124, "8A"), T("near", 126, "9A"), T("rel", 123, "8B"), T("clash", 124, "2A"), T("semi", 124, "3A"), T("fast", 150, "8A"), T("nokey", 124, ""), T("half", 62, "8A"), T("raw", 124, "8A", { analysed: false }), T("farE", 124, "8A", { energy: 1 })];
const m = H.matches(base, lib);
const ids = m.map((x) => x.t.id);
check("the song itself is left out", !ids.includes("base"));
check("same key and tempo is first", ids[0] === "same", ids);
check("neighbour and relative are in", ids.includes("near") && ids.includes("rel"));
check("too fast is out", !ids.includes("fast"));
check("no key or not analysed is out", !ids.includes("nokey") && !ids.includes("raw"));
check("a semitone off comes in pitched", (() => { const x = m.find((y) => y.t.id === "semi"); return x && x.semis === -1 && x.key === "8A" && x.asIs.id === "semitone"; })());
check("a clash comes in pitched a semitone", (() => { const x = m.find((y) => y.t.id === "clash"); return x && Math.abs(x.semis) === 1 && x.asIs.id === "clash" && x.rel.score >= 9; })());
check("a clash stays out when shifting is off", !H.matches(base, lib, { maxShift: 0 }).some((x) => x.t.id === "clash"));
check("no shifting when asked", H.matches(base, lib, { maxShift: 0 }).every((x) => x.semis === 0) && H.matches(base, lib, { maxShift: 0 }).some((x) => x.t.id === "semi"));
check("half time matches", (() => { const x = m.find((y) => y.t.id === "half"); return x && x.tempo.mult === 2; })());
check("energy far away ranks lower", ids.indexOf("farE") > ids.indexOf("same"));
check("sorted by score", m.every((x, i) => i === 0 || m[i - 1].score >= x.score));
check("no base, no matches", H.matches(null, lib).length === 0);
// ---- wheel friends
const f = H.friends("12B").map((x) => `${x.rel}:${x.key}`);
check("friends of 12B", f.includes("same:12B") && f.includes("relative:12A") && f.includes("up1:1B") && f.includes("down1:11B") && f.includes("diagonal:11A") && f.includes("boost:2B"), f);
check("friends agree with relation", ["1A", "5B", "12A", "8B"].every((k) => H.friends(k).every((x) => H.relation(k, x.key).id === x.rel)));
// ---- cue points: a made-up song, 120 BPM (2 s bars), 100 bars.
const COLS = 150;
const song = (parts, bpm = 120, grid = 0) => {
  const bar = 240 / bpm, total = parts.reduce((a, p) => a + p[0], 0), dur = grid + total * bar + 1;
  const w = new Uint8Array(Math.ceil(dur * COLS) * 3);
  let b0 = 0;
  for (const [bars, lo, mid, hi] of parts) {
    const c0 = Math.floor((grid + b0 * bar) * COLS), c1 = Math.floor((grid + (b0 + bars) * bar) * COLS);
    for (let c = c0; c < c1; c++) { w[c * 3] = lo; w[c * 3 + 1] = mid; w[c * 3 + 2] = hi; }
    b0 += bars;
  }
  return { w, dur, bar };
};
// intro 16 (thin), drop 32 (full), breakdown 16 (no bass), drop 24 (full), outro 12 (thin)
const s1 = song([[16, 20, 90, 60], [32, 230, 200, 150], [16, 15, 110, 70], [24, 235, 205, 150], [12, 25, 70, 40]], 120, 0.5);
const t1 = { id: "s1", bpm: 120, grid: 0.5, duration: s1.dur, startSound: 0.5, introEnd: 0.5 + 16 * 2, outroStart: 0.5 + 88 * 2, vocals: [[0.5 + 20 * 2 + 0.3, 0.5 + 40 * 2]] };
const B1 = M.bars(t1, s1.w);
const c1 = H.autoCues(t1, B1, M.phraseOffset(B1).offset);
const at = (kind, i = 0) => (c1.filter((c) => c.kind === kind)[i] || {}).t;
const near = (a, b) => typeof a === "number" && Math.abs(a - b) < 0.01;
check("cues come back in time order", c1.length >= 4 && c1.every((c, i) => i === 0 || c1[i - 1].t < c.t), c1.map((c) => `${c.label}@${c.t}`));
check("start cue is the first bar", near(at("start"), 0.5), at("start"));
check("first drop is where the bass comes in", near(at("drop", 0), 0.5 + 16 * 2), at("drop", 0));
check("second drop after the breakdown", near(at("drop", 1), 0.5 + 64 * 2), at("drop", 1));
check("breakdown is found", near(at("break"), 0.5 + 48 * 2), at("break"));
check("outro is found", near(at("outro"), 0.5 + 88 * 2), at("outro"));
check("vocal cue is the bar the singing starts in", near(at("vocal"), 0.5 + 20 * 2), at("vocal"));
check("drops are numbered", c1.filter((c) => c.kind === "drop").map((c) => c.label).join() === "Drop 1,Drop 2", c1.map((c) => c.label));
check("every cue sits on a bar line", c1.every((c) => Math.abs(((c.t - 0.5) / 2) - Math.round((c.t - 0.5) / 2)) < 1e-6));
check("at most eight cues", c1.length <= 8);
check("no two cues on top of each other", c1.every((c, i) => i === 0 || c.t - c1[i - 1].t >= 3));
// A flat song has a start and nothing invented.
const s2 = song([[60, 200, 200, 150]]);
const t2 = { id: "s2", bpm: 120, grid: 0, duration: s2.dur };
const c2 = H.autoCues(t2, M.bars(t2, s2.w), 0);
check("a flat song gets only a start", c2.length === 1 && c2[0].kind === "start", c2);
check("no bars, no cues", H.autoCues(t2, null).length === 0 && H.autoCues(t2, { bar: 2, list: [] }).length === 0);
check("a silent song gets no cues", H.autoCues(t2, M.bars(t2, new Uint8Array(s2.w.length)), 0).length === 0);
// ---- snapping
check("snap to the nearest downbeat", near(H.snapBar({ bpm: 120, grid: 0.5 }, 4.4), 4.5) && near(H.snapBar({ bpm: 120, grid: 0.5 }, 3.4), 2.5));
check("snap never goes below zero", H.snapBar({ bpm: 120, grid: 1.5 }, 0.1) >= 0);
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
