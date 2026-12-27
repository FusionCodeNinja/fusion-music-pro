"use strict";
// Harmonic mixing for Fusion Music Pro: which songs go together by key and
// tempo, how far one has to be pitched to fit another, and where the cue
// points of a song are (start, build, drop, breakdown, outro).
// Keys are Camelot codes ("8A"): the number is the place on the wheel, A is
// minor and B is major. Pure functions: tested in node.
(() => {
  const CAM_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1]; // tonic (C=0) -> number of the major key
  const NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const parse = (c) => { const m = /^(\d{1,2})([AB])$/.exec(c || ""); return m && +m[1] >= 1 && +m[1] <= 12 ? [+m[1], m[2]] : null; };
  const toKey = (c) => { const p = parse(c); if (!p) return null; const t = CAM_MAJOR.indexOf(p[0]); return p[1] === "B" ? [t, false] : [(t + 9) % 12, true]; };
  const fromKey = (t, minor) => (minor ? `${CAM_MAJOR[(t + 3) % 12]}A` : `${CAM_MAJOR[t % 12]}B`);
  const shift = (c, semis) => { const k = toKey(c); return k ? fromKey((((k[0] + Math.round(semis)) % 12) + 12) % 12, k[1]) : c || ""; };
  const name = (c) => { const k = toKey(c); return k ? `${NOTES[k[0]]} ${k[1] ? "minor" : "major"}` : ""; };

  // How two keys sit together. score 0 (clash) to 10 (same key).
  const relation = (a, b) => {
    const x = parse(a), y = parse(b);
    if (!x || !y) return { id: "unknown", score: 0, label: "Key not known" };
    const up = (((y[0] - x[0]) % 12) + 12) % 12; // steps clockwise from a to b
    const same = x[1] === y[1];
    if (up === 0 && same) return { id: "same", score: 10, label: "Same key" };
    if (up === 0) return { id: "relative", score: 9, label: x[1] === "A" ? "Relative major" : "Relative minor" };
    if (same && up === 1) return { id: "up1", score: 9, label: "One step up the wheel" };
    if (same && up === 11) return { id: "down1", score: 9, label: "One step down the wheel" };
    // Diagonal: 8A with 9B, 8B with 7A. They share six of seven notes.
    if (!same && ((x[1] === "A" && up === 1) || (x[1] === "B" && up === 11))) return { id: "diagonal", score: 7, label: "Diagonal on the wheel" };
    if (same && up === 2) return { id: "boost", score: 6, label: "Energy boost (two steps up)" };
    if (same && up === 7) return { id: "semitone", score: 5, label: "Lifts a semitone" };
    if (same && up === 10) return { id: "down2", score: 4, label: "Two steps down" };
    return { id: "clash", score: 0, label: "Keys clash" };
  };

  // The smallest pitch change of song b (in semitones, at most `max` either
  // way) that makes it sit well with song a. Zero when it already does.
  const bestShift = (a, b, max = 3) => {
    let best = { semis: 0, rel: relation(a, b) };
    if (best.rel.score >= 9 || !parse(a) || !parse(b)) return best;
    for (let n = 1; n <= max; n++) {
      for (const s of [n, -n]) {
        const r = relation(a, shift(b, s));
        // Each semitone costs a little: a small shift that fits beats a big one that fits better.
        if (r.score - n * 0.75 > best.rel.score - Math.abs(best.semis) * 0.75) best = { semis: s, rel: r };
      }
    }
    return best;
  };

  // How far song b's tempo has to move to match song a's, in percent. Half
  // and double time count: 70 BPM plays under 140.
  const tempoFit = (bpmA, bpmB) => {
    if (!bpmA || !bpmB) return null;
    let best = null;
    for (const mult of [1, 2, 0.5]) {
      const rate = bpmA / (bpmB * mult);
      const pct = (rate - 1) * 100;
      if (!best || Math.abs(pct) < Math.abs(best.pct)) best = { rate, pct, mult };
    }
    return best;
  };

  // Songs that go with `base`, best first.
  // opts: { maxTempo: percent (default 8), maxShift: semitones (default 2), energy: true }
  const matches = (base, all, opts = {}) => {
    const maxTempo = opts.maxTempo ?? 8, maxShift = opts.maxShift ?? 2;
    const out = [];
    if (!base) return out;
    for (const t of all) {
      if (!t || t.id === base.id || !t.analysed || !t.bpm || !parse(t.camelot) || !parse(base.camelot)) continue;
      const tf = tempoFit(base.bpm, t.bpm);
      if (!tf || Math.abs(tf.pct) > maxTempo) continue;
      const asIs = relation(base.camelot, t.camelot);
      const sh = maxShift > 0 ? bestShift(base.camelot, t.camelot, maxShift) : { semis: 0, rel: asIs };
      if (sh.rel.score <= 0) continue;
      // Key matters most, then how little the song has to be bent to fit.
      let score = sh.rel.score * 10 - Math.abs(sh.semis) * 9 - Math.abs(tf.pct) * 2.2 - (tf.mult !== 1 ? 6 : 0);
      if (opts.energy !== false && base.energy && t.energy) score -= Math.abs(base.energy - t.energy) * 1.2;
      out.push({ t, tempo: tf, semis: sh.semis, rel: sh.rel, asIs, key: shift(t.camelot, sh.semis), score: Math.round(score * 10) / 10 });
    }
    out.sort((p, q) => q.score - p.score || (p.t.title || "").localeCompare(q.t.title || ""));
    return out;
  };

  // The eight keys that go with a key, for the wheel.
  const friends = (c) => {
    const p = parse(c);
    if (!p) return [];
    const n = (d) => ((((p[0] - 1 + d) % 12) + 12) % 12) + 1;
    const other = p[1] === "A" ? "B" : "A";
    return [
      { key: `${p[0]}${p[1]}`, rel: "same" },
      { key: `${p[0]}${other}`, rel: "relative" },
      { key: `${n(1)}${p[1]}`, rel: "up1" },
      { key: `${n(-1)}${p[1]}`, rel: "down1" },
      { key: `${n(p[1] === "A" ? 1 : -1)}${other}`, rel: "diagonal" },
      { key: `${n(2)}${p[1]}`, rel: "boost" },
      { key: `${n(7)}${p[1]}`, rel: "semitone" },
    ];
  };

  // Cue points of a song from its bars (MixPlan.bars) and phrase offset:
  // up to eight places worth jumping to, in order of time.
  //   Start: the first bar with sound. Build: where the intro has filled out.
  //   Drop: a phrase where the song gets much fuller (bass comes in).
  //   Breakdown: a phrase where the bass and drums fall away.
  //   Vocal: where the singing starts. Outro: where the song starts to thin out for good.
  // t: { duration, startSound, introEnd, outroStart, vocals }, B: { bar, list:[{k,s,e,lo,mid,hi,voc}] }, off: phrase offset (bars mod 8).
  const autoCues = (t, B, off = 0) => {
    const cues = [];
    if (!t || !B || !B.list || B.list.length < 8) return cues;
    const L = B.list, n = L.length;
    const full = (b) => b.lo * 1.6 + b.mid + b.hi * 0.6;
    const avg = (i0, i1) => { let s = 0, c = 0; for (let i = Math.max(0, i0); i < Math.min(n, i1); i++) { s += full(L[i]); c++; } return c ? s / c : 0; };
    const lows = (i0, i1) => { let s = 0, c = 0; for (let i = Math.max(0, i0); i < Math.min(n, i1); i++) { s += L[i].lo; c++; } return c ? s / c : 0; };
    let peak = 0;
    for (let i = 0; i + 4 <= n; i++) peak = Math.max(peak, avg(i, i + 4));
    if (peak <= 0) return cues;
    const add = (time, kind, label) => { if (time >= 0 && time < (t.duration || Infinity) - 2 && !cues.some((c) => Math.abs(c.t - time) < B.bar * 1.5)) cues.push({ t: Math.round(time * 1000) / 1000, kind, label }); };
    // Start: the first bar that has sound in it.
    const startAt = t.startSound || 0;
    let first = L.findIndex((b) => b.e > startAt + 0.05 && full(b) > peak * 0.08);
    if (first < 0) first = 0;
    add(L[first].s < 0 ? 0 : L[first].s, "start", "Start");
    // Changes at phrase starts.
    const marks = [];
    for (let i = first + 4; i < n - 4; i++) {
      if ((((L[i].k - off) % 8) + 8) % 8 !== 0 && (((L[i].k - off) % 4) + 4) % 4 !== 0) continue;
      const onPhrase = (((L[i].k - off) % 8) + 8) % 8 === 0;
      const before = avg(i - 4, i), after = avg(i, i + 4);
      const lb = lows(i - 4, i), la = lows(i, i + 4);
      const rise = (after - before) / peak, lrise = (la - lb) / Math.max(0.02, lows(0, n));
      marks.push({ i, onPhrase, rise, lrise, before: before / peak, after: after / peak });
    }
    // Drops: fuller by a clear step, into a loud part, bass coming in. Strongest first.
    const drops = marks.filter((m) => m.rise > 0.22 && m.after > 0.7 && m.lrise > 0.25).sort((p, q) => (q.rise + (q.onPhrase ? 0.1 : 0)) - (p.rise + (p.onPhrase ? 0.1 : 0)));
    const breaks = marks.filter((m) => m.rise < -0.25 && m.before > 0.65 && m.after < 0.7).sort((p, q) => p.rise - q.rise);
    const outroAt = t.outroStart && t.outroStart < (t.duration || 0) - 4 ? t.outroStart : null;
    const inBody = (m) => !outroAt || L[m.i].s < outroAt - B.bar;
    let nd = 0;
    for (const m of drops) { if (nd >= 2) break; const c0 = cues.length; add(L[m.i].s, "drop", "Drop"); if (cues.length > c0) nd++; }
    let nb = 0;
    for (const m of breaks.filter(inBody)) { if (nb >= 2) break; const c0 = cues.length; add(L[m.i].s, "break", "Breakdown"); if (cues.length > c0) nb++; }
    // Build: the intro has filled out (analysis), if no drop already sits there.
    if (t.introEnd && t.introEnd > L[first].s + B.bar * 2) {
      const i = L.findIndex((b) => b.s >= t.introEnd - B.bar / 2);
      if (i > 0) add(L[i].s, "build", "Intro ends");
    }
    // Vocal: the bar where the singing starts.
    const v = (t.vocals || [])[0];
    if (v && v[0] > L[first].s + B.bar) {
      const i = L.findIndex((b) => b.e > v[0]);
      if (i >= 0) add(L[i].s, "vocal", "Vocals in");
    }
    if (outroAt) {
      const i = L.findIndex((b) => b.s >= outroAt - B.bar / 2);
      if (i > 0) add(L[i].s, "outro", "Outro");
    }
    cues.sort((p, q) => p.t - q.t);
    // Number repeated kinds: Drop 1, Drop 2.
    for (const kind of ["drop", "break"]) {
      const same = cues.filter((c) => c.kind === kind);
      if (same.length > 1) same.forEach((c, i) => { c.label = `${c.label} ${i + 1}`; });
    }
    return cues.slice(0, 8);
  };

  // The downbeat nearest to a time.
  const snapBar = (t, time) => {
    if (!t || !t.bpm) return time;
    const bar = 240 / t.bpm, g = t.grid || 0;
    return Math.max(0, g + Math.round((time - g) / bar) * bar);
  };

  const api = { parse, toKey, fromKey, shift, name, relation, bestShift, tempoFit, matches, friends, autoCues, snapBar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.Harmonic = api;
})();
