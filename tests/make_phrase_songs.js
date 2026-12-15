// Songs with a known phrase structure and real singing, for the phrase
// engine: node tests/make_phrase_songs.js OUTDIR
const { execFileSync } = require("child_process");
const FF = process.env.FFMPEG || "ffmpeg";
const SR = 44100;
const out = process.argv[2];
const load = (p) => { const b = execFileSync(FF, ["-v", "error", "-i", p, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer, b.byteOffset, b.length / 4).slice(); };
const vox = load(`${__dirname}/vox/qi-feng-le-zh-vocals.wav`);
const vox2 = load(`${__dirname}/vox/piao-yang-guo-hai-lai-kan-ni-vocals.wav`);
let seed = 1; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
const sung = (src, start, secs) => {
  const n = Math.floor(secs * SR), s = new Float32Array(n);
  // The clip is short: it repeats from its start as often as needed.
  let j = Math.floor(start * SR) % src.length, peak = 1e-9;
  for (let i = 0; i < n; i++) { if (j >= src.length) j = 0; s[i] = src[j++]; peak = Math.max(peak, Math.abs(s[i])); }
  const f = Math.floor(0.05 * SR);
  for (let i = 0; i < f; i++) { s[i] *= i / f; s[n - 1 - i] *= i / f; }
  for (let i = 0; i < n; i++) s[i] = (s[i] / peak) * 0.5;
  return s;
};
const song = (bpm, sections, vsrc, lead = 0.5) => {
  const beat = 60 / bpm, bar = 4 * beat;
  const total = lead + sections.reduce((a, s) => a + s[0], 0) * bar + 1;
  const x = new Float32Array(Math.floor(total * SR));
  const add = (s, arr) => { for (let i = 0; i < arr.length && s + i < x.length; i++) x[s + i] += arr[i]; };
  const notes = [55, 55 * 1.189, 55 * 0.891, 55 * 1.335];
  let t0 = lead, voff = 2;
  for (const [bars, kind] of sections) {
    for (let k = 0; k < bars; k++) {
      const bs = t0 + k * bar;
      if (kind !== "break") for (let q = 0; q < 4; q++) {
        const n = Math.floor(0.25 * SR), kick = new Float32Array(n);
        let ph = 0;
        for (let i = 0; i < n; i++) { const tt = i / SR; ph += (2 * Math.PI * (50 + 60 * Math.exp(-tt * 30))) / SR; kick[i] = 0.8 * Math.sin(ph) * Math.exp(-tt * 9); }
        add(Math.floor((bs + q * beat) * SR), kick);
        const m = Math.floor(0.04 * SR), hat = new Float32Array(m);
        for (let i = 0; i < m; i++) hat[i] = 0.15 * rnd() * Math.exp((-i / SR) * 60);
        add(Math.floor((bs + q * beat + beat / 2) * SR), hat);
      }
      const n = Math.floor(bar * SR), f = notes[k % 4], b = new Float32Array(n);
      for (let i = 0; i < n; i++) { const tt = i / SR; b[i] = kind !== "break" ? 0.25 * Math.sin(2 * Math.PI * f * tt) : 0.12 * (Math.sin(2 * Math.PI * f * 4 * tt) + Math.sin(2 * Math.PI * f * 5 * tt)); }
      add(Math.floor(bs * SR), b);
    }
    if (kind === "sing") { add(Math.floor(t0 * SR), sung(vsrc, voff, bars * bar)); voff += bars * bar; }
    t0 += bars * bar;
  }
  let peak = 1e-9; for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] = Number.isFinite(x[i]) ? (x[i] / peak) * 0.9 : 0;
  return x;
};
const save = (x, name) => execFileSync(FF, ["-v", "error", "-y", "-f", "f32le", "-ar", String(SR), "-ac", "1", "-i", "-", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k", "-metadata", `title=${name}`, "-metadata", "artist=Phrase Test", "-metadata", "genre=House", `${out}/${name}.mp3`], { input: Buffer.from(x.buffer) });
// A: intro 16, verse 16 sung, break 8, chorus 16 sung, outro 16 = 72 bars; its outro starts at bar 56.
save(song(124, [[16, "intro"], [16, "sing"], [8, "break"], [16, "sing"], [16, "intro"]], vox), "Phrase A");
// B: intro 16, verse 24 sung, outro 16; its singing starts at bar 16.
save(song(126, [[16, "intro"], [24, "sing"], [16, "intro"]], vox2), "Phrase B");
// C: only 8 bars after the singing (the mix must wait for the words).
save(song(124, [[16, "intro"], [16, "sing"], [8, "break"], [24, "sing"], [8, "intro"]], vox), "Phrase C");
console.log("ok");
