// node tests/mixplan_test.js - the phrase engine, with songs of known structure.
const M = require("../web/mixplan.js");
let fails = 0, n = 0;
const check = (name, ok, info = "") => { n++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info !== "" ? `  [${JSON.stringify(info)}]` : ""}`); };

// A song from sections: [{bars, lo, mid, hi, sing}] at a tempo; the first
// downbeat at `grid`. Returns {t, wave}.
const song = (bpm, sections, grid = 0.1) => {
  const bar = 240 / bpm;
  let total = 0; for (const s of sections) total += s.bars;
  const dur = grid + total * bar + 0.5;
  const cols = Math.ceil(dur * 150);
  const wave = new Uint8Array(cols * 3);
  const vocals = [];
  let k = 0;
  for (const s of sections) {
    const t0 = grid + k * bar, t1 = t0 + s.bars * bar;
    for (let c = Math.floor(t0 * 150); c < Math.floor(t1 * 150); c++) {
      // A beat every quarter bar so bars look alike inside a section.
      const pulse = 0.85 + 0.15 * Math.cos(((c / 150 - grid) / (bar / 4)) * 2 * Math.PI);
      wave[c * 3] = Math.round(255 * s.lo * pulse); wave[c * 3 + 1] = Math.round(255 * s.mid); wave[c * 3 + 2] = Math.round(255 * s.hi);
    }
    if (s.sing) vocals.push([t0 + 0.2, t1 - 0.3]);
    k += s.bars;
  }
  return { t: { bpm, grid, duration: dur, vocals, analysed: true }, wave };
};
const deck = (S) => { const b = M.bars(S.t, S.wave); return { t: S.t, bars: b, phrase: M.phraseOffset(b), endPt: S.t.duration - 0.3, startPt: S.t.grid }; };
const I = { lo: 0.3, mid: 0.3, hi: 0.4 }, V = { lo: 0.8, mid: 0.7, hi: 0.5 }, D = { lo: 0.9, mid: 0.5, hi: 0.6 }, BR = { lo: 0.1, mid: 0.4, hi: 0.3 };
const sec = (bars, base, sing = false) => ({ bars, ...base, sing });

// A: intro 16, verse 24 sung, break 8, chorus 32 sung, outro 16 (96 bars).
const A1 = song(128, [sec(16, I), sec(24, V, true), sec(8, BR), sec(32, D, true), sec(16, I)]);
// B: intro 16 bars, then singing.
const B1 = song(126, [sec(16, I), sec(32, V, true), sec(16, D, true), sec(16, I)]);
const dA1 = deck(A1), dB1 = deck(B1);
check("phrases found at the first downbeat", dA1.phrase.offset === 0 && dB1.phrase.offset === 0, [dA1.phrase, dB1.phrase]);
let p = M.plan(dA1, dB1, { bars: 16, curve: "dj" });
check("16-bar outro into 16-bar intro: the textbook mix", p && p.n === 16 && p.iBar === 80 && p.jBar === 0, p && [p.n, p.iBar, p.jBar, p.why]);
check("...the new singing arrives as the mix ends", p && p.why.includes("its singing comes in as the mix ends"));
check("...no singing over singing", p && p.clash === 0);

// A whose last words run to 8 bars before its end.
const A2 = song(128, [sec(16, I), sec(24, V, true), sec(8, BR), sec(40, D, true), sec(8, I)]);
p = M.plan(deck(A2), dB1, { bars: 16, curve: "dj" });
const lastWordsBar = 88;
check("short outro: the mix waits for the last words", p && p.iBar >= lastWordsBar, p && [p.n, p.iBar, p.jBar]);
check("...and fits in the 8 clean bars", p && p.n === 8 && p.clash === 0, p && [p.n, p.clash]);
check("...the new song starts 8 bars before its singing", p && p.jBar === 8, p && p.jBar);

// B that sings after 4 bars: its words may come over A's clean outro, never over A's words.
const B3 = song(124, [sec(4, I), sec(32, V, true), sec(16, I)]);
p = M.plan(dA1, deck(B3), { bars: 16, curve: "dj" });
check("short intro: the new song's singing goes over the old song's instrumental outro", p && p.n >= 8 && p.iBar >= 80 && p.clash === 0, p && [p.n, p.iBar, p.jBar, p.clash]);

// Phrases that start on bar 4 (a 4-bar pickup before the first section).
const A4 = song(128, [sec(4, BR), sec(16, I), sec(24, V, true), sec(8, BR), sec(32, D, true), sec(16, I)]);
const dA4 = deck(A4);
check("phrases found when they start on bar 4", dA4.phrase.offset === 4, dA4.phrase);
p = M.plan(dA4, dB1, { bars: 16, curve: "dj" });
check("...and the mix starts on one", p && ((p.iBar - 4) % 8 + 8) % 8 === 0 && p.iBar === 84, p && p.iBar);

// Without the singing map, it still mixes phrase to phrase at the end.
p = M.plan(dA1, dB1, { bars: 16, curve: "dj", singing: false });
check("no singing map: still phrase to phrase, near the end", p && p.n === 16 && p.iBar === 80 && p.jBar % 8 === 0, p && [p.iBar, p.jBar]);

// A 32-bar mix when asked and both songs have room.
const A5 = song(128, [sec(16, I), sec(32, V, true), sec(32, D, true), sec(32, I)]);
const B5 = song(128, [sec(32, I), sec(32, V, true), sec(16, I)]);
p = M.plan(deck(A5), deck(B5), { bars: 32, curve: "dj" });
check("32 bars when both have 32 clean bars", p && p.n === 32 && p.iBar === 80 && p.jBar === 0, p && [p.n, p.iBar, p.jBar]);
// Asked for 16: it doesn't pick 32.
p = M.plan(deck(A5), deck(B5), { bars: 16, curve: "dj" });
check("...and 16 when 16 is asked for", p && p.n === 16, p && p.n);

// A long instrumental after the words: "leave right after the last words"
// starts the mix there; "at the outro" plays the instrumental and mixes at the end.
const A6 = song(128, [sec(16, I), sec(32, V, true), sec(32, I)]);
p = M.plan(deck(A6), dB1, { bars: 16, curve: "dj", leave: "lyrics" });
check("leave after the words: the mix starts right after them", p && p.iBar === 48, p && p.iBar);
p = M.plan(deck(A6), dB1, { bars: 16, curve: "dj", leave: "outro" });
check("leave at the outro: the instrumental plays first", p && p.iBar === 64, p && p.iBar);

// Times.
p = M.plan(dA1, dB1, { bars: 16, curve: "dj" });
check("mix time is A's bar 80 on its grid", p && Math.abs(p.at - (0.1 + 80 * 240 / 128)) < 1e-6, p && p.at);
check("next song starts on its first downbeat", p && Math.abs(p.nextStart - 0.1) < 1e-6, p && p.nextStart);

// A song too short to plan returns null (the player falls back).
const tiny = song(128, [sec(6, I)]);
check("too short: no plan", M.plan(deck(tiny), dB1, { bars: 16 }) === null);

console.log(`${n - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
