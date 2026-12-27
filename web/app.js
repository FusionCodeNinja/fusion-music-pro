"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  let HUI = null; // harmonic mixing, cues and mashups (harmony-ui.js)
  const h = (tag, attrs = {}, kids = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (k === "class") e.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of [].concat(kids)) if (c != null && c !== false) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return e;
  };
  const svgIcon = (d) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.innerHTML = d; return s; };
  const ICONS = {
    songs: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    albums: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    artists: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    genres: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
    folders: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    insights: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    recent: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    loved: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    top: '<path d="m12 2 3 7h7l-5.5 4.5L18.5 21 12 16.8 5.5 21l2-7.5L2 9h7z"/>',
    dupes: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    smart: '<path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/>',
    mix: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
    wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.5 12H21"/>',
  };

  // One shared collator: localeCompare with options builds one per call,
  // which made sorting 20,000 songs take 1.5 s.
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  const numCollator = new Intl.Collator(undefined, { numeric: true });
  // ---------------------------------------------------------------- bridge
  const pending = new Map();
  let seq = 0;
  const call = (cmd, args = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    window.ipc.postMessage(JSON.stringify({ id, cmd, args }));
  });
  window.fmpReply = (id, ok, v) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    ok ? p.resolve(v) : p.reject(new Error(v));
  };
  // Colours: the eight shared ones plus Fusion Music's own areas and waveform.
  const LOOK_EXTRA = {
    top: { label: "Top bar", css: "--top-bg", from: (b) => b.surface },
    side: { label: "Sidebar", css: "--side-bg", from: (b) => b.surface },
    list: { label: "Song list", css: "--list-bg", from: (b) => b.ground },
    queue: { label: "Up next", css: "--queue-bg", from: (b) => b.surface },
    player: { label: "Player", css: "--np-bg", from: (b) => b.surface },
    title: { label: "Song title", css: "--title-ink", from: (b) => b.ink },
    wLow: { label: "Waveform bass", css: "--w-low", from: (b) => b.accent },
    wMid: { label: "Waveform mids", css: "--w-mid", from: (b) => b.playhead },
    wHigh: { label: "Waveform highs", css: "--w-high", from: (b) => b.wave },
    vocal: { label: "Singing marks", css: "--vocal", from: (b) => b.sel },
    mixzone: { label: "Mix zone", css: "--mixzone", from: (b) => b.accent },
  };
  const D = (ground, surface, ink, accent, wave, waveOff, playhead, sel, wLow, wMid, wHigh, vocal) => ({ ground, surface, ink, accent, wave, waveOff, playhead, sel, wLow, wMid, wHigh, vocal });
  const LOOK_PRESETS = {
    neon: { name: "Neon club", dark: D("#0a0a0f", "#13131c", "#f2f2ff", "#ff2e88", "#00e5ff", "#2c2c3d", "#ffe600", "#ff2e88", "#ff2e88", "#ffb02e", "#00e5ff", "#7b2ff7") },
    synthwave: { name: "Synthwave", dark: D("#120b24", "#1c1236", "#f5e9ff", "#ff3cac", "#2de2e6", "#3a2d5c", "#f9c80e", "#7b2ff7", "#ff3cac", "#f9c80e", "#2de2e6", "#b967ff") },
    miami: { name: "Miami", dark: D("#08151c", "#0f2430", "#eafcff", "#ff6ec7", "#00f5d4", "#21424f", "#fee440", "#00bbf9", "#ff6ec7", "#fee440", "#00f5d4", "#00bbf9") },
    lava: { name: "Lava", dark: D("#120806", "#1f0f0b", "#fff0e8", "#ff4d00", "#ffb000", "#4a2a1f", "#ffffff", "#ff7a00", "#ff1f1f", "#ff7a00", "#ffd000", "#ffffff") },
    aurora: { name: "Aurora", dark: D("#061218", "#0c1f26", "#e8fffa", "#3dffb0", "#66ccff", "#21404a", "#ff5ea8", "#a06bff", "#a06bff", "#3dffb0", "#66ccff", "#ff5ea8") },
    midnight: { name: "Midnight", dark: D("#070b1a", "#0e1530", "#e6ebff", "#6c8cff", "#a3b5ff", "#27315a", "#ffcf5c", "#6c8cff", "#3a5bff", "#8f6cff", "#5ce1ff", "#ffcf5c") },
    matrix: { name: "Matrix", dark: D("#020805", "#07140c", "#d7ffe4", "#00ff66", "#00ff66", "#163a24", "#e6ff00", "#00cc55", "#00993d", "#00ff66", "#b3ffd1", "#e6ff00") },
    gold: { name: "Gold", dark: D("#0d0b07", "#1a160e", "#fff6e0", "#e8b923", "#f5d06f", "#40351f", "#ffffff", "#c9952b", "#b8860b", "#e8b923", "#fff1b8", "#ffffff") },
    ice: { name: "Ice", light: D("#eef6fb", "#ffffff", "#0c2233", "#0077d9", "#00a6e0", "#bcd3e2", "#ff3d71", "#00a6e0", "#0047b3", "#0099e6", "#33c3ee", "#ff3d71"),
      dark: D("#07131d", "#0d1f2d", "#e4f3fd", "#4cc3ff", "#8be3ff", "#26425a", "#ff6b9a", "#4cc3ff", "#2f6bff", "#4cc3ff", "#b5f2ff", "#ff6b9a") },
    bubblegum: { name: "Bubblegum", light: D("#fff0f6", "#ffffff", "#3a0f2a", "#e5338f", "#ff7ab6", "#f2c4d9", "#6a3cff", "#ff9bd0", "#e5338f", "#ff9e3d", "#6a3cff", "#6a3cff"),
      dark: D("#1d0a16", "#2a1022", "#ffe6f3", "#ff5fae", "#ff9bd0", "#4d2a40", "#9d7bff", "#ff9bd0", "#ff5fae", "#ffb86b", "#9d7bff", "#9d7bff") },
  };
  window.Look.setup({
    colors: ["ground", "surface", "ink", "accent", "playhead", "sel"], share: false, extra: LOOK_EXTRA, presets: LOOK_PRESETS,
    colorGroups: [
      { title: "Main colours", keys: ["ground", "surface", "ink", "accent", "sel"] },
      { title: "Areas", keys: ["top", "side", "list", "queue", "player", "title"] },
      { title: "Waveform", keys: ["wLow", "wMid", "wHigh", "playhead", "vocal", "mixzone"] },
    ],
  });

  // ---------------------------------------------------------------- helpers
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
  };
  const fmtLong = (s) => { const hr = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return hr ? `${hr} h ${m} min` : `${m} min`; };
  const bytes = (b) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(0)} MB` : `${Math.round(b / 1024)} KB`);
  const ago = (t) => {
    const d = Date.now() / 1000 - t;
    if (d < 90) return "just now";
    if (d < 3600) return `${Math.round(d / 60)} min ago`;
    if (d < 86400) return `${Math.round(d / 3600)} h ago`;
    if (d < 86400 * 7) return `${Math.round(d / 86400)} days ago`;
    return new Date(t * 1000).toLocaleDateString();
  };
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let toastTimer;
  const toast = (m) => { $("toast").textContent = m; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3800); };
  const typing = (e) => { const t = e.target.tagName; return t === "TEXTAREA" || t === "SELECT" || (t === "INPUT" && !["range", "checkbox", "radio"].includes(e.target.type)); };
  const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, "");
  const baseName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
  const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  const shuffleArr = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------------------------------------------------------------- keys (Camelot)
  const CAM_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
  const NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const parseCam = (c) => { const m = /^(\d{1,2})([AB])$/.exec(c || ""); return m ? [+m[1], m[2]] : null; };
  const camToKey = (c) => { const p = parseCam(c); if (!p) return null; const t = CAM_MAJOR.indexOf(p[0]); return p[1] === "B" ? [t, false] : [(t + 9) % 12, true]; };
  const keyToCam = (t, minor) => (minor ? `${CAM_MAJOR[(t + 3) % 12]}A` : `${CAM_MAJOR[t % 12]}B`);
  const shiftCam = (c, s) => { const k = camToKey(c); return k ? keyToCam(((k[0] + Math.round(s)) % 12 + 12) % 12, k[1]) : c || ""; };
  const keyName = (c) => { const k = camToKey(c); return k ? `${NOTES[k[0]]} ${k[1] ? "minor" : "major"}` : ""; };
  const keyMatch = (a, b) => {
    const x = parseCam(a), y = parseCam(b);
    if (!x || !y) return 0;
    const d = Math.min(((x[0] - y[0]) % 12 + 12) % 12, ((y[0] - x[0]) % 12 + 12) % 12);
    if (d === 0) return x[1] === y[1] ? 3 : 2;
    if (d === 1 && x[1] === y[1]) return 2;
    if (d === 2 && x[1] === y[1]) return 1;
    return 0;
  };
  const camColor = (c) => { const p = parseCam(c); if (!p) return "#777"; return `hsl(${((p[0] - 1) * 30 + 150) % 360} ${p[1] === "A" ? 75 : 85}% ${p[1] === "A" ? 60 : 68}%)`; };

  // ---------------------------------------------------------------- preferences
  const MIX_PRESETS = {
    radio: { name: "Radio", desc: "Smooth 6-second crossfades", mix: { style: "crossfade", seconds: 6, curve: "equal", mixPoint: "end", entry: "sound", beatmatch: false, bassSwap: false, filter: false, echo: false, harmonic: "ignore", lyrics: false } },
    club: { name: "Club DJ", desc: "16 bars on the beat, timed to the singing, bass swap", mix: { style: "smart", bars: 16, curve: "dj", mixPoint: "outro", entry: "beat", beatmatch: true, bassSwap: true, filter: false, echo: false, harmonic: "shorten", lyrics: true, leave: "lyrics", noClash: true } },
    chill: { name: "Chill", desc: "Long, slow 15-second blends after the singing", mix: { style: "crossfade", seconds: 15, curve: "scurve", mixPoint: "outro", entry: "sound", beatmatch: false, bassSwap: false, filter: true, echo: false, harmonic: "ignore", lyrics: true, leave: "lyrics", noClash: true } },
    party: { name: "Party", desc: "Quick 8-bar mixes with echo-outs", mix: { style: "smart", bars: 8, curve: "dj", mixPoint: "outro", entry: "beat", beatmatch: true, bassSwap: true, filter: false, echo: true, harmonic: "shift", lyrics: true, leave: "lyrics", noClash: true } },
    fade: { name: "Fade out, fade in", desc: "One song fades away, the next fades up", mix: { style: "fade", fadeOut: 4, gap: 0.5, fadeIn: 2, beatmatch: false, bassSwap: false, filter: false, echo: false } },
    album: { name: "Album", desc: "No fades: gapless, as the artist made it", mix: { style: "gapless", beatmatch: false, bassSwap: false, filter: false, echo: false } },
  };
  const DEFAULT_MIX = { preset: "club", lyrics: true, leave: "lyrics", noClash: true, style: "smart", seconds: 8, bars: 16, curve: "dj", trim: true, mixPoint: "outro", entry: "beat", beatmatch: true, maxTempo: 6, easeBack: 12, harmonic: "shorten", bassSwap: true, filter: false, echo: false, fadeOut: 4, gap: 0.5, fadeIn: 2, skip: 2, albums: true, endless: true, adapt: true, phrases: true };
  // Smart DJ: how the next song is chosen.
  const DEFAULT_DJ = { source: "list", versions: "clean", skipVersions: true, djVersions: true, artistGap: 3, relatedGap: 8, repeatHours: 3, energy: "steady", flow: true, learn: true, why: true, badPairs: [] };
  const DEFAULT_PREFS = {
    mix: DEFAULT_MIX, colorBy: "genre", waveH: "L", waveStyle: "bands", waveView: "decks", deckSpan: 40, thumbs: true, compact: false,
    columns: ["color", "love", "wave", "title", "artist", "album", "genre", "time", "bpm", "key", "rating"],
    level: true, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], night: false, volume: 0.8, shuffle: false, repeat: "off", queueOpen: true, sort: {},
    waveDetail: "fine", zoomSpan: 16, showVocals: true, fsView: "decks", songPalette: "neon", tagColors: {}, glow: "soft", npBg: "art",
    dj: DEFAULT_DJ,
  };
  let prefs = structuredClone(DEFAULT_PREFS);
  let saveTimer = null;
  let prefsWarned = false;
  const savePrefs = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      // Lists that grow with use are kept short, so settings always fit.
      if (Array.isArray(prefs.openFolders) && prefs.openFolders.length > 100) prefs.openFolders = prefs.openFolders.slice(-100);
      const sk = Object.keys(prefs.sort || {});
      if (sk.length > 60) for (const k of sk.slice(0, sk.length - 60)) delete prefs.sort[k];
      call("set", { key: "prefs", value: prefs }).catch((e) => { if (!prefsWarned) { prefsWarned = true; toast(`Settings couldn't be saved: ${e.message}`); } });
    }, 400);
  };

  // ---------------------------------------------------------------- song colours
  // Song colour palettes: genres, artists and folders take colours from one of these.
  const SONG_PALETTES = {
    neon: { name: "Neon", c: ["#ff2e88", "#ff6b3d", "#ffb020", "#ffe14d", "#9dff3a", "#2bff88", "#00e5c3", "#00c8ff", "#3d8bff", "#7c5cff", "#c04dff", "#ff4dd2"] },
    vivid: { name: "Vivid", c: ["#e6194b", "#f58231", "#ffe119", "#bfef45", "#3cb44b", "#42d4f4", "#4363d8", "#911eb4", "#f032e6", "#fabed4", "#469990", "#dcbeff"] },
    pastel: { name: "Pastel", c: ["#ffadad", "#ffd6a5", "#fdffb6", "#caffbf", "#9bf6ff", "#a0c4ff", "#bdb2ff", "#ffc6ff", "#f1c0e8", "#cfbaf0", "#a3c4f3", "#90dbf4"] },
    sunset: { name: "Sunset", c: ["#ff0054", "#ff5400", "#ffbd00", "#ff006e", "#fb5607", "#ffbe0b", "#e85d75", "#f28482", "#f6bd60", "#d00000", "#ff8fab", "#ffb703"] },
    ocean: { name: "Ocean", c: ["#2a6fdb", "#0077b6", "#00b4d8", "#90e0ef", "#48cae4", "#0096c7", "#4895ef", "#00f5d4", "#4cc9f0", "#4361ee", "#7b6cff", "#56cfe1"] },
    forest: { name: "Forest", c: ["#2d6a4f", "#40916c", "#52b788", "#74c69d", "#95d5b2", "#b7e4c7", "#a3b18a", "#dda15e", "#bc6c25", "#99d98c", "#76c893", "#d9ed92"] },
    candy: { name: "Candy", c: ["#ff99c8", "#fcf6bd", "#d0f4de", "#a9def9", "#e4c1f9", "#ff7eb6", "#7afcff", "#feff9c", "#fff740", "#ff65a3", "#b5ead7", "#c7ceea"] },
    fire: { name: "Fire & ice", c: ["#ff1f1f", "#ff7a00", "#ffd000", "#ff4d6d", "#ff006e", "#00b4d8", "#48cae4", "#90e0ef", "#3a86ff", "#8338ec", "#ffbe0b", "#06d6a0"] },
  };
  let PALETTE = SONG_PALETTES.neon.c.slice();
  const DEFAULT_TAGS = { red: "#ff4d5e", orange: "#ff9f2e", yellow: "#ffd23f", green: "#4fd08a", teal: "#2bd9c7", blue: "#3d8bff", purple: "#9b6bff", pink: "#ff5fbf" };
  const TAGS = { ...DEFAULT_TAGS };
  // "theme": twelve colours around the theme's accent.
  const themePalette = () => {
    const [r, g, b] = hexRgb(css("--accent")).map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hue = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
    return Array.from({ length: 12 }, (_, i) => `hsl(${Math.round(hue - 75 + i * 13.6)} ${i % 2 ? 80 : 92}% ${i % 3 === 0 ? 62 : i % 3 === 1 ? 70 : 56}%)`);
  };
  const applyColours = () => {
    PALETTE = prefs.songPalette === "theme" ? themePalette() : (SONG_PALETTES[prefs.songPalette] || SONG_PALETTES.neon).c.slice();
    Object.assign(TAGS, DEFAULT_TAGS, prefs.tagColors || {});
    const root = document.documentElement;
    root.classList.toggle("glow-off", prefs.glow === "off");
    root.classList.toggle("glow-strong", prefs.glow === "strong");
    root.classList.toggle("npbg-plain", prefs.npBg === "plain");
  };
  const TAG_NAMES = { red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", teal: "Teal", blue: "Blue", purple: "Purple", pink: "Pink" };
  const hashColor = (s) => PALETTE[hash(String(s || "").toLowerCase()) % PALETTE.length];
  const lerpHex = (a, b, t) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const x = p(a), y = p(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`; };
  const energyColor = (e) => { const stops = ["#3d8bff", "#7c5cff", "#c04dff", "#ff2e88", "#ff6b3d", "#ffb020"]; const x = clamp((e - 1) / 9, 0, 1) * (stops.length - 1); const i = Math.min(stops.length - 2, Math.floor(x)); return lerpHex(stops[i], stops[i + 1], x - i); };
  const songColor = (t) => {
    if (!t) return css("--accent");
    const by = prefs.colorBy;
    if (by === "tag" || (t.color && TAGS[t.color] && by !== "key" && by !== "energy")) { if (t.color && TAGS[t.color]) return TAGS[t.color]; }
    if (by === "folder") return hashColor(dirOf(t.path));
    if (by === "key") return t.camelot ? camColor(t.camelot) : "#666";
    if (by === "energy") return t.energy ? energyColor(t.energy) : "#666";
    if (by === "decade") { const y = parseInt(t.year, 10); return y ? PALETTE[(Math.floor(y / 10) * 5) % PALETTE.length] : "#666"; }
    if (by === "artist") return hashColor(t.artist || "?");
    return hashColor(t.genre || "No genre");
  };

  // ---------------------------------------------------------------- library
  const tracks = new Map();
  let playlists = [];
  let folders = [];
  let looseFiles = []; // songs added on their own by dropping them in
  let historyList = [];
  let cfg = null;
  const albumKey = (t) => `${(t.album || "").toLowerCase()}|${t.album ? "" : dirOf(t.path).toLowerCase()}`;
  const groups = () => {
    const albums = new Map(), artists = new Map(), genres = new Map();
    for (const t of tracks.values()) {
      const ak = albumKey(t);
      if (!albums.has(ak)) albums.set(ak, { key: ak, name: t.album || baseName(dirOf(t.path)), loose: !t.album, artist: t.artist || "", year: t.year || "", songs: [] });
      albums.get(ak).songs.push(t);
      const ar = t.artist || "Unknown artist";
      if (!artists.has(ar)) artists.set(ar, { name: ar, songs: [] });
      artists.get(ar).songs.push(t);
      const g = t.genre || "No genre";
      if (!genres.has(g)) genres.set(g, { name: g, songs: [] });
      genres.get(g).songs.push(t);
    }
    for (const a of albums.values()) {
      const arts = new Set(a.songs.map((s) => s.artist).filter(Boolean));
      a.artist = arts.size > 1 ? "Various artists" : [...arts][0] || "";
      a.cover = a.songs.find((s) => s.cover);
      a.songs.sort((x, y) => numCollator.compare(x.path, y.path));
    }
    return { albums, artists, genres };
  };

  // Album art, or a colourful made-up cover with the initials.
  const art = (t, label, size = 40) => {
    if (t && t.cover) {
      const i = h("img", { class: "coverimg", src: `cover/${t.id}`, alt: "", loading: "lazy", draggable: "false" });
      i.addEventListener("error", () => i.replaceWith(genArt(t, label, size)));
      return i;
    }
    return genArt(t, label, size);
  };
  const genArt = (t, label, size) => {
    const c = t ? songColor(t) : hashColor(label);
    const c2 = hashColor((label || "") + "x");
    const words = String(label || (t && (t.album || t.title)) || "?").replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/);
    const ini = (words[0] ? words[0][0] : "?") + (words[1] ? words[1][0] : "");
    return h("div", { class: "genart", style: { background: `linear-gradient(135deg, ${c}, ${c2})`, fontSize: `${Math.max(12, size * 0.36)}px` }, text: ini.toUpperCase() });
  };

  // ---------------------------------------------------------------- waveforms
  const waveCache = new Map(); // id -> Uint8Array
  const waveWait = new Map();
  const getWave = (id) => {
    if (waveCache.has(id)) return Promise.resolve(waveCache.get(id));
    if (waveWait.has(id)) return waveWait.get(id);
    // Not drawn yet (a song just dropped in): it arrives with the analysis.
    const tr = tracks.get(id);
    if (tr && !tr.analysed) return Promise.resolve(null);
    const p = fetch(`wave/${id}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => {
      waveWait.delete(id);
      if (!b || !b.byteLength) return null;
      const w = new Uint8Array(b);
      waveCache.set(id, w);
      if (waveCache.size > 400) waveCache.delete(waveCache.keys().next().value);
      return w;
    }).catch(() => { waveWait.delete(id); return null; });
    waveWait.set(id, p);
    return p;
  };
  const hexRgb = (c) => {
    c = c.trim();
    let m = /^#([0-9a-f]{6})$/i.exec(c);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
    if (m) return [+m[1], +m[2], +m[3]];
    const d = document.createElement("canvas").getContext("2d");
    d.fillStyle = c;
    return hexRgb(d.fillStyle.startsWith("#") ? d.fillStyle : "#888888");
  };
  let pal = null;
  const refreshPal = () => { pal = { low: hexRgb(css("--w-low")), mid: hexRgb(css("--w-mid")), high: hexRgb(css("--w-high")), ink: css("--ink"), muted: css("--muted"), sunk: css("--sunk"), accent: css("--accent"), playhead: css("--playhead"), line: css("--line") }; };
  // Colour and loudness of the loudest column in [k0, k1).
  const column = (w, k0, k1, songRgb, style) => {
    const n = w.length / 3;
    k0 = Math.max(0, k0); k1 = Math.min(n, Math.max(k1, k0 + 1));
    let best = -1, bi = k0;
    for (let k = k0; k < k1; k++) { const s = w[k * 3] + w[k * 3 + 1] + w[k * 3 + 2]; if (s > best) { best = s; bi = k; } }
    if (bi >= n) return [0, songRgb];
    const l = w[bi * 3], m = w[bi * 3 + 1], hi = w[bi * 3 + 2];
    const amp = Math.max(l, m, hi) / 255;
    if (style === "song") return [amp, songRgb];
    const s = l + m + hi || 1;
    return [amp, [0, 1, 2].map((i) => (pal.low[i] * l + pal.mid[i] * m + pal.high[i] * hi) / s)];
  };
  const thumb = (canvas, t) => {
    getWave(t.id).then((w) => {
      if (!w || !canvas.isConnected) return;
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round(92 * dpr), H = Math.round(26 * dpr);
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");
      const n = w.length / 3, rgb = hexRgb(songColor(t));
      for (let x = 0; x < W; x++) {
        const [amp, c] = column(w, Math.floor((x / W) * n), Math.floor(((x + 1) / W) * n), rgb, prefs.waveStyle === "song" ? "song" : "bands");
        const hh = Math.max(1, amp * H * 0.48);
        ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
        ctx.fillRect(x, H / 2 - hh, 1, hh * 2);
      }
    });
  };

  // ---------------------------------------------------------------- audio engine
  // Two players: one plays, the other gets the next song ready and mixes in.
  let ac = null, master = null, bus = null, eqNodes = [], night = null, analyser = null, tap = null, volNode = null;
  const slots = [0, 1].map((i) => ({ i, node: null, n: {}, track: null, dur: 0, rep: { pos: 0, t: 0, playing: false }, rate: 1, pitch: 0, token: 0, ready: null }));
  let audioReady = null;
  const audio = () => (audioReady ||= startAudio());
  const EQ_F = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const startAudio = async () => {
    ac = new AudioContext({ latencyHint: "playback" });
    await ac.audioWorklet.addModule("deck-worklet.js");
    bus = ac.createGain();
    let last = bus;
    eqNodes = EQ_F.map((f, i) => {
      const n = new BiquadFilterNode(ac, { type: i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking", frequency: f, Q: 1.1, gain: prefs.eq[i] || 0 });
      last.connect(n);
      last = n;
      return n;
    });
    night = new DynamicsCompressorNode(ac, { threshold: 0, knee: 6, ratio: 1, attack: 0.01, release: 0.25 });
    last.connect(night);
    master = new GainNode(ac, { gain: 1 });
    night.connect(master);
    const lim = new DynamicsCompressorNode(ac, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
    master.connect(lim);
    tap = new AudioWorkletNode(ac, "rectap", { numberOfInputs: 1, outputChannelCount: [2] });
    lim.connect(tap);
    tap.port.onmessage = (e) => recMsg(e.data);
    analyser = new AnalyserNode(ac, { fftSize: 2048, smoothingTimeConstant: 0.78 });
    volNode = new GainNode(ac, { gain: prefs.volume * prefs.volume });
    tap.connect(volNode).connect(analyser);
    volNode.connect(ac.destination);
    applyNight();
    for (const s of slots) buildSlot(s);
  };
  const buildSlot = (s) => {
    s.node = new AudioWorkletNode(ac, "deck", { numberOfInputs: 0, outputChannelCount: [2] });
    s.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === "pos") s.rep = { pos: m.pos, t: m.t, playing: m.playing };
      if (m.type === "ended") { s.rep.playing = false; onEnded(s); }
    };
    const n = s.n;
    n.trim = ac.createGain();
    n.lo = new BiquadFilterNode(ac, { type: "lowshelf", frequency: 220, gain: 0 });
    n.hp = new BiquadFilterNode(ac, { type: "highpass", frequency: 10, Q: 0.7 });
    n.fade = ac.createGain();
    n.echoSend = new GainNode(ac, { gain: 0 });
    n.delay = new DelayNode(ac, { maxDelayTime: 4 });
    n.fb = new GainNode(ac, { gain: 0.5 });
    s.node.connect(n.trim).connect(n.lo).connect(n.hp).connect(n.fade).connect(bus);
    n.hp.connect(n.echoSend).connect(n.delay);
    n.delay.connect(n.fb).connect(n.delay);
    n.delay.connect(bus);
  };
  const send = (s, m) => s.node && s.node.port.postMessage(m);
  const spos = (s) => {
    const r = s.rep;
    if (!r.playing || !ac) return r.pos;
    return Math.min(s.dur, r.pos + Math.max(0, ac.currentTime - r.t) * s.rate * (s.nudge || 1));
  };
  const applyLevel = (s) => {
    if (!s.n.trim) return;
    const g = prefs.level && s.track && typeof s.track.gain === "number" ? clamp(s.track.gain, -12, 8) : 0;
    s.n.trim.gain.setTargetAtTime(Math.pow(10, g / 20), ac.currentTime, 0.05);
  };
  const applyNight = () => {
    if (!night) return;
    const on = prefs.night;
    night.threshold.value = on ? -28 : 0;
    night.ratio.value = on ? 4 : 1;
    if (master) master.gain.setTargetAtTime(on ? 1.6 : 1, ac.currentTime, 0.1);
  };
  const resetSlotFx = (s, when) => {
    const t = when ?? ac.currentTime;
    for (const p of [s.n.fade.gain, s.n.lo.gain, s.n.hp.frequency, s.n.echoSend.gain]) p.cancelScheduledValues(t);
    s.n.fade.gain.setValueAtTime(1, t);
    s.n.lo.gain.setValueAtTime(0, t);
    s.n.hp.frequency.setValueAtTime(10, t);
    s.n.echoSend.gain.setValueAtTime(0, t);
  };
  // Decodes a song into a player.
  const loadSlot = async (s, t) => {
    await audio();
    const token = ++s.token;
    s.track = t;
    s.dur = 0;
    s.failed = false;
    s.ready = (async () => {
      // WebView2 can't decode WMA, AIFF or ALAC: those come through ffmpeg
      // as WAV, and so does any file the player fails to decode itself.
      // A whole set recorded as one file would need gigabytes of memory.
      if ((t.duration || 0) > 5400) throw new Error("it's over 90 minutes long, too long to load into the player");
      const hard = /\.(wma|aiff?|alac)$/i.test(t.path || "");
      let ab = null;
      if (!hard) {
        try { ab = await ac.decodeAudioData(await (await fetch(`audio/${t.id}`)).arrayBuffer()); } catch (e) { ab = null; }
        if (token !== s.token) return false;
      }
      if (!ab) {
        const r = await fetch(`wav/${t.id}`);
        if (!r.ok) throw new Error("the file can't be read");
        ab = await ac.decodeAudioData(await r.arrayBuffer());
      }
      if (token !== s.token) return false;
      const L = new Float32Array(ab.length), R = new Float32Array(ab.length);
      ab.copyFromChannel(L, 0);
      ab.copyFromChannel(R, ab.numberOfChannels > 1 ? 1 : 0);
      s.dur = ab.duration;
      s.node.port.postMessage({ type: "load", L, R }, [L.buffer, R.buffer]);
      s.rep = { pos: 0, t: ac.currentTime, playing: false };
      s.rate = 1; s.pitch = 0; s.nudge = 1;
      send(s, { type: "rate", v: 1 });
      send(s, { type: "nudge", v: 1 });
      send(s, { type: "pitch", v: 1 });
      send(s, { type: "keylock", v: true });
      send(s, { type: "loop", v: null });
      applyLevel(s);
      return true;
    })().catch((e) => { if (token === s.token) { s.failed = true; toast(`Couldn't play "${t.title}": ${e.message || e}. Skipping it.`); } return false; });
    return s.ready;
  };

  // ---------------------------------------------------------------- Smart DJ state
  let famCache = null;
  const fam = () => (famCache ||= window.SmartDJ.families(tracks.values()));
  let djRecent = []; // songs played in this set, oldest first
  let djSource = []; // the list the set was started from
  let djStartE = null;
  const djCtx = () => ({ fam: fam(), dj: prefs.dj, tracksById: tracks, now: Date.now() / 1000, badPairs: new Set(prefs.dj.badPairs || []), recent: djRecent.slice(-40), sessionCount: djRecent.length, startE: djStartE });
  const isOtherVersion = (id, ofIds) => { const F = fam(); const f = F.same(id); return ofIds.some((o) => o !== id && F.same(o) === f); };
  // A list with two versions of a song keeps the one you'd want (or the one you clicked).
  const dedupeVersions = (ids, keep) => {
    if (!prefs.dj.skipVersions || ids.length < 2) return { ids, dropped: 0 };
    const F = fam();
    const byF = new Map();
    for (const id of ids) { const f = F.same(id); if (!byF.has(f)) byF.set(f, []); byF.get(f).push(id); }
    const chosen = new Map();
    for (const [f, m] of byF) chosen.set(f, m.length === 1 ? m[0] : m.includes(keep) ? keep : window.SmartDJ.bestVersion(m, tracks, F, prefs.dj.versions, prefs.dj.djVersions));
    const out = [];
    const used = new Set();
    for (const id of ids) { const f = F.same(id); if (used.has(f)) continue; used.add(f); out.push(chosen.get(f)); }
    return { ids: out, dropped: ids.length - out.length };
  };

  // ---------------------------------------------------------------- queue & playback
  let queue = []; // [{id, ov}]
  let qi = -1;
  let original = null; // order before shuffle
  let cur = 0; // slot index playing
  let playingNow = false;
  let trans = null; // transition in progress
  let plan = null; // how the next song comes in
  let nextPrepared = null; // {qi, slot, item}: item is the queue entry itself
  // Where the prepared song is in the queue now (edits may have moved it).
  const preparedAt = () => { if (!nextPrepared) return -1; const i = queue.indexOf(nextPrepared.item); if (i >= 0) nextPrepared.qi = i; return i; };
  let easing = null;
  let audibleFor = 0;
  let failedRun = 0; // songs in a row that couldn't be played
  const curSlot = () => slots[cur];
  const otherSlot = () => slots[1 - cur];
  const curTrack = () => curSlot().track;
  const nextIndex = () => {
    if (prefs.repeat === "one") return qi;
    if (qi + 1 < queue.length) return qi + 1;
    if (prefs.repeat === "all" && queue.length) return 0;
    return -1;
  };
  const playList = async (ids, start = 0, opts = {}) => {
    if (!ids.length) return;
    let list = ids.slice();
    djSource = (opts.source || ids).slice();
    djRecent = [];
    djStartE = null;
    const startId = list[start];
    const dd = dedupeVersions(list, startId);
    if (dd.dropped) { list = dd.ids; start = Math.max(0, list.indexOf(startId)); toast(`Left out ${dd.dropped} other version${dd.dropped > 1 ? "s" : ""} of songs already in the list (${prefs.dj.versions === "clean" ? "clean" : "explicit"} versions first).`); }
    original = null;
    let items = list.map((id) => ({ id, ov: null }));
    if (prefs.shuffle && !opts.keepOrder) {
      // `original` keeps the same queue entries, so turning shuffle off works.
      const first = items[start];
      original = items.slice();
      items = [first, ...shuffleArr(items.filter((_, i) => i !== start))];
      start = 0;
    }
    nextPrepared = null;
    plan = null;
    queue = items;
    qi = start;
    await startCurrent();
    renderQueue();
  };
  const startCurrent = async (at) => {
    const t = tracks.get(queue[qi] && queue[qi].id);
    if (!t) return;
    nextPrepared = null;
    plan = null;
    easing = null;
    await audio();
    if (ac.state !== "running") await ac.resume();
    finishTransition(true);
    for (const s of slots) { send(s, { type: "pause" }); s.rep.playing = false; }
    const s = curSlot();
    const ok = await loadSlot(s, t);
    if (!ok) {
      if (!s.failed) return;
      // Couldn't be played: go on to the next song instead of going silent.
      failedRun = (failedRun || 0) + 1;
      const ni = nextIndex();
      if (ni >= 0 && ni !== qi && failedRun < 6) { qi = ni; return startCurrent(); }
      failedRun = 0; playingNow = false; renderNowPlaying(); renderQueue();
      return;
    }
    failedRun = 0;
    resetSlotFx(s);
    const start = at ?? (prefs.mix.trim && t.startSound ? Math.max(0, t.startSound - 0.05) : 0);
    if (start > 0.05) seekSlot(s, start);
    send(s, { type: "play" });
    s.rep = { pos: start, t: ac.currentTime, playing: true };
    playingNow = true;
    audibleFor = 0;
    djNote(t);
    nowPlayingChanged();
    prepareNext();
  };
  const djNote = (t) => { if (djRecent[djRecent.length - 1] !== t.id) djRecent.push(t.id); if (djStartE == null && t.energy) djStartE = t.energy; };
  const seekSlot = (s, t) => { t = clamp(t, 0, Math.max(0, s.dur - 0.05)); send(s, { type: "seek", pos: t }); s.rep = { pos: t, t: ac.currentTime, playing: s.rep.playing }; };
  // Loads the next song into the free player and works out the mix.
  const prepareNext = async () => {
    // During a mix the free player IS the incoming song: leave it alone. The
    // next song is prepared when the mix ends (swapToNext), with any changes.
    if (trans) return;
    plan = null;
    nextPrepared = null;
    let ni = nextIndex();
    // Another version of a song that already played in this set: skip it.
    while (ni > qi && prefs.dj.skipVersions && queue[ni] && isOtherVersion(queue[ni].id, [...djRecent, curTrack() ? curTrack().id : ""])) {
      const gone = tracks.get(queue[ni].id);
      queue.splice(ni, 1);
      toast(`Skipped ${gone ? `"${gone.title}"` : "a song"}: another version of it already played.`);
      ni = nextIndex();
    }
    if (ni < 0) { if (prefs.mix.endless && !(sleep && sleep.mode === "queue") && extendEndless()) return; renderNowPlaying(); renderQueue(); return; }
    const nt = tracks.get(queue[ni].id);
    if (!nt) return;
    const o = otherSlot();
    const myQ = qi;
    const item = queue[ni];
    const ok = await loadSlot(o, nt);
    if (!ok && o.failed && myQ === qi && !trans && queue[ni] === item) {
      queue.splice(ni, 1);
      if ((prepareNext.fails = (prepareNext.fails || 0) + 1) < 6) return prepareNext();
    }
    prepareNext.fails = 0;
    // The queue may have changed while it loaded.
    if (!ok || myQ !== qi || trans || !queue[ni] || queue[ni].id !== nt.id) return;
    resetSlotFx(o);
    // The phrase engine reads both songs' waveforms.
    await Promise.all([getWave(nt.id), curTrack() ? getWave(curTrack().id) : null]);
    if (myQ !== qi || trans || queue[ni] !== item) return;
    nextPrepared = { qi: ni, slot: o.i, item: queue[ni] };
    plan = makePlan(curSlot(), o, queue[ni].ov);
    renderNowPlaying();
    renderQueue();
  };
  // Smart DJ: when Up next runs out, pick the next song like a DJ would.
  // First from the list you started, then (if allowed) the whole library.
  const djPick = () => {
    const t = curTrack();
    if (!t) return null;
    const inQ = new Set(queue.slice(0, qi + 1).map((q) => q.id));
    const ctx = djCtx();
    ctx.recent = [...new Set([...djRecent.slice(-40), ...queue.slice(Math.max(0, qi - 40), qi + 1).map((q) => q.id)])];
    ctx.last = t;
    const tries = [];
    // Only real songs: analysed, playable, not a 5 second skit or a 2 hour mix.
    const fit = (x) => x && !inQ.has(x.id) && x.analysed && !x.error && (x.duration || 0) >= 45 && (x.duration || 0) <= 900;
    if (prefs.dj.source !== "library") tries.push({ pool: djSource.map((id) => tracks.get(id)).filter(fit), maxTier: 1 });
    if (prefs.dj.source !== "only") tries.push({ pool: [...tracks.values()].filter(fit), maxTier: 2 });
    for (const tr of tries) {
      const r = window.SmartDJ.pick({ ...ctx, pool: tr.pool });
      if (r && r.tier <= tr.maxTier) return r;
    }
    return null;
  };
  const extendEndless = () => {
    const r = djPick();
    if (!r) return false;
    queue.push({ id: r.id, ov: null, dj: { why: r.why } });
    renderQueue();
    prepareNext();
    return true;
  };

  // How a song should go into the next one.
  const STYLE_NAMES = { smart: "Smart DJ mix", crossfade: "Crossfade", fade: "Fade out, then in", cut: "Straight cut", gapless: "Gapless", echo: "Echo out", brake: "Brake", spin: "Spinback" };
  // Turntable effects: the old song stops like a record (brake) or is pulled
  // back (spinback), and the next one drops in on its first downbeat.
  const FX = new Set(["brake", "spin"]);
  // Bars and phrases of a song, worked out once per analysis.
  const phraseCache = new Map();
  const songPhrases = (t) => {
    if (!t || !t.bpm || !t.analysed || !window.MixPlan) return null;
    const key = `${t.id}|${t.bpm}|${t.grid}|${t.vx || 0}|${(t.vocals || []).length}|${waveCache.has(t.id) ? 1 : 0}`;
    const c = phraseCache.get(t.id);
    if (c && c.key === key) return c;
    const bars = window.MixPlan.bars(t, waveCache.get(t.id) || null);
    const v = { key, bars, phrase: window.MixPlan.phraseOffset(bars) };
    phraseCache.set(t.id, v);
    if (phraseCache.size > 64) phraseCache.delete(phraseCache.keys().next().value);
    return v;
  };
  const phrasePlan = (a, b, aRate, endPt, m) => {
    const A = songPhrases(a.track), B = songPhrases(b.track);
    if (!A || !B) return null;
    const ta = a.track, tb = b.track;
    const sing = m.lyrics !== false && !!ta.vx && !!tb.vx;
    return window.MixPlan.plan(
      { t: ta, bars: A.bars, phrase: A.phrase, endPt, startPt: m.trim && ta.startSound ? ta.startSound : 0 },
      { t: tb, bars: B.bars, phrase: B.phrase, endPt: tb.endSound || b.dur, startPt: m.trim && tb.startSound ? Math.max(0, tb.startSound - 0.05) : 0 },
      { bars: m.bars, curve: m.curve, singing: sing, leave: m.leave, aRate });
  };
  const makePlan = (a, b, ov) => {
    const m = prefs.mix;
    const ta = a.track, tb = b.track;
    let style = (ov && ov.style) || m.style;
    const sameAlbum = ta.album && tb.album && ta.album === tb.album && dirOf(ta.path) === dirOf(tb.path);
    if (!ov && m.albums && sameAlbum && style !== "cut") style = "gapless";
    // A song still easing back to its own tempo will be there by the mix.
    const aRate = easing && easing.slot === a ? 1 : a.rate;
    const endPt = m.trim && ta.endSound ? Math.min(a.dur, ta.endSound) : a.dur;
    let nextStart = m.trim && tb.startSound ? Math.max(0, tb.startSound - 0.02) : 0;
    const p = { style, endPt, nextStart, len: 0, at: endPt, rate: 1, pitch: 0, bassSwap: false, filter: false, echo: false, curve: m.curve, notes: [] };
    if (sameAlbum && style === "gapless" && !ov) p.notes.push("same album");
    if (style === "gapless" || style === "cut") return p;
    if (style === "fade") {
      p.outLen = clamp(m.fadeOut, 0.5, 15); p.gap = clamp(m.gap, 0, 5); p.inLen = clamp(m.fadeIn, 0, 15);
      p.at = Math.max(0, endPt - p.outLen * aRate);
      return p;
    }
    if (FX.has(style)) return fxPlan(p, style, a, b, aRate, endPt);
    const canSmart = style === "smart" && ta.bpm && tb.bpm && ta.analysed && tb.analysed;
    let echoOut = null;
    if (style === "smart" && !canSmart) { style = "crossfade"; p.style = style; p.notes.push("no tempo yet, so a crossfade"); }
    const curBpm = (ta.bpm || 120) * aRate;
    let len = ov && ov.len ? ov.len : style === "smart" ? (m.bars * 4 * 60) / curBpm : m.seconds;
    if (style === "smart" && m.beatmatch) {
      const base = curBpm / tb.bpm;
      const r = [base, base * 2, base / 2].reduce((x, y) => (Math.abs(y - 1) < Math.abs(x - 1) ? y : x));
      if (Math.abs(r - 1) * 100 <= m.maxTempo + 1e-9) { p.rate = r; p.synced = true; p.beatRatio = Math.round((r / base) * 2) / 2 || 1; }
      else if (m.adapt && !ov) echoOut = `tempos too far apart (${Math.round(ta.bpm)} / ${Math.round(tb.bpm)}): echo out`;
      else p.notes.push(`tempos too far apart (${Math.round(ta.bpm)} / ${Math.round(tb.bpm)})`);
    }
    const clash = ta.camelot && tb.camelot && keyMatch(shiftCam(ta.camelot, a.pitch), tb.camelot) === 0;
    if (clash && m.harmonic === "shorten" && style === "smart" && m.adapt && !ov) echoOut ||= "keys clash: echo out";
    else if (clash && m.harmonic === "shorten") { len = Math.min(len, 4); p.notes.push("keys clash: short mix"); }
    if (clash && m.harmonic === "shift") {
      let best = null;
      for (const s of [1, -1, 2, -2]) { const sc = keyMatch(shiftCam(ta.camelot, a.pitch), shiftCam(tb.camelot, s)); if (sc >= 2 && (!best || sc > best.sc)) best = { s, sc }; }
      if (best) { p.pitch = best.s; p.notes.push(`key shifted ${best.s > 0 ? "+" : ""}${best.s} to fit`); }
      else if (style === "smart" && m.adapt && !ov) echoOut ||= "keys clash: echo out";
      else { len = Math.min(len, 4); p.notes.push("keys clash: short mix"); }
    }
    // Songs that don't blend: the old one leaves on an echo, the new one takes over.
    // Much slower next song: stop this one like a record instead.
    const nearest = tb.bpm ? [1, 2, 0.5].map((k) => (tb.bpm * k) / curBpm).reduce((x, y) => (Math.abs(y - 1) < Math.abs(x - 1) ? y : x)) : 1;
    if (echoOut && echoOut.startsWith("tempos") && nearest < 1) {
      const q = fxPlan(p, "brake", a, b, aRate, endPt);
      q.notes.push(`tempos too far apart (${Math.round(ta.bpm)} / ${Math.round(tb.bpm)}): brake`);
      return q;
    }
    if (echoOut) { len = clamp((2 * 4 * 60) / curBpm, 2.5, 6); p.notes.push(echoOut); }
    // The phrase engine: like a DJ, phrase to phrase, the voices kept apart.
    const keyShort = p.notes.includes("keys clash: short mix");
    if (style === "smart" && canSmart && p.synced && !echoOut && !keyShort && m.phrases !== false && !(ov && ov.len)) {
      const r = phrasePlan(a, b, aRate, endPt, m);
      if (r) {
        const barA = (4 * 60) / ta.bpm;
        p.len = (r.n * barA) / aRate;
        p.at = r.at;
        p.nextStart = r.nextStart;
        p.phrased = { iBar: r.iBar, jBar: r.jBar, n: r.n };
        p.lyricA = r.why.includes("right after the last words");
        p.lyricB = r.why.includes("its singing comes in as the mix ends");
        p.notes.push(...r.why);
        p.bassSwap = m.bassSwap;
        p.filter = m.filter;
        p.echo = m.echo;
        p.style = "smart";
        return p;
      }
    }
    // No longer than 40% of either song (lyric mixes may use more of a long intro).
    const playA = (endPt - (m.trim && ta.startSound ? ta.startSound : 0)) / aRate;
    const playB = ((tb.endSound || b.dur) - nextStart) / (p.rate || 1);
    const lyricMode = m.lyrics && (ta.vocalOut != null || tb.vocalIn != null);
    len = clamp(len, 1, Math.max(1, Math.min(playA, playB) * (lyricMode ? 0.6 : 0.4)));
    const smart = style === "smart";
    const barA = ta.bpm ? (4 * 60) / ta.bpm : 0, gA = ta.grid || 0;
    const barB = tb.bpm ? (4 * 60) / tb.bpm : 0, gB = tb.grid || 0;
    const firstBarB = (t) => (smart && barB ? gB + Math.max(0, Math.ceil((t - gB) / barB - 1e-6)) * barB : t);
    let at = endPt - len * aRate;
    let lyricA = false, lyricB = false;
    if (lyricMode) {
      // The new song: start it `len` before its singing, so the words arrive as the old song leaves.
      // Only an early first word counts: singing that starts minutes in would skip the song's start.
      const vinOk = tb.vocalIn != null && tb.vocalIn <= Math.max(90, 0.3 * (tb.duration || b.dur || 0));
      if (vinOk && tb.vocalIn > nextStart + 2) {
        let vin = tb.vocalIn;
        if (smart && barB) vin = gB + Math.round((vin - gB) / barB) * barB;
        let st = vin - len * p.rate;
        if (smart && barB) st = gB + Math.floor((st - gB) / barB + 1e-6) * barB;
        const minSt = firstBarB(nextStart);
        if (st < minSt) {
          // A short intro: a shorter mix that still ends as the singing starts.
          st = minSt;
          const room = (vin - st) / p.rate;
          if (room >= Math.min(len, smart && barA ? barA * 2 : 4)) { len = room; p.notes.push("short intro, so a shorter mix"); }
          else p.notes.push("its singing starts right away");
        } else len = (vin - st) / p.rate;
        nextStart = Math.max(0, st);
        lyricB = true;
      } else if (tb.vocalIn == null && tb.vocalOut == null && tb.vx) p.notes.push("next song has no singing");
      // This song: leave on the first bar after its last words.
      // Only late last words count: a song whose singing ends in its first half keeps playing.
      const voutOk = ta.vocalOut != null && ta.vocalOut >= 0.5 * endPt;
      if (voutOk && m.leave === "lyrics" && ta.vocalOut < endPt - 2) {
        let t0 = ta.vocalOut + 0.3;
        if (smart && barA) t0 = gA + Math.ceil((t0 - gA) / barA - 1e-6) * barA;
        if (t0 + len * aRate > endPt) {
          t0 = endPt - len * aRate;
          if (smart && barA) t0 = gA + Math.floor((t0 - gA) / barA) * barA;
          p.notes.push("mix starts under the last words");
        }
        at = t0;
        lyricA = true;
      }
    }
    if (!lyricA) {
      if (m.mixPoint === "outro" && ta.outroStart && ta.outroStart < endPt && ta.outroStart > endPt - len * aRate * 2.5) at = Math.min(ta.outroStart, endPt - len * aRate);
      if (smart && barA) { const snapped = gA + Math.floor((at - gA) / barA) * barA; if (snapped > 0) at = snapped; }
    }
    if (smart && !lyricB) {
      // The next song comes in on a downbeat.
      if (m.entry === "beat" || m.entry === "intro") {
        let ns = firstBarB(nextStart);
        if (m.entry === "intro" && tb.introEnd) {
          // Its intro plays under our outro; the body arrives as we leave.
          ns = Math.max(ns, firstBarB(tb.introEnd - len * p.rate));
        }
        nextStart = Math.max(0, ns);
      }
    } else if (!smart && !lyricB && m.entry === "intro" && tb.introEnd) {
      nextStart = Math.max(nextStart, tb.introEnd - len);
    }
    // Two voices at once sound messy: end the mix before they meet.
    if (m.noClash && ta.vocals && tb.vocals) {
      const sings = (segs, t) => segs.some((v) => t >= v[0] && t < v[1]);
      for (let tau = 0; tau < len; tau += 0.25) {
        const wA = 1 - tau / len;
        if (wA > 0.25 && sings(ta.vocals, at + tau * aRate) && sings(tb.vocals, nextStart + tau * p.rate)) {
          if (tau >= 2) { len = tau / 0.75; p.notes.push("shortened so the voices don't overlap"); }
          else p.notes.push("voices overlap briefly");
          break;
        }
      }
    }
    if (lyricA) p.notes.unshift("after the last words");
    if (lyricB) p.notes.push(`singing comes in as the mix ends`);
    p.lyricA = lyricA; p.lyricB = lyricB;
    p.len = len;
    p.bassSwap = smart && m.bassSwap;
    p.at = Math.max(0, at);
    p.nextStart = nextStart;
    p.filter = m.filter;
    p.echo = m.echo;
    p.style = echoOut ? "echo" : style;
    if (echoOut) { p.bassSwap = false; p.noBeat = true; }
    return p;
  };
  const fxPlan = (p, style, a, b, aRate, endPt) => {
    const ta = a.track, tb = b.track;
    const beat = ta.bpm ? 60 / (ta.bpm * aRate) : 0.5;
    p.style = style;
    p.len = style === "brake" ? clamp(beat * 4, 1.2, 3) : clamp(beat * 2, 0.8, 1.6);
    let at = endPt - p.len * aRate;
    // Start the effect on a bar line, and the next song on its first downbeat.
    if (ta.bpm && ta.analysed) { const bar = (4 * 60) / ta.bpm, g = ta.grid || 0; const sn = g + Math.floor((at - g) / bar) * bar; if (sn > 0) at = sn; }
    p.at = Math.max(0, at);
    if (tb.bpm && tb.analysed) { const bar = (4 * 60) / tb.bpm, g = tb.grid || 0; p.nextStart = Math.max(0, g + Math.max(0, Math.ceil((p.nextStart - g) / bar - 1e-6)) * bar); }
    p.outLen = p.len; p.gap = 0; p.inLen = 0;
    return p;
  };
  // Volume at point x (0..1) of a fade: dir > 0 coming in, < 0 going out.
  const curveVal = (kind, dir, x) => {
    const t = dir > 0 ? x : 1 - x; // gain "amount in"
    if (kind === "linear") return t;
    if (kind === "scurve") return t * t * (3 - 2 * t);
    if (kind === "quick") return dir > 0 ? Math.sqrt(t) : t * t;
    // Like a DJ: the new song rises in the first half, the old one stays
    // until the bass swaps halfway, then fades away.
    if (kind === "dj") return dir > 0 ? (x < 0.45 ? Math.sin(((x / 0.45) * Math.PI) / 2) : 1) : (x < 0.5 ? 1 : Math.cos((((x - 0.5) / 0.5) * Math.PI) / 2));
    return Math.sin((t * Math.PI) / 2);
  };
  const curveArr = (kind, dir, n = 256) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = curveVal(kind, dir, i / (n - 1));
    return a;
  };
  // Starts the transition from `a` (playing) into `b` (prepared).
  const beginTransition = (p, quick) => {
    const a = curSlot(), b = otherSlot();
    const t0 = ac.currentTime + 0.03;
    let late = Math.max(0, spos(a) - p.at) / a.rate;
    // Started late (a seek past the mix point): keep the beat phase only, so
    // the next song doesn't start far into itself, and fit what's left of A.
    if (p.style === "smart" && a.track.bpm && late > 0) late %= (4 * 60) / (a.track.bpm * a.rate);
    else if (p.style !== "smart") late = 0;
    if (p.len && p.style !== "fade" && p.style !== "gapless" && p.style !== "cut") {
      const left = (p.endPt - spos(a)) / a.rate;
      if (p.len > left) p = { ...p, len: Math.max(1, left) };
    }
    b.rate = p.rate || 1;
    b.pitch = p.pitch || 0;
    send(b, { type: "rate", v: b.rate });
    send(b, { type: "pitch", v: Math.pow(2, b.pitch / 12) });
    let ns = p.nextStart + late * b.rate;
    // Curves can't start at the same instant as another change.
    resetSlotFx(b, t0 - 0.02);
    if (p.style !== "gapless" && p.style !== "cut") {
      // Silent from this instant: "play" goes now, the fade-in starts at t0.
      b.n.fade.gain.cancelScheduledValues(ac.currentTime);
      b.n.fade.gain.setValueAtTime(0, ac.currentTime);
    }
    a.n.fade.gain.cancelScheduledValues(t0 - 0.01);
    a.n.fade.gain.setValueAtTime(1, t0 - 0.01);
    if (p.style === "gapless" || p.style === "cut") {
      seekSlot(b, ns);
      send(b, { type: "play" });
      b.rep = { pos: ns, t: ac.currentTime, playing: true };
      send(a, { type: "pause" });
      a.rep.playing = false;
      swapToNext();
      return;
    }
    if (p.style === "fade") {
      a.n.fade.gain.setValueCurveAtTime(curveArr("linear", -1), t0, p.outLen);
      trans = { p, t0, a, b, end: t0 + p.outLen + p.gap + p.inLen, fadeStartsAt: t0 + p.outLen + p.gap, bStarted: false };
      renderNowPlaying();
      return;
    }
    if (FX.has(p.style)) {
      // Like a turntable: no key lock, the record itself slows or turns back.
      send(a, { type: "keylock", v: false });
      if (p.style === "spin") {
        a.n.fade.gain.setValueAtTime(1, t0 + p.len * 0.3);
        a.n.fade.gain.linearRampToValueAtTime(0, t0 + p.len);
      } else {
        a.n.fade.gain.setValueAtTime(1, t0 + p.len * 0.7);
        a.n.fade.gain.linearRampToValueAtTime(0, t0 + p.len);
      }
      trans = { p, t0, a, b, end: t0 + p.len + 0.05, fadeStartsAt: t0 + p.len, bStarted: false, fx: p.style, rate0: a.rate };
      renderNowPlaying();
      return;
    }
    seekSlot(b, ns);
    b.n.fade.gain.setValueAtTime(0, t0 - 0.01);
    send(b, { type: "play" });
    b.rep = { pos: ns, t: ac.currentTime, playing: true };
    const len = p.len;
    if (p.style === "echo") {
      // The old song repeats on a beat-timed echo and thins out; the new one rises under it.
      const bpmA = (a.track.bpm || 120) * a.rate;
      a.n.delay.delayTime.setValueAtTime(clamp((60 / bpmA) * 0.75, 0.05, 3), t0);
      a.n.fb.gain.setValueAtTime(0.55, t0);
      a.n.echoSend.gain.setValueAtTime(0, t0);
      a.n.echoSend.gain.linearRampToValueAtTime(0.85, t0 + len * 0.3);
      a.n.echoSend.gain.setValueAtTime(0.85, t0 + len * 0.45);
      a.n.echoSend.gain.linearRampToValueAtTime(0, t0 + len * 0.5);
      a.n.fade.gain.setValueCurveAtTime(curveArr("quick", -1), t0, len * 0.45);
      a.n.hp.frequency.setValueAtTime(20, t0);
      a.n.hp.frequency.exponentialRampToValueAtTime(1500, t0 + len * 0.45);
      b.n.fade.gain.setValueAtTime(0, t0 + len * 0.3 - 0.01);
      b.n.fade.gain.setValueCurveAtTime(curveArr("quick", 1), t0 + len * 0.3, len * 0.7);
      trans = { p, t0, a, b, end: t0 + len, quick };
      renderNowPlaying();
      return;
    }
    a.n.fade.gain.setValueCurveAtTime(curveArr(p.curve, -1), t0, len);
    b.n.fade.gain.setValueCurveAtTime(curveArr(p.curve, 1), t0, len);
    if (p.bassSwap) {
      const mid = t0 + len / 2;
      b.n.lo.gain.setValueAtTime(-26, t0);
      b.n.lo.gain.setValueAtTime(-26, mid - 0.2);
      b.n.lo.gain.linearRampToValueAtTime(0, mid + 0.4);
      a.n.lo.gain.setValueAtTime(0, mid - 0.2);
      a.n.lo.gain.linearRampToValueAtTime(-26, mid + 0.4);
    }
    if (p.filter) {
      a.n.hp.frequency.setValueAtTime(20, t0);
      a.n.hp.frequency.exponentialRampToValueAtTime(1800, t0 + len);
    }
    if (p.echo && a.track.bpm) {
      a.n.delay.delayTime.setValueAtTime(clamp((60 / (a.track.bpm * a.rate)) * 0.75, 0.05, 3), t0);
      a.n.echoSend.gain.setValueAtTime(0, t0 + len * 0.55);
      a.n.echoSend.gain.linearRampToValueAtTime(0.55, t0 + len * 0.7);
      a.n.echoSend.gain.linearRampToValueAtTime(0, t0 + len);
    }
    trans = { p, t0, a, b, end: t0 + len, quick };
    renderNowPlaying();
  };
  // The new song is now the main one.
  const swapToNext = () => {
    const a = curSlot();
    cur = 1 - cur;
    const at = preparedAt();
    qi = at >= 0 ? at : nextIndex();
    nextPrepared = null;
    plan = null;
    audibleFor = 0;
    const b = curSlot();
    if (b.track) djNote(b.track);
    // Sync nudges belong to the mix only.
    for (const s of [a, b]) if (s.nudge !== 1) { s.nudge = 1; send(s, { type: "nudge", v: 1 }); }
    // Back to the song's own tempo, gently.
    if (b.rate !== 1 && prefs.mix.easeBack > 0) easing = { slot: b, from: b.rate, t0: ac.currentTime, dur: prefs.mix.easeBack };
    else if (b.rate !== 1 && prefs.mix.easeBack === 0) easing = null;
    setTimeout(() => { if (a !== curSlot() && !trans) { send(a, { type: "pause" }); a.rep.playing = false; resetSlotFx(a); } }, 400);
    nowPlayingChanged();
    prepareNext();
  };
  const finishTransition = (abort) => {
    if (!trans) return;
    const tr = trans;
    trans = null;
    if (abort) {
      for (const s of slots) resetSlotFx(s);
      return;
    }
    if ((tr.p.style === "fade" || tr.fx) && !tr.bStarted) {
      // Ended (Next, or play after pause) before the new song had started.
      const b = tr.b;
      seekSlot(b, tr.p.nextStart);
      b.n.fade.gain.cancelScheduledValues(ac.currentTime);
      b.n.fade.gain.setValueAtTime(1, ac.currentTime);
      send(b, { type: "play" });
      b.rep = { pos: tr.p.nextStart, t: ac.currentTime, playing: true };
    }
    send(tr.a, { type: "pause" });
    tr.a.rep.playing = false;
    resetSlotFx(tr.a, ac.currentTime + 0.05);
    swapToNext();
  };
  const onEnded = (s) => {
    if (s !== curSlot() || trans) return;
    // Ran out without a mix (nothing next, or still loading).
    if (nextPrepared) { beginTransition({ ...plan, style: "cut", nextStart: plan ? plan.nextStart : 0 }); return; }
    const ni = nextIndex();
    if (ni < 0) { playingNow = false; renderNowPlaying(); renderQueue(); return; }
    qi = ni;
    startCurrent();
  };
  // Every 25 ms: start mixes on time, keep beats together, ease tempos.
  setInterval(() => {
    if (!ac || !playingNow) return;
    const a = curSlot();
    if (trans) {
      const now = ac.currentTime;
      if (trans.fx && now < trans.fadeStartsAt) {
        const k = clamp((now - trans.t0) / trans.p.len, 0, 1);
        // Brake: the platter slows to a stop. Spinback: pulled back fast.
        const r = trans.fx === "brake" ? trans.rate0 * Math.pow(1 - k, 1.6) : k < 0.12 ? trans.rate0 - (k / 0.12) * (trans.rate0 + 3) : -3;
        trans.a.rate = r;
        send(trans.a, { type: "rate", v: Math.abs(r) < 0.01 ? 0.01 : r });
      }
      if ((trans.p.style === "fade" || trans.fx) && !trans.bStarted && now >= trans.fadeStartsAt) {
        const b = trans.b;
        seekSlot(b, trans.p.nextStart);
        b.n.fade.gain.setValueAtTime(trans.p.inLen > 0 ? 0 : 1, now);
        if (trans.p.inLen > 0) b.n.fade.gain.setValueCurveAtTime(curveArr("linear", 1), now + 0.01, trans.p.inLen);
        send(b, { type: "play" });
        b.rep = { pos: trans.p.nextStart, t: now, playing: true };
        send(a, { type: "pause" });
        a.rep.playing = false;
        trans.bStarted = true;
      }
      if (trans.p.style === "smart" && trans.p.synced) keepOnBeat(trans.a, trans.b, trans.p.beatRatio || 1);
      if (now >= trans.end) finishTransition(false);
      return;
    }
    if (easing) {
      const k = clamp((ac.currentTime - easing.t0) / easing.dur, 0, 1);
      const r = easing.from + (1 - easing.from) * (k * k * (3 - 2 * k));
      easing.slot.rate = r;
      send(easing.slot, { type: "rate", v: r });
      if (k >= 1) {
        easing = null;
        if (nextPrepared && !trans && preparedAt() >= 0) plan = makePlan(curSlot(), otherSlot(), nextPrepared.item.ov);
      }
    }
    if (!a.rep.playing || !nextPrepared || !plan) return;
    const p = spos(a);
    // "Stop after this song": no mix into the next one, a fade where it would start.
    if (sleep && sleep.mode === "song" && !sleep.fading && p >= Math.min(plan.at, plan.endPt - 3)) { sleepFade(3); return; }
    if (plan.style === "gapless" || plan.style === "cut") {
      if (p >= plan.endPt - 0.03) beginTransition(plan);
    } else if (p >= plan.at) beginTransition(plan);
  }, 25);
  // Small tempo nudges keep the incoming song on the beat during a smart mix.
  // `k` is how many of B's beats fall in one of A's (2 when B was matched at
  // double time, 0.5 at half time), so both phases are taken over A's bar.
  const keepOnBeat = (a, b, k = 1) => {
    const ta = a.track, tb = b.track;
    if (!ta.bpm || !tb.bpm) return;
    const ba = 60 / ta.bpm, bb = 60 / tb.bpm;
    const pa = (((spos(a) - (ta.grid || 0)) / ba / 4) % 1 + 1) % 1;
    const pb = (((spos(b) - (tb.grid || 0)) / bb / (4 * k)) % 1 + 1) % 1;
    let d = pa - pb;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    const err = d * 4 * k * bb;
    const n = Math.abs(err) > 0.003 ? 1 + clamp(err / 0.3, -0.015, 0.015) : 1;
    if (n !== b.nudge) { b.nudge = n; send(b, { type: "nudge", v: n }); }
  };
  window.__phase = () => {
    const a = trans ? trans.a : null, b = trans ? trans.b : null;
    if (!a || !b || !a.track.bpm || !b.track.bpm) return null;
    const ba = 60 / a.track.bpm, bb = 60 / b.track.bpm;
    const pa = (((spos(a) - (a.track.grid || 0)) / ba) % 1 + 1) % 1, pb = (((spos(b) - (b.track.grid || 0)) / bb) % 1 + 1) % 1;
    let d = pa - pb; if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
    return d * ba / a.rate;
  };

  // Transport.
  const togglePlay = async () => {
    if (!curTrack()) { const l = currentList(); if (l.length) playList(l.map((t) => t.id), 0); return; }
    await audio();
    if (ac.state !== "running") await ac.resume();
    if (playingNow) {
      for (const s of slots) if (s.rep.playing) { send(s, { type: "pause" }); s.rep = { pos: spos(s), t: ac.currentTime, playing: false }; s.wasPlaying = true; } else s.wasPlaying = false;
      playingNow = false;
      if (trans) { trans.pausedAt = ac.currentTime; }
    } else {
      const any = slots.some((s) => s.wasPlaying);
      for (const s of slots) if (s.wasPlaying || (!any && s === curSlot())) { send(s, { type: "play" }); s.rep = { ...s.rep, t: ac.currentTime, playing: true }; }
      if (trans && trans.pausedAt) {
        // Fades were scheduled in clock time: finish this mix straight away.
        finishTransition(false);
      }
      playingNow = true;
    }
    renderNowPlaying();
  };
  const learnSkip = () => {
    const s = curSlot(), t = s.track;
    if (!t || !prefs.dj.learn || !s.dur) return;
    const pos = spos(s);
    if (pos > s.dur * 0.5) return;
    call("skipped", { id: t.id }).then((nt) => tracks.set(t.id, { ...t, ...nt })).catch(() => {});
    // Skipped soon after it came in: this pair didn't work.
    const prevId = djRecent[djRecent.length - 2];
    if (prevId && audibleFor < 40 && djRecent[djRecent.length - 1] === t.id) {
      const k = `${prevId}>${t.id}`;
      prefs.dj.badPairs = [...(prefs.dj.badPairs || []).filter((x) => x !== k), k].slice(-200);
      savePrefs();
    }
  };
  const next = async () => {
    if (!queue.length) return;
    if (playingNow && !trans) learnSkip();
    if (trans) { finishTransition(false); return; }
    if (!playingNow) { const ni = nextIndex(); if (ni >= 0) { qi = ni; startCurrent(); } return; }
    if (nextPrepared && prefs.mix.skip > 0) {
      const m = prefs.mix;
      const p = { ...makePlan(curSlot(), otherSlot(), null), style: "crossfade", len: m.skip, at: spos(curSlot()), curve: "equal", bassSwap: false, filter: false, echo: false, rate: 1, pitch: 0 };
      beginTransition(p, true);
    } else {
      const ni = nextIndex();
      if (ni < 0) return;
      qi = ni;
      startCurrent();
    }
  };
  const prev = () => {
    if (!queue.length) return;
    if (spos(curSlot()) > 4 || qi === 0) { seekSlot(curSlot(), 0); return; }
    qi = Math.max(0, qi - 1);
    startCurrent();
  };
  const seekTo = (t) => {
    if (!curTrack()) return;
    if (trans) finishTransition(false);
    seekSlot(curSlot(), t);
    if (nextPrepared) plan = makePlan(curSlot(), otherSlot(), (preparedAt() >= 0 ? nextPrepared.item.ov : null));
  };
  const playNext = (ids) => {
    if (!queue.length) { playList(ids, 0, { keepOrder: true }); return; }
    // During a mix "next" means after the song that is coming in.
    const at = trans && preparedAt() >= 0 ? preparedAt() + 1 : qi + 1;
    queue.splice(at, 0, ...ids.map((id) => ({ id, ov: null })));
    toast(ids.length > 1 ? `${ids.length} songs play next.` : `"${tracks.get(ids[0]).title}" plays next.`);
    renderQueue();
    prepareNext();
  };
  const addToQueue = (ids) => {
    if (!queue.length) { playList(ids, 0, { keepOrder: true }); return; }
    queue.push(...ids.map((id) => ({ id, ov: null })));
    toast(`Added ${ids.length} song${ids.length > 1 ? "s" : ""} to Up next.`);
    renderQueue();
    if (!nextPrepared) prepareNext();
  };
  // A song counts as played after 30 seconds.
  setInterval(() => {
    if (!playingNow || !curTrack()) return;
    audibleFor += 1;
    if (audibleFor === 30) {
      const t = curTrack();
      call("played", { id: t.id }).then((nt) => { tracks.set(t.id, { ...t, ...nt }); historyList.push({ id: t.id, t: Math.floor(Date.now() / 1000) }); if (view.kind === "history") renderView(); }).catch(() => {});
    }
  }, 1000);

  // Smart order for smooth mixing.
  const mixCost = (a, b, targetE) => {
    let c = 0;
    if (a.bpm && b.bpm) c += Math.min(...[1, 2, 0.5].map((k) => Math.abs(a.bpm * k - b.bpm) / b.bpm)) * 60;
    else c += 4;
    c += (3 - keyMatch(a.camelot, b.camelot)) * 3;
    if (targetE != null && b.energy) c += Math.abs(b.energy - targetE) * 1.5;
    else if (a.energy && b.energy) c += Math.abs(a.energy - b.energy) * 0.6;
    return c;
  };
  const djOrder = (shape) => {
    if (qi < 0 || queue.length - qi < 3) { toast("Add a few more songs to Up next first."); return; }
    // During a mix the song coming in stays next, and the order starts from it.
    const inc = trans && preparedAt() >= 0 ? nextPrepared.item : null;
    const head = [...queue.slice(0, qi + 1), ...(inc ? [inc] : [])];
    const rest = queue.slice(qi + 1).filter((x) => x !== inc);
    const first = tracks.get((inc || queue[qi]).id);
    const restT = rest.map((q) => tracks.get(q.id)).filter(Boolean);
    const ctx = djCtx();
    // Versions of the song playing now go too.
    const pool = prefs.dj.skipVersions ? restT.filter((t) => !isOtherVersion(t.id, [first.id, ...djRecent])) : restT;
    const octx = { ...ctx, startE: first.energy, dj: { ...prefs.dj, energy: shape } };
    const apply = (ids) => {
      // The queue may have moved on while a long order was worked out.
      if (queue[qi] !== head[qi] || (inc && preparedAt() < 0)) { toast("Up next changed, so DJ order stopped. Try it again."); return; }
      finishOrder(ids, head, rest);
    };
    if (pool.length < 1500) { apply(window.SmartDJ.order(first, pool, octx)); return; }
    // A long queue is ordered in the background.
    toast(`Putting ${pool.length} songs in DJ order…`);
    const w = new Worker("djworker.js");
    const { fam: _f, tracksById: _t, badPairs, ...rest2 } = octx;
    w.onmessage = (e) => { w.terminate(); apply(e.data); };
    w.onerror = () => { w.terminate(); toast("DJ order didn't work this time."); };
    w.postMessage({ first, rest: pool, all: [...tracks.values()], ctx: { ...rest2, badPairs: [...badPairs] } });
  };
  const finishOrder = (ids, head, rest) => {
    // Songs the order couldn't place (none expected) keep their place at the end.
    const placed = new Set(ids);
    const leftover = prefs.dj.skipVersions ? [] : rest.filter((q) => !placed.has(q.id));
    const byId = new Map(rest.map((q) => [q.id, q]));
    // Anything queued while a long order was worked out goes after it.
    const known = new Set([...head, ...rest]);
    const added = queue.slice(qi + 1).filter((x) => !known.has(x));
    const ordered = [...ids.map((id) => byId.get(id) || { id, ov: null }), ...leftover];
    const dropped = rest.length - ordered.length;
    queue = [...head, ...ordered, ...added];
    toast(`Up next is in DJ order: tempos, keys and energy flow, artists spaced out${dropped > 0 ? `, ${dropped} extra version${dropped > 1 ? "s" : ""} of the same songs left out` : ""}.`);
    renderQueue();
    prepareNext();
  };

  // Sleep timer.
  let sleep = null;
  const setSleep = (mode) => {
    if (sleep && sleep.timer) clearTimeout(sleep.timer);
    sleep = null;
    $("sleepBtn").setAttribute("aria-pressed", "false");
    if (mode === "off") { toast("Sleep timer off."); return; }
    if (typeof mode === "number") {
      sleep = { mode, until: Date.now() + mode * 60000, timer: setTimeout(sleepNow, mode * 60000) };
      toast(`Music fades out in ${mode} minutes.`);
    } else { sleep = { mode }; toast(mode === "song" ? "Music stops after this song." : "Music stops at the end of Up next."); }
    $("sleepBtn").setAttribute("aria-pressed", "true");
  };
  // Fades the music out over `secs` and pauses (sleep "after this song").
  const sleepFade = (secs) => {
    sleep.fading = true;
    const t = ac.currentTime;
    volNode.gain.cancelScheduledValues(t);
    volNode.gain.setValueAtTime(volNode.gain.value, t);
    volNode.gain.linearRampToValueAtTime(0, t + secs);
    setTimeout(() => {
      sleep = null;
      $("sleepBtn").setAttribute("aria-pressed", "false");
      if (playingNow) togglePlay();
      volNode.gain.cancelScheduledValues(ac.currentTime);
      volNode.gain.setValueAtTime(prefs.volume * prefs.volume, ac.currentTime);
    }, secs * 1000 + 100);
  };
  const sleepNow = () => {
    sleep = null;
    $("sleepBtn").setAttribute("aria-pressed", "false");
    if (!ac || !playingNow) return;
    const t = ac.currentTime;
    volNode.gain.setTargetAtTime(0, t, 2.5);
    setTimeout(() => { if (playingNow) togglePlay(); volNode.gain.cancelScheduledValues(ac.currentTime); volNode.gain.setValueAtTime(prefs.volume * prefs.volume, ac.currentTime); }, 9000);
  };

  // ---------------------------------------------------------------- now playing UI
  let lastNowId = null;
  const nowPlayingChanged = () => {
    const t = curTrack();
    if (t && t.id !== lastNowId) {
      lastNowId = t.id;
      getWave(t.id);
      const c = songColor(t);
      document.documentElement.style.setProperty("--song", c);
      $("npbg").style.backgroundImage = t.cover ? `url(cover/${t.id})` : `linear-gradient(120deg, ${c}, ${hashColor(t.title)})`;
      $("fsbg").style.backgroundImage = $("npbg").style.backgroundImage;
      $("npArt").replaceChildren(art(t, t.album || t.title, 78));
      $("fsArt").replaceChildren(art(t, t.album || t.title, 180));
      if ("mediaSession" in navigator) {
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || "", album: t.album || "" }); } catch (_) { /* not supported */ }
      }
    }
    renderNowPlaying();
    renderQueue();
    if (view.kind === "songs") renderRows(true);
  };
  const mixSummary = () => {
    const m = prefs.mix;
    const pre = MIX_PRESETS[m.preset];
    if (m.style === "smart") return `${pre && m.preset !== "custom" ? pre.name : "Smart DJ"} · ${m.bars} bars`;
    if (m.style === "crossfade") return `${pre && m.preset !== "custom" ? pre.name : "Crossfade"} · ${m.seconds} s`;
    return STYLE_NAMES[m.style];
  };
  const renderNowPlaying = () => {
    const t = curTrack();
    $("npTitle").textContent = t ? t.title : "Nothing playing";
    $("npSub").textContent = t ? [t.artist, t.album, t.year].filter(Boolean).join("  ·  ") || baseName(dirOf(t.path)) : "Double-click a song to start. Fusion Music mixes each song into the next.";
    $("fsTitle").textContent = t ? t.title : "";
    $("fsSub").textContent = t ? [t.artist, t.album].filter(Boolean).join("  ·  ") : "";
    $("playIcon").innerHTML = playingNow ? '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>' : '<path d="M8 5v14l11-7z"/>';
    $("playBtn").setAttribute("aria-label", playingNow ? "Pause" : "Play");
    $("loveBtn").classList.toggle("on", !!(t && t.loved));
    $("shuffleBtn").setAttribute("aria-pressed", String(prefs.shuffle));
    $("repeatBtn").dataset.mode = prefs.repeat;
    $("mixChip").replaceChildren(svgIcon(ICONS.mix), document.createTextNode(mixSummary()));
    $("mixChip").querySelector("svg").setAttribute("style", "width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2");
    const nx = preparedAt() >= 0 ? tracks.get(nextPrepared.item.id) : null;
    const nEl = $("npNext");
    nEl.replaceChildren();
    if (trans) nEl.append(h("span", { class: "mixing", text: `Mixing into ${trans.b.track.title}` }), ` · ${STYLE_NAMES[trans.p.style]}`);
    else if (nx && plan) {
      const qd = nextPrepared.item.dj;
      nEl.append("Next: ", h("b", { text: nx.title }), nx.artist ? ` by ${nx.artist}` : "");
      // Why the DJ chose it comes first; the mix details after.
      if (qd && prefs.dj.why && qd.why.length) nEl.append(h("span", { class: "djwhy", text: ` · DJ picked it: ${qd.why.join(", ")}` }));
      nEl.append(` · ${STYLE_NAMES[plan.style]}${plan.len ? ` ${Math.round(plan.len)} s` : ""}${plan.rate !== 1 ? `, tempo matched` : ""}${plan.notes.length ? ` (${plan.notes.join(", ")})` : ""}`);
      nEl.title = nEl.textContent;
    } else if (t && nextIndex() < 0) nEl.textContent = prefs.mix.endless ? "Smart DJ: nothing fresh left to pick" : "Last song in Up next";
    $("fsNext").textContent = nEl.textContent;
  };

  // Big waveform.
  const waveH = { S: 220, M: 300, L: 380, XL: 470 };
  const applyWaveSize = () => { document.documentElement.style.setProperty("--np-h", `${waveH[prefs.waveH] || 300}px`); };
  const WAVE_VIEWS = { decks: "Two decks", whole: "Whole song", zoom: "Zoomed in", both: "Both" };
  const WAVE_ORDER = ["decks", "whole", "zoom", "both"];
  const DECK_SPANS = [10, 20, 40, 80, 160];
  const deckSpan = () => clamp(+prefs.deckSpan || 40, 10, 160);
  const zoomSpan = () => clamp(+prefs.zoomSpan || 16, 4, 120);
  const drawBig = (c, opts = {}) => {
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = opts.bg || "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 12 * dpr);
    ctx.fill();
    const s = curSlot();
    if (!s.track) {
      ctx.fillStyle = pal.muted;
      ctx.font = `600 ${13 * dpr}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("The waveform of the song that's playing shows here", W / 2, H / 2);
      return;
    }
    const view = opts.view || prefs.waveView;
    if (view === "decks") { drawDecks(ctx, W, H, dpr); return; }
    if (view === "both") {
      const h1 = Math.round(H * 0.3), gap = Math.round(6 * dpr);
      drawPane(ctx, W, h1, 0, false, dpr, true);
      ctx.fillStyle = pal.line;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(0, h1 + gap / 2, W, Math.max(1, dpr));
      ctx.globalAlpha = 1;
      drawPane(ctx, W, H - h1 - gap, h1 + gap, true, dpr, false);
    } else drawPane(ctx, W, H, 0, view === "zoom", dpr, false);
  };
  // One waveform pane: the whole song, or a window scrolling with the playhead.
  const drawPane = (ctx, W, H, oy, zoom, dpr, mini) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, oy, W, H);
    ctx.clip();
    ctx.translate(0, oy);
    const s = curSlot();
    const t = s.track;
    const w = waveCache.get(t.id);
    const dur = s.dur || t.duration || 1;
    const pos = spos(s);
    const style = prefs.waveStyle;
    const songRgb = hexRgb(songColor(t));
    const strip = 6 * dpr; // the singing strip along the bottom
    const HW = H - (t.vocals ? strip + 2 * dpr : 0);
    const mid = HW * (style === "mirror" ? 0.62 : 0.5);
    const span = zoom ? zoomSpan() : dur; // seconds shown
    const t0 = zoom ? pos - span / 2 : 0;
    const x2t = (x) => t0 + (x / W) * span;
    const t2x = (tt) => ((tt - t0) / span) * W;
    const detail = prefs.waveDetail || "fine";
    const step = Math.max(1, Math.round(dpr * (detail === "chunky" ? 4 : detail === "normal" ? 2 : 1)));
    const barW = detail === "fine" ? step : Math.max(1, step - Math.max(1, Math.round(dpr)));
    const drawSong = (wv, sl, tr, rgb, yMid, scale, dim, alphaFn) => {
      if (!wv) return;
      const tOff = sl === s ? 0 : null;
      for (let x = 0; x < W; x += step) {
        let tt = x2t(x);
        if (tOff === null) tt = sl.__map(tt);
        if (tt == null || tt < 0 || tt > (sl.dur || tr.duration)) continue;
        const k0 = Math.floor(tt * 150), k1 = Math.floor((sl === s ? x2t(x + step) : sl.__map(x2t(x + step)) ?? tt) * 150);
        const [amp, col] = column(wv, k0, Math.max(k1, k0 + 1), rgb, style === "song" || style === "line" ? "song" : "bands");
        const hh = amp * HW * scale;
        const a = alphaFn ? alphaFn(tt) : 1;
        ctx.globalAlpha = a * (dim && tt > pos && sl === s ? 0.42 : 1);
        ctx.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
        if (style === "line") {
          ctx.fillRect(x, yMid - hh, step, Math.max(1, 2 * dpr));
          ctx.fillRect(x, yMid + hh, step, Math.max(1, 2 * dpr));
          ctx.globalAlpha *= 0.18;
          ctx.fillRect(x, yMid - hh, step, hh * 2);
        } else if (style === "mirror") {
          ctx.fillRect(x, yMid - hh, barW, hh);
          ctx.globalAlpha *= 0.35;
          ctx.fillRect(x, yMid + 2 * dpr, barW, hh * 0.55);
        } else ctx.fillRect(x, yMid - hh, barW, Math.max(1, hh * 2));
      }
      ctx.globalAlpha = 1;
    };
    // The next song, placed where it will play (during a mix, or as a preview).
    const nx = trans ? trans.b : nextPrepared && plan && plan.len && plan.style !== "fade" ? otherSlot() : null;
    const nxPlan = trans ? trans.p : plan;
    if (nx && nx.track && nxPlan) {
      let atA, startB;
      if (trans) { atA = pos - (ac.currentTime - trans.t0) * s.rate; startB = trans.p.nextStart; }
      else { atA = plan.at; startB = plan.nextStart; }
      const rb = nxPlan.rate || 1, ra = s.rate;
      nx.__map = (ta) => (ta < atA ? null : startB + ((ta - atA) / ra) * rb);
    }
    const scale = style === "mirror" ? 0.55 : zoom ? 0.44 : 0.46;
    if (zoom && trans && nx && !mini) {
      drawSong(w, s, t, songRgb, HW * 0.27, 0.22, false);
      drawSong(waveCache.get(nx.track.id), nx, nx.track, hexRgb(songColor(nx.track)), HW * 0.73, 0.22, false);
    } else {
      drawSong(w, s, t, songRgb, mid, scale, true, (tt) => (nx && nx.__map && nx.__map(tt) != null ? 0.75 : 1));
      if (nx && nx.track) {
        const nw = waveCache.get(nx.track.id);
        if (!nw) getWave(nx.track.id);
        const nrgb = hexRgb(songColor(nx.track));
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        drawSong(nw, nx, nx.track, nrgb, mid, scale * 0.85, false, () => 0.5);
        ctx.restore();
      }
    }
    // Where the singing is: this song solid, the next song (where it will play) striped.
    const vocalCol = css("--vocal") || pal.accent;
    const drawVox = (segs, map, alpha) => {
      for (const v of segs || []) {
        let x0, x1;
        if (map) {
          // Next song time -> this song's time.
          const a0 = nx.__inv(v[0]), a1 = nx.__inv(v[1]);
          if (a1 == null) continue;
          x0 = t2x(Math.max(a0 ?? 0, nx.__atA)); x1 = t2x(a1);
        } else { x0 = t2x(v[0]); x1 = t2x(v[1]); }
        if (x1 < 0 || x0 > W || x1 <= x0) continue;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = vocalCol;
        ctx.beginPath();
        ctx.roundRect(x0, H - strip, Math.max(2, x1 - x0), strip * (map ? 0.55 : 1), 3 * dpr);
        ctx.fill();
        if (zoom && !mini && x1 - x0 > 60 * dpr) {
          ctx.globalAlpha = 0.85;
          ctx.font = `700 ${9.5 * dpr}px Inter, sans-serif`;
          ctx.textAlign = "left";
          ctx.fillText(map ? "next song's singing" : "singing", Math.max(4 * dpr, x0 + 4 * dpr), H - strip - 3 * dpr);
        }
      }
      ctx.globalAlpha = 1;
    };
    if (t.vocals && prefs.showVocals !== false) {
      drawVox(t.vocals, false, 0.9);
      if (nx && nx.track && nx.track.vocals && nxPlan && nx.__map) {
        const atA = trans ? pos - (ac.currentTime - trans.t0) * s.rate : plan.at;
        const startB = trans ? trans.p.nextStart : plan.nextStart, rb = nxPlan.rate || 1;
        nx.__atA = atA;
        nx.__inv = (tb) => atA + ((tb - startB) / rb) * s.rate;
        drawVox(nx.track.vocals, true, 0.55);
      }
    }
    // Mix zone.
    if (nxPlan && (nxPlan.len || nxPlan.outLen)) {
      const a0 = trans ? pos - (ac.currentTime - trans.t0) * s.rate : nxPlan.at;
      const a1 = a0 + (nxPlan.len || nxPlan.outLen) * s.rate;
      const x0 = t2x(a0), x1 = t2x(a1);
      if (x1 > 0 && x0 < W) {
        const mixCol = css("--mixzone") || pal.accent;
        ctx.fillStyle = mixCol;
        ctx.globalAlpha = 0.12;
        ctx.fillRect(x0, 0, x1 - x0, H);
        ctx.globalAlpha = 0.9;
        ctx.fillRect(x0, 0, 2 * dpr, H);
        if (!mini || H > 50 * dpr) {
          ctx.font = `800 ${10.5 * dpr}px Inter, sans-serif`;
          ctx.textAlign = "left";
          ctx.fillText(trans ? "MIXING" : `MIX · ${nx && nx.track ? nx.track.title.slice(0, 28) : ""}${nxPlan.lyricA ? " · after the last words" : ""}`, x0 + 6 * dpr, 14 * dpr);
        }
        ctx.globalAlpha = 1;
      }
    }
    // Beat grid when zoomed.
    if (zoom && t.bpm) {
      const b = 60 / t.bpm, g = t.grid || 0;
      ctx.fillStyle = pal.ink;
      for (let k = Math.ceil((t0 - g) / b); g + k * b < t0 + span; k++) {
        const x = t2x(g + k * b);
        ctx.globalAlpha = k % 4 === 0 ? 0.35 : 0.1;
        ctx.fillRect(x, 0, k % 4 === 0 ? 2 * dpr : dpr, HW * 0.12);
      }
      ctx.globalAlpha = 1;
    }
    // Playhead.
    const xp = t2x(pos);
    ctx.shadowColor = pal.playhead;
    ctx.shadowBlur = 12 * dpr;
    ctx.fillStyle = pal.playhead;
    ctx.fillRect(xp - dpr, 0, 2 * dpr, H);
    ctx.shadowBlur = 0;
    ctx.restore();
  };
  // ---------------------------------------------------------------- two decks
  // The song playing (top) and the song coming in (bottom) on one timeline
  // that scrolls with the music: where the mix starts and ends, both volume
  // curves, both beat grids (they line up when the tempos are matched), the
  // singing, and a countdown. The whole song runs along the top.
  const DECK_LEAD = 0.25; // the playhead sits a quarter of the way across
  let shownDeckSpan = 40; // what the decks show right now (it widens for a coming mix)
  const deckOverviewH = (H, dpr) => Math.max(Math.round(26 * dpr), Math.round(H * 0.15));
  // How the next song lines up with this one, in seconds from now.
  const mixGeom = () => {
    const a = curSlot();
    if (!a.track || !ac) return null;
    if (trans) {
      const p = trans.p, b = trans.b;
      const len = p.style === "fade" ? p.outLen + p.gap + p.inLen : p.len || 0;
      const tauS = trans.t0 - ac.currentTime;
      const bPos = spos(b), bRate = b.rate || 1;
      // Before B started (a fade's gap) it waits at its start point.
      const bStartTau = p.style === "fade" || FX.has(p.style) ? (trans.fadeStartsAt - ac.currentTime) : tauS;
      return { a, b, p, len, tauS, live: true, bAt: (tau) => (tau < bStartTau ? null : b.rep.playing ? bPos + tau * bRate : p.nextStart + (tau - bStartTau) * bRate), bInv: (st) => (b.rep.playing ? (st - bPos) / bRate : bStartTau + (st - p.nextStart) / bRate), bStartTau };
    }
    if (!(preparedAt() >= 0 && plan && otherSlot().track)) return null;
    const p = plan, b = otherSlot(), ra = a.rate || 1, rb = p.rate || 1;
    const instant = p.style === "gapless" || p.style === "cut";
    const len = instant ? 0 : p.style === "fade" ? p.outLen + p.gap + p.inLen : p.len || 0;
    const tauS = ((instant ? p.endPt : p.at) - spos(a)) / ra;
    const bStartTau = p.style === "fade" ? tauS + p.outLen + p.gap : FX.has(p.style) ? tauS + p.len : tauS;
    return { a, b, p, len, tauS, live: false, bAt: (tau) => (tau < bStartTau ? null : p.nextStart + (tau - bStartTau) * rb), bInv: (st) => bStartTau + (st - p.nextStart) / rb, bStartTau };
  };
  // Each song's volume at `tau` seconds from now.
  const deckGain = (g, which, tau) => {
    if (!g) return which === "a" ? 1 : 0;
    const p = g.p, u = g.len > 0 ? (tau - g.tauS) / g.len : tau >= g.tauS ? 1 : 0;
    const st = p.style;
    if (which === "a") {
      if (u <= 0) return 1;
      if (u >= 1) return 0;
      if (st === "fade") return Math.max(0, 1 - (tau - g.tauS) / p.outLen);
      if (st === "echo") return u < 0.45 ? curveVal("quick", -1, u / 0.45) : 0;
      if (st === "brake") return u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      if (st === "spin") return u < 0.3 ? 1 : 1 - (u - 0.3) / 0.7;
      return curveVal(p.curve, -1, u);
    }
    if (tau < g.bStartTau) return 0;
    if (u >= 1) return 1;
    if (st === "fade") return p.inLen > 0 ? Math.min(1, (tau - g.bStartTau) / p.inLen) : 1;
    if (st === "echo") return u < 0.3 ? 0 : curveVal("quick", 1, (u - 0.3) / 0.7);
    if (FX.has(st)) return 1;
    return curveVal(p.curve, 1, u);
  };
  const drawDecks = (ctx, W, H, dpr) => {
    const oh = deckOverviewH(H, dpr), gap = Math.round(6 * dpr);
    drawPane(ctx, W, oh, 0, false, dpr, true);
    const a = curSlot(), ta = a.track;
    const g = mixGeom();
    // As the mix comes closer the view widens so both songs fit (up to two
    // minutes); further off, the next song shows as a preview.
    const need = g ? (g.tauS + Math.max(g.len, 4) + 3) / (1 - DECK_LEAD) : 0;
    const span = g && need > deckSpan() && need <= 120 ? need : deckSpan(), tau0 = -DECK_LEAD * span;
    const preview = g && !g.live && need > span;
    shownDeckSpan = span;
    const x2tau = (x) => tau0 + (x / W) * span;
    const tau2x = (tau) => ((tau - tau0) / span) * W;
    const laneH = Math.floor((H - oh - gap * 2) / 2);
    const yA = oh + gap, yB = yA + laneH + gap;
    const posA = spos(a), ra = a.rate || 1;
    const detail = prefs.waveDetail || "fine";
    const step = Math.max(1, Math.round(dpr * (detail === "chunky" ? 4 : detail === "normal" ? 2 : 1)));
    const barW = detail === "fine" ? step : Math.max(1, step - Math.max(1, Math.round(dpr)));
    const styleSong = prefs.waveStyle === "song" || prefs.waveStyle === "line";
    const font = (w, px) => `${w} ${px * dpr}px Inter, sans-serif`;
    // Mix zone behind both lanes.
    const mixCol = css("--mixzone") || pal.accent;
    if (g) {
      const x0 = tau2x(g.tauS), x1 = tau2x(g.tauS + Math.max(g.len, 0.05));
      if (x1 > 0 && x0 < W) {
        ctx.fillStyle = mixCol;
        ctx.globalAlpha = 0.1;
        ctx.fillRect(x0, yA, x1 - x0, laneH * 2 + gap);
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x0, yA, 2 * dpr, laneH * 2 + gap);
        if (g.len > 0) { ctx.globalAlpha = 0.4; ctx.fillRect(x1 - dpr, yA, dpr, laneH * 2 + gap); }
        ctx.globalAlpha = 1;
      }
    }
    // One lane: a song's waveform where it plays, faded by its volume.
    const lane = (sl, tr, y, at, inv, which) => {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(0, y, W, laneH, 8 * dpr); ctx.clip();
      const rgb = hexRgb(songColor(tr));
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(0, y, W, laneH);
      ctx.globalAlpha = 1;
      const w = waveCache.get(tr.id);
      if (!w) getWave(tr.id);
      const strip = tr.vocals && prefs.showVocals !== false ? 5 * dpr : 0;
      const mid = y + (laneH - strip) / 2, amp0 = (laneH - strip) * 0.46;
      const dur = sl.dur || tr.duration || 0;
      if (w) {
        for (let x = 0; x < W; x += step) {
          const tau = x2tau(x), st = at(tau);
          if (st == null || st < 0 || st > dur) continue;
          const st2 = at(x2tau(x + step)) ?? st;
          const [amp, col] = column(w, Math.floor(Math.min(st, st2) * 150), Math.floor(Math.max(st, st2) * 150) + 1, rgb, styleSong ? "song" : "bands");
          const gn = deckGain(g, which, tau);
          ctx.globalAlpha = (tau < 0 ? 0.55 : 1) * (0.38 + 0.62 * gn);
          ctx.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
          const hh = Math.max(dpr * 0.5, amp * amp0);
          ctx.fillRect(x, mid - hh, barW, hh * 2);
        }
        ctx.globalAlpha = 1;
      }
      // Beats: the bar lines of both songs line up when they're in sync.
      if (tr.bpm && tr.analysed) {
        const b = 60 / tr.bpm, gr = tr.grid || 0;
        const s0 = Math.min(at(tau0) ?? Infinity, at(Math.max(tau0, g && which === "b" ? g.bStartTau : tau0)) ?? Infinity);
        const s1 = Math.min(at(tau0 + span) ?? -1, dur);
        if (isFinite(s0) && s1 >= 0) {
          ctx.fillStyle = pal.ink;
          for (let k = Math.ceil((s0 - gr) / b); gr + k * b <= s1; k++) {
            const x = tau2x(inv(gr + k * b));
            if (x < 0 || x > W) continue;
            const bar = ((k % 4) + 4) % 4 === 0;
            ctx.globalAlpha = bar ? 0.5 : 0.16;
            const tl = bar ? laneH * 0.16 : laneH * 0.07;
            ctx.fillRect(x - (bar ? dpr : dpr / 2), y, bar ? 2 * dpr : dpr, tl);
            ctx.fillRect(x - (bar ? dpr : dpr / 2), y + laneH - strip - tl, bar ? 2 * dpr : dpr, tl);
          }
          ctx.globalAlpha = 1;
        }
      }
      // Phrases: a line every 8 bars, where the song changes section.
      const ph = songPhrases(tr);
      if (ph && tr.bpm) {
        const bar = (4 * 60) / tr.bpm, gr = tr.grid || 0, P = 8;
        const s0 = at(Math.max(tau0, g && which === "b" ? g.bStartTau : tau0)), s1 = Math.min(at(tau0 + span) ?? -1, dur);
        if (s0 != null && s1 >= 0) {
          ctx.fillStyle = mixCol;
          for (let k = Math.ceil((s0 - gr) / bar); gr + k * bar <= s1; k++) {
            if ((((k - ph.phrase.offset) % P) + P) % P) continue;
            const x = tau2x(inv(gr + k * bar));
            if (x < 0 || x > W) continue;
            ctx.globalAlpha = 0.55;
            ctx.fillRect(x - dpr, y, 2 * dpr, laneH - strip);
            ctx.globalAlpha = 0.9;
            ctx.font = font(800, 8.5); ctx.textAlign = "left";
            ctx.fillText(String(Math.floor((k - ph.phrase.offset) / P) + 1), x + 3 * dpr, y + laneH - strip - 4 * dpr);
          }
          ctx.globalAlpha = 1;
        }
      }
      // Singing.
      if (strip) {
        ctx.fillStyle = css("--vocal") || pal.accent;
        ctx.globalAlpha = which === "a" ? 0.9 : 0.75;
        for (const v of tr.vocals) {
          const x0 = tau2x(inv(v[0])), x1 = tau2x(inv(v[1]));
          if (x1 < 0 || x0 > W || x1 <= x0) continue;
          ctx.beginPath(); ctx.roundRect(x0, y + laneH - strip, Math.max(2, x1 - x0), strip, 2 * dpr); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      // Its volume through the mix, as a line.
      if (g) {
        ctx.strokeStyle = which === "a" ? pal.ink : `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        const top = y + laneH * 0.12, bot = y + laneH - strip - laneH * 0.06;
        let first = true;
        for (let x = Math.max(0, tau2x(g.tauS - 2)); x <= Math.min(W, tau2x(g.tauS + g.len + 2)); x += 2 * dpr) {
          const yy = bot - deckGain(g, which, x2tau(x)) * (bot - top);
          first ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
          first = false;
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      const rate = which === "a" ? ra : g ? (g.live ? g.b.rate : g.p.rate) || 1 : 1;
      laneLabel(tr, y, which === "a" ? (trans ? "OUT" : "NOW") : trans ? "IN" : "NEXT", rate, rgb);
    };
    // Label: which deck, the song, its tempo as it plays, its key.
    const laneLabel = (tr, y, tag, rate, rgb) => {
      const bpmTxt = tr.bpm ? (Math.abs(rate - 1) > 0.0005 ? `${Math.round(tr.bpm)} → ${(tr.bpm * rate).toFixed(1)} BPM` : `${Math.round(tr.bpm)} BPM`) : "";
      const info = [bpmTxt, tr.camelot].filter(Boolean).join(" · ");
      ctx.font = font(800, 10);
      const tw = ctx.measureText(tag).width;
      ctx.font = font(700, 11.5);
      const title = tr.title.length > 46 ? `${tr.title.slice(0, 45)}…` : tr.title;
      const nw = ctx.measureText(title).width;
      ctx.font = font(500, 10.5);
      const iw = info ? ctx.measureText(info).width + 10 * dpr : 0;
      const bx = 8 * dpr, by = y + 6 * dpr, bh = 18 * dpr;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath(); ctx.roundRect(bx, by, tw + nw + iw + 26 * dpr, bh, 6 * dpr); ctx.fill();
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      ctx.beginPath(); ctx.roundRect(bx + 3 * dpr, by + 3 * dpr, tw + 8 * dpr, bh - 6 * dpr, 4 * dpr); ctx.fill();
      ctx.textBaseline = "middle"; ctx.textAlign = "left";
      ctx.fillStyle = "#0b0f17"; ctx.font = font(800, 10);
      ctx.fillText(tag, bx + 7 * dpr, by + bh / 2 + 0.5 * dpr);
      ctx.fillStyle = "#ffffff"; ctx.font = font(700, 11.5);
      ctx.fillText(title, bx + tw + 17 * dpr, by + bh / 2 + 0.5 * dpr);
      if (info) { ctx.fillStyle = "rgba(255,255,255,0.72)"; ctx.font = font(500, 10.5); ctx.fillText(info, bx + tw + nw + 25 * dpr, by + bh / 2 + 0.5 * dpr); }
      ctx.textBaseline = "alphabetic";
    };
    // The next song when its mix is still minutes away: all of it, with the
    // part that will play in the mix lit up, and when it comes in.
    const previewLane = (g, y) => {
      const tr = g.b.track, rgb = hexRgb(songColor(tr));
      const w = waveCache.get(tr.id);
      if (!w) getWave(tr.id);
      ctx.save();
      ctx.beginPath(); ctx.roundRect(0, y, W, laneH, 8 * dpr); ctx.clip();
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; ctx.globalAlpha = 0.07; ctx.fillRect(0, y, W, laneH); ctx.globalAlpha = 1;
      const dur = g.b.dur || tr.duration || 1;
      const m0 = g.p.nextStart, m1 = g.p.nextStart + (g.len || 0) * (g.p.rate || 1);
      const mid = y + laneH / 2 + 6 * dpr, amp0 = laneH * 0.36;
      if (w) {
        const n = w.length / 3;
        for (let x = 0; x < W; x += step) {
          const st = (x / W) * dur;
          const [amp, col] = column(w, Math.floor((x / W) * n), Math.floor(((x + step) / W) * n), rgb, styleSong ? "song" : "bands");
          ctx.globalAlpha = st >= m0 && st <= Math.max(m1, m0 + 1) ? 1 : 0.4;
          ctx.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
          const hh = Math.max(dpr * 0.5, amp * amp0);
          ctx.fillRect(x, mid - hh, barW, hh * 2);
        }
      }
      const x0 = (m0 / dur) * W, x1 = (Math.max(m1, m0 + 1) / dur) * W;
      ctx.globalAlpha = 0.14; ctx.fillStyle = mixCol; ctx.fillRect(x0, y, x1 - x0, laneH);
      ctx.globalAlpha = 0.9; ctx.fillRect(x0, y, 2 * dpr, laneH);
      ctx.globalAlpha = 1;
      ctx.restore();
      const txt = `${(STYLE_NAMES[g.p.style] || "Mix").toUpperCase()} IN ${fmt(g.tauS)}`;
      ctx.font = font(800, 10.5);
      const tw = ctx.measureText(txt).width;
      const lx = clamp(x0 + 6 * dpr, 6 * dpr, W - tw - 18 * dpr), ly = y + laneH - 24 * dpr;
      ctx.fillStyle = mixCol;
      ctx.beginPath(); ctx.roundRect(lx, ly, tw + 12 * dpr, 18 * dpr, 9 * dpr); ctx.fill();
      ctx.fillStyle = "#0b0f17"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(txt, lx + 6 * dpr, ly + 9.5 * dpr);
      ctx.textBaseline = "alphabetic";
      laneLabel(tr, y, "NEXT", g.p.rate || 1, rgb);
    };
    lane(a, ta, yA, (tau) => posA + tau * ra, (st) => (st - posA) / ra, "a");
    if (preview && g.b.track) previewLane(g, yB);
    else if (g && g.b.track) lane(g.b, g.b.track, yB, g.bAt, g.bInv, "b");
    else {
      ctx.fillStyle = pal.sunk; ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.roundRect(0, yB, W, laneH, 8 * dpr); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = pal.muted; ctx.font = font(600, 12); ctx.textAlign = "center";
      const msg = preparedAt() >= 0 || (nextIndex() >= 0 && !plan) ? "Getting the next song ready…" : prefs.mix.endless ? "The Smart DJ picks the next song as this one plays" : "Nothing next in Up next";
      ctx.fillText(msg, W / 2, yB + laneH / 2 + 4 * dpr);
    }
    // Mix label and countdown, and the bass swap.
    if (g && !preview) {
      const x0 = tau2x(g.tauS);
      const name = STYLE_NAMES[g.p.style] || "Mix";
      const txt = g.tauS > 0 ? `${name.toUpperCase()} IN ${fmt(g.tauS)}` : `${name.toUpperCase()} · ${Math.max(0, Math.ceil(g.tauS + g.len))} s LEFT`;
      ctx.font = font(800, 10.5);
      const tw = ctx.measureText(txt).width;
      const lx = clamp(x0 + 6 * dpr, 6 * dpr, W - tw - 18 * dpr);
      const ly = yB - gap / 2 - 9 * dpr;
      ctx.fillStyle = mixCol;
      ctx.beginPath(); ctx.roundRect(lx, ly, tw + 12 * dpr, 18 * dpr, 9 * dpr); ctx.fill();
      ctx.fillStyle = "#0b0f17"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(txt, lx + 6 * dpr, ly + 9 * dpr + 0.5 * dpr);
      ctx.textBaseline = "alphabetic";
      if (x0 > W) {
        // The mix is further ahead than the window shows.
        ctx.fillStyle = mixCol; ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.moveTo(W - 4 * dpr, yB + laneH / 2); ctx.lineTo(W - 14 * dpr, yB + laneH / 2 - 8 * dpr); ctx.lineTo(W - 14 * dpr, yB + laneH / 2 + 8 * dpr); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (g.p.bassSwap && g.len > 0) {
        const xm = tau2x(g.tauS + g.len / 2);
        if (xm > 0 && xm < W) {
          ctx.strokeStyle = pal.ink; ctx.globalAlpha = 0.55; ctx.lineWidth = dpr; ctx.setLineDash([4 * dpr, 4 * dpr]);
          ctx.beginPath(); ctx.moveTo(xm, yA); ctx.lineTo(xm, yB + laneH); ctx.stroke(); ctx.setLineDash([]);
          ctx.globalAlpha = 0.8; ctx.fillStyle = pal.ink; ctx.font = font(700, 9.5); ctx.textAlign = "center";
          ctx.fillText("BASS SWAP", xm, yA + laneH * 0.2 + 12 * dpr);
          ctx.globalAlpha = 1;
        }
      }
    }
    // Playhead across both decks.
    const xp = tau2x(0);
    ctx.shadowColor = pal.playhead; ctx.shadowBlur = 12 * dpr; ctx.fillStyle = pal.playhead;
    ctx.fillRect(xp - dpr, yA, 2 * dpr, laneH * 2 + gap);
    ctx.shadowBlur = 0;
  };
  // Where a click lands: [zoomed?, fraction across, decks lane?].
  const wavePoint = (e, c, view) => {
    const r = c.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (view === "decks") return [false, x, y * r.height * (window.devicePixelRatio || 1) > deckOverviewH(r.height * (window.devicePixelRatio || 1), window.devicePixelRatio || 1)];
    const zoom = view === "zoom" || (view === "both" && y > 0.3);
    return [zoom, x, false];
  };
  const clickWave = (e) => {
    const s = curSlot();
    if (!s.track) return;
    const [zoom, x, deck] = wavePoint(e, $("bigwave"), prefs.waveView);
    if (deck) seekTo(spos(s) + (-DECK_LEAD * shownDeckSpan + x * shownDeckSpan) * (s.rate || 1));
    else if (zoom) seekTo(spos(s) + (x - 0.5) * zoomSpan());
    else seekTo(x * (s.dur || 1));
  };
  $("bigwave").addEventListener("click", clickWave);
  $("bigwave").addEventListener("mousemove", (e) => {
    const s = curSlot();
    if (!s.track) return;
    const [zoom, x, deck] = wavePoint(e, $("bigwave"), prefs.waveView);
    $("bigwave").title = deck ? `Go to ${fmt(spos(s) + (-DECK_LEAD * shownDeckSpan + x * shownDeckSpan) * (s.rate || 1))}` : zoom ? `Go to ${fmt(spos(s) + (x - 0.5) * zoomSpan())}` : `Go to ${fmt(x * (s.dur || 1))}`;
  });
  // Mouse wheel over a zoomed view zooms it.
  $("bigwave").addEventListener("wheel", (e) => {
    if (prefs.waveView === "whole") return;
    e.preventDefault();
    if (prefs.waveView === "decks") {
      const i = DECK_SPANS.indexOf(deckSpan());
      prefs.deckSpan = DECK_SPANS[clamp((i < 0 ? 2 : i) + (e.deltaY > 0 ? 1 : -1), 0, DECK_SPANS.length - 1)];
      savePrefs();
      return;
    }
    const spans = [4, 8, 16, 32, 64];
    const i = spans.indexOf(zoomSpan());
    prefs.zoomSpan = spans[clamp((i < 0 ? 2 : i) + (e.deltaY > 0 ? 1 : -1), 0, spans.length - 1)];
    savePrefs();
  }, { passive: false });
  const showWaveMode = () => { $("waveMode").textContent = WAVE_VIEWS[prefs.waveView] || "Whole song"; };
  $("waveMode").addEventListener("click", () => { prefs.waveView = WAVE_ORDER[(WAVE_ORDER.indexOf(prefs.waveView) + 1) % WAVE_ORDER.length]; showWaveMode(); savePrefs(); });

  // Frame loop: waveforms, times, visualizer.
  let fsOpen = false;
  const frame = (now) => {
    requestAnimationFrame(frame);
    try {
      if (!pal) return;
      drawBig($("bigwave"));
      const s = curSlot();
      if (s.track) {
        const p = spos(s), d = s.dur || s.track.duration || 0;
        $("tPos").textContent = fmt(p);
        $("tRem").textContent = `-${fmt((d - p) / s.rate)}`;
        if (trans) $("tMix").textContent = `Mixing: ${Math.max(0, Math.ceil(trans.end - ac.currentTime))} s`;
        else if (plan && nextPrepared && playingNow) { const left = (plan.at - p) / s.rate; $("tMix").textContent = left < 60 && left > 0 ? `Mix in ${Math.ceil(left)} s` : ""; }
        else $("tMix").textContent = "";
      }
      if (fsOpen) { drawBig($("fswave"), { view: prefs.fsView || "decks", bg: "rgba(0,0,0,0.25)" }); window.Viz.ring($("fsviz"), analyser, songColor(curTrack()), now); }
    } catch (e) { if (!frame.warned) { frame.warned = true; console.warn(e); } }
  };

  // ---------------------------------------------------------------- views
  let view = { kind: "songs", src: "all", title: "All songs" };
  let list = []; // songs in the current table
  let selected = new Set();
  let anchor = null;
  const COLS = {
    color: { w: "18px", label: "", sort: null },
    love: { w: "30px", label: "", sort: "loved" },
    wave: { w: "104px", label: "Wave", sort: null },
    title: { w: "minmax(160px, 2fr)", label: "Title", sort: "title" },
    artist: { w: "minmax(110px, 1.4fr)", label: "Artist", sort: "artist" },
    album: { w: "minmax(100px, 1.3fr)", label: "Album", sort: "album" },
    genre: { w: "minmax(80px, 1fr)", label: "Genre", sort: "genre" },
    year: { w: "56px", label: "Year", sort: "year" },
    time: { w: "60px", label: "Time", sort: "duration" },
    bpm: { w: "54px", label: "BPM", sort: "bpm" },
    key: { w: "56px", label: "Key", sort: "key" },
    energy: { w: "62px", label: "Energy", sort: "energy" },
    plays: { w: "54px", label: "Plays", sort: "plays" },
    rating: { w: "80px", label: "Rating", sort: "rating" },
    added: { w: "92px", label: "Added", sort: "added" },
    folder: { w: "minmax(100px, 1.2fr)", label: "Folder", sort: "path" },
  };
  const COL_NAMES = { color: "Colour", love: "Loved", wave: "Waveform", title: "Title", artist: "Artist", album: "Album", genre: "Genre", year: "Year", time: "Time", bpm: "BPM", key: "Key", energy: "Energy", plays: "Plays", rating: "Rating", added: "Added", folder: "Folder" };
  const cols = () => prefs.columns.filter((c) => COLS[c] && (c !== "wave" || prefs.thumbs));
  const ROW_H = () => (prefs.compact ? 32 : 40);
  const currentList = () => list;

  // ---------------------------------------------------------------- folder tree
  // The folders the music came from, as they are on disk: each music folder
  // (and the folder of any song added on its own) with its sub-folders.
  const underDir = (p, r) => { const a = p.toLowerCase(), b = r.toLowerCase().replace(/[\\/]+$/, ""); return a === b || (a.startsWith(b) && /[\\/]/.test(a[b.length])); };
  let ftCache = null;
  const folderTree = () => {
    if (ftCache && ftCache.size === tracks.size && ftCache.folders === folders && ftCache.loose === looseFiles) return ftCache;
    const roots = folders.slice();
    for (const d of new Set(looseFiles.map(dirOf))) if (!roots.some((r) => underDir(d, r))) roots.push(d);
    const nodes = new Map(); // lower-case dir -> {dir, n, here, kids:Set(lower-case)}
    const node = (d) => { const k = d.toLowerCase(); let x = nodes.get(k); if (!x) nodes.set(k, (x = { dir: d, n: 0, here: 0, kids: new Set() })); return x; };
    for (const t of tracks.values()) {
      let d = dirOf(t.path);
      const root = roots.find((r) => underDir(d, r));
      if (!root) continue;
      node(d).here++;
      while (true) {
        node(d).n++;
        if (d.toLowerCase() === root.toLowerCase().replace(/[\\/]+$/, "")) break;
        const parent = dirOf(d);
        if (!parent || parent === d) break;
        node(parent).kids.add(d.toLowerCase());
        d = parent;
      }
    }
    ftCache = { roots: roots.filter((r) => nodes.has(r.toLowerCase().replace(/[\\/]+$/, ""))).map((r) => r.replace(/[\\/]+$/, "")), nodes, size: tracks.size, folders, loose: looseFiles };
    return ftCache;
  };
  const kidsOf = (nd) => [...nd.kids].map((k) => folderTree().nodes.get(k)).filter(Boolean).sort((a, b) => numCollator.compare(baseName(a.dir), baseName(b.dir)));
  const openFolder = (dir) => { $("search").value = ""; view = { kind: "songs", src: `dir:${dir}`, title: baseName(dir) || dir, dir }; selected.clear(); buildSide(); renderView(); };

  const sideItem = (key, label, icon, count, onclick, extra = {}) => {
    const b = h("button", { type: "button", class: "src", "aria-current": String(view.src === key) }, [icon ? svgIcon(ICONS[icon]) : extra.dot ? h("span", { class: "dotc", style: { background: extra.dot } }) : null, h("span", { class: "nm", text: label }), count != null ? h("small", { text: String(count) }) : null]);
    b.addEventListener("click", onclick);
    return b;
  };
  const buildSide = () => {
    const all = [...tracks.values()];
    const now = Date.now() / 1000;
    const go = (v) => () => { $("search").value = ""; view = v; selected.clear(); buildSide(); renderView(); };
    const kids = [
      h("h5", { text: "Library" }),
      sideItem("all", "Songs", "songs", all.length, go({ kind: "songs", src: "all", title: "All songs" })),
      sideItem("albums", "Albums", "albums", null, go({ kind: "albums", src: "albums" })),
      sideItem("artists", "Artists", "artists", null, go({ kind: "artists", src: "artists" })),
      sideItem("genres", "Genres", "genres", null, go({ kind: "genres", src: "genres" })),
      sideItem("folders", "Folders & storage", "folders", null, go({ kind: "folders", src: "folders" })),
      sideItem("insights", "Insights", "insights", null, go({ kind: "insights", src: "insights" })),
      sideItem("harmonic", "Harmonic mixing", "wheel", null, go({ kind: "harmonic", src: "harmonic" })),
      h("h5", { text: "Collections" }),
      sideItem("recent", "Recently added", "recent", all.filter((t) => now - (t.added || 0) < 30 * 86400).length, go({ kind: "songs", src: "recent", title: "Recently added" })),
      sideItem("loved", "Loved", "loved", all.filter((t) => t.loved).length, go({ kind: "songs", src: "loved", title: "Loved songs" })),
      sideItem("top", "Most played", "top", null, go({ kind: "songs", src: "top", title: "Most played" })),
      sideItem("history", "History", "history", null, go({ kind: "history", src: "history" })),
      sideItem("dupes", "Duplicates & versions", "dupes", null, go({ kind: "dupes", src: "dupes" })),
    ];
    // Music folders, browsable like File Explorer (added last, below the playlists).
    const folderKids = [];
    const ft = folderTree();
    if (ft.roots.length) {
      folderKids.push(h("h5", { text: "Music folders" }));
      const openSet = new Set(prefs.sideOpen || []);
      const folderEl = (nd, depth) => {
        const sub = kidsOf(nd);
        const isOpen = openSet.has(nd.dir.toLowerCase());
        const tw = h("span", { class: "tw", text: sub.length ? (isOpen ? "▾" : "▸") : "", title: sub.length ? (isOpen ? "Hide sub-folders" : "Show sub-folders") : "" });
        const b = h("button", { type: "button", class: "src fsrc", "aria-current": String(view.src === `dir:${nd.dir}`), "aria-expanded": sub.length ? String(isOpen) : null, title: nd.dir, style: { paddingLeft: `${4 + depth * 12}px` } }, [tw, svgIcon(ICONS.folders), h("span", { class: "nm", text: depth === 0 ? baseName(nd.dir) || nd.dir : baseName(nd.dir) }), h("small", { text: String(nd.n) })]);
        b.addEventListener("click", (e) => {
          if (e.target === tw && sub.length) {
            isOpen ? openSet.delete(nd.dir.toLowerCase()) : openSet.add(nd.dir.toLowerCase());
            prefs.sideOpen = [...openSet].slice(-200);
            savePrefs();
            buildSide();
            return;
          }
          openFolder(nd.dir);
        });
        const out = [b];
        if (isOpen) for (const k of sub) out.push(...folderEl(k, depth + 1));
        return out;
      };
      for (const r of ft.roots) folderKids.push(...folderEl(ft.nodes.get(r.toLowerCase()), 0));
    }
    const tagged = Object.keys(TAGS).filter((c) => all.some((t) => t.color === c));
    if (tagged.length) {
      kids.push(h("h5", { text: "Colours" }));
      for (const c of tagged) kids.push(sideItem(`tag:${c}`, TAG_NAMES[c], null, all.filter((t) => t.color === c).length, go({ kind: "songs", src: `tag:${c}`, title: `${TAG_NAMES[c]} songs` }), { dot: TAGS[c] }));
    }
    const addPl = h("button", { type: "button", text: "+", title: "New playlist" });
    addPl.addEventListener("click", () => { const name = prompt("Name the new playlist"); if (name) call("crate", { op: "create", name, ids: [...selected] }).then((c) => { playlists = c; buildSide(); }).catch((e) => toast(e.message)); });
    const addSmart = h("button", { type: "button", text: "✦", title: "New smart playlist" });
    // Ready-made lists from what the app has heard in each song.
    const quick = (base, rules) => { const name = uniqueName(base); return call("crate", { op: "smart", name, rules }).then((c) => { playlists = c; buildSide(); toast(`Made "${name}": ${smartSongs(rules).length} songs right now, more as songs are analysed.`); }).catch((e) => toast(e.message)); };
    addSmart.addEventListener("click", (e) => menu([
      { label: "New smart playlist…", fn: () => openSmart(null) },
      { sub: "Ready-made, from how songs sound" },
      { label: "Focus: no singing", fn: () => quick("Focus", { singing: "none", enMax: 6 }) },
      { label: "Workout: 125 to 150 BPM, high energy", fn: () => quick("Workout", { bpmMin: 125, bpmMax: 150, enMin: 7 }) },
      { label: "Dinner: calm, little singing", fn: () => quick("Dinner", { enMax: 5, singing: "little" }) },
      { label: "Singalongs", fn: () => quick("Singalongs", { singing: "lots", enMin: 5 }) },
      { label: "Easy to mix: long intros", fn: () => quick("Easy to mix", { intro: 30 }) },
    ], e.clientX, e.clientY));
    const imp = h("button", { type: "button", text: "↓", title: "Import a playlist (M3U)" });
    imp.addEventListener("click", () => call("m3u_import").then((r) => { if (r) { playlists = r.crates; buildSide(); toast(`Imported "${r.name}": ${r.found} songs${r.missing ? `, ${r.missing} not in your library` : ""}.`); } }).catch((e) => toast(e.message)));
    kids.push(h("h5", { "data-drop": "newpl", title: "Drop music files here to make a new playlist" }, [h("span", { text: "Playlists" }), h("span", { class: "hb" }, [addPl, addSmart, imp])]));
    for (const p of playlists) {
      const b = sideItem(`pl:${p.name}`, p.name, p.rules ? "smart" : "list", p.rules ? smartSongs(p.rules).length : p.ids.length, go({ kind: "songs", src: `pl:${p.name}`, title: p.name, playlist: p.name }));
      if (!p.rules) {
        b.dataset.pl = p.name;
        b.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/fmp-ids")) { e.preventDefault(); b.classList.add("drop"); } });
        b.addEventListener("dragleave", () => b.classList.remove("drop"));
        b.addEventListener("drop", (e) => { e.preventDefault(); b.classList.remove("drop"); addToPlaylist(p.name, JSON.parse(e.dataTransfer.getData("text/fmp-ids") || "[]")); });
      }
      b.addEventListener("contextmenu", (e) => { e.preventDefault(); playlistMenu(p, e.clientX, e.clientY); });
      kids.push(b);
    }
    if (!playlists.length) kids.push(h("p", { class: "muted small", style: { margin: "2px 9px" }, text: "Make playlists with +, smart ones with ✦, or drag songs onto one. Drop music files from your computer here to make a playlist of them." , "data-drop": "newpl" }));
    $("side").replaceChildren(...kids, ...folderKids);
  };
  const addToPlaylist = (name, ids) => call("crate", { op: "add", name, ids }).then((c) => { playlists = c; buildSide(); toast(`Added to ${name}.`); if (view.playlist === name) renderView(); }).catch((e) => toast(e.message));

  // Smart playlist rules.
  const smartSongs = (r) => {
    const now = Date.now() / 1000;
    let s = [...tracks.values()].filter((t) => {
      if (r.text && !`${t.title} ${t.artist} ${t.album || ""} ${t.genre || ""}`.toLowerCase().includes(r.text.toLowerCase())) return false;
      if (r.genre && !(t.genre || "").toLowerCase().includes(r.genre.toLowerCase())) return false;
      if (r.bpmMin && !(t.bpm >= r.bpmMin)) return false;
      if (r.bpmMax && !(t.bpm <= r.bpmMax)) return false;
      if (r.enMin && !(t.energy >= r.enMin)) return false;
      if (r.enMax && !(t.energy <= r.enMax)) return false;
      if (r.rating && !((t.rating || 0) >= r.rating)) return false;
      if (r.added && !(now - (t.added || 0) <= r.added * 86400)) return false;
      if (r.played === "never" && t.plays) return false;
      if (r.played === "often" && !((t.plays || 0) >= 5)) return false;
      if (r.color && t.color !== r.color) return false;
      if (r.loved === "yes" && !t.loved) return false;
      // From the singing map: lists nobody else can make.
      if (r.singing) {
        if (!t.vx) return false; // not listened to yet
        const sung = (t.vocals || []).reduce((a, v) => a + (v[1] - v[0]), 0) / Math.max(1, t.duration || 1);
        if (r.singing === "none" && sung > 0.02) return false;
        if (r.singing === "little" && sung > 0.2) return false;
        if (r.singing === "lots" && sung < 0.4) return false;
      }
      if (r.intro && !(t.vx && (t.vocalIn == null ? (t.duration || 0) > r.intro : t.vocalIn - (t.startSound || 0) >= r.intro))) return false;
      return true;
    });
    if (r.limit) s = s.sort((a, b) => (b.plays || 0) - (a.plays || 0) || (b.added || 0) - (a.added || 0)).slice(0, r.limit);
    return s;
  };

  const sortList = (arr, key, dir) => {
    const camKey = (c) => { const p = parseCam(c); return p ? p[0] * 2 + (p[1] === "B" ? 1 : 0) : 999; };
    return arr.sort((a, b) => {
      let x, y;
      if (key === "key") { x = camKey(a.camelot); y = camKey(b.camelot); }
      else if (key === "loved") { x = a.loved ? 1 : 0; y = b.loved ? 1 : 0; }
      else { x = a[key] ?? ""; y = b[key] ?? ""; }
      if (typeof x === "string" || typeof y === "string") return dir * collator.compare(String(x), String(y));
      return dir * ((x || 0) - (y || 0));
    });
  };
  const searchMatch = (t, q) => q.every((tok) => `${t.title} ${t.artist || ""} ${t.album || ""} ${t.genre || ""} ${t.year || ""} ${t.camelot || ""} ${t.path}`.toLowerCase().includes(tok));
  const songsFor = (v) => {
    const all = [...tracks.values()];
    const now = Date.now() / 1000;
    let s, ordered = false;
    if (v.src === "recent") s = all.filter((t) => now - (t.added || 0) < 30 * 86400);
    else if (v.src === "loved") s = all.filter((t) => t.loved);
    else if (v.src === "top") { s = all.filter((t) => t.plays).sort((a, b) => b.plays - a.plays).slice(0, 100); ordered = true; }
    else if (v.src.startsWith("tag:")) s = all.filter((t) => t.color === v.src.slice(4));
    else if (v.dir) {
      // A folder: its songs (and its sub-folders' unless "only this folder"),
      // in the order they sit on disk, sub-folder by sub-folder.
      const d = v.dir.toLowerCase();
      s = all.filter((t) => (prefs.folderOnly ? dirOf(t.path).toLowerCase() === d : underDir(dirOf(t.path), v.dir))).sort((a, b) => numCollator.compare(a.path, b.path));
      ordered = true;
    }
    else if (v.src.startsWith("pl:")) {
      const p = playlists.find((x) => x.name === v.src.slice(3));
      s = !p ? [] : p.rules ? smartSongs(p.rules) : p.ids.map((id) => tracks.get(id)).filter(Boolean);
      ordered = !!p && !p.rules;
    } else if (v.ids) { s = v.ids.map((id) => tracks.get(id)).filter(Boolean); ordered = true; }
    else s = all;
    const q = $("search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (q.length) s = s.filter((t) => searchMatch(t, q));
    const so = prefs.sort[v.src] || (ordered ? null : { key: v.src === "recent" ? "added" : "artist", dir: v.src === "recent" ? -1 : 1 });
    if (so) s = sortList(s.slice(), so.key, so.dir);
    return s;
  };

  const viewHead = (title, sub, artEl, actions = []) => {
    const vh = $("viewhead");
    vh.replaceChildren(...[artEl ? h("div", { class: "vart" }, [artEl]) : null, h("div", { class: "vt" }, [h("h2", { text: title }), h("div", { class: "vsub", text: sub || "" })]), h("div", { class: "vacts" }, actions)].filter(Boolean));
  };
  const btn = (text, onclick, cls = "ghost sm", title) => h("button", { type: "button", class: cls, text, onclick, title });

  const renderView = () => {
    const v = view;
    const el = $("view");
    el.className = "view";
    el.onscroll = null;
    if (v.kind === "songs") return renderSongs();
    if (v.kind === "albums") return renderAlbums();
    if (v.kind === "artists") return renderArtists();
    if (v.kind === "genres") return renderGenres();
    if (v.kind === "folders") return renderFolders();
    if (v.kind === "insights") return renderInsights();
    if (v.kind === "history") return renderHistory();
    if (v.kind === "dupes") return renderDupes();
    if (v.kind === "harmonic" && HUI) return HUI.render();
  };

  // Songs table.
  const renderSongs = () => {
    const v = view;
    list = songsFor(v);
    const total = list.reduce((s, t) => s + (t.duration || 0), 0);
    const ids = () => list.map((t) => t.id);
    const acts = [
      btn("Play", () => playList(ids(), 0, { keepOrder: !prefs.shuffle }), "primary sm"),
      btn("Shuffle", () => { const a = ids(); const s = Math.floor(Math.random() * a.length); prefs.shuffle = true; savePrefs(); playList(a, s); }),
      btn("DJ order", () => { playList(ids(), 0, { keepOrder: true }).then(() => djOrder("steady")); }, "ghost sm", "Play in an order where tempos and keys flow into each other"),
    ];
    const pl = v.playlist && playlists.find((p) => p.name === v.playlist);
    if (pl) {
      acts.push(btn("Export", () => call("m3u_export", { name: pl.name, ids: ids() }).then((p) => p && toast(`Saved ${baseName(p)}`)).catch((e) => toast(e.message)), "ghost sm", "Save as an M3U playlist file"));
      if (pl.rules) acts.push(btn("Edit rules", () => openSmart(pl)));
      acts.push(btn("…", (e) => playlistMenu(pl, e.clientX, e.clientY)));
    }
    const artEl = v.album ? art(v.album.cover || v.album.songs[0], v.album.name, 54) : null;
    if (v.dir) acts.push(btn(prefs.folderOnly ? "Include sub-folders" : "Only this folder", () => { prefs.folderOnly = !prefs.folderOnly; savePrefs(); renderSongs(); }, "ghost sm", "Show the songs right in this folder, or also those in its sub-folders"));
    viewHead(v.title, `${list.length} song${list.length === 1 ? "" : "s"} · ${fmtLong(total)}${v.sub ? ` · ${v.sub}` : ""}`, artEl, acts);
    if (v.dir) {
      // Where this folder is (each part opens that folder), and what's inside.
      const ft = folderTree();
      const root = ft.roots.find((r) => underDir(v.dir, r)) || v.dir;
      const parts = [];
      for (let d = v.dir; ; d = dirOf(d)) { parts.unshift(d); if (d.toLowerCase() === root.toLowerCase() || dirOf(d) === d || !dirOf(d)) break; }
      const crumbs = h("nav", { class: "crumbs", "aria-label": "Folder path" });
      parts.forEach((d, i) => {
        if (i) crumbs.appendChild(h("span", { class: "sep", text: "›" }));
        crumbs.appendChild(i === parts.length - 1 ? h("b", { text: i === 0 ? d : baseName(d), title: d }) : h("button", { type: "button", text: i === 0 ? d : baseName(d), title: d, onclick: () => openFolder(d) }));
      });
      const nd = ft.nodes.get(v.dir.toLowerCase());
      const sub = nd ? kidsOf(nd) : [];
      const chips = sub.length ? h("div", { class: "fchips" }, sub.map((k) => h("button", { type: "button", class: "fchip", title: k.dir, onclick: () => openFolder(k.dir) }, [svgIcon(ICONS.folders), h("span", { text: baseName(k.dir) }), h("small", { text: String(k.n) })]))) : null;
      $("viewhead").querySelector(".vt").append(...[crumbs, chips].filter(Boolean));
    }
    const el = $("view");
    el.className = "view tablev";
    const cs = cols();
    const tmpl = cs.map((c) => COLS[c].w).join(" ");
    const so = prefs.sort[v.src];
    const head = h("div", { class: "thead", style: { gridTemplateColumns: tmpl } }, cs.map((c) => {
      const d = COLS[c];
      if (!d.sort) return h("span");
      const b = h("button", { type: "button", text: d.label });
      if (so && so.key === d.sort) b.setAttribute("aria-sort", so.dir > 0 ? "ascending" : "descending");
      b.addEventListener("click", () => {
        const curS = prefs.sort[v.src];
        prefs.sort[v.src] = curS && curS.key === d.sort ? (curS.dir > 0 ? { key: d.sort, dir: -1 } : null) : { key: d.sort, dir: ["rating", "plays", "added", "energy", "loved"].includes(d.sort) ? -1 : 1 };
        if (!prefs.sort[v.src]) delete prefs.sort[v.src];
        savePrefs();
        renderSongs();
      });
      return b;
    }));
    const rows = h("div", { class: "rows", id: "rows", tabindex: "0", "aria-label": "Songs" }, [h("div", { class: "spacer2", id: "spacer2", style: { height: `${list.length * ROW_H()}px` } })]);
    el.replaceChildren(head, rows);
    if (!list.length) rows.appendChild(h("div", { class: "listempty", text: $("search").value ? "No songs match your search." : tracks.size ? "No songs here yet." : "Add your music folders to get started." }));
    rows.addEventListener("scroll", () => renderRows());
    wireRows(rows);
    rowCache.clear();
    renderRows(true);
  };
  const rowCache = new Map();
  const renderRows = (force) => {
    const box = $("rows");
    if (!box) return;
    const RH = ROW_H();
    const top = box.scrollTop, hh = box.clientHeight || 600;
    const first = Math.max(0, Math.floor(top / RH) - 4), last = Math.min(list.length, Math.ceil((top + hh) / RH) + 4);
    if (force) { rowCache.forEach((r) => r.remove()); rowCache.clear(); }
    const want = new Set();
    for (let i = first; i < last; i++) {
      const t = list[i];
      const key = `${i}:${t.id}`;
      want.add(key);
      let r = rowCache.get(key);
      if (!r) { r = makeRow(t, i); rowCache.set(key, r); box.appendChild(r); }
      else fillRowState(r, t);
    }
    for (const [k, r] of rowCache) if (!want.has(k)) { r.remove(); rowCache.delete(k); }
  };
  const makeRow = (t, i) => {
    const cs = cols();
    const r = h("div", { class: "trow", draggable: "true", style: { top: `${i * ROW_H()}px`, height: `${ROW_H()}px`, gridTemplateColumns: cs.map((c) => COLS[c].w).join(" ") } });
    r.dataset.id = t.id;
    r.dataset.i = i;
    r.style.setProperty("--song", songColor(t));
    for (const c of cs) {
      const s = h("span", { class: `c-${c}` });
      if (c === "color") s.appendChild(h("i", { class: "cbar" }));
      else if (c === "love") { s.appendChild(svgIcon(ICONS.loved)); s.title = "Love"; }
      else if (c === "wave") { const cv = h("canvas"); s.appendChild(cv); if (t.analysed) thumb(cv, t); }
      else if (c === "title") s.textContent = t.title;
      else if (c === "artist") s.textContent = t.artist || "";
      else if (c === "album") s.textContent = t.album || "";
      else if (c === "genre") s.textContent = t.genre || "";
      else if (c === "year") s.textContent = t.year || "";
      else if (c === "time") { s.textContent = t.duration ? fmt(t.duration) : ""; s.classList.add("num"); }
      else if (c === "bpm") { s.classList.add("num"); if (t.bpm) s.textContent = Math.round(t.bpm); else s.appendChild(h("span", { class: "pending", text: t.error ? "!" : "…" })); }
      else if (c === "key") { if (t.camelot) s.appendChild(h("span", { class: "kcell", text: t.camelot, title: keyName(t.camelot), style: { background: camColor(t.camelot) } })); }
      else if (c === "energy") { if (t.energy) { s.appendChild(h("span", { style: { display: "inline-block", width: `${t.energy * 5}px`, height: "6px", borderRadius: "3px", background: energyColor(t.energy) } })); s.title = `Energy ${t.energy}/10`; } }
      else if (c === "plays") { s.textContent = t.plays || ""; s.classList.add("num"); }
      else if (c === "rating") { s.classList.add("stars"); s.append(h("b", { text: "★".repeat(t.rating || 0) }), "☆".repeat(5 - (t.rating || 0))); }
      else if (c === "added") s.textContent = t.added ? new Date(t.added * 1000).toLocaleDateString() : "";
      else if (c === "folder") { s.textContent = baseName(dirOf(t.path)); s.title = dirOf(t.path); }
      r.appendChild(s);
    }
    fillRowState(r, t);
    return r;
  };
  const fillRowState = (r, t) => {
    r.classList.toggle("sel", selected.has(t.id));
    const isNow = curTrack() && curTrack().id === t.id;
    r.classList.toggle("now", !!isNow);
    const tc = r.querySelector(".c-title");
    if (tc) {
      const ind = tc.querySelector(".playing-ind");
      if (isNow && playingNow && !ind) tc.prepend(h("span", { class: "playing-ind" }, [h("i"), h("i"), h("i")]));
      if ((!isNow || !playingNow) && ind) ind.remove();
    }
    const lv = r.querySelector(".c-love");
    if (lv) lv.classList.toggle("on", !!t.loved);
  };
  const rowOf = (e) => e.target.closest(".trow");
  const wireRows = (box) => {
    box.addEventListener("click", (e) => {
      const r = rowOf(e);
      if (!r) return;
      const id = r.dataset.id, i = +r.dataset.i, t = tracks.get(id);
      if (e.target.closest(".c-love")) { setLoved(t, !t.loved); return; }
      if (e.target.closest(".c-rating")) {
        const rr = e.target.closest(".c-rating").getBoundingClientRect();
        const stars = clamp(Math.ceil(((e.clientX - rr.left - 6) / 70) * 5), 0, 5);
        update(t, { rating: t.rating === stars ? 0 : stars });
        return;
      }
      if (e.shiftKey && anchor != null) { const a = Math.min(anchor, i), b = Math.max(anchor, i); selected = new Set(list.slice(a, b + 1).map((x) => x.id)); }
      else if (e.ctrlKey) { selected.has(id) ? selected.delete(id) : selected.add(id); anchor = i; }
      else { selected = new Set([id]); anchor = i; }
      renderRows();
    });
    box.addEventListener("dblclick", (e) => { const r = rowOf(e); if (r) playList(list.map((t) => t.id), +r.dataset.i); });
    box.addEventListener("contextmenu", (e) => {
      const r = rowOf(e);
      if (!r) return;
      e.preventDefault();
      if (!selected.has(r.dataset.id)) { selected = new Set([r.dataset.id]); anchor = +r.dataset.i; renderRows(); }
      songMenu([...selected], e.clientX, e.clientY);
    });
    box.addEventListener("dragstart", (e) => {
      const r = rowOf(e);
      if (!r) return;
      const ids = selected.has(r.dataset.id) ? [...selected] : [r.dataset.id];
      e.dataTransfer.setData("text/fmp-ids", JSON.stringify(ids));
      if (view.playlist) e.dataTransfer.setData("text/fmp-from", r.dataset.id);
    });
    // Reorder within a playlist.
    box.addEventListener("dragover", (e) => { if (view.playlist && e.dataTransfer.types.includes("text/fmp-from")) e.preventDefault(); });
    box.addEventListener("drop", (e) => {
      if (!view.playlist) return;
      const from = e.dataTransfer.getData("text/fmp-from");
      const r = rowOf(e);
      if (from === "" || !r) return;
      e.preventDefault();
      const pl = playlists.find((p) => p.name === view.playlist);
      if (!pl || pl.rules || prefs.sort[view.src]) { toast("Turn off column sorting to reorder."); return; }
      // By song, not by row: a search or a missing file makes rows and the
      // playlist's own positions differ.
      const ids = pl.ids.slice();
      const fi = ids.indexOf(from), ti = ids.indexOf(r.dataset.id);
      if (fi < 0 || ti < 0 || fi === ti) return;
      const [m] = ids.splice(fi, 1);
      ids.splice(ti, 0, m);
      call("crate", { op: "order", name: pl.name, ids }).then((c) => { playlists = c; renderSongs(); });
    });
    box.addEventListener("keydown", (e) => {
      if (!list.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const n = clamp((anchor ?? -1) + (e.key === "ArrowDown" ? 1 : -1), 0, list.length - 1);
        anchor = n;
        selected = new Set([list[n].id]);
        const RH = ROW_H();
        if (n * RH < box.scrollTop) box.scrollTop = n * RH;
        if ((n + 1) * RH > box.scrollTop + box.clientHeight) box.scrollTop = (n + 1) * RH - box.clientHeight;
        renderRows();
      } else if (e.key === "Enter" && anchor != null) { e.preventDefault(); e.stopPropagation(); if (e.ctrlKey) playNext([...selected]); else playList(list.map((t) => t.id), anchor); }
      else if (e.key === "a" && e.ctrlKey) { e.preventDefault(); selected = new Set(list.map((t) => t.id)); renderRows(); }
      else if (e.key === "Delete" && view.playlist && selected.size) {
        const pl = playlists.find((p) => p.name === view.playlist);
        if (pl && !pl.rules) call("crate", { op: "remove", name: pl.name, ids: [...selected] }).then((c) => { playlists = c; selected.clear(); buildSide(); renderSongs(); toast("Removed from the playlist."); });
      }
    });
  };

  const update = (t, patch) => call("update", { id: t.id, patch }).then((nt) => { tracks.set(t.id, { ...t, ...nt }); refreshAfterEdit(); return nt; }).catch((e) => toast(e.message));
  const setLoved = (t, on) => update(t, { loved: on });
  const refreshAfterEdit = () => {
    for (const s of slots) if (s.track && tracks.has(s.track.id)) s.track = tracks.get(s.track.id);
    if (view.kind === "songs") { list = songsFor(view); renderRows(true); }
    renderNowPlaying();
    buildSide();
  };

  // Album / artist / genre grids.
  const playIcon = () => { const s = svgIcon('<path d="M8 5v14l11-7z"/>'); return h("span", { class: "playover" }, [s]); };
  const card = (title, sub, artEl, color, onopen, onplay, round) => {
    const c = h("button", { type: "button", class: `card${round ? " round" : ""}`, style: { "--song": color } }, [h("div", { class: "art" }, [artEl, playIcon()]), h("b", { text: title }), h("span", { text: sub })]);
    c.style.setProperty("--song", color);
    c.addEventListener("click", (e) => { if (e.target.closest(".playover")) onplay(); else onopen(); });
    return c;
  };
  const renderAlbums = () => {
    const { albums } = groups();
    const q = $("search").value.trim().toLowerCase();
    let as = [...albums.values()].filter((a) => !q || `${a.name} ${a.artist}`.toLowerCase().includes(q));
    as.sort((a, b) => collator.compare(a.name, b.name));
    viewHead("Albums", `${as.length} albums`);
    const g = h("div", { class: "grid" }, as.map((a) => card(a.name, [a.artist, a.year].filter(Boolean).join(" · ") || `${a.songs.length} songs`, art(a.cover || a.songs[0], a.name, 168), songColor(a.songs[0]),
      () => { view = { kind: "songs", src: `album:${a.key}`, title: a.name, ids: a.songs.map((s) => s.id), album: a, sub: a.artist }; renderView(); },
      () => playList(a.songs.map((s) => s.id), 0, { keepOrder: true }))));
    $("view").replaceChildren(as.length ? g : h("div", { class: "listempty", text: "No albums yet." }));
  };
  const renderArtists = () => {
    const { artists } = groups();
    const q = $("search").value.trim().toLowerCase();
    const as = [...artists.values()].filter((a) => !q || a.name.toLowerCase().includes(q)).sort((a, b) => collator.compare(a.name, b.name));
    viewHead("Artists", `${as.length} artists`);
    $("view").replaceChildren(h("div", { class: "grid" }, as.map((a) => {
      const withCover = a.songs.find((s) => s.cover);
      return card(a.name, `${a.songs.length} song${a.songs.length > 1 ? "s" : ""}`, withCover ? art(withCover, a.name, 168) : genArt(null, a.name, 168), hashColor(a.name),
        () => { view = { kind: "songs", src: `artist:${a.name}`, title: a.name, ids: a.songs.map((s) => s.id) }; renderView(); },
        () => playList(a.songs.map((s) => s.id), 0), true);
    })));
  };
  const renderGenres = () => {
    const { genres } = groups();
    const gs = [...genres.values()].sort((a, b) => b.songs.length - a.songs.length);
    viewHead("Genres", `${gs.length} genres`);
    $("view").replaceChildren(h("div", { class: "tiles" }, gs.map((g) => {
      const c = hashColor(g.name);
      const t = h("button", { type: "button", class: "tile", style: { background: `linear-gradient(135deg, ${c}, ${hashColor(g.name + "2")})` } }, [h("b", { text: g.name }), h("span", { text: `${g.songs.length} songs · ${fmtLong(g.songs.reduce((s, x) => s + (x.duration || 0), 0))}` })]);
      t.style.setProperty("--song", c);
      t.addEventListener("click", () => { view = { kind: "songs", src: `genre:${g.name}`, title: g.name, ids: g.songs.map((s) => s.id) }; renderView(); });
      return t;
    })));
  };

  // Folders and storage map.
  let folderSel = null;
  const renderFolders = () => {
    const all = [...tracks.values()];
    const roots = folders.slice();
    const under = (p, r) => { const a = p.toLowerCase(), b = r.toLowerCase().replace(/[\\/]+$/, ""); return a === b || (a.startsWith(b) && /[\\/]/.test(a[b.length])); };
    for (const d of new Set(looseFiles.map(dirOf))) if (!roots.some((r) => under(d, r))) roots.push(d);
    const tree = new Map(); // dir -> {dir, size, n, dur, kids:Set}
    const add = (dir, t) => {
      let d = dir;
      while (true) {
        if (!tree.has(d)) tree.set(d, { dir: d, size: 0, n: 0, dur: 0, kids: new Set() });
        const nd = tree.get(d);
        nd.size += t.size || 0; nd.n += 1; nd.dur += t.duration || 0;
        const root = roots.find((r) => d.toLowerCase() === r.toLowerCase());
        if (root) break;
        const parent = dirOf(d);
        if (parent === d || !parent) break;
        if (!tree.has(parent)) tree.set(parent, { dir: parent, size: 0, n: 0, dur: 0, kids: new Set() });
        tree.get(parent).kids.add(d);
        d = parent;
      }
    };
    for (const t of all) add(dirOf(t.path), t);
    const sel = folderSel && tree.has(folderSel) ? folderSel : null;
    viewHead("Folders & storage", "Where your music is kept, and how much room it takes");
    const treeEl = h("div", { class: "ftree" });
    const open = new Set(prefs.openFolders || []);
    const nodeEl = (dir, depth) => {
      const nd = tree.get(dir);
      if (!nd) return [];
      const kids = [...nd.kids].sort((a, b) => tree.get(b).size - tree.get(a).size);
      const isOpen = open.has(dir) || depth === 0;
      const b = h("button", { type: "button", class: "fnode", "aria-current": String(sel === dir), style: { paddingLeft: `${6 + depth * 14}px` } }, [
        h("span", { class: "tw", text: kids.length ? (isOpen ? "▾" : "▸") : "" }), h("span", { class: "fd", style: { background: hashColor(dir) } }),
        h("span", { class: "nm", text: depth === 0 ? dir : baseName(dir), title: dir }), h("small", { text: bytes(nd.size) })]);
      b.addEventListener("click", (e) => {
        if (e.target.classList.contains("tw") && kids.length) { isOpen ? open.delete(dir) : open.add(dir); prefs.openFolders = [...open]; savePrefs(); }
        folderSel = dir;
        renderFolders();
      });
      const out = [b];
      if (isOpen) for (const k of kids) out.push(...nodeEl(k, depth + 1));
      return out;
    };
    for (const r of roots) treeEl.append(...nodeEl(r, 0));
    if (!roots.length) treeEl.appendChild(h("p", { class: "muted small", text: "Add a music folder in Settings." }));
    const focus = sel || (roots.length === 1 ? roots[0] : null);
    const nd = focus ? tree.get(focus) : { size: all.reduce((s, t) => s + (t.size || 0), 0), n: all.length, dur: all.reduce((s, t) => s + (t.duration || 0), 0), kids: new Set(roots.filter((r) => tree.has(r))) };
    const fmts = {};
    for (const t of all) if (!focus || t.path.toLowerCase().startsWith(focus.toLowerCase())) { const e = (t.path.split(".").pop() || "").toUpperCase(); fmts[e] = (fmts[e] || 0) + 1; }
    const stats = h("div", { class: "fstats" }, [
      h("div", { class: "stat" }, [h("b", { text: String(nd.n) }), h("span", { text: "Songs" })]),
      h("div", { class: "stat" }, [h("b", { text: bytes(nd.size) }), h("span", { text: "On disk" })]),
      h("div", { class: "stat" }, [h("b", { text: fmtLong(nd.dur) }), h("span", { text: "Of music" })]),
      h("div", { class: "stat" }, [h("b", { text: Object.entries(fmts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ") || "-" }), h("span", { text: "Formats" })]),
      focus ? btn("Play this folder", () => playList(all.filter((t) => t.path.toLowerCase().startsWith(focus.toLowerCase())).map((t) => t.id), 0), "primary sm") : null,
      focus ? btn("List the songs", () => { view = { kind: "songs", src: `folder:${focus}`, title: baseName(focus), ids: all.filter((t) => t.path.toLowerCase().startsWith(focus.toLowerCase())).map((t) => t.id), sub: focus }; renderView(); }) : null,
    ]);
    const tm = h("div", { class: "treemap" });
    const items = [...nd.kids].map((d) => tree.get(d)).filter(Boolean).map((k) => ({ value: k.size, label: baseName(k.dir), sub: `${k.n} song${k.n === 1 ? "" : "s"} · ${bytes(k.size)}`, color: hashColor(k.dir), onclick: () => { folderSel = k.dir; open.add(dirOf(k.dir)); renderFolders(); } }));
    // Songs right in this folder show as one block.
    if (focus) {
      const direct = all.filter((t) => dirOf(t.path).toLowerCase() === focus.toLowerCase());
      if (direct.length) items.push({ value: direct.reduce((s, t) => s + (t.size || 0), 0), label: "Songs here", sub: `${direct.length} songs`, color: lerpHex("#3d8bff", "#7c5cff", 0.5) });
    }
    const wrap = h("div", { class: "fmain" }, [stats, tm]);
    $("view").replaceChildren(h("div", { class: "folders" }, [treeEl, wrap]));
    requestAnimationFrame(() => { window.Viz.treemap(tm, items); if (!items.length) tm.appendChild(h("p", { class: "muted", style: { padding: "20px" }, text: "No sub-folders here." })); });
  };

  // Insights.
  const renderInsights = () => {
    const all = [...tracks.values()];
    const dur = all.reduce((s, t) => s + (t.duration || 0), 0);
    const size = all.reduce((s, t) => s + (t.size || 0), 0);
    const playedSecs = all.reduce((s, t) => s + (t.plays || 0) * (t.duration || 0), 0);
    const { albums, artists, genres } = groups();
    viewHead("Insights", "Your music at a glance");
    const kpi = (v, l) => h("div", { class: "stat" }, [h("b", { text: v }), h("span", { text: l })]);
    const panel = (title, child) => h("div", { class: "panel" }, [h("h4", { text: title }), child]);
    const gC = h("canvas"), bC = h("canvas"), kC = h("canvas"), yC = h("canvas"), eC = h("canvas");
    const top = all.filter((t) => t.plays).sort((a, b) => b.plays - a.plays).slice(0, 8);
    const maxP = top[0] ? top[0].plays : 1;
    const topList = h("ul", { class: "toplist" }, top.length ? top.map((t) => h("li", { style: { "--song": songColor(t) } }, [h("span", { class: "nm", text: `${t.title}${t.artist ? ` · ${t.artist}` : ""}` }), h("span", { class: "bar", style: { width: `${(t.plays / maxP) * 90}px` } }), h("small", { text: String(t.plays) })])) : [h("li", { class: "muted", text: "Play some music and your favourites show up here." })]);
    topList.querySelectorAll("li").forEach((li) => { const c = li.style.getPropertyValue("--song"); if (c) li.style.setProperty("--song", c); });
    $("view").replaceChildren(h("div", { class: "insights" }, [
      h("div", { class: "kpis" }, [kpi(String(all.length), "Songs"), kpi(fmtLong(dur), "Of music"), kpi(bytes(size), "On disk"), kpi(String(artists.size), "Artists"), kpi(String(albums.size), "Albums"), kpi(String(genres.size), "Genres"), kpi(fmtLong(playedSecs), "Listened")]),
      panel("Genres", gC), panel("Keys (Camelot wheel)", kC), panel("Tempo (BPM)", bC), panel("Energy", eC), panel("Years", yC), panel("Most played", topList),
    ]));
    requestAnimationFrame(() => {
      const gs = [...genres.values()].sort((a, b) => b.songs.length - a.songs.length).slice(0, 10);
      window.Viz.bars(gC, gs.map((g) => ({ label: g.name, value: g.songs.length, color: hashColor(g.name) })));
      const counts = {};
      for (const t of all) if (t.camelot) counts[t.camelot] = (counts[t.camelot] || 0) + 1;
      window.Viz.wheel(kC, counts, camColor);
      const bins = [];
      for (let b = 60; b < 190; b += 10) bins.push({ label: String(b), value: all.filter((t) => t.bpm >= b && t.bpm < b + 10).length, color: energyColor(1 + ((b - 60) / 130) * 9) });
      window.Viz.columns(bC, bins, { every: 2 });
      window.Viz.columns(eC, Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: all.filter((t) => t.energy === i + 1).length, color: energyColor(i + 1) })));
      const years = all.map((t) => parseInt(t.year, 10)).filter((y) => y > 1900);
      if (years.length) {
        const d0 = Math.floor(Math.min(...years) / 10) * 10, d1 = Math.floor(Math.max(...years) / 10) * 10;
        const ds = [];
        for (let d = d0; d <= d1; d += 10) ds.push({ label: `${String(d).slice(2)}s`, value: years.filter((y) => y >= d && y < d + 10).length, color: PALETTE[(d / 10 * 5) % PALETTE.length] });
        window.Viz.columns(yC, ds);
      } else window.Viz.columns(yC, [{ label: "no years in the tags", value: 0, color: "#666" }]);
    });
  };
  const renderHistory = () => {
    const items = historyList.slice().reverse().filter((x) => tracks.has(x.id)).slice(0, 300);
    viewHead("History", `The last ${items.length} songs you played`, null, [btn("Play these again", () => playList(items.map((x) => x.id), 0, { keepOrder: true }), "primary sm")]);
    const ul = h("div", { class: "grid", style: { gridTemplateColumns: "1fr", gap: "4px" } }, items.map((x) => {
      const t = tracks.get(x.id);
      const r = h("button", { type: "button", class: "qitem", style: { gridTemplateColumns: "4px 36px 1fr auto", width: "100%", textAlign: "left", border: "0", background: "none" } }, [h("i", { class: "qc" }), h("span", { class: "qa" }, [art(t, t.album || t.title, 36)]), h("span", { class: "qt" }, [h("b", { text: t.title }), h("span", { text: t.artist || "" })]), h("small", { class: "muted", text: ago(x.t) })]);
      r.style.setProperty("--song", songColor(t));
      r.addEventListener("dblclick", () => playList([t.id], 0));
      r.addEventListener("contextmenu", (e) => { e.preventDefault(); songMenu([t.id], e.clientX, e.clientY); });
      return r;
    }));
    $("view").replaceChildren(items.length ? ul : h("div", { class: "listempty", text: "Nothing played yet." }));
  };
  const renderDupes = () => {
    const F = fam();
    const sets = F.sets().map((ids) => ids.map((id) => tracks.get(id)).filter(Boolean)).filter((g) => g.length > 1).sort((a, b) => collator.compare(a[0].title || "", b[0].title || ""));
    // Exact copies: same version words and about the same length.
    const copies = (g) => g.filter((t, i) => g.some((o, j) => j < i && window.SmartDJ.versionName(o, F) === window.SmartDJ.versionName(t, F) && Math.abs((o.duration || 0) - (t.duration || 0)) < 3));
    const wasted = sets.reduce((s, g) => s + copies(g).reduce((x, t) => x + (t.size || 0), 0), 0);
    viewHead("Duplicates & versions", sets.length ? `${sets.length} songs have more than one version · the Smart DJ plays one of each${wasted ? ` · about ${bytes(wasted)} in exact copies` : ""}` : "Every song has just one version");
    $("view").replaceChildren(h("div", { style: { padding: "0 18px 20px", display: "flex", flexDirection: "column", gap: "12px" } }, sets.map((g) => {
      const pick = window.SmartDJ.bestVersion(g.map((t) => t.id), tracks, F, prefs.dj.versions, prefs.dj.djVersions);
      const sound = (t) => (t.sameAs || []).some((x) => g.some((o) => o.id === x[0]));
      return h("div", { class: "panel vset" }, [
        h("h4", { text: `${g[0].title}${g[0].artist ? ` · ${g[0].artist}` : ""}` }),
        ...g.map((t) => h("div", { class: `row gap vrow${t.id === pick ? " vpick" : ""}`, style: { margin: "4px 0" } }, [
          h("span", { class: "vtag", text: window.SmartDJ.versionName(t, F) }),
          h("span", { class: "vname" }, [h("b", { class: "small", text: t.title }), h("small", { class: "muted", text: t.path, title: t.path })]),
          t.id === pick ? h("small", { class: "vplay", text: "The DJ plays this one" }) : h("small", { class: "muted", text: sound(t) ? "found by its sound" : "" }),
          h("small", { class: "muted", text: `${fmt(t.duration || 0)} · ${bytes(t.size || 0)}` }), btn("Play", () => playList([t.id], 0)), btn("Show", () => call("show_file", { id: t.id }))])),
      ]);
    })));
  };

  // ---------------------------------------------------------------- menus
  const closeMenus = () => { $("menu").hidden = true; $("pop").hidden = true; };
  const placeAt = (el, x, y) => {
    el.hidden = false;
    const r = el.getBoundingClientRect();
    el.style.left = `${clamp(x, 6, window.innerWidth - r.width - 6)}px`;
    el.style.top = `${clamp(y, 6, window.innerHeight - r.height - 6)}px`;
  };
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#menu, #pop")) closeMenus(); }, true);
  const menu = (items, x, y) => {
    const m = $("menu");
    m.replaceChildren(...items.map((it) => {
      if (it === "-") return h("hr");
      if (it.sub) return h("div", { class: "sub", text: it.sub });
      if (it.el) return it.el;
      return h("button", { type: "button", role: "menuitem", text: it.label, onclick: () => { closeMenus(); it.fn(); } });
    }));
    placeAt(m, x, y);
    const f = m.querySelector("button");
    if (f) f.focus();
  };
  const songMenu = (ids, x, y) => {
    const t = tracks.get(ids[0]);
    const many = ids.length > 1;
    const swrow = h("div", { class: "swrow" }, [h("button", { type: "button", class: "swatch none", title: "No colour", onclick: () => { closeMenus(); ids.forEach((id) => update(tracks.get(id), { color: "" })); } }), ...Object.entries(TAGS).map(([k, c]) => h("button", { type: "button", class: "swatch", title: TAG_NAMES[k], style: { background: c }, onclick: () => { closeMenus(); ids.forEach((id) => update(tracks.get(id), { color: k })); } }))]);
    const items = [
      { label: many ? `Play ${ids.length} songs` : "Play", fn: () => playList(ids, 0, { keepOrder: true }) },
      { label: "Play next", fn: () => playNext(ids) },
      { label: "Add to Up next", fn: () => addToQueue(ids) },
      { label: "Start a Smart DJ set from this", fn: () => { prefs.mix.endless = true; savePrefs(); playList([ids[0]], 0, { source: [...tracks.keys()] }); } },
      "-",
      { sub: "Add to playlist" },
      ...playlists.filter((p) => !p.rules).slice(0, 12).map((p) => ({ label: `  ${p.name}`, fn: () => addToPlaylist(p.name, ids) })),
      { label: "  New playlist…", fn: () => { const name = prompt("Name the new playlist"); if (name) call("crate", { op: "create", name, ids }).then((c) => { playlists = c; buildSide(); toast(`Made "${name}".`); }).catch((e) => toast(e.message)); } },
      "-",
      { sub: "Colour" },
      { el: swrow },
      { label: t.loved && !many ? "Unlove" : "Love", fn: () => ids.forEach((id) => setLoved(tracks.get(id), !(t.loved && !many))) },
      "-",
    ];
    if (!many) items.push({ label: "Find songs that mix with this", fn: () => HUI && HUI.open(t.id) }, { label: "Make a mashup with this…", fn: () => HUI && HUI.openMash(t.id, null) });
    if (!many && HUI && HUI.mash.A.t && HUI.mash.A.t.id !== t.id) items.push({ label: `Use in a mashup with "${HUI.mash.A.t.title}"`, fn: () => HUI.openMash(HUI.mash.A.t.id, t.id) });
    if (!many) items.push("-", { label: "Song details…", fn: () => openInfo(t.id) }, { label: "Show in folder", fn: () => call("show_file", { id: t.id }).catch((e) => toast(e.message)) });
    items.push({ label: "Analyse again", fn: () => { call("analyse", { ids, resetGrid: true }); toast("Analysing again."); } });
    if (view.playlist) {
      const pl = playlists.find((p) => p.name === view.playlist);
      if (pl && !pl.rules) items.push({ label: "Remove from this playlist", fn: () => call("crate", { op: "remove", name: pl.name, ids }).then((c) => { playlists = c; selected.clear(); buildSide(); renderSongs(); }) });
    }
    menu(items, x, y);
  };
  const playlistMenu = (p, x, y) => menu([
    { label: "Play", fn: () => playList((p.rules ? smartSongs(p.rules) : p.ids.map((id) => tracks.get(id)).filter(Boolean)).map((t) => t.id), 0, { keepOrder: true }) },
    { label: "Export as M3U…", fn: () => call("m3u_export", { name: p.name, ids: (p.rules ? smartSongs(p.rules).map((t) => t.id) : p.ids) }).then((f) => f && toast(`Saved ${baseName(f)}`)).catch((e) => toast(e.message)) },
    p.rules ? { label: "Edit rules…", fn: () => openSmart(p) } : null,
    { label: "Rename…", fn: () => { const to = prompt("New name", p.name); if (to && to !== p.name) call("crate", { op: "rename", name: p.name, to }).then((c) => { playlists = c; if (view.playlist === p.name) view = { kind: "songs", src: `pl:${to}`, title: to, playlist: to }; buildSide(); renderView(); }).catch((e) => toast(e.message)); } },
    { label: "Delete…", fn: () => { if (confirm(`Delete the playlist "${p.name}"? The songs stay in your library.`)) call("crate", { op: "delete", name: p.name }).then((c) => { playlists = c; if (view.playlist === p.name) view = { kind: "songs", src: "all", title: "All songs" }; buildSide(); renderView(); }); } },
  ].filter(Boolean), x, y);

  // ---------------------------------------------------------------- queue panel
  const transLabel = (ov) => {
    const m = prefs.mix;
    const st = (ov && ov.style) || m.style;
    const len = ov && ov.len ? `${ov.len} s` : st === "smart" ? `${m.bars} bars` : st === "crossfade" ? `${m.seconds} s` : st === "fade" ? `${m.fadeOut}+${m.fadeIn} s` : "";
    return `${STYLE_NAMES[st]}${len ? ` · ${len}` : ""}`;
  };
  let qDrag = null;
  const renderQueue = () => {
    const q = $("queue");
    const left = queue.slice(qi + 1).reduce((s, x) => s + ((tracks.get(x.id) || {}).duration || 0), 0);
    const head = h("div", { class: "qhead" }, [
      h("h3", {}, [h("span", { text: "Up next" }), h("small", { text: queue.length ? `${Math.max(0, queue.length - qi - 1)} song${queue.length - qi - 1 === 1 ? "" : "s"} · ${fmtLong(left)}` : "" })]),
      h("div", { class: "qacts" }, [
        btn("DJ order", (e) => menu([{ sub: "Order Up next for smooth mixing" }, { label: "Keep the energy steady", fn: () => djOrder("steady") }, { label: "Build the energy up", fn: () => djOrder("build") }, { label: "Peak in the middle", fn: () => djOrder("peak") }, { label: "Wind down", fn: () => djOrder("down") }], e.clientX, e.clientY), "ghost sm", "Reorder so tempos, keys and energy flow"),
        btn("Save", () => { const name = prompt("Save Up next as a playlist named"); if (name) call("crate", { op: "create", name, ids: queue.map((x) => x.id) }).then((c) => { playlists = c; buildSide(); toast(`Saved "${name}".`); }).catch((e) => toast(e.message)); }, "ghost sm", "Save as a playlist"),
        btn("Clear", () => {
          // During a mix the song coming in stays: it's already playing.
          const keep = qi >= 0 ? [queue[qi]] : [];
          if (trans && preparedAt() >= 0) keep.push(nextPrepared.item);
          queue = keep; qi = queue.length ? 0 : -1;
          if (!trans) { nextPrepared = null; plan = null; }
          renderQueue(); renderNowPlaying();
        }, "ghost sm", "Clear Up next"),
      ]),
    ]);
    const ul = h("ul", { class: "qlist" });
    if (!queue.length) ul.appendChild(h("li", { class: "qempty", text: "Nothing queued. Double-click a song, or right-click one and pick Play next." }));
    // Only the part of a long queue you'd look at: thousands of rows made
    // every song change slow.
    const QMAX = 150;
    const prepI = preparedAt();
    queue.forEach((x, i) => {
      const t = tracks.get(x.id);
      if (!t) return;
      if (i < qi - 3 || i > qi + QMAX) return;
      if (i > qi && i <= queue.length - 1) {
        const ov = x.ov;
        const b = h("button", { type: "button", class: ov ? "over" : "", title: "How this song comes in. Click to change." }, [svgIcon(ICONS.mix), document.createTextNode(i === prepI && plan ? `${STYLE_NAMES[plan.style]}${plan.len ? ` · ${Math.round(plan.len)} s` : ""}${plan.lyricA || plan.lyricB ? " · on the singing" : ""}` : transLabel(ov))]);
        b.addEventListener("click", (e) => transPop(i, e.clientX, e.clientY));
        ul.appendChild(h("li", { class: "qtrans" }, [b]));
      }
      const li = h("li", { class: `qitem${i === qi ? " cur" : ""}${i < qi ? " past" : ""}`, draggable: String(i > qi) }, [h("i", { class: "qc" }), h("span", { class: "qa" }, [art(t, t.album || t.title, 36)]), h("span", { class: "qt" }, [h("b", { text: t.title }), h("span", { text: [t.artist, t.bpm ? `${Math.round(t.bpm)} BPM` : "", t.camelot].filter(Boolean).join(" · ") }), x.dj && prefs.dj.why && x.dj.why.length ? h("small", { class: "djwhy", text: `DJ pick: ${x.dj.why.join(", ")}` }) : null]), i > qi ? h("button", { type: "button", class: "qx", text: "×", title: "Remove", "aria-label": `Remove ${t.title}` }) : h("span")]);
      li.style.setProperty("--song", songColor(t));
      if (x.dj) li.title = x.dj.why.length ? `Picked by the Smart DJ: ${x.dj.why.join(", ")}` : "Picked by the Smart DJ";
      li.addEventListener("dblclick", () => { if (i !== qi) { qi = i; startCurrent(); } });
      const x2 = li.querySelector(".qx");
      if (x2) x2.addEventListener("click", () => {
        if (trans && i === preparedAt()) { toast("That song is mixing in now."); return; }
        const wasNext = i === preparedAt();
        queue.splice(i, 1); if (i < qi) qi--; renderQueue(); if (wasNext) prepareNext();
      });
      li.addEventListener("dragstart", (e) => { qDrag = i; e.dataTransfer.setData("text/plain", "q"); });
      li.addEventListener("dragover", (e) => { e.preventDefault(); li.classList.add("dragover"); });
      li.addEventListener("dragleave", () => li.classList.remove("dragover"));
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        li.classList.remove("dragover");
        const ids = e.dataTransfer.getData("text/fmp-ids");
        if (ids) { const arr = JSON.parse(ids); queue.splice(Math.max(i, trans && preparedAt() >= 0 ? preparedAt() + 1 : qi + 1), 0, ...arr.map((id) => ({ id, ov: null }))); renderQueue(); prepareNext(); return; }
        if (qDrag == null || qDrag === i || i <= qi) return;
        if (trans && (qDrag === preparedAt() || i === preparedAt())) { qDrag = null; toast("The song mixing in now stays next."); return; }
        const [m] = queue.splice(qDrag, 1);
        queue.splice(i, 0, m);
        qDrag = null;
        renderQueue();
        prepareNext();
      });
      ul.appendChild(li);
    });
    if (queue.length - 1 > qi + QMAX) ul.appendChild(h("li", { class: "qempty", text: `And ${queue.length - 1 - qi - QMAX} more.` }));
    ul.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/fmp-ids")) e.preventDefault(); });
    ul.addEventListener("drop", (e) => { const ids = e.dataTransfer.getData("text/fmp-ids"); if (ids && e.target === ul) { e.preventDefault(); addToQueue(JSON.parse(ids)); } });
    q.replaceChildren(head, ul);
    const c = ul.querySelector(".qitem.cur");
    if (c && !renderQueue.scrolled) { renderQueue.scrolled = true; c.scrollIntoView({ block: "nearest" }); }
  };
  const transPop = (i, x, y) => {
    const it = queue[i];
    const pop = $("pop");
    const st = (it.ov && it.ov.style) || null;
    const styles = h("div", { class: "styles" }, [["", "Use my setting"], ["smart", "Smart DJ mix"], ["crossfade", "Crossfade"], ["fade", "Fade out, in"], ["cut", "Straight cut"], ["gapless", "Gapless"], ["brake", "Brake"], ["spin", "Spinback"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String((st || "") === k), text: l, onclick: () => { it.ov = k ? { ...(it.ov || {}), style: k } : null; renderQueue(); if (preparedAt() === i) prepareNext(); transPop(i, x, y); } })));
    const len = h("input", { type: "range", min: "1", max: "30", step: "1", value: String((it.ov && it.ov.len) || prefs.mix.seconds) });
    const out = h("output", { text: `${len.value} s` });
    len.addEventListener("input", () => { out.textContent = `${len.value} s`; });
    len.addEventListener("change", () => { it.ov = { ...(it.ov || { style: prefs.mix.style }), len: +len.value }; renderQueue(); if (preparedAt() === i) prepareNext(); });
    pop.replaceChildren(h("h4", { text: `Into "${tracks.get(it.id).title}"` }), styles, h("div", { class: "rangeval" }, [len, out]), h("p", { class: "muted small", text: "Only for this transition. Your usual mix is set in Settings > Auto-DJ mixing." }));
    placeAt(pop, x - 150, y + 14);
  };

  // ---------------------------------------------------------------- settings
  let setTab = "mix";
  const setPrefs = (patch, mixPatch) => {
    if (patch) Object.assign(prefs, patch);
    if (patch && "waveView" in patch) showWaveMode();
    if (mixPatch) { Object.assign(prefs.mix, mixPatch); if (!("preset" in mixPatch)) prefs.mix.preset = "custom"; }
    savePrefs();
    if (preparedAt() >= 0) plan = makePlan(curSlot(), otherSlot(), (preparedAt() >= 0 ? nextPrepared.item.ov : null));
    renderNowPlaying();
    renderQueue();
  };
  const row = (label, sub, control) => h("div", { class: "formrow" }, [h("div", { class: "lab" }, [label, sub ? h("small", { text: sub }) : null]), control]);
  const sel = (value, opts, onch) => { const s = h("select", {}, opts.map(([v, l]) => h("option", { value: String(v), text: l }))); s.value = String(value); s.addEventListener("change", () => onch(s.value)); return s; };
  const rng = (value, min, max, step, unit, onch, fmtFn) => {
    const i = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
    const o = h("output", { text: fmtFn ? fmtFn(value) : `${value}${unit}` });
    i.addEventListener("input", () => { o.textContent = fmtFn ? fmtFn(+i.value) : `${i.value}${unit}`; });
    i.addEventListener("change", () => onch(+i.value));
    return h("div", { class: "rangeval" }, [i, o]);
  };
  const chk = (label, sub, value, onch) => { const i = h("input", { type: "checkbox" }); i.checked = !!value; i.addEventListener("change", () => onch(i.checked)); return h("label", { class: "checkrow" }, [i, h("span", {}, [label, sub ? h("small", { text: sub }) : null])]); };
  // A small picture of the fade for the current settings.
  const drawMixDiagram = (c) => {
    const dpr = window.devicePixelRatio || 1;
    c.width = 220 * dpr; c.height = 56 * dpr;
    const ctx = c.getContext("2d");
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const m = prefs.mix;
    const a = css("--accent"), b = css("--wave");
    const line = (fn, col) => { ctx.strokeStyle = col; ctx.lineWidth = 2.5 * dpr; ctx.beginPath(); for (let x = 0; x <= W; x += 2) { const y = H - 4 * dpr - fn(x / W) * (H - 10 * dpr); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); };
    const cv = (t, dir) => { const arr = curveArr(m.curve, dir, 2); void arr; const tt = dir > 0 ? t : 1 - t; if (m.curve === "dj") return dir > 0 ? (t < 0.45 ? Math.sin(((t / 0.45) * Math.PI) / 2) : 1) : (t < 0.5 ? 1 : Math.cos((((t - 0.5) / 0.5) * Math.PI) / 2)); return m.curve === "linear" ? tt : m.curve === "scurve" ? tt * tt * (3 - 2 * tt) : m.curve === "quick" ? (dir > 0 ? Math.sqrt(tt) : tt * tt) : Math.sin((tt * Math.PI) / 2); };
    if (m.style === "gapless" || m.style === "cut") { line((x) => (x < 0.5 ? 1 : 0), a); line((x) => (x >= 0.5 ? 1 : 0), b); return; }
    if (m.style === "fade") { const o = 0.4, g = 0.1; line((x) => (x < 0.1 ? 1 : x < 0.1 + o ? 1 - (x - 0.1) / o : 0), a); line((x) => (x < 0.1 + o + g ? 0 : Math.min(1, (x - 0.1 - o - g) / 0.25)), b); return; }
    line((x) => (x < 0.2 ? 1 : x > 0.8 ? 0 : cv((x - 0.2) / 0.6, -1)), a);
    line((x) => (x < 0.2 ? 0 : x > 0.8 ? 1 : cv((x - 0.2) / 0.6, 1)), b);
  };
  const mixDescription = () => {
    const m = prefs.mix;
    if (m.style === "gapless") return "Songs follow each other with no gap and no fade, like an album.";
    if (m.style === "cut") return "The next song starts the moment this one ends (silence trimmed).";
    if (m.style === "fade") return `Each song fades out over ${m.fadeOut} s, then ${m.gap ? `${m.gap} s of quiet, then ` : ""}the next ${m.fadeIn ? `fades in over ${m.fadeIn} s` : "starts"}.`;
    const sing = m.lyrics ? `${m.leave === "lyrics" ? " Waits for the old song's last words;" : ""} the new song starts so its singing comes in as the mix ends.` : "";
    if (m.style === "crossfade") return `The next song fades in while this one fades out, over ${m.seconds} s${m.mixPoint === "outro" && !m.lyrics ? ", starting where this song's outro begins" : ""}.${sing}`;
    return `Like a DJ: over ${m.bars} bars the next song comes in on the beat${m.lyrics ? ", timed to the singing" : ""}${m.beatmatch ? `, its tempo matched (up to ${m.maxTempo}%) and eased back ${m.easeBack ? `over ${m.easeBack} s` : "never"}` : ""}${m.bassSwap ? ", basslines swapped halfway so they don't clash" : ""}${m.filter ? ", the old song filtered away" : ""}${m.echo ? ", with an echo-out" : ""}.`;
  };
  const renderSettings = () => {
    document.querySelectorAll("#setTabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === setTab)));
    const p = $("setPane");
    const m = prefs.mix;
    const rerender = () => renderSettings();
    if (setTab === "mix") {
      const diag = h("canvas");
      const presets = h("div", { class: "presets" }, [...Object.entries(MIX_PRESETS).map(([k, pr]) => h("button", { type: "button", class: "preset", "aria-pressed": String(m.preset === k), onclick: () => { setPrefs(null, { ...pr.mix, preset: k }); rerender(); } }, [h("b", { text: pr.name }), h("span", { text: pr.desc })])), h("button", { type: "button", class: "preset", "aria-pressed": String(m.preset === "custom"), onclick: () => { setPrefs(null, { preset: "custom" }); rerender(); } }, [h("b", { text: "Custom" }), h("span", { text: "Your own settings below" })])]);
      const kids = [
        h("h4", { text: "Quick choices" }), presets,
        h("div", { class: "mixdesc" }, [diag, h("span", { text: mixDescription() })]),
        h("h4", { text: "How songs change" }),
        row("Style", "Used between every song, unless you change one in Up next", sel(m.style, [["smart", "Smart DJ mix (on the beat)"], ["crossfade", "Crossfade"], ["fade", "Fade out, then fade in"], ["cut", "Straight cut (no fade)"], ["gapless", "Gapless (like an album)"]], (v) => { setPrefs(null, { style: v }); rerender(); })),
      ];
      if (m.style === "smart") kids.push(row("Mix length", m.lyrics ? "In bars of 4 beats. With the singing on, the next song also starts this many bars before its singing" : "In bars of 4 beats: 16 bars at 128 BPM is 30 s", sel(m.bars, [[4, "4 bars (quick)"], [8, "8 bars"], [16, "16 bars"], [32, "32 bars (long)"]], (v) => { setPrefs(null, { bars: +v }); rerender(); })));
      if (m.style === "crossfade") kids.push(row("Crossfade length", null, rng(m.seconds, 1, 30, 1, " s", (v) => { setPrefs(null, { seconds: v }); rerender(); })));
      if (m.style === "smart" || m.style === "crossfade") {
        kids.push(h("h4", { text: "The singing" }));
        kids.push(chk("Mix around the singing", "Waits for the last words of the old song, and starts the new one so its singing comes in right as the mix ends, like a DJ would", m.lyrics, (v) => { setPrefs(null, { lyrics: v }); rerender(); }));
        if (m.lyrics) {
          kids.push(row("Leave the old song", null, sel(m.leave, [["lyrics", "Right after its last words"], ["outro", "At its outro or near the end (as set below)"]], (v) => { setPrefs(null, { leave: v }); rerender(); })));
          kids.push(chk("Keep the voices apart", "If two songs would sing over each other, the mix is shortened", m.noClash, (v) => setPrefs(null, { noClash: v })));
          const withV = [...tracks.values()].filter((t) => t.vx).length;
          kids.push(h("p", { class: "muted small", text: vocalsLeft ? `Fusion Music is still listening for the singing: ${vocalsLeft} songs to go (${withV} done). Songs not done yet mix the usual way.` : `The singing has been found in ${[...tracks.values()].filter((t) => t.vocalIn != null).length} of ${tracks.size} songs. Songs without singing mix the usual way.` }));
        }
        kids.push(h("h4", { text: "The fade" }));
        kids.push(row("Fade shape", "How the volumes cross", sel(m.curve, [["dj", "DJ style (new song rises, bass swaps, old song fades)"], ["equal", "Equal power (smooth, no dip)"], ["linear", "Straight line"], ["scurve", "S-curve (slow start and end)"], ["quick", "Quick swap (the new song takes over fast)"]], (v) => { setPrefs(null, { curve: v }); rerender(); })));
        if (!m.lyrics || m.leave !== "lyrics") kids.push(row("Start the mix", m.lyrics ? "For songs without singing too" : null, sel(m.mixPoint, [["outro", "Where the song's outro begins"], ["end", "Near the very end"]], (v) => setPrefs(null, { mixPoint: v }))));
        kids.push(row("The next song comes in", m.lyrics ? "When it has no singing, or the singing is off" : null, sel(m.entry, [["sound", "At its first sound"], ["beat", "On its first full bar"], ["intro", "So its intro plays under this outro"]], (v) => setPrefs(null, { entry: v }))));
      }
      if (m.style === "fade") {
        kids.push(row("Fade out", null, rng(m.fadeOut, 0.5, 15, 0.5, " s", (v) => { setPrefs(null, { fadeOut: v }); rerender(); })));
        kids.push(row("Quiet between", null, rng(m.gap, 0, 5, 0.25, " s", (v) => { setPrefs(null, { gap: v }); rerender(); })));
        kids.push(row("Fade in", "0 starts the next song at full volume", rng(m.fadeIn, 0, 15, 0.5, " s", (v) => { setPrefs(null, { fadeIn: v }); rerender(); })));
      }
      if (m.style === "smart") {
        kids.push(h("h4", { text: "Beatmatching" }));
        kids.push(chk("Match the tempo", "The next song speeds up or slows down to the beat of this one (the key stays the same)", m.beatmatch, (v) => { setPrefs(null, { beatmatch: v }); rerender(); }));
        if (m.beatmatch) {
          kids.push(chk("Mix phrase to phrase, like a DJ", "Finds each song's 8 and 16 bar phrases. The mix starts on a phrase of this song and the next song comes in on one of its own, so both change section together. With the singing on, it picks the bars where the old song's words are done and the new song's singing arrives as the mix ends, and never cuts singing off. Mix length becomes the longest that fits (up to the length above)", m.phrases !== false, (v) => setPrefs(null, { phrases: v })));
          kids.push(row("Largest tempo change", "Songs further apart get a plain crossfade", rng(m.maxTempo, 1, 12, 1, "%", (v) => setPrefs(null, { maxTempo: v }))));
          kids.push(row("Back to its own tempo", "After the mix, how slowly to drift back", rng(m.easeBack, 0, 60, 2, " s", (v) => setPrefs(null, { easeBack: v }), (v) => (v ? `${v} s` : "Keep"))));
        }
        kids.push(row("When keys clash", "Some keys sound sour together", sel(m.harmonic, [["shorten", "Make the mix short"], ["shift", "Shift the next song's key a little"], ["ignore", "Mix anyway"]], (v) => setPrefs(null, { harmonic: v }))));
      }
      if (m.style === "smart" || m.style === "crossfade") {
        kids.push(h("h4", { text: "DJ effects" }));
        kids.push(chk("Bass swap", "Halfway through, the bass moves from the old song to the new one", m.bassSwap, (v) => { setPrefs(null, { bassSwap: v }); rerender(); }));
        kids.push(chk("Filter sweep", "The old song thins out as it leaves", m.filter, (v) => { setPrefs(null, { filter: v }); rerender(); }));
        kids.push(chk("Echo out", "The old song leaves on a beat-timed echo", m.echo, (v) => { setPrefs(null, { echo: v }); rerender(); }));
      }
      kids.push(h("h4", { text: "Always" }));
      kids.push(chk("Skip silence", "Start songs at their first sound and leave at their last", m.trim, (v) => setPrefs(null, { trim: v })));
      kids.push(chk("Keep albums gapless", "Songs from the same album in order play straight through", m.albums, (v) => setPrefs(null, { albums: v })));
      kids.push(row("When you press Next", null, rng(m.skip, 0, 6, 0.5, " s", (v) => setPrefs(null, { skip: v }), (v) => (v ? `${v} s mix` : "Instant"))));
      kids.push(chk("Endless mix", "When Up next runs out, keep going with songs that fit", m.endless, (v) => setPrefs(null, { endless: v })));
      kids.push(h("div", { class: "row gap", style: { marginTop: "12px" } }, [btn("Hear the next transition", () => previewTransition(), "primary sm"), h("span", { class: "muted small", text: "Jumps to just before the next mix." })]));
      p.replaceChildren(...kids);
      requestAnimationFrame(() => drawMixDiagram(diag));
    } else if (setTab === "dj") {
      const d = prefs.dj;
      const setDj = (patch) => { Object.assign(prefs.dj, patch); savePrefs(); renderNowPlaying(); renderQueue(); };
      const F = fam();
      const sets = F.sets();
      const learned = [...tracks.values()].filter((t) => t.skips).length + (d.badPairs || []).length;
      p.replaceChildren(
        h("p", { class: "muted small", text: "The Smart DJ chooses what plays next when Up next runs out, keeps one version of each song, and orders sets so tempos, keys and energy flow." }),
        h("h4", { text: "Keep the music going" }),
        chk("Let the DJ pick the next song", "When Up next runs out, the DJ adds a song that fits, one at a time", prefs.mix.endless, (v) => { setPrefs(null, { endless: v, preset: prefs.mix.preset }); if (v && curTrack() && nextIndex() < 0) prepareNext(); rerender(); }),
        row("Pick from", null, sel(d.source, [["list", "The list I'm playing, then my whole library"], ["only", "Only the list I'm playing"], ["library", "My whole library"]], (v) => setDj({ source: v }))),
        row("Energy", "How the set moves over time", sel(d.energy, [["steady", "Keep it steady"], ["build", "Build it up"], ["wave", "Up and down in waves"], ["peak", "Warm up, peak, then cool down"], ["down", "Wind down"]], (v) => setDj({ energy: v }))),
        h("h4", { text: "Versions of the same song" }),
        chk("Play only one version of each song", "Clean and explicit, radio edit and extended, or the same song saved twice: the DJ plays one and skips the rest", d.skipVersions, (v) => { setDj({ skipVersions: v }); rerender(); }),
        row("When there's a clean and an explicit version", null, sel(d.versions, [["clean", "Play the clean version"], ["explicit", "Play the explicit version"]], (v) => setDj({ versions: v }))),
        chk("Prefer DJ versions", "Extended and intro versions have longer intros and outros, which mix better", d.djVersions, (v) => setDj({ djVersions: v })),
        h("p", { class: "muted small", text: versionsLeft ? `Still listening for other versions: ${versionsLeft} songs to go. Names are checked right away; the sound check catches badly named files.` : `${sets.length} songs have more than one version in your library. See them under Duplicates & versions.` }),
        h("h4", { text: "DJ rules" }),
        row("Same artist again", "Not within this many songs (when there's a choice)", sel(d.artistGap, [[0, "Any time"], [1, "Not back to back"], [2, "After 2 others"], [3, "After 3 others"], [5, "After 5 others"], [8, "After 8 others"]], (v) => setDj({ artistGap: +v }))),
        row("Remixes and live versions", "Of a song that played, not within", sel(d.relatedGap, [[0, "Any time"], [4, "4 songs"], [8, "8 songs"], [15, "15 songs"]], (v) => setDj({ relatedGap: +v }))),
        row("Repeat a song", "Not within", sel(d.repeatHours, [[0, "Any time"], [1, "1 hour"], [3, "3 hours"], [8, "8 hours"], [24, "A day"], [72, "3 days"]], (v) => setDj({ repeatHours: +v }))),
        chk("Keep genres and decades flowing", "Prefers songs from a similar style and era", d.flow, (v) => setDj({ flow: v })),
        chk("Change the mix for songs that don't fit", "When tempos are too far apart or keys clash, the old song leaves on an echo instead of a long blend", prefs.mix.adapt, (v) => setPrefs(null, { adapt: v, preset: prefs.mix.preset })),
        h("h4", { text: "Learning" }),
        chk("Learn from my skips", "Songs you skip early come up less, and a pairing you skip isn't repeated", d.learn, (v) => setDj({ learn: v })),
        h("div", { class: "row gap" }, [btn("Forget what it learned", () => { if (!confirm("Forget every skip the DJ has learned from?")) return; Promise.all([...tracks.values()].filter((t) => t.skips).map((t) => call("update", { id: t.id, patch: { skips: 0 } }).then((nt) => tracks.set(t.id, { ...t, ...nt })).catch(() => {}))).then(() => { setDj({ badPairs: [] }); toast("The DJ forgot your skips."); rerender(); }); }), h("span", { class: "muted small", text: learned ? `Learned from ${learned} skip${learned > 1 ? "s" : ""}.` : "Nothing learned yet." })]),
        chk("Show why it picked a song", "In Up next and under the player", d.why, (v) => setDj({ why: v })),
      );
    } else if (setTab === "play") {
      p.replaceChildren(
        h("h4", { text: "Sound" }),
        chk("Even out volume", "Loud and quiet songs play at about the same level", prefs.level, (v) => { setPrefs({ level: v }); slots.forEach(applyLevel); }),
        chk("Night mode", "Softens loud parts so you can keep it low", prefs.night, (v) => { setPrefs({ night: v }); applyNight(); }),
        h("div", { class: "row gap" }, [btn("Equalizer…", () => { $("setDlg").hidden = true; openEq(); })]),
        h("h4", { text: "Playing" }),
        chk("Shuffle", null, prefs.shuffle, (v) => setPrefs({ shuffle: v })),
        row("Repeat", null, sel(prefs.repeat, [["off", "Off"], ["all", "All of Up next"], ["one", "The same song"]], (v) => setPrefs({ repeat: v }))),
        row("Sleep timer", null, sel("off", [["off", "Off"], [15, "15 minutes"], [30, "30 minutes"], [45, "45 minutes"], [60, "1 hour"], [90, "1 hour 30"], ["song", "After this song"], ["queue", "At the end of Up next"]], (v) => setSleep(isNaN(+v) ? v : +v))),
        h("h4", { text: "Recording" }),
        row("Save recordings as", "The record button saves what you hear, mixes and all", sel(cfg.settings.recFormat, [["flac", "FLAC (no quality lost)"], ["wav", "WAV"], ["mp3", "MP3 320 kbps"]], (v) => { cfg.settings.recFormat = v; call("set", { key: "recFormat", value: v }); })),
        row("Folder", null, h("div", { class: "row gap" }, [h("span", { class: "path", style: { flex: "1" }, text: cfg.settings.recFolder }), btn("Change", () => call("rec_folder").then((f) => { if (f) { cfg.settings.recFolder = f; renderSettings(); } }))])),
      );
    } else if (setTab === "lib") {
      p.replaceChildren(
        h("h4", { text: "Music folders" }),
        h("ul", { class: "folderlist" }, folders.length ? folders.map((f) => h("li", {}, [h("span", { text: f, title: f }), btn("Remove", () => { if (confirm(`Take ${f} out of the library? The files stay on your PC.`)) call("remove_folder", { path: f }).then(() => refreshLibrary().then(renderSettings)); })])) : [h("li", { class: "muted", text: "No folders yet." })]),
        h("div", { class: "row gap" }, [btn("Add a folder", () => addFolder()), btn("Look for new music", () => { call("rescan"); toast("Looking for new music."); }), btn("Import a playlist (M3U)", () => call("m3u_import").then((r) => { if (r) { playlists = r.crates; buildSide(); toast(`Imported "${r.name}": ${r.found} songs.`); } }))]),
        h("h4", { text: "Song colours" }),
        row("Colour songs by", "Shows in the list, Up next, the waveform and the glow", sel(prefs.colorBy, [["genre", "Genre"], ["artist", "Artist"], ["folder", "Folder (where it's stored)"], ["key", "Musical key"], ["energy", "Energy (calm blue to hot orange)"], ["decade", "Decade"], ["tag", "My colour tags only"]], (v) => { setPrefs({ colorBy: v }); lastNowId = null; nowPlayingChanged(); renderView(); buildSide(); })),
        h("p", { class: "muted small", text: "Tag any song with a colour by right-clicking it. Tags always win over the automatic colour." }),
      );
    } else if (setTab === "colors") {
      const lk = window.Look.get();
      const P = window.Look.presets;
      const isDark = document.documentElement.dataset.theme === "dark";
      const themes = h("div", { class: "themegrid" }, Object.entries(P).map(([id, pr]) => {
        const v = (isDark ? pr.dark : pr.light) || pr.dark || pr.light;
        return h("button", { type: "button", class: "themebtn", "aria-pressed": String(lk.preset === id), onclick: () => { window.Look.set({ preset: id, colors: {} }); renderSettings(); } }, [h("span", { class: "sws" }, ["ground", "surface", "accent", "wave", "playhead", "wMid"].map((k) => h("i", { style: { background: v[k] || v.accent } }))), pr.name]);
      }));
      const both = P[lk.preset] && P[lk.preset].light && P[lk.preset].dark;
      const palRows = h("div", { class: "palgrid" }, [...Object.entries(SONG_PALETTES).map(([k, sp]) => [k, sp.name, sp.c]), ["theme", "From my theme", themePalette()]].map(([k, name, cs]) =>
        h("button", { type: "button", class: "palrow", "aria-pressed": String((prefs.songPalette || "neon") === k), onclick: () => { setPrefs({ songPalette: k }); applyColours(); lastNowId = null; if (curTrack()) nowPlayingChanged(); renderView(); buildSide(); renderSettings(); } }, [h("b", { text: name }), h("span", { class: "sws" }, cs.slice(0, 10).map((c) => h("i", { style: { background: c } })))])));
      const tagInputs = h("div", { class: "tagcolors" }, Object.keys(DEFAULT_TAGS).map((k) => {
        const i = h("input", { type: "color", value: TAGS[k], "aria-label": `${TAG_NAMES[k]} tag colour` });
        i.addEventListener("input", () => { prefs.tagColors = { ...(prefs.tagColors || {}), [k]: i.value }; applyColours(); });
        i.addEventListener("change", () => { savePrefs(); renderView(); buildSide(); lastNowId = null; if (curTrack()) nowPlayingChanged(); });
        return h("label", {}, [i, TAG_NAMES[k]]);
      }));
      p.replaceChildren(...[
        h("h4", { text: "Theme" }), themes,
        both ? row("Light or dark", null, sel(lk.mode, [["system", "Match Windows"], ["light", "Light"], ["dark", "Dark"]], (v) => { window.Look.set({ mode: v }); renderSettings(); })) : null,
        h("div", { class: "row gap", style: { marginTop: "8px" } }, [btn("Change any colour: background, sidebar, player, waveform…", () => { $("setDlg").hidden = true; window.Look.open(); }, "primary sm"), btn("Back to the theme's colours", () => { window.Look.set({ colors: {} }); renderSettings(); })]),
        h("h4", { text: "Song colours" }),
        row("Colour songs by", "Shows in the list, Up next, the waveform and the glow", sel(prefs.colorBy, [["genre", "Genre"], ["artist", "Artist"], ["folder", "Folder (where it's stored)"], ["key", "Musical key"], ["energy", "Energy (calm blue to hot orange)"], ["decade", "Decade"], ["tag", "My colour tags only"]], (v) => { setPrefs({ colorBy: v }); lastNowId = null; if (curTrack()) nowPlayingChanged(); renderView(); buildSide(); })),
        h("div", { class: "lab", style: { fontWeight: 600, margin: "8px 0 6px" } }, ["Colour set"]), palRows,
        h("div", { class: "lab", style: { fontWeight: 600, margin: "12px 0 6px" } }, ["Colour tags (right-click a song to tag it)"]), tagInputs,
        h("div", { class: "row gap", style: { marginTop: "6px" } }, [btn("Reset the tag colours", () => { setPrefs({ tagColors: {} }); applyColours(); renderView(); buildSide(); renderSettings(); })]),
        h("h4", { text: "Effects" }),
        row("Glow", "The coloured light around songs, covers and the player", sel(prefs.glow || "soft", [["off", "Off"], ["soft", "Soft"], ["strong", "Strong"]], (v) => { setPrefs({ glow: v }); applyColours(); })),
        row("Player background", null, sel(prefs.npBg || "art", [["art", "Blurred album art and the song's colour"], ["plain", "Plain"]], (v) => { setPrefs({ npBg: v }); applyColours(); })),
      ].filter(Boolean));
    } else {
      const colChecks = h("div", { style: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)" } }, Object.keys(COLS).filter((c) => c !== "title").map((c) => chk(COL_NAMES[c], null, prefs.columns.includes(c), (v) => { const order = Object.keys(COLS); prefs.columns = order.filter((k) => k === c ? v : prefs.columns.includes(k)); savePrefs(); renderView(); })));
      p.replaceChildren(
        h("h4", { text: "Waveform" }),
        row("Size", null, sel(prefs.waveH, [["S", "Small"], ["M", "Medium"], ["L", "Large"], ["XL", "Extra large"]], (v) => { setPrefs({ waveH: v }); applyWaveSize(); })),
        row("Style", null, sel(prefs.waveStyle, [["bands", "Colours by frequency (bass, mids, highs)"], ["song", "The song's colour"], ["mirror", "Mirrored with a reflection"], ["line", "Neon outline"]], (v) => { setPrefs({ waveStyle: v }); renderView(); })),
        row("Show", "The button on the waveform switches these too", sel(prefs.waveView, [["decks", "Two decks: this song and the next, and how they mix"], ["whole", "The whole song"], ["zoom", "Zoomed in, scrolling with the music"], ["both", "Both: the whole song above, zoomed in below"]], (v) => { setPrefs({ waveView: v }); showWaveMode(); })),
        row("Detail", "How fine the bars are", sel(prefs.waveDetail || "fine", [["fine", "Fine (every pixel)"], ["normal", "Normal"], ["chunky", "Chunky"]], (v) => setPrefs({ waveDetail: v }))),
        row("Zoomed in shows", "Or turn the mouse wheel over the waveform", sel(String(zoomSpan()), [["4", "4 seconds"], ["8", "8 seconds"], ["16", "16 seconds"], ["32", "32 seconds"], ["64", "64 seconds"]], (v) => setPrefs({ zoomSpan: +v }))),
        row("Full-screen view shows", null, sel(prefs.fsView || "decks", [["decks", "Two decks"], ["whole", "The whole song"], ["zoom", "Zoomed in"], ["both", "Both"]], (v) => setPrefs({ fsView: v }))),
        chk("Mark where the singing is", "A strip under the waveform: this song solid, the next song's lighter", prefs.showVocals !== false, (v) => setPrefs({ showVocals: v })),
        chk("Little waveforms in the song list", null, prefs.thumbs, (v) => { setPrefs({ thumbs: v }); renderView(); }),
        h("h4", { text: "Song list" }),
        chk("Compact rows", null, prefs.compact, (v) => { setPrefs({ compact: v }); document.documentElement.classList.toggle("compact", v); renderView(); }),
        h("div", { class: "lab", style: { fontWeight: 600, margin: "8px 0 2px" } }, ["Columns"]), colChecks,
        h("h4", { text: "Look" }),
        h("div", { class: "row gap" }, [btn("Themes, colours and text size…", () => { $("setDlg").hidden = true; window.Look.open(); })]),
      );
    }
  };
  const previewTransition = async () => {
    if (!curTrack()) { toast("Play something first."); return; }
    if (!nextPrepared) await prepareNext();
    if (!plan) { toast("There's no next song in Up next."); return; }
    $("setDlg").hidden = true;
    if (!playingNow) togglePlay();
    const lead = plan.style === "gapless" || plan.style === "cut" ? 6 : 8;
    seekSlot(curSlot(), Math.max(0, (plan.style === "gapless" || plan.style === "cut" ? plan.endPt : plan.at) - lead * curSlot().rate));
    toast(`The mix into "${otherSlot().track.title}" starts in ${lead} s.`);
  };
  document.querySelectorAll("#setTabs button").forEach((b) => b.addEventListener("click", () => { setTab = b.dataset.tab; renderSettings(); }));
  $("setBtn").addEventListener("click", () => { setTab = "mix"; renderSettings(); $("setDlg").hidden = false; });
  $("setClose").addEventListener("click", () => { $("setDlg").hidden = true; });
  $("mixChip").addEventListener("click", (e) => menu([
    { sub: "Mix songs like" },
    ...Object.entries(MIX_PRESETS).map(([k, pr]) => ({ label: `${prefs.mix.preset === k ? "● " : "   "}${pr.name}: ${pr.desc}`, fn: () => setPrefs(null, { ...pr.mix, preset: k }) })),
    "-",
    { label: "All the mixing settings…", fn: () => { setTab = "mix"; renderSettings(); $("setDlg").hidden = false; } },
    { label: "Hear the next transition", fn: previewTransition },
  ], e.clientX - 200, e.clientY - 300));

  // EQ popover.
  const EQ_PRESETS = { Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "Bass boost": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], Dance: [5, 4, 1, 0, -1, 0, 1, 2, 3, 3], Rock: [4, 3, 1, -1, -1, 0, 2, 3, 4, 4], Vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1], Treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], Loudness: [5, 4, 1, 0, -1, 0, 0, 1, 3, 4], Soft: [2, 1, 0, 0, 0, -1, -2, -3, -4, -5] };
  const openEq = () => {
    const pop = $("pop");
    const sliders = EQ_F.map((f, i) => {
      const inp = h("input", { type: "range", min: "-12", max: "12", step: "0.5", value: String(prefs.eq[i] || 0), "aria-label": `${f} Hz` });
      inp.addEventListener("input", () => { prefs.eq[i] = +inp.value; if (eqNodes[i]) eqNodes[i].gain.setTargetAtTime(prefs.eq[i], ac.currentTime, 0.02); });
      inp.addEventListener("change", savePrefs);
      inp.addEventListener("dblclick", () => { inp.value = 0; inp.dispatchEvent(new Event("input")); savePrefs(); });
      return h("label", {}, [inp, f >= 1000 ? `${f / 1000}k` : String(f)]);
    });
    const presets = h("div", { class: "swatches" }, Object.entries(EQ_PRESETS).map(([n, v]) => h("button", { type: "button", class: "chip sm", text: n, onclick: () => { prefs.eq = v.slice(); v.forEach((g, i) => eqNodes[i] && eqNodes[i].gain.setTargetAtTime(g, ac.currentTime, 0.05)); savePrefs(); openEq(); } })));
    pop.style.width = "420px";
    pop.replaceChildren(h("h4", { text: "Equalizer" }), presets, h("div", { class: "eqgrid" }, sliders), chk("Night mode", "Softens loud parts", prefs.night, (v) => { prefs.night = v; applyNight(); savePrefs(); }));
    const r = $("eqBtn").getBoundingClientRect();
    placeAt(pop, r.left - 380, r.top - 330);
  };
  $("eqBtn").addEventListener("click", (e) => { e.stopPropagation(); openEq(); });
  $("sleepBtn").addEventListener("click", (e) => menu([
    { sub: sleep ? (sleep.until ? `Fades out in ${Math.ceil((sleep.until - Date.now()) / 60000)} min` : sleep.mode === "song" ? "Stops after this song" : "Stops at the end of Up next") : "Sleep timer" },
    ...[15, 30, 45, 60, 90].map((n) => ({ label: `In ${n} minutes`, fn: () => setSleep(n) })),
    { label: "After this song", fn: () => setSleep("song") }, { label: "At the end of Up next", fn: () => setSleep("queue") },
    sleep ? { label: "Turn off", fn: () => setSleep("off") } : null,
  ].filter(Boolean), e.clientX - 120, e.clientY - 320));
  // "After this song" / "end of queue": checked as songs change.
  setInterval(() => {
    if (!sleep || !playingNow || !curTrack()) return;
    const s = curSlot();
    const left = (s.dur - spos(s)) / s.rate;
    if (sleep.mode === "song" && !sleep.fading && left < 1.2) { sleep = null; $("sleepBtn").setAttribute("aria-pressed", "false"); togglePlay(); }
    if (sleep && sleep.mode === "queue" && nextIndex() < 0 && left < 1.2) { sleep = null; $("sleepBtn").setAttribute("aria-pressed", "false"); togglePlay(); }
  }, 500);

  // ---------------------------------------------------------------- dialogs
  let infoId = null;
  let infoColor = "";
  const openInfo = (id) => {
    const t = tracks.get(id);
    if (!t) return;
    infoId = id;
    infoColor = t.color || "";
    $("iTitle").value = t.title || "";
    $("iArtist").value = t.artist || "";
    $("iAlbum").value = t.album || "";
    $("iGenre").value = t.genre || "";
    $("iYear").value = t.year || "";
    $("iComment").value = t.comment || "";
    $("iPath").textContent = t.path;
    $("iArt").replaceChildren(art(t, t.album || t.title, 84));
    $("iFacts").textContent = [t.duration ? fmt(t.duration) : "", t.bpm ? `${t.bpm.toFixed(1)} BPM` : "", t.camelot ? `${t.camelot} (${keyName(t.camelot)})` : "", t.energy ? `energy ${t.energy}/10` : "", t.size ? bytes(t.size) : "", t.plays ? `played ${t.plays}×` : "never played", t.vocalIn != null ? `singing ${fmt(t.vocalIn)} to ${fmt(t.vocalOut)}` : t.vx ? "no singing found" : "", (() => { const F = fam(); const o = F.members(id).filter((x) => x !== id).map((x) => tracks.get(x)).filter(Boolean); return o.length ? `other versions: ${o.map((x) => `${x.title} (${window.SmartDJ.versionName(x, F)})`).join(", ")}` : ""; })(), t.skips ? `skipped ${t.skips}×` : ""].filter(Boolean).join(" · ");
    const sw = $("iColor");
    const paint = () => sw.replaceChildren(h("button", { type: "button", class: "swatch none", "aria-pressed": String(!infoColor), title: "Automatic", onclick: () => { infoColor = ""; paint(); } }), ...Object.entries(TAGS).map(([k, c]) => h("button", { type: "button", class: "swatch", "aria-pressed": String(infoColor === k), title: TAG_NAMES[k], style: { background: c }, onclick: () => { infoColor = k; paint(); } })));
    paint();
    $("infoDlg").hidden = false;
    const c = $("iWave");
    getWave(id).then((w) => {
      const dpr = window.devicePixelRatio || 1;
      const r = c.getBoundingClientRect();
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      const ctx = c.getContext("2d");
      if (!w) return;
      const n = w.length / 3, rgb = hexRgb(songColor(t));
      for (let x = 0; x < c.width; x++) {
        const [amp, col] = column(w, Math.floor((x / c.width) * n), Math.floor(((x + 1) / c.width) * n), rgb, "bands");
        const hh = amp * c.height * 0.48;
        ctx.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
        ctx.fillRect(x, c.height / 2 - hh, 1, hh * 2);
      }
      // Where the player mixes: intro end and outro start.
      for (const v of t.vocals || []) { const x0 = (v[0] / (t.duration || 1)) * c.width, x1 = (v[1] / (t.duration || 1)) * c.width; ctx.fillStyle = css("--vocal"); ctx.globalAlpha = 0.9; ctx.fillRect(x0, c.height - 5 * dpr, Math.max(2, x1 - x0), 5 * dpr); ctx.globalAlpha = 1; }
      for (const [k, lbl] of [["introEnd", "intro"], ["outroStart", "outro"]]) if (t[k]) { const x = (t[k] / (t.duration || 1)) * c.width; ctx.fillStyle = css("--ink"); ctx.globalAlpha = 0.7; ctx.fillRect(x, 0, dpr, c.height); ctx.font = `700 ${10 * dpr}px Inter`; ctx.fillText(lbl, x + 3 * dpr, 11 * dpr); ctx.globalAlpha = 1; }
    });
  };
  $("infoClose").addEventListener("click", () => { $("infoDlg").hidden = true; });
  $("iSave").addEventListener("click", async () => {
    const t = tracks.get(infoId);
    await update(t, { title: $("iTitle").value, artist: $("iArtist").value, album: $("iAlbum").value, genre: $("iGenre").value, year: $("iYear").value, comment: $("iComment").value, color: infoColor });
    $("infoDlg").hidden = true;
    renderView();
  });
  $("iShow").addEventListener("click", () => call("show_file", { id: infoId }).catch((e) => toast(e.message)));
  $("iReanalyse").addEventListener("click", () => { call("analyse", { ids: [infoId], resetGrid: true }); $("infoDlg").hidden = true; toast("Analysing again."); });
  // Smart playlist editor.
  let smartEditing = null;
  const smartRules = () => {
    const n = (id) => { const v = parseFloat($(id).value); return isFinite(v) ? v : 0; };
    const r = { text: $("sText").value.trim(), genre: $("sGenre").value.trim(), bpmMin: n("sBpmMin"), bpmMax: n("sBpmMax"), enMin: n("sEnMin"), enMax: n("sEnMax"), rating: +$("sRating").value, added: +$("sAdded").value, played: $("sPlayed").value, color: $("sColor").value, loved: $("sLoved").value, limit: +$("sLimit").value, singing: $("sSinging").value, intro: +$("sIntro").value };
    for (const k of Object.keys(r)) if (!r[k] || r[k] === "any") delete r[k];
    return r;
  };
  const smartCount = () => { $("sCount").textContent = `${smartSongs(smartRules()).length} songs match right now.`; };
  const openSmart = (p) => {
    smartEditing = p;
    const r = (p && p.rules) || {};
    $("sName").value = p ? p.name : "";
    $("sText").value = r.text || ""; $("sGenre").value = r.genre || "";
    $("sBpmMin").value = r.bpmMin || ""; $("sBpmMax").value = r.bpmMax || ""; $("sEnMin").value = r.enMin || ""; $("sEnMax").value = r.enMax || "";
    $("sRating").value = String(r.rating || 0); $("sAdded").value = String(r.added || 0); $("sPlayed").value = r.played || "any"; $("sLoved").value = r.loved || "any"; $("sLimit").value = String(r.limit || 0); $("sSinging").value = r.singing || "any"; $("sIntro").value = String(r.intro || 0);
    $("sColor").replaceChildren(h("option", { value: "", text: "Any" }), ...Object.keys(TAGS).map((k) => h("option", { value: k, text: TAG_NAMES[k] })));
    $("sColor").value = r.color || "";
    $("sName").disabled = !!p;
    smartCount();
    $("smartDlg").hidden = false;
    $("sName").focus();
  };
  document.querySelectorAll("#smartDlg input, #smartDlg select").forEach((x) => x.addEventListener("input", smartCount));
  $("smartClose").addEventListener("click", () => { $("smartDlg").hidden = true; });
  $("smartCancel").addEventListener("click", () => { $("smartDlg").hidden = true; });
  $("smartSave").addEventListener("click", () => {
    const name = smartEditing ? smartEditing.name : $("sName").value.trim();
    if (!name) { toast("Give the playlist a name."); return; }
    call("crate", { op: "smart", name, rules: smartRules() }).then((c) => { playlists = c; $("smartDlg").hidden = true; buildSide(); view = { kind: "songs", src: `pl:${name}`, title: name, playlist: name }; buildSide(); renderView(); }).catch((e) => toast(e.message));
  });
  $("helpBtn").addEventListener("click", () => { $("helpDlg").hidden = false; $("helpClose").focus(); });
  $("helpClose").addEventListener("click", () => { $("helpDlg").hidden = true; });
  $("lookBtn").addEventListener("click", () => window.Look.open());

  // ---------------------------------------------------------------- recording
  let recOn = false, recPath = null, recQueue = Promise.resolve(), recStopWait = null, lastMarked = null;
  const recMsg = (m) => {
    if (m.type === "pcm" && recOn) {
      const body = m.data;
      recQueue = recQueue.then(() => fetch("rec", { method: "POST", body }).then(async (r) => { const t = await r.text(); if (!r.ok) throw new Error(t); $("recBtn").title = `Recording: ${fmt(+t)}`; })).catch((e) => { if (recOn) { toast(`Recording stopped: ${e.message}`); stopRec(); } });
    }
    if (m.type === "stopped" && recStopWait) recStopWait();
  };
  setInterval(() => { if (recOn && curTrack() && lastMarked !== curTrack().id && !trans) { lastMarked = curTrack().id; call("rec_marker", { name: [curTrack().artist, curTrack().title].filter(Boolean).join(" - ") }).catch(() => {}); } }, 1000);
  const startRec = async () => {
    await audio();
    const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
    try {
      const r = await call("rec_start", { format: cfg.settings.recFormat, rate: ac.sampleRate, stamp: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}` });
      recPath = r.path; recOn = true; lastMarked = null;
      tap.port.postMessage("start");
      $("recBtn").classList.add("on");
      toast(`Recording to ${baseName(recPath)}`);
    } catch (e) { toast(e.message); }
  };
  const stopRec = async () => {
    if (!recOn) return;
    const done = new Promise((res) => { recStopWait = res; setTimeout(res, 1500); });
    tap.port.postMessage("stop");
    await done;
    recOn = false;
    await recQueue.catch(() => {});
    $("recBtn").classList.remove("on");
    $("recBtn").title = "Record what's playing";
    try { const r = await call("rec_stop"); toast(`Saved ${baseName(r.path)} (${fmt(r.seconds)}${r.tracks ? `, tracklist of ${r.tracks}` : ""}).`); } catch (e) { toast(e.message); }
  };
  $("recBtn").addEventListener("click", () => (recOn ? stopRec() : startRec()));

  // ---------------------------------------------------------------- top-level wiring
  $("playBtn").addEventListener("click", togglePlay);
  $("nextBtn").addEventListener("click", next);
  $("prevBtn").addEventListener("click", prev);
  $("shuffleBtn").addEventListener("click", () => {
    prefs.shuffle = !prefs.shuffle;
    // During a mix the song coming in stays next either way.
    const inc = trans && preparedAt() >= 0 ? nextPrepared.item : null;
    if (prefs.shuffle && queue.length > qi + 2) {
      const head = queue.slice(0, qi + 1);
      original = queue.slice();
      const rest = queue.slice(qi + 1).filter((x) => x !== inc);
      queue = [...head, ...(inc ? [inc] : []), ...shuffleArr(rest)];
      prepareNext();
    } else if (!prefs.shuffle && original) {
      const curItem = queue[qi];
      const back = original.filter((x) => queue.includes(x));
      for (const x of queue) if (!back.includes(x)) back.push(x); // added while shuffled
      queue = back;
      if (inc) { queue = queue.filter((x) => x !== inc); queue.splice(queue.indexOf(curItem) + 1, 0, inc); }
      qi = Math.max(0, queue.indexOf(curItem));
      original = null;
      prepareNext();
    }
    savePrefs(); renderNowPlaying(); renderQueue();
  });
  $("repeatBtn").addEventListener("click", () => { prefs.repeat = prefs.repeat === "off" ? "all" : prefs.repeat === "all" ? "one" : "off"; savePrefs(); renderNowPlaying(); prepareNext(); toast({ off: "Repeat off", all: "Repeat all of Up next", one: "Repeat this song" }[prefs.repeat]); });
  $("loveBtn").addEventListener("click", () => { const t = curTrack(); if (t) setLoved(t, !t.loved); });
  $("vol").addEventListener("input", () => { prefs.volume = +$("vol").value; if (volNode) volNode.gain.setTargetAtTime(prefs.volume * prefs.volume, ac.currentTime, 0.02); savePrefs(); });
  $("queueBtn").addEventListener("click", () => { prefs.queueOpen = !prefs.queueOpen; applyQueueOpen(); savePrefs(); });
  const applyQueueOpen = () => { $("app").querySelector(".body").classList.toggle("noqueue", !prefs.queueOpen); $("queueBtn").setAttribute("aria-pressed", String(prefs.queueOpen)); };
  const openFs = (on) => { fsOpen = on; $("fs").hidden = !on; };
  $("fsBtn").addEventListener("click", () => openFs(true));
  $("fsClose").addEventListener("click", () => openFs(false));
  $("fswave").addEventListener("click", (e) => { const s = curSlot(); if (!s.track) return; const [zoom, x, deck] = wavePoint(e, $("fswave"), prefs.fsView || "decks"); if (deck) seekTo(spos(s) + (-DECK_LEAD * shownDeckSpan + x * shownDeckSpan) * (s.rate || 1)); else if (zoom) seekTo(spos(s) + (x - 0.5) * zoomSpan()); else seekTo(x * (s.dur || 1)); });
  let searchTimer = null;
  $("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if ($("search").value && !["songs", "albums", "artists"].includes(view.kind)) { view = { kind: "songs", src: "all", title: "All songs" }; buildSide(); }
      renderView();
    }, 120);
  });
  $("search").addEventListener("keydown", (e) => { if (e.key === "Escape") { $("search").value = ""; renderView(); } if (e.key === "Enter" && view.kind === "songs" && list.length) { anchor = 0; selected = new Set([list[0].id]); $("rows").focus(); renderRows(); } });
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", togglePlay);
      navigator.mediaSession.setActionHandler("pause", togglePlay);
      navigator.mediaSession.setActionHandler("nexttrack", next);
      navigator.mediaSession.setActionHandler("previoustrack", prev);
    } catch (_) { /* not supported */ }
  }

  document.addEventListener("keydown", (e) => {
    const dlg = ["setDlg", "infoDlg", "smartDlg", "helpDlg"].find((id) => !$(id).hidden);
    if (e.key === "Escape") { if (!$("menu").hidden || !$("pop").hidden) { closeMenus(); return; } if (dlg) { $(dlg).hidden = true; return; } if (fsOpen) { openFs(false); return; } }
    if (dlg || window.Look.isOpen()) return;
    if (e.ctrlKey && e.key.toLowerCase() === "f") { e.preventDefault(); $("search").focus(); $("search").select(); return; }
    if (typing(e)) return;
    if (e.ctrlKey && e.key === "ArrowRight") { e.preventDefault(); next(); return; }
    if (e.ctrlKey && e.key === "ArrowLeft") { e.preventDefault(); prev(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.altKey && /^[1-5]$/.test(e.key)) { const t = curTrack(); if (t) { update(t, { rating: +e.key }); toast(`Rated ${"★".repeat(+e.key)}`); } return; }
    const k = e.key.toLowerCase();
    if (e.key === " ") { e.preventDefault(); togglePlay(); }
    else if (e.key === "ArrowRight" && !e.target.closest(".rows")) { e.preventDefault(); seekTo(spos(curSlot()) + 5); }
    else if (e.key === "ArrowLeft" && !e.target.closest(".rows")) { e.preventDefault(); seekTo(Math.max(0, spos(curSlot()) - 5)); }
    else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.target.closest(".rows")) { e.preventDefault(); $("vol").value = clamp(+$("vol").value + (e.key === "ArrowUp" ? 0.05 : -0.05), 0, 1); $("vol").dispatchEvent(new Event("input")); }
    else if (k === "f") openFs(!fsOpen);
    else if (k === "q") $("queueBtn").click();
    else if (k === "s") $("shuffleBtn").click();
    else if (k === "r") $("repeatBtn").click();
    else if (k === "l") $("loveBtn").click();
    else if (e.key === "?") $("helpDlg").hidden = false;
  });
  window.addEventListener("lookchange", () => { refreshPal(); if (prefs.songPalette === "theme") applyColours(); lastNowId = null; if (curTrack()) nowPlayingChanged(); else if (view.kind === "songs") renderRows(true); if (setTab === "colors" && !$("setDlg").hidden) renderSettings(); });
  window.addEventListener("resize", () => { if (view.kind === "folders" || view.kind === "insights") renderView(); });

  // ---------------------------------------------------------------- library loading
  const status = (m) => { $("status").textContent = m; };
  // A folder just added opens in the folder browser once its songs are in,
  // so it isn't lost in one big list.
  let showFolderWhenScanned = null;
  const showAddedFolder = (p) => {
    const ft = folderTree();
    const k = p.replace(/[\\/]+$/, "").toLowerCase();
    if (!ft.nodes.has(k)) return false;
    const openSet = new Set(prefs.sideOpen || []); openSet.add(k); prefs.sideOpen = [...openSet].slice(-200); savePrefs();
    openFolder(ft.nodes.get(k).dir);
    return true;
  };
  const addFolder = (path) => call("add_folder", path ? { path } : {}).then((p) => { if (p) { toast(`Adding ${p}`); showFolderWhenScanned = p; const w = document.querySelector(".welcome"); if (w) w.remove(); refreshLibrary(); } }).catch((e) => toast(e.message));
  const refreshLibrary = async () => {
    const l = await call("library");
    tracks.clear();
    for (const t of l.tracks) tracks.set(t.id, t);
    famCache = null;
    playlists = l.crates;
    folders = l.folders;
    looseFiles = l.files || [];
    historyList = l.history || [];
    for (const s of slots) if (s.track && tracks.has(s.track.id)) s.track = tracks.get(s.track.id);
    buildSide();
    renderView();
    welcome();
  };
  const welcome = () => {
    const old = document.querySelector(".welcome");
    if (tracks.size || folders.length) { if (old) old.remove(); return; }
    if (old) return;
    const sugg = (cfg.suggest || []).map((p) => h("button", { type: "button", class: "ghost", text: `Add ${p}`, onclick: () => addFolder(p) }));
    document.body.appendChild(h("div", { class: "welcome" }, [h("h2", { text: "Welcome to Fusion Music Pro" }), h("p", { class: "muted", text: "Pick the folders your music is in, or drag songs and folders from your computer onto this window. Every song gets its waveform, colour, tempo and key, and the player mixes one song into the next like a DJ." }), h("div", { class: "sugg" }, [...sugg, h("button", { type: "button", class: "primary", text: "Choose a folder", onclick: () => addFolder() })])]));
  };
  let refreshTimer = null;
  let scanPartBusy = false;
  let vocalsLeft = 0;
  let versionsLeft = 0;
  window.fmpEvent = (e) => {
    if (e.type === "track") {
      const t = e.track;
      const old = tracks.get(t.id);
      if (!old || old.title !== t.title || old.artist !== t.artist || JSON.stringify(old.sameAs || []) !== JSON.stringify(t.sameAs || []) || old.duration !== t.duration || old.advisory !== t.advisory) famCache = null;
      tracks.set(t.id, t);
      // The waveform only changes when the song is analysed again; a play
      // count or rating change used to wipe the big waveform while playing.
      if (!old || old.analysed !== t.analysed || old.av !== t.av || old.size !== t.size || old.mtime !== t.mtime) {
        waveCache.delete(t.id);
        if (t.analysed && slots.some((sl) => sl.track && sl.track.id === t.id)) getWave(t.id);
      }
      for (const s of slots) if (s.track && s.track.id === t.id) s.track = t;
      if (nextPrepared && otherSlot().track && otherSlot().track.id === t.id) plan = makePlan(curSlot(), otherSlot(), (preparedAt() >= 0 ? nextPrepared.item.ov : null));
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { buildSide(); if (view.kind === "songs") { list = songsFor(view); $("spacer2") && ($("spacer2").style.height = `${list.length * ROW_H()}px`); renderRows(true); } renderNowPlaying(); }, 500);
    } else if (e.type === "scan") status(`Looking through your folders: ${e.done} of ${e.total}`);
    else if (e.type === "scanDone") refreshLibrary().then(() => { if (showFolderWhenScanned && showAddedFolder(showFolderWhenScanned)) showFolderWhenScanned = null; });
    else if (e.type === "scanPart") { if (!scanPartBusy) { scanPartBusy = true; refreshLibrary().finally(() => { scanPartBusy = false; }); } }
    else if (e.type === "libStatus") { vocalsLeft = e.vocals || 0; const n = e.queued; versionsLeft = e.versions || 0; status(e.scanning ? "Looking through your folders" : n ? `Getting waveforms, tempo and key: ${n} to go` : versionsLeft ? `Checking for other versions of songs: ${versionsLeft} to go` : vocalsLeft ? `Finding where the singing is: ${vocalsLeft} to go` : e.analysing ? "Finishing up" : `${tracks.size} songs`); }
  };

  // ---------------------------------------------------- files dropped in from the computer
  // Music files, folders or M3U playlists dragged in from File Explorer join
  // the library where they are (their location is remembered, nothing is
  // copied). Where they land decides what else happens: a playlist gets them,
  // the Playlists heading makes a new playlist, Up next queues them, the
  // player plays them. The page can't see file locations, so the File objects
  // go to the app through WebView2, which reads their real paths.
  const isFileDrag = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  const fileDropTarget = (el) => {
    const c = (sel) => (el && el.closest ? el.closest(sel) : null);
    const pl = c("[data-pl]");
    if (pl) return { kind: "pl", name: pl.dataset.pl, el: pl };
    const d = c("[data-drop]");
    if (d) return { kind: d.dataset.drop, el: d };
    if (c("#main") && view.playlist && playlists.some((p) => p.name === view.playlist && !p.rules)) return { kind: "pl", name: view.playlist, el: $("main") };
    return { kind: "lib", el: null };
  };
  const fileDropText = (t) => t.kind === "pl" ? `Add to "${t.name}"` : t.kind === "newpl" ? "Make a new playlist of these" : t.kind === "queue" ? "Add to Up next" : t.kind === "play" ? "Play now" : "Add to your library";
  const dropTip = h("div", { class: "droptip", hidden: true, role: "status" });
  document.body.appendChild(dropTip);
  let fileDropEl = null;
  let fileDragTimer = null;
  const endFileDrag = () => { if (fileDropEl) fileDropEl.classList.remove("drop"); fileDropEl = null; dropTip.hidden = true; document.body.classList.remove("filedrag"); };
  const uniqueName = (base) => { let n = base, i = 2; while (playlists.some((p) => p.name === n)) n = `${base} ${i++}`; return n; };
  document.addEventListener("dragover", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const t = fileDropTarget(e.target);
    document.body.classList.add("filedrag");
    if (fileDropEl !== t.el) { if (fileDropEl) fileDropEl.classList.remove("drop"); fileDropEl = t.el; if (fileDropEl) fileDropEl.classList.add("drop"); }
    dropTip.textContent = fileDropText(t);
    dropTip.hidden = false;
    dropTip.style.left = `${Math.min(e.clientX + 16, innerWidth - dropTip.offsetWidth - 8)}px`;
    dropTip.style.top = `${Math.min(e.clientY + 18, innerHeight - 40)}px`;
    // Chrome repeats dragover while the files are held over the window, so a
    // pause means the drag left or was cancelled (Esc) without telling us.
    clearTimeout(fileDragTimer);
    fileDragTimer = setTimeout(endFileDrag, 450);
  });
  document.addEventListener("dragleave", (e) => { if (isFileDrag(e) && !e.relatedTarget) endFileDrag(); });
  document.addEventListener("drop", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    const t = fileDropTarget(e.target);
    endFileDrag();
    importDropped(e.dataTransfer.files, t);
  });
  const dropAcked = new Set();
  window.fmpDropAck = (id) => dropAcked.add(id);
  const importDropped = (files, t) => {
    if (!files || !files.length) return;
    const wv = window.chrome && window.chrome.webview;
    if (!wv || !wv.postMessageWithAdditionalObjects) { toast("Dropping files needs a newer Microsoft Edge WebView2. Add the folder in Settings instead."); return; }
    const id = ++seq;
    const list = [...files];
    const done = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    // WebView2 now and then loses a message carrying files, so it is sent
    // again until the app answers; the app acts on each drop only once.
    let tries = 0;
    const send = () => {
      if (!pending.has(id) || dropAcked.has(id)) return;
      if (tries++ >= 5) { pending.delete(id); toast("The dropped files couldn't be read. Try dropping them again."); return; }
      try { wv.postMessageWithAdditionalObjects(JSON.stringify({ fmpDrop: id }), list); } catch (e) { /* tried again below */ }
      setTimeout(send, 1200);
    };
    send();
    status("Adding what you dropped…");
    done.then(async (r) => {
      await refreshLibrary();
      const ids = r.ids.filter((x) => tracks.has(x));
      const lists = r.lists || [];
      const extra = [r.added ? `${r.added} new to your library` : "", r.folders ? `${r.folders} folder${r.folders > 1 ? "s" : ""} now watched` : "", r.ignored ? `${r.ignored} item${r.ignored > 1 ? "s" : ""} weren't music` : ""].filter(Boolean).join(", ");
      const tail = extra ? ` (${extra}).` : ".";
      const n = `${ids.length} song${ids.length === 1 ? "" : "s"}`;
      if (!ids.length) { toast(`No music was found in what you dropped${r.ignored ? `: ${r.ignored} item${r.ignored > 1 ? "s" : ""} weren't music files` : ""}.`); return; }
      if (t.kind === "pl") {
        playlists = await call("crate", { op: "add", name: t.name, ids });
        buildSide();
        if (view.playlist === t.name) renderView();
        toast(`Added ${n} to "${t.name}"${tail}`);
      } else if (t.kind === "newpl") {
        const base = lists.length === 1 ? lists[0].name : (prompt("Name the new playlist", "New playlist") || "").trim();
        if (!base) { toast(`Added ${n} to your library${tail}`); return; }
        const name = uniqueName(base);
        playlists = await call("crate", { op: "create", name, ids });
        buildSide();
        toast(`Made "${name}" with ${n}${tail}`);
      } else if (t.kind === "queue") {
        addToQueue(ids);
        if (extra) toast(`Added ${n} to Up next${tail}`);
      } else if (t.kind === "play") {
        playList(ids, 0, { keepOrder: true });
      } else {
        // Anywhere else: into the library, and a dropped M3U becomes a playlist.
        for (const l of lists) if (l.ids.length) playlists = await call("crate", { op: "create", name: uniqueName(l.name), ids: l.ids });
        if (lists.length) buildSide();
        if ((r.newFolders || []).length === 1) showAddedFolder(r.newFolders[0]);
        toast(`Added ${n} to your library${tail}${lists.length ? ` Made ${lists.length} playlist${lists.length > 1 ? "s" : ""} from the M3U file${lists.length > 1 ? "s" : ""}.` : ""}`);
      }
    }).catch((e) => toast(e.message));
  };

  // ---------------------------------------------------------------- start
  call("init").then(async (r) => {
    cfg = r;
    const saved = r.settings.prefs || {};
    prefs = { ...structuredClone(DEFAULT_PREFS), ...saved, mix: { ...DEFAULT_MIX, ...(saved.mix || {}) }, dj: { ...structuredClone(DEFAULT_DJ), ...(saved.dj || {}) } };
    // 1.2: the Smart DJ keeps the music going.
    if ((saved.mixV || 1) < 3) { prefs.mix.endless = true; prefs.mix.adapt = true; }
    // 1.1: presets learned the singing and the DJ fade.
    if ((saved.mixV || 1) < 2 && MIX_PRESETS[prefs.mix.preset]) Object.assign(prefs.mix, MIX_PRESETS[prefs.mix.preset].mix);
    prefs.mixV = 3;
    // 1.4: two decks on show, and a taller waveform to see them.
    if ((saved.waveV || 1) < 2) { prefs.waveView = "decks"; prefs.fsView = "decks"; if (!saved.waveH || saved.waveH === "M" || saved.waveH === "S") prefs.waveH = "L"; }
    prefs.waveV = 2;
    if (r.missing.length) { $("missing").hidden = false; $("missing").textContent = `Fusion Music's tools folder is missing ${r.missing.join(", ")}. Keep FusionMusic.exe next to its tools folder.`; }
    applyColours();
    refreshPal();
    applyWaveSize();
    applyQueueOpen();
    document.documentElement.classList.toggle("compact", prefs.compact);
    $("vol").value = prefs.volume;
    showWaveMode();
    await refreshLibrary();
    renderNowPlaying();
    renderQueue();
    status(`${tracks.size} songs`);
    requestAnimationFrame(frame);
  });
  HUI = window.HarmonyUI({
    $, h, tracks, toast, fmt, btn, viewHead, art, menu, songMenu, camColor, songColor, getWave, songPhrases, update, playNext, togglePlay, seekTo, spos, curTrack, curSlot, audio, startRec, stopRec,
    hasWave: (id) => waveCache.has(id), sameSong: (a, b) => isOtherVersion(a, [b]), ac: () => ac, bus: () => bus, isPlaying: () => playingNow, recOn: () => recOn,
    blocked: (e) => typing(e) || ["setDlg", "infoDlg", "smartDlg", "helpDlg"].some((id) => !$(id).hidden) || window.Look.isOpen(),
    go: (v) => { $("search").value = ""; view = v; selected.clear(); buildSide(); renderView(); },
  });
  // For automated tests (test builds reach the page over CDP).
  window.__fmp = { tracks, slots, spos, get queue() { return queue; }, get playlists() { return playlists; }, get folders() { return folders; }, get qi() { return qi; }, get trans() { return trans; }, get plan() { return plan; }, get prefs() { return prefs; }, get list() { return list; }, playList, next, prev, togglePlay, seekTo, setPrefs, makePlan, djOrder, djPick, fam, call, playNext, addToQueue, get djRecent() { return djRecent; }, curSlot, otherSlot, get playing() { return playingNow; }, songColor, startRec, stopRec, get harm() { return HUI; }, get analyser() { return analyser; }, get view() { return view; } };
})();
