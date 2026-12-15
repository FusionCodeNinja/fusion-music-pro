"use strict";
// FusionDJ Pro audio worklets.
//  "deck": plays one track. Vinyl mode reads at the tempo rate (pitch moves
//  with it). Key lock uses WSOLA (waveform-similarity overlap-add): grains
//  read at the pitch ratio, placed at the tempo rate, each one nudged to
//  line up with how the last one would have carried on, so tempo and key
//  move independently. Loops, seeking and play/pause are click-free.
//  "rectap": passes sound through and, while recording, hands 16-bit PCM
//  to the page in quarter-second chunks.

const GRAIN = 2048;
const HOP = GRAIN / 2;
const SEARCH = 384;
const CORR = 512;

class Deck extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.L = null;
    this.R = null;
    this.len = 0;
    this.pos = 0; // source samples
    this.playing = false;
    this.rate = 1; // tempo
    this.nudge = 1;
    this.pitch = 1; // pitch ratio (key lock only)
    this.keylock = true;
    // Once time-stretching starts it stays on until a seek or a stop, so a
    // tempo that returns to exactly 1 (ease-back, sync nudges) never switches
    // modes mid-song: a switch used to skip a few ms or dip to silence.
    this.stretching = false;
    this.loop = null; // [in, out] samples
    this.gain = 0; // fade for click-free starts and stops
    this.target = 0;
    this.win = new Float32Array(GRAIN);
    for (let i = 0; i < GRAIN; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / GRAIN);
    this.fifoL = new Float32Array(HOP * 4);
    this.fifoR = new Float32Array(HOP * 4);
    this.fifoN = 0;
    this.tailL = new Float32Array(HOP);
    this.tailR = new Float32Array(HOP);
    this.prev = -1; // source start of the last grain
    this.reportAt = 0;
    this.endedSent = false;
    this.port.onmessage = (e) => this.msg(e.data);
    // Messages given up front (offline renders, where port messages arrive late).
    const pre = options && options.processorOptions && options.processorOptions.messages;
    if (pre) for (const m of pre) this.msg(m);
  }

  msg(m) {
    switch (m.type) {
      case "load":
        this.L = m.L;
        this.R = m.R || m.L;
        this.len = this.L.length;
        this.pos = 0;
        this.playing = false;
        this.loop = null;
        this.gain = this.target = 0;
        this.reset();
        break;
      case "play":
        this.playing = true;
        this.target = 1;
        this.endedSent = false;
        break;
      case "pause":
        this.target = 0;
        break;
      case "seek":
        this.pos = Math.max(0, Math.min(this.len - 1, m.pos * sampleRate));
        this.reset();
        if (this.playing) this.gain = 0;
        this.endedSent = false;
        break;
      case "rate": this.rate = m.v; break;
      case "nudge": this.nudge = m.v; break;
      case "pitch": this.pitch = m.v; break;
      case "keylock": this.keylock = m.v; this.reset(); this.stretching = false; break;
      case "loop": this.loop = m.v ? [m.v[0] * sampleRate, m.v[1] * sampleRate] : null; break;
      case "unload": this.L = this.R = null; this.len = 0; this.playing = false; break;
    }
  }

  reset() {
    this.stretching = false;
    this.fifoN = 0;
    this.tailL.fill(0);
    this.tailR.fill(0);
    this.prev = -1;
  }

  // Cubic (Catmull-Rom) read at a fractional position.
  read(buf, p) {
    const i = Math.floor(p);
    const f = p - i;
    const n = this.len;
    const a = buf[i - 1 >= 0 ? i - 1 : 0];
    const b = buf[i < n ? i : n - 1];
    const c = buf[i + 1 < n ? i + 1 : n - 1];
    const d = buf[i + 2 < n ? i + 2 : n - 1];
    if (i < 0 || i >= n) return 0;
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }

  wrapLoop() {
    if (this.loop && this.pos >= this.loop[1]) {
      const span = this.loop[1] - this.loop[0];
      if (span > 16) {
        this.pos -= span * Math.ceil((this.pos - this.loop[1] + 1) / span);
        if (this.pos < this.loop[0]) this.pos = this.loop[0];
      }
    }
  }

  // One WSOLA grain: HOP samples into the fifo.
  grain() {
    const P = this.pitch;
    const span = GRAIN * P;
    let start = this.pos;
    if (this.prev >= 0) {
      // Where the last grain's sound naturally carries on.
      const natural = this.prev + HOP * P;
      let best = 0;
      let bestScore = -Infinity;
      for (let d = -SEARCH; d <= SEARCH; d += 8) {
        const s = start + d;
        if (s < 0 || s + span >= this.len) continue;
        let score = 0;
        for (let j = 0; j < CORR; j += 4) {
          const q = j * P;
          score += (this.read(this.L, s + q) + this.read(this.R, s + q)) * (this.read(this.L, natural + q) + this.read(this.R, natural + q));
        }
        if (score > bestScore) { bestScore = score; best = d; }
      }
      start += best;
    }
    const w = this.win;
    const base = this.fifoN;
    for (let j = 0; j < HOP; j++) {
      const p = start + j * P;
      this.fifoL[base + j] = this.tailL[j] + w[j] * this.read(this.L, p);
      this.fifoR[base + j] = this.tailR[j] + w[j] * this.read(this.R, p);
    }
    for (let j = HOP; j < GRAIN; j++) {
      const p = start + j * P;
      this.tailL[j - HOP] = w[j] * this.read(this.L, p);
      this.tailR[j - HOP] = w[j] * this.read(this.R, p);
    }
    this.fifoN += HOP;
    this.prev = start;
    this.pos += HOP * this.rate * this.nudge;
    this.wrapLoop();
  }

  process(_in, outputs) {
    const out = outputs[0];
    const oL = out[0];
    const oR = out[1] || out[0];
    const n = oL.length;
    if (!this.L || (!this.playing && this.gain === 0)) {
      oL.fill(0);
      if (out[1]) oR.fill(0);
      this.report();
      return true;
    }
    const step = 1 / 256;
    const want = this.keylock && (Math.abs(this.rate * this.nudge - 1) > 1e-4 || Math.abs(this.pitch - 1) > 1e-4);
    if (want && !this.stretching) {
      // Start stretching without a dip: one grain is made and thrown away
      // so the first one heard overlaps a real tail, starting where direct
      // playback was.
      this.reset();
      this.stretching = true;
      const back = HOP * this.pitch; // so the kept tail starts exactly at pos
      const was = this.pos;
      this.pos = Math.max(0, was - back);
      this.grain();
      this.fifoN = 0;
      this.pos = was;
    }
    if (this.keylock && this.stretching) {
      while (this.fifoN < n) this.grain();
      for (let i = 0; i < n; i++) {
        this.gain += this.gain < this.target ? Math.min(step, this.target - this.gain) : -Math.min(step, this.gain - this.target);
        oL[i] = this.fifoL[i] * this.gain;
        oR[i] = this.fifoR[i] * this.gain;
      }
      this.fifoL.copyWithin(0, n, this.fifoN);
      this.fifoR.copyWithin(0, n, this.fifoN);
      this.fifoN -= n;
    } else {
      if (this.fifoN) this.reset();
      const r = this.rate * this.nudge;
      for (let i = 0; i < n; i++) {
        this.gain += this.gain < this.target ? Math.min(step, this.target - this.gain) : -Math.min(step, this.gain - this.target);
        oL[i] = this.read(this.L, this.pos) * this.gain;
        oR[i] = this.read(this.R, this.pos) * this.gain;
        if (this.gain > 0 || this.target > 0) this.pos += r;
        this.wrapLoop();
      }
    }
    if (this.target === 0 && this.gain === 0) { this.playing = false; this.reset(); }
    if (this.pos >= this.len - 1) {
      this.pos = this.len - 1;
      this.playing = false;
      this.target = 0;
      this.gain = 0;
      if (!this.endedSent) { this.endedSent = true; this.port.postMessage({ type: "ended" }); }
    }
    this.report();
    return true;
  }

  report() {
    if (currentTime < this.reportAt) return;
    this.reportAt = currentTime + 0.015;
    // What's being heard now is behind `pos` by the fifo (key lock).
    const lag = this.fifoN * this.rate * this.nudge;
    this.port.postMessage({ type: "pos", pos: Math.max(0, this.pos - lag) / sampleRate, t: currentTime, playing: this.playing });
  }
}

class RecTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.buf = new Int16Array(Math.round(sampleRate / 4) * 2);
    this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "start") { this.on = true; this.n = 0; }
      if (e.data === "stop") { this.flush(); this.on = false; this.port.postMessage({ type: "stopped" }); }
    };
  }
  flush() {
    if (!this.n) return;
    const chunk = this.buf.slice(0, this.n);
    this.port.postMessage({ type: "pcm", data: chunk.buffer }, [chunk.buffer]);
    this.n = 0;
  }
  process(inputs, outputs) {
    const i = inputs[0];
    const o = outputs[0];
    if (!i || !i.length) return true;
    const L = i[0];
    const R = i[1] || i[0];
    o[0].set(L);
    if (o[1]) o[1].set(R);
    if (this.on) {
      for (let k = 0; k < L.length; k++) {
        this.buf[this.n++] = Math.max(-32768, Math.min(32767, Math.round(L[k] * 32767)));
        this.buf[this.n++] = Math.max(-32768, Math.min(32767, Math.round(R[k] * 32767)));
        if (this.n >= this.buf.length) this.flush();
      }
    }
    return true;
  }
}

registerProcessor("deck", Deck);
registerProcessor("rectap", RecTap);
