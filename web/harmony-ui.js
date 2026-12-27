"use strict";
// Harmonic mixing screens for Fusion Music Pro: the key wheel and match list,
// cue points on the playing song, and the mashup builder (two songs at once,
// one stretched and pitched to fit the other). The logic is in harmonic.js;
// app.js hands this file the parts of the player it needs.
window.HarmonyUI = (x) => {
  const { $, h, tracks, toast, fmt } = x;
  const H = window.Harmonic;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const who = (t) => [t.artist, t.title].filter(Boolean).join(" - ") || t.title || "";
  const keyChip = (cam, title) => h("span", { class: "kcell", text: cam || "?", title: title || H.name(cam), style: { background: cam ? x.camColor(cam) : "#777" } });
  const semiText = (n) => (n === 0 ? "as it is" : `${n > 0 ? "+" : "−"}${Math.abs(n)} semitone${Math.abs(n) > 1 ? "s" : ""}`);
  const pctText = (p) => (Math.abs(p) < 0.05 ? "same tempo" : `${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%`);

  // ------------------------------------------------------------ cue points
  // Eight slots. A song's own saved cues win; without any, the automatic ones show.
  const autoCache = new Map();
  const autoCues = (t) => {
    if (!t || !t.analysed || !t.bpm) return [];
    const key = `${t.bpm}|${t.grid}|${t.duration}|${x.hasWave(t.id) ? 1 : 0}|${(t.vocals || []).length}`;
    const c = autoCache.get(t.id);
    if (c && c.key === key) return c.cues;
    if (!x.hasWave(t.id)) { x.getWave(t.id); return []; }
    const P = x.songPhrases(t);
    const cues = P ? H.autoCues(t, P.bars, P.phrase.offset) : [];
    autoCache.set(t.id, { key, cues });
    if (autoCache.size > 200) autoCache.delete(autoCache.keys().next().value);
    return cues;
  };
  const hasOwnCues = (t) => Array.isArray(t.cues) && t.cues.some((c) => c != null);
  const cuesOf = (t) => {
    const auto = autoCues(t);
    if (!t) return [];
    if (hasOwnCues(t)) {
      return t.cues.map((c) => {
        if (c == null) return null;
        const a = auto.find((q) => Math.abs(q.t - c) < 0.06);
        return { t: c, kind: a ? a.kind : "own", label: a ? a.label : "Cue", own: true };
      });
    }
    const out = auto.map((c) => ({ ...c, own: false }));
    while (out.length < 8) out.push(null);
    return out;
  };
  const saveCue = (t, i, time) => {
    const cur = cuesOf(t).map((c) => (c ? c.t : null));
    while (cur.length < 8) cur.push(null);
    cur[i] = time == null ? null : Math.round(time * 1000) / 1000;
    return x.update(t, { cues: cur.slice(0, 8) });
  };
  const jumpCue = (i) => {
    const t = x.curTrack();
    if (!t) return false;
    const c = cuesOf(t)[i];
    if (!c) { toast(`Cue ${i + 1} is empty. Shift+click it to set it here.`); return false; }
    x.seekTo(c.t);
    return true;
  };
  let cueSig = "";
  const renderCues = () => {
    const bar = $("cueBar");
    if (!bar) return;
    const t = x.curTrack();
    const cues = t ? cuesOf(t) : [];
    const sig = t ? `${t.id}|${cues.map((c) => (c ? `${c.t}:${c.label}` : "-")).join(",")}` : "";
    if (sig === cueSig) return;
    cueSig = sig;
    if (!t) { bar.replaceChildren(); return; }
    bar.replaceChildren(...Array.from({ length: 8 }, (_, i) => {
      const c = cues[i];
      const b = h("button", { type: "button", class: `chip sm cue${c ? ` k-${c.kind}` : " empty"}`, "data-cue": String(i),
        title: c ? `${c.label} at ${fmt(c.t)} (press ${i + 1}). Shift+click moves it to where the song is now. Right-click for more.` : `Empty. Shift+click sets cue ${i + 1} to where the song is now.` },
        [h("b", { text: String(i + 1) }), c ? h("span", { text: c.label }) : null]);
      b.addEventListener("click", (e) => {
        if (e.shiftKey) { saveCue(t, i, x.spos(x.curSlot())).then(() => toast(`Cue ${i + 1} set at ${fmt(x.spos(x.curSlot()))}.`)); return; }
        jumpCue(i);
      });
      b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        x.menu([
          { label: `Set cue ${i + 1} here (${fmt(x.spos(x.curSlot()))})`, fn: () => saveCue(t, i, x.spos(x.curSlot())) },
          c ? { label: `Clear cue ${i + 1}`, fn: () => saveCue(t, i, null) } : null,
          hasOwnCues(t) ? { label: "Go back to the automatic cues", fn: () => x.update(t, { cues: [null, null, null, null, null, null, null, null] }) } : null,
        ].filter(Boolean), e.clientX, e.clientY);
      });
      return b;
    }));
  };
  setInterval(renderCues, 400);
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || x.blocked(e) || mashOpen()) return;
    if (/^[1-8]$/.test(e.key)) { e.preventDefault(); jumpCue(+e.key - 1); }
  });

  // Other versions of the same song (clean, explicit, an edit) are the same
  // song: they are left out of what goes with it.
  const others = (base, all) => (base ? all.filter((t) => t.id === base.id || !x.sameSong(t.id, base.id)) : all);

  // ------------------------------------------------------------ harmonic mixing view
  const hs = { base: null, wheelKey: null, maxTempo: 8, maxShift: 2 };
  const baseTrack = () => (hs.base && tracks.get(hs.base)) || x.curTrack() || null;
  const wheel = (base, counts) => {
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs, kids = []) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const c of kids) e.appendChild(c); return e; };
    const svg = el("svg", { viewBox: "-160 -160 320 320", class: "camwheel", role: "group", "aria-label": "Key wheel" });
    const friends = new Map(base ? H.friends(base).map((f) => [f.key, f.rel]) : []);
    const arc = (r0, r1, a0, a1) => {
      const p = (r, a) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
      return `M${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)} Z`;
    };
    for (let n = 1; n <= 12; n++) {
      for (const ring of ["B", "A"]) {
        const cam = `${n}${ring}`;
        const a0 = ((n - 0.5) * Math.PI) / 6 + 0.012, a1 = ((n + 0.5) * Math.PI) / 6 - 0.012;
        const [r0, r1] = ring === "B" ? [104, 152] : [54, 101];
        const rel = friends.get(cam);
        const g = el("g", { class: `seg${rel ? ` rel-${rel}` : base ? " far" : ""}${hs.wheelKey === cam ? " picked" : ""}`, "data-key": cam, tabindex: "0", role: "button", "aria-label": `${cam}, ${H.name(cam)}, ${counts[cam] || 0} songs` });
        g.appendChild(el("path", { d: arc(r0, r1, a0, a1), fill: x.camColor(cam) }));
        const am = (n * Math.PI) / 6, rm = (r0 + r1) / 2;
        const tx = rm * Math.sin(am), ty = -rm * Math.cos(am);
        const lab = el("text", { x: tx.toFixed(1), y: (ty - 1).toFixed(1), class: "wk" }); lab.textContent = cam;
        const cnt = el("text", { x: tx.toFixed(1), y: (ty + 11).toFixed(1), class: "wc" }); cnt.textContent = counts[cam] ? String(counts[cam]) : "";
        const tip = el("title", {}); tip.textContent = `${cam} · ${H.name(cam)} · ${counts[cam] || 0} song${counts[cam] === 1 ? "" : "s"}${rel ? ` · ${H.relation(base, cam).label}` : ""}`;
        g.append(lab, cnt, tip);
        const pick = () => { hs.wheelKey = hs.wheelKey === cam ? null : cam; render(); };
        g.addEventListener("click", pick);
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); pick(); } });
        svg.appendChild(g);
      }
    }
    const mid = el("text", { x: "0", y: "-2", class: "wmid" }); mid.textContent = base || "Keys";
    const mid2 = el("text", { x: "0", y: "14", class: "wmid2" }); mid2.textContent = base ? H.name(base) : "outer major, inner minor";
    svg.append(mid, mid2);
    return svg;
  };
  const render = () => {
    const el = $("view");
    el.className = "view harmv";
    const all = [...tracks.values()];
    const base = baseTrack();
    const counts = {};
    for (const t of all) if (t.camelot) counts[t.camelot] = (counts[t.camelot] || 0) + 1;
    const playing = x.curTrack();
    x.viewHead("Harmonic mixing", base ? `Songs that go with "${base.title}" (${base.camelot || "key not known"}${base.bpm ? `, ${base.bpm.toFixed(1)} BPM` : ""})` : "Pick a song to see what mixes with it, or click a key on the wheel.", base ? x.art(base, base.album || base.title, 54) : null, [
      playing && (!base || playing.id !== base.id) ? x.btn("Use the song that's playing", () => { hs.base = playing.id; hs.wheelKey = null; render(); }) : null,
      base ? x.btn("Make a mashup…", () => openMash(base.id, null), "primary sm") : null,
    ].filter(Boolean));
    let rows;
    if (hs.wheelKey) {
      rows = all.filter((t) => t.analysed && t.camelot === hs.wheelKey && (!base || t.id !== base.id)).map((t) => {
        const tempo = base ? H.tempoFit(base.bpm, t.bpm) : null;
        const rel = base ? H.relation(base.camelot, t.camelot) : null;
        return { t, tempo, semis: 0, rel, asIs: rel, key: t.camelot, score: null };
      }).sort((p, q) => (p.tempo && q.tempo ? Math.abs(p.tempo.pct) - Math.abs(q.tempo.pct) : (p.t.bpm || 0) - (q.t.bpm || 0)));
    } else {
      rows = base ? H.matches(base, others(base, all), { maxTempo: hs.maxTempo, maxShift: hs.maxShift }) : [];
    }
    const shown = rows.slice(0, 300);
    const top = rows[0] && rows[0].score ? rows[0].score : 100;
    const list = h("div", { class: "hlist", id: "harmList" }, shown.map((m) => {
      const t = m.t;
      const fitTxt = m.rel ? `${m.rel.label}${m.semis ? `, pitched ${semiText(m.semis)}` : ""}` : H.name(t.camelot);
      const tempoTxt = t.bpm ? `${t.bpm.toFixed(1)} BPM${m.tempo ? ` (${pctText(m.tempo.pct)}${m.tempo.mult === 2 ? ", double time" : m.tempo.mult === 0.5 ? ", half time" : ""})` : ""}` : "";
      return h("div", { class: "hrow", "data-id": t.id, ondblclick: () => { hs.base = t.id; hs.wheelKey = null; render(); }, oncontextmenu: (e) => { e.preventDefault(); x.songMenu([t.id], e.clientX, e.clientY); } }, [
        h("span", { class: "hsong" }, [h("b", { text: t.title }), h("small", { text: t.artist || "" })]),
        h("span", { class: "hkey" }, m.semis ? [keyChip(t.camelot), h("i", { text: "→" }), keyChip(m.key, `${H.name(m.key)}, pitched ${semiText(m.semis)}`)] : [keyChip(t.camelot)]),
        h("span", { class: "hscore", title: m.score != null ? "How well it fits" : "" }, m.score != null ? [h("i", { style: { width: `${clamp((m.score / Math.max(1, top)) * 100, 4, 100)}%` } })] : []),
        h("span", { class: "hacts" }, [x.btn("Play next", () => { x.playNext([t.id]); }), base ? x.btn("Mashup", () => openMash(base.id, t.id, m.semis)) : null].filter(Boolean)),
        h("span", { class: "hfit", text: [fitTxt, tempoTxt, t.energy ? `energy ${t.energy}` : ""].filter(Boolean).join(" · ") }),
      ]);
    }));
    const note = !base && !hs.wheelKey ? "Right-click any song and choose \"Find songs that mix with this\", or start a song and come back."
      : !rows.length ? (hs.wheelKey ? `No songs in ${hs.wheelKey} (${H.name(hs.wheelKey)}).` : base && !base.camelot ? "This song's key isn't known yet. It needs to be analysed first." : "Nothing in the library fits within these limits. Try a wider tempo range or more pitch shift.")
      : rows.length > shown.length ? `Showing the best ${shown.length} of ${rows.length}.` : `${rows.length} song${rows.length === 1 ? "" : "s"}${hs.wheelKey ? ` in ${hs.wheelKey} (${H.name(hs.wheelKey)})` : ""}. Double-click one to see what goes with it.`;
    const selOf = (val, opts, on) => { const s = h("select", {}, opts.map(([v, l]) => h("option", { value: String(v), text: l, selected: String(v) === String(val) }))); s.addEventListener("change", () => on(+s.value)); return s; };
    const side = h("div", { class: "hside" }, [
      wheel(base ? base.camelot : null, counts),
      h("p", { class: "muted small", text: base ? "Bright keys go with this song. Click a key to list its songs." : "Each key shows how many songs you have in it. Click one to list them." }),
      h("label", { class: "hopt" }, [h("span", { text: "Tempo within" }), selOf(hs.maxTempo, [[3, "3%"], [5, "5%"], [8, "8%"], [12, "12%"], [20, "20%"]], (v) => { hs.maxTempo = v; render(); })]),
      h("label", { class: "hopt" }, [h("span", { text: "Pitch a song up to" }), selOf(hs.maxShift, [[0, "not at all"], [1, "1 semitone"], [2, "2 semitones"], [3, "3 semitones"]], (v) => { hs.maxShift = v; render(); })]),
      hs.wheelKey ? x.btn(`Stop showing only ${hs.wheelKey}`, () => { hs.wheelKey = null; render(); }) : null,
    ]);
    el.replaceChildren(h("div", { class: "harm" }, [side, h("div", { class: "hmain" }, [h("p", { class: "muted small hnote", id: "harmNote", text: note }), list])]));
  };
  const open = (id) => { if (id) hs.base = id; hs.wheelKey = null; x.go({ kind: "harmonic", src: "harmonic" }); };

  // ------------------------------------------------------------ mashup builder
  // Song A plays as it is. Song B is stretched to A's tempo, pitched to a key
  // that fits, and started so its bars land on A's bars.
  const mk = () => ({ t: null, node: null, gain: null, hp: null, dur: 0, start: 0, vol: 0.85, rep: { pos: 0, t: 0, playing: false }, rate: 1, token: 0, ready: null, wave: null });
  const M = { A: mk(), B: mk(), semis: 0, auto: true, shiftMs: 0, cut: false, playing: false, recording: false, built: false };
  const mashOpen = () => { const d = $("mashDlg"); return !!d && !d.hidden; };
  const ensureNodes = async () => {
    await x.audio();
    if (M.built) return;
    const ac = x.ac();
    for (const k of ["A", "B"]) {
      const s = M[k];
      s.node = new AudioWorkletNode(ac, "deck", { numberOfInputs: 0, outputChannelCount: [2] });
      s.node.port.onmessage = (e) => {
        const m = e.data;
        if (m.type === "pos") s.rep = { pos: m.pos, t: m.t, playing: m.playing };
        if (m.type === "ended" && k === "A" && M.playing) stop(true);
      };
      s.gain = new GainNode(ac, { gain: s.vol * s.vol });
      s.hp = new BiquadFilterNode(ac, { type: "highpass", frequency: 10, Q: 0.7 });
      s.node.connect(s.hp).connect(s.gain).connect(x.bus());
    }
    M.built = true;
  };
  const posOf = (s) => {
    const r = s.rep, ac = x.ac();
    if (!r.playing || !ac) return r.pos;
    return Math.min(s.dur || Infinity, r.pos + Math.max(0, ac.currentTime - r.t) * s.rate);
  };
  const load = (k, t) => {
    const s = M[k];
    const token = ++s.token;
    s.t = t; s.dur = 0; s.wave = null; s.failed = false;
    x.getWave(t.id).then((w) => { if (token === s.token) { s.wave = w; paint(); } });
    s.ready = (async () => {
      await ensureNodes();
      const ac = x.ac();
      if ((t.duration || 0) > 5400) throw new Error("it's over 90 minutes long");
      let ab = null;
      if (!/\.(wma|aiff?|alac)$/i.test(t.path || "")) { try { ab = await ac.decodeAudioData(await (await fetch(`audio/${t.id}`)).arrayBuffer()); } catch (e) { ab = null; } }
      if (!ab) { const r = await fetch(`wav/${t.id}`); if (!r.ok) throw new Error("the file can't be read"); ab = await ac.decodeAudioData(await r.arrayBuffer()); }
      if (token !== s.token) return false;
      const L = new Float32Array(ab.length), R = new Float32Array(ab.length);
      ab.copyFromChannel(L, 0);
      ab.copyFromChannel(R, ab.numberOfChannels > 1 ? 1 : 0);
      s.dur = ab.duration;
      s.node.port.postMessage({ type: "load", L, R }, [L.buffer, R.buffer]);
      s.rep = { pos: 0, t: ac.currentTime, playing: false };
      for (const m of [{ type: "rate", v: 1 }, { type: "nudge", v: 1 }, { type: "pitch", v: 1 }, { type: "keylock", v: true }, { type: "loop", v: null }]) s.node.port.postMessage(m);
      return true;
    })().catch((e) => { if (token === s.token) { s.failed = true; toast(`Couldn't load "${t.title}": ${e.message || e}.`); } return false; });
    s.ready.then(() => { if (token === s.token) paint(); });
    return s.ready;
  };
  const fit = () => (M.A.t && M.B.t ? H.tempoFit(M.A.t.bpm, M.B.t.bpm) : null);
  const rateB = () => { const f = fit(); return f ? clamp(f.rate, 0.5, 2) : 1; };
  const keyB = () => (M.B.t ? H.shift(M.B.t.camelot, M.semis) : "");
  const defaultStart = (t) => {
    // The first drop if there is one (the full part of the song), else the start.
    const cues = autoCues(t);
    const c = cues.find((q) => q.kind === "drop") || cues.find((q) => q.kind === "start");
    return c ? c.t : H.snapBar(t, t.startSound || 0);
  };
  const apply = () => {
    if (!M.built) return;
    const ac = x.ac();
    for (const k of ["A", "B"]) M[k].gain.gain.setTargetAtTime(M[k].vol * M[k].vol, ac.currentTime, 0.03);
    M.B.hp.frequency.setTargetAtTime(M.cut ? 220 : 10, ac.currentTime, 0.05);
    M.A.rate = 1;
    M.B.rate = rateB();
    M.A.node.port.postMessage({ type: "rate", v: 1 });
    M.A.node.port.postMessage({ type: "pitch", v: 1 });
    M.B.node.port.postMessage({ type: "rate", v: M.B.rate });
    M.B.node.port.postMessage({ type: "pitch", v: Math.pow(2, M.semis / 12) });
  };
  // Where song B should be when song A is at `pa`.
  const posBFor = (pa) => M.B.start + M.shiftMs / 1000 * M.B.rate + (pa - M.A.start) * M.B.rate;
  const resync = () => {
    if (!M.playing) return;
    const pb = posBFor(posOf(M.A));
    M.B.node.port.postMessage({ type: "seek", pos: Math.max(0, pb) });
    M.B.rep = { pos: Math.max(0, pb), t: x.ac().currentTime, playing: true };
  };
  const play = async (record) => {
    if (!M.A.t || !M.B.t) { toast("Pick two songs first."); return false; }
    const ok = await Promise.all([M.A.ready, M.B.ready]);
    if (!ok[0] || !ok[1]) return false;
    if (x.isPlaying()) x.togglePlay();
    const ac = x.ac();
    if (ac.state === "suspended") await ac.resume();
    apply();
    if (record && !x.recOn()) { await x.startRec(); M.recording = x.recOn(); }
    const pb = Math.max(0, posBFor(M.A.start));
    M.A.node.port.postMessage({ type: "seek", pos: M.A.start });
    M.B.node.port.postMessage({ type: "seek", pos: pb });
    M.A.node.port.postMessage({ type: "play" });
    M.B.node.port.postMessage({ type: "play" });
    M.A.rep = { pos: M.A.start, t: ac.currentTime, playing: true };
    M.B.rep = { pos: pb, t: ac.currentTime, playing: true };
    M.playing = true;
    paint();
    return true;
  };
  const stop = async (ended) => {
    if (!M.built) return;
    M.A.node.port.postMessage({ type: "pause" });
    M.B.node.port.postMessage({ type: "pause" });
    const was = M.playing;
    M.playing = false;
    if (M.recording) { M.recording = false; await new Promise((r) => setTimeout(r, 250)); await x.stopRec(); }
    else if (was && ended) toast("The mashup reached the end of the first song.");
    paint();
  };
  const setSong = (k, id) => {
    const t = tracks.get(id);
    if (!t) return;
    if (M.playing) stop();
    load(k, t);
    M[k].start = defaultStart(t);
    if (M.A.t && M.B.t && M.auto) M.semis = H.bestShift(M.A.t.camelot, M.B.t.camelot, 3).semis;
    paint();
  };
  const swap = () => {
    if (!M.A.t || !M.B.t) return;
    const a = M.A.t.id, b = M.B.t.id;
    setSong("A", b); setSong("B", a);
  };
  // Small waveform with the start point, the cues and the playhead.
  const mini = (c, s, color) => {
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    if (!r.width) return;
    const W = Math.round(r.width * dpr), Hh = Math.round(r.height * dpr);
    if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, Hh);
    const w = s.wave, dur = s.dur || (s.t && s.t.duration) || 0;
    if (!w || !dur) return;
    const cols = w.length / 3;
    g.fillStyle = color;
    for (let px = 0; px < W; px++) {
      const c0 = Math.floor((px / W) * cols), c1 = Math.max(c0 + 1, Math.floor(((px + 1) / W) * cols));
      let m = 0;
      for (let i = c0; i < c1 && i < cols; i++) m = Math.max(m, w[i * 3], w[i * 3 + 1], w[i * 3 + 2]);
      const hh = (m / 255) * (Hh - 4);
      g.globalAlpha = (px / W) * dur < s.start ? 0.3 : 0.9;
      g.fillRect(px, (Hh - hh) / 2, 1, Math.max(1, hh));
    }
    g.globalAlpha = 1;
    const xAt = (t) => Math.round((t / dur) * W);
    g.fillStyle = "rgba(255,255,255,0.55)";
    for (const q of autoCues(s.t)) g.fillRect(xAt(q.t), 0, Math.max(1, dpr), 5 * dpr);
    g.fillStyle = "#fff";
    g.fillRect(xAt(s.start) - dpr, 0, 2 * dpr, Hh);
    if (M.playing) { g.fillStyle = "#ffd23f"; g.fillRect(xAt(posOf(s)), 0, Math.max(1, dpr), Hh); }
  };
  const sideEl = (k) => {
    const s = M[k], t = s.t;
    const cv = h("canvas", { class: "mwave", id: `mWave${k}`, title: "Click to choose where this song starts (it snaps to the nearest bar)" });
    cv.addEventListener("click", (e) => {
      if (!t) return;
      const r = cv.getBoundingClientRect();
      const dur = s.dur || t.duration || 0;
      s.start = clamp(H.snapBar(t, ((e.clientX - r.left) / r.width) * dur), 0, Math.max(0, dur - 1));
      if (M.playing) { stop(); }
      paint();
    });
    const cues = t ? autoCues(t) : [];
    const startSel = h("select", { id: `mStart${k}`, "aria-label": "Start from" }, [
      ...cues.map((c) => h("option", { value: String(c.t), text: `${c.label} (${fmt(c.t)})`, selected: Math.abs(c.t - s.start) < 0.05 })),
      !cues.some((c) => Math.abs(c.t - s.start) < 0.05) ? h("option", { value: String(s.start), text: `Chosen point (${fmt(s.start)})`, selected: true }) : null,
    ].filter(Boolean));
    startSel.addEventListener("change", () => { s.start = +startSel.value; if (M.playing) stop(); paint(); });
    const vol = h("input", { type: "range", min: "0", max: "1", step: "0.01", value: String(s.vol), id: `mVol${k}`, "aria-label": "Volume" });
    vol.addEventListener("input", () => { s.vol = +vol.value; apply(); });
    vol.addEventListener("change", () => { if (byMouse) vol.blur(); });
    return h("div", { class: "mside", "data-side": k }, [
      h("div", { class: "mtop" }, [
        h("span", { class: "mtag", text: k === "A" ? "Song A (plays as it is)" : "Song B (fitted to song A)" }),
        t ? h("span", { class: "mname" }, [h("b", { text: t.title }), h("small", { text: [t.artist, t.bpm ? `${t.bpm.toFixed(1)} BPM` : "", t.energy ? `energy ${t.energy}` : ""].filter(Boolean).join(" · ") })]) : h("span", { class: "mname muted", text: k === "A" ? "No song yet" : "Pick a song from the list below" }),
        t && t.camelot ? keyChip(t.camelot) : null,
      ]),
      cv,
      t ? h("div", { class: "mctl" }, [h("label", {}, [h("span", { text: "Start from" }), startSel]), h("label", {}, [h("span", { text: "Volume" }), vol]), !s.dur && !s.failed ? h("span", { class: "muted small", text: "Loading…" }) : null]) : null,
    ]);
  };
  const paint = () => {
    const d = $("mashDlg");
    if (!d || d.hidden) return;
    const body = $("mashBody");
    const A = M.A.t, B = M.B.t;
    const f = fit();
    const rel = A && B ? H.relation(A.camelot, keyB()) : null;
    const sem = h("select", { id: "mSemis", "aria-label": "Pitch of song B" }, Array.from({ length: 13 }, (_, i) => i - 6).map((n) => h("option", { value: String(n), text: n === 0 ? "No change" : `${n > 0 ? "+" : "−"}${Math.abs(n)}`, selected: n === M.semis })));
    sem.addEventListener("change", () => { M.semis = +sem.value; M.auto = false; apply(); paint(); });
    const cut = h("input", { type: "checkbox", id: "mCut", checked: M.cut });
    cut.addEventListener("change", () => { M.cut = cut.checked; apply(); if (byMouse) cut.blur(); });
    const nudge = (ms, label, title) => x.btn(label, () => { M.shiftMs = clamp(M.shiftMs + ms, -4000, 4000); resync(); paint(); }, "ghost sm", title);
    const beat = A && A.bpm ? 60000 / A.bpm : 500;
    const fitRow = A && B ? h("div", { class: "mfit", id: "mFit" }, [
      h("div", { class: "mfitline" }, [
        h("span", { text: "Key" }), keyChip(A.camelot), h("i", { text: "with" }), keyChip(keyB()),
        h("b", { class: rel && rel.score > 0 ? "good" : "bad", id: "mRel", text: rel ? rel.label : "" }),
        h("label", {}, [h("span", { text: "Pitch song B (semitones)" }), sem]),
        !M.auto ? x.btn("Best fit", () => { M.auto = true; M.semis = H.bestShift(A.camelot, B.camelot, 3).semis; apply(); paint(); }) : null,
      ]),
      h("div", { class: "mfitline" }, [
        h("span", { text: "Tempo" }),
        h("b", { id: "mTempo", class: f && Math.abs(f.pct) > 12 ? "bad" : "good", text: f ? `Song B plays at ${A.bpm.toFixed(1)} BPM (${pctText(f.pct)}${f.mult === 2 ? ", double time" : f.mult === 0.5 ? ", half time" : ""})` : "Tempo not known" }),
        h("label", { class: "chk" }, [cut, h("span", { text: "Cut song B's bass" })]),
      ]),
      h("div", { class: "mfitline" }, [
        h("span", { text: "Line up" }),
        nudge(-beat, "◀ beat", "Song B one beat earlier"), nudge(-10, "◀ 10 ms"), h("b", { id: "mShift", text: M.shiftMs ? `${M.shiftMs > 0 ? "+" : "−"}${Math.abs(Math.round(M.shiftMs))} ms` : "on the bar" }), nudge(10, "10 ms ▶"), nudge(beat, "beat ▶", "Song B one beat later"),
        M.shiftMs ? x.btn("Reset", () => { M.shiftMs = 0; resync(); paint(); }) : null,
      ]),
    ]) : null;
    const picks = A ? H.matches(A, others(A, [...tracks.values()]), { maxTempo: 12, maxShift: 3 }).filter((m) => !B || m.t.id !== B.id).slice(0, 40) : [];
    const pickList = h("div", { class: "mpicks", id: "mPicks" }, A ? (picks.length ? picks.map((m) => h("button", { type: "button", class: "mpick", "data-id": m.t.id, onclick: () => { M.auto = true; setSong("B", m.t.id); } }, [
      h("b", { text: m.t.title }), h("small", { text: m.t.artist || "" }), keyChip(m.t.camelot), h("small", { text: `${m.rel.label}${m.semis ? `, ${semiText(m.semis)}` : ""} · ${pctText(m.tempo.pct)}` }),
    ])) : [h("p", { class: "muted small", text: "Nothing else in the library fits this song closely. Right-click any song and choose \"Use in a mashup\" to try it anyway." })]) : []);
    const ready = A && B && M.A.dur && M.B.dur;
    body.replaceChildren(
      sideEl("A"), sideEl("B"),
      ...(fitRow ? [fitRow] : []),
      h("div", { class: "macts" }, [
        h("button", { type: "button", class: "primary", id: "mPlay", disabled: !ready, text: M.playing && !M.recording ? "Stop" : "Play the mashup", onclick: () => (M.playing ? stop() : play(false)) }),
        h("button", { type: "button", class: "ghost", id: "mRec", disabled: !ready || (M.playing && !M.recording), text: M.recording ? "Stop and save" : "Record it to a file", title: "Plays the mashup from the start and saves what you hear to your recordings folder", onclick: () => (M.recording ? stop() : play(true)) }),
        A && B ? x.btn("Swap A and B", swap, "ghost") : null,
        h("span", { class: "muted small", id: "mState", text: M.recording ? "Recording. It stops by itself at the end of song A." : M.playing ? "Playing. Changes apply as you make them." : ready ? "Space plays and stops." : A && B ? "Loading the songs…" : "" }),
      ]),
      A ? h("h4", { text: B ? "Other songs that fit song A" : "Songs that fit song A" }) : h("p", { class: "muted", text: "Right-click a song and choose \"Make a mashup with this\"." }),
      pickList,
    );
    drawMinis();
  };
  const drawMinis = () => {
    for (const k of ["A", "B"]) { const c = $(`mWave${k}`); if (c && M[k].t) mini(c, M[k], x.songColor(M[k].t)); }
  };
  const tick = () => { if (mashOpen() && M.playing) drawMinis(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const close = () => { stop(); $("mashDlg").hidden = true; };
  const openMash = (aId, bId, semis) => {
    let d = $("mashDlg");
    if (!d) {
      d = h("div", { class: "scrim", id: "mashDlg", hidden: true }, [h("div", { class: "dialog big mash", role: "dialog", "aria-modal": "true", "aria-labelledby": "mashTitle" }, [
        h("div", { class: "dlghead" }, [h("h3", { id: "mashTitle", text: "Mashup" }), h("button", { type: "button", class: "icon sm", id: "mashClose", "aria-label": "Close", text: "×", onclick: close })]),
        h("div", { class: "mashbody", id: "mashBody" }),
      ])]);
      d.addEventListener("mousedown", (e) => { if (e.target === d) close(); });
      document.body.appendChild(d);
    }
    d.hidden = false;
    M.shiftMs = 0;
    if (aId && (!M.A.t || M.A.t.id !== aId)) setSong("A", aId);
    if (bId) { M.auto = semis == null; setSong("B", bId); if (semis != null) M.semis = semis; }
    paint();
  };
  // A slider or tick box used with the mouse lets go of the keyboard, so Space
  // still plays and stops. Used with the keyboard it keeps it.
  let byMouse = false;
  window.addEventListener("pointerdown", () => { byMouse = true; }, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Tab") byMouse = false; }, true);
  // Space and Escape belong to the mashup while it is open.
  window.addEventListener("keydown", (e) => {
    if (!mashOpen()) return;
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key === " " && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) { e.stopPropagation(); e.preventDefault(); if (M.playing) stop(); else play(false); return; }
    // Nothing behind the dialog reacts to keys.
    if (!e.target.closest || !e.target.closest("#mashDlg")) e.stopPropagation();
  }, true);
  window.addEventListener("resize", () => { if (mashOpen()) drawMinis(); });

  return { render, open, openMash, others, cuesOf, autoCues, jumpCue, renderCues, state: hs, mash: M, play, stop, posOf, posBFor, setSong, close, mashOpen };
};
