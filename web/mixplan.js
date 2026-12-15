"use strict";
// Phrase engine for Fusion Music Pro: plans a DJ mix the way a DJ would.
// Music is built in phrases (usually 8 or 16 bars). A DJ starts the mix on a
// phrase of the old song, brings the new song in on a phrase of its own so
// both songs change section together, keeps the two voices apart (the old
// song's words are finished, the new song's arrive as the old one has gone),
// and doesn't cut off singing. This tries every phrase pairing and length
// and scores each one like that. Pure functions: tested in node.
(() => {
  const COLS = 150; // waveform columns per second (src/analysis.rs)
  const PHRASE = 8; // bars

  // One song's bars: start times, loudness per band, and how much of each bar is sung.
  // t: { bpm, grid, duration, vocals:[[s,e]...] }, wave: Uint8Array (low, mid, high per column) or null.
  const bars = (t, wave) => {
    const bar = (4 * 60) / t.bpm, g = t.grid || 0;
    const dur = t.duration || (wave ? wave.length / 3 / COLS : 0);
    const k0 = -Math.floor(g / bar) || 0; // first bar starting at or after 0 (never -0)
    const k1 = Math.floor((dur - g) / bar); // bars that end before the song does
    const out = [];
    const segs = t.vocals || [];
    for (let k = k0; k < k1; k++) {
      const s = g + k * bar, e = s + bar;
      let sung = 0;
      for (const v of segs) sung += Math.max(0, Math.min(e, v[1]) - Math.max(s, v[0]));
      const b = { k, s, e, voc: Math.min(1, sung / bar), lo: 0, mid: 0, hi: 0 };
      if (wave) {
        const c0 = Math.max(0, Math.floor(s * COLS)), c1 = Math.min(wave.length / 3, Math.floor(e * COLS));
        let n = 0;
        for (let c = c0; c < c1; c++) { b.lo += wave[c * 3]; b.mid += wave[c * 3 + 1]; b.hi += wave[c * 3 + 2]; n++; }
        if (n) { b.lo /= n * 255; b.mid /= n * 255; b.hi /= n * 255; }
      }
      out.push(b);
    }
    return { bar, g, list: out, byK: new Map(out.map((b) => [b.k, b])) };
  };

  // Where the 8-bar phrases start (as a bar number mod 8): where the sound
  // changes most (drums in, bass out, a breakdown) and where singing starts or stops.
  const phraseOffset = (B) => {
    const L = B.list;
    if (L.length < 16) return { offset: 0, sure: 0 };
    const feat = (b) => [b.lo, b.mid, b.hi];
    const mean = (from, to) => {
      const m = [0, 0, 0]; let n = 0;
      for (let i = from; i < to; i++) { if (i < 0 || i >= L.length) continue; const f = feat(L[i]); m[0] += f[0]; m[1] += f[1]; m[2] += f[2]; n++; }
      return n ? m.map((x) => x / n) : null;
    };
    const scores = new Array(PHRASE).fill(0), counts = new Array(PHRASE).fill(0);
    for (let i = 2; i < L.length - 1; i++) {
      const a = mean(i - 4, i), b = mean(i, i + 4);
      let nov = a && b ? Math.abs(a[0] - b[0]) * 1.5 + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) : 0;
      // Singing that starts or stops here.
      if (Math.abs(L[i].voc - L[i - 1].voc) > 0.5) nov += 0.15;
      const o = ((L[i].k % PHRASE) + PHRASE) % PHRASE;
      scores[o] += nov; counts[o]++;
    }
    const avg = scores.map((s, o) => (counts[o] ? s / counts[o] : 0));
    let best = 0;
    for (let o = 1; o < PHRASE; o++) if (avg[o] > avg[best]) best = o;
    const rest = avg.filter((_, o) => o !== best);
    const others = rest.reduce((a, b) => a + b, 0) / rest.length;
    // How clearly one offset stands out (1 = not at all).
    const sure = others > 0 ? avg[best] / others : 1;
    // Unclear: the first downbeat starts a phrase (true of most songs).
    return sure >= 1.25 ? { offset: best, sure } : { offset: ((L[0].k % PHRASE) + PHRASE) % PHRASE, sure };
  };

  const isPhrase = (k, o, n) => (((k - o) % n) + n) % n === 0;

  // Volume at point u (0..1) of the mix: the shapes the player uses.
  const curve = (kind, dir, x) => {
    const t = dir > 0 ? x : 1 - x;
    if (kind === "linear") return t;
    if (kind === "scurve") return t * t * (3 - 2 * t);
    if (kind === "quick") return dir > 0 ? Math.sqrt(t) : t * t;
    if (kind === "dj") return dir > 0 ? (x < 0.45 ? Math.sin(((x / 0.45) * Math.PI) / 2) : 1) : (x < 0.5 ? 1 : Math.cos((((x - 0.5) / 0.5) * Math.PI) / 2));
    return Math.sin((t * Math.PI) / 2);
  };

  // The best mix from song A into song B.
  // A, B: { t (track), bars (from bars()), phrase (from phraseOffset()), endPt, startPt }
  // opts: { bars (wanted length), curve, singing (use the singing map), leave ("lyrics" | "outro"), aRate }
  // Returns { iBar, jBar, n, at, nextStart, score, why:[...] } or null.
  const plan = (A, B, opts) => {
    const want = opts.bars || 16;
    const lens = [...new Set([want, 32, 16, 8, 4])].filter((n) => n >= 4 && n <= Math.max(16, want * 2)).sort((x, y) => y - x);
    const sing = opts.singing !== false;
    const vA = (k) => (sing ? (A.bars.byK.get(k) || { voc: 0 }).voc : 0);
    const vB = (k) => (sing ? (B.bars.byK.get(k) || { voc: 0 }).voc : 0);
    const energy = (Bs, k, n) => { let e = 0, c = 0; for (let x = k; x < k + n; x++) { const b = Bs.byK.get(x); if (b) { e += b.lo + b.mid + b.hi; c++; } } return c ? e / c : null; };
    const LA = A.bars.list, LB = B.bars.list;
    if (LA.length < 8 || LB.length < 8) return null;
    const durA = A.t.duration || LA[LA.length - 1].e;
    // Where B first really sings (a whole bar or more).
    const firstSungB = LB.find((b) => b.voc > 0.5);
    const lastSungA = [...LA].reverse().find((b) => b.voc > 0.5);
    const lastBarA = LA[LA.length - 1].k;
    let best = null;
    for (const n of lens) {
      for (const ba of LA) {
        const i = ba.k;
        const aPhrase = isPhrase(i, A.phrase.offset, PHRASE), aHalf = isPhrase(i, A.phrase.offset, 4);
        if (!aHalf) continue;
        // The mix fits before A runs out, and doesn't start in A's first third.
        if (ba.s < Math.max((A.startPt || 0) + 30, durA * 0.33)) continue;
        const endA = A.bars.g + (i + n) * A.bars.bar;
        if (endA > A.endPt + A.bars.bar * 0.25) continue;
        for (const bb of LB) {
          const j = bb.k;
          if (bb.s < (B.startPt || 0) - B.bars.bar * 0.5) continue;
          if (firstSungB ? j > firstSungB.k + 2 : bb.s > 90) break;
          const bPhrase = isPhrase(j, B.phrase.offset, PHRASE), bHalf = isPhrase(j, B.phrase.offset, 4);
          if (!bHalf) continue;
          let cost = 3 * Math.abs(Math.log2(n / want));
          if (!aPhrase) cost += 2;
          if (!bPhrase) cost += 2;
          // In the mix: the two voices must not meet; the old song should be done singing.
          let clash = 0, aSings = 0, bSingsEarly = 0;
          for (let x = 0; x < n; x++) {
            const u = (x + 0.5) / n;
            const gA = curve(opts.curve || "dj", -1, u), gB = curve(opts.curve || "dj", 1, u);
            const a = vA(i + x), b = vB(j + x);
            clash += a * b * Math.min(gA, gB);
            aSings += a * gA;
            bSingsEarly += b * gA;
          }
          // The new song singing over the old one's instrumental outro is fine (one voice).
          cost += clash * 14 + aSings * 2 + bSingsEarly * 0.35;
          // What the mix leaves out: A after the mix, B before where it starts.
          let cutSung = 0, cutBars = 0;
          for (let k = i + n; k <= lastBarA; k++) { cutSung += vA(k); cutBars++; }
          // "Leave right after the last words": every bar waited after the
          // words costs, and the instrumental left out after the mix doesn't.
          if (opts.leave === "lyrics" && lastSungA && sing) cost += cutSung * 3 + Math.max(0, i - (lastSungA.k + 1)) * 0.5;
          else cost += cutSung * 3 + cutBars * 0.12;
          let skipSung = 0, skipBars = 0;
          for (const b of LB) { if (b.k >= j) break; if (b.s >= (B.startPt || 0) - 0.1) { skipSung += vB(b.k); skipBars++; } }
          cost += skipSung * 3 + skipBars * 0.08;
          const why = [];
          // Like a DJ: the new singing arrives just as the old song has gone.
          if (sing && firstSungB && firstSungB.k >= j + n - 1 && firstSungB.k <= j + n + 2) { cost -= 2; why.push("its singing comes in as the mix ends"); }
          if (sing && lastSungA && lastSungA.k < i && lastSungA.k >= i - 4) { cost -= 1; why.push("right after the last words"); }
          // Similar energy in the two parts that play together.
          const eA = energy(A.bars, i, n), eB = energy(B.bars, j, n);
          if (eA != null && eB != null && eA + eB > 0) cost += Math.abs(eA - eB) / Math.max(eA, eB, 0.05) * 2;
          if (!best || cost < best.score) best = { iBar: i, jBar: j, n, score: cost, clash, aSings, why, phrases: aPhrase && bPhrase };
        }
      }
    }
    if (!best) return null;
    const why = best.why.slice();
    why.unshift(`${best.n} bars, phrase to phrase`);
    if (best.clash > 0.2) why.push("the voices meet briefly");
    else if (sing && best.aSings < 0.3) why.push("no singing over singing");
    return {
      ...best,
      why,
      at: A.bars.g + best.iBar * A.bars.bar,
      nextStart: Math.max(0, B.bars.g + best.jBar * B.bars.bar),
    };
  };

  const api = { bars, phraseOffset, plan, curve };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else self.MixPlan = api;
})();
