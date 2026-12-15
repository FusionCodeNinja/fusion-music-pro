"use strict";
// Drawing for Fusion Music Pro: treemap (storage map), bar charts,
// histograms, the Camelot key wheel and the full-screen visualizer.
(() => {
  const fit = (c, cssH) => {
    const dpr = window.devicePixelRatio || 1;
    if (cssH) c.style.height = `${cssH}px`;
    const r = c.getBoundingClientRect();
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    return { w: c.width, h: c.height, dpr, ctx: c.getContext("2d") };
  };
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  // Squarified treemap: items [{value, ...}] into rect -> [{item, x, y, w, h}].
  const squarify = (items, x, y, w, h) => {
    const out = [];
    const total = items.reduce((s, i) => s + i.value, 0);
    if (!total || w <= 0 || h <= 0) return out;
    const scale = (w * h) / total;
    const rest = items.map((i) => ({ item: i, area: i.value * scale })).sort((a, b) => b.area - a.area);
    let rx = x, ry = y, rw = w, rh = h;
    while (rest.length) {
      const side = Math.min(rw, rh);
      let row = [rest[0]];
      let worst = (r) => {
        const s = r.reduce((a, b) => a + b.area, 0);
        const mx = Math.max(...r.map((q) => q.area)), mn = Math.min(...r.map((q) => q.area));
        return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
      };
      let k = 1;
      while (k < rest.length && worst([...row, rest[k]]) <= worst(row)) { row.push(rest[k]); k++; }
      rest.splice(0, row.length);
      const sum = row.reduce((a, b) => a + b.area, 0);
      if (rw >= rh) {
        const cw = sum / rh;
        let cy = ry;
        for (const r of row) { const ch = r.area / cw; out.push({ item: r.item, x: rx, y: cy, w: cw, h: ch }); cy += ch; }
        rx += cw; rw -= cw;
      } else {
        const ch = sum / rw;
        let cx = rx;
        for (const r of row) { const cw = r.area / ch; out.push({ item: r.item, x: cx, y: ry, w: cw, h: ch }); cx += cw; }
        ry += ch; rh -= ch;
      }
    }
    return out;
  };

  const treemap = (el, items) => {
    el.replaceChildren();
    const r = el.getBoundingClientRect();
    for (const b of squarify(items.filter((i) => i.value > 0), 0, 0, r.width, r.height)) {
      const d = document.createElement("button");
      d.type = "button";
      d.className = "tm";
      Object.assign(d.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, background: b.item.color });
      if (b.w > 54 && b.h > 30) {
        d.textContent = b.item.label;
        const s = document.createElement("small");
        s.textContent = b.item.sub || "";
        d.appendChild(s);
      }
      d.title = `${b.item.label}\n${b.item.sub || ""}`;
      if (b.item.onclick) d.addEventListener("click", b.item.onclick);
      el.appendChild(d);
    }
  };

  // Horizontal bars: [{label, value, color}].
  const bars = (c, data, opts = {}) => {
    const rowH = 22;
    const { w, dpr, ctx } = fit(c, Math.max(40, data.length * rowH + 4));
    const max = Math.max(1, ...data.map((d) => d.value));
    const labelW = 120 * dpr;
    ctx.font = `600 ${11.5 * dpr}px Inter, sans-serif`;
    ctx.textBaseline = "middle";
    data.forEach((d, i) => {
      const y = (i * rowH + rowH / 2) * dpr;
      ctx.fillStyle = css("--muted");
      ctx.fillText(d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label, 0, y);
      const bw = ((w - labelW - 50 * dpr) * d.value) / max;
      ctx.fillStyle = d.color;
      ctx.shadowColor = d.color;
      ctx.shadowBlur = 8 * dpr;
      ctx.beginPath();
      ctx.roundRect(labelW, y - 6 * dpr, Math.max(2 * dpr, bw), 12 * dpr, 4 * dpr);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = css("--ink");
      ctx.fillText(opts.fmt ? opts.fmt(d.value) : String(d.value), labelW + bw + 6 * dpr, y);
    });
  };

  // Vertical columns: [{label, value, color}], labels every `every`.
  const columns = (c, data, opts = {}) => {
    const { w, h, dpr, ctx } = fit(c, opts.height || 150);
    const max = Math.max(1, ...data.map((d) => d.value));
    const bw = w / data.length;
    const base = h - 18 * dpr;
    ctx.font = `600 ${10.5 * dpr}px Inter, sans-serif`;
    ctx.textAlign = "center";
    data.forEach((d, i) => {
      const bh = ((base - 6 * dpr) * d.value) / max;
      ctx.fillStyle = d.color;
      ctx.shadowColor = d.color;
      ctx.shadowBlur = 6 * dpr;
      ctx.beginPath();
      ctx.roundRect(i * bw + 1.5 * dpr, base - bh, bw - 3 * dpr, bh, [3 * dpr, 3 * dpr, 0, 0]);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (i % (opts.every || 1) === 0) {
        ctx.fillStyle = css("--muted");
        ctx.fillText(d.label, i * bw + bw / 2, h - 5 * dpr);
      }
    });
  };

  // The Camelot wheel: outer ring = B (major), inner = A (minor).
  const wheel = (c, counts, colorOf) => {
    const { w, h, dpr, ctx } = fit(c, 260);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 6 * dpr;
    const max = Math.max(1, ...Object.values(counts));
    ctx.font = `800 ${11 * dpr}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let n = 1; n <= 12; n++) {
      for (const [ring, letter, r0, r1] of [[0, "B", R * 0.66, R], [1, "A", R * 0.33, R * 0.64]]) {
        const a0 = ((n - 1) / 12) * Math.PI * 2 - Math.PI / 2 - Math.PI / 12, a1 = a0 + Math.PI / 6;
        const k = `${n}${letter}`;
        const v = counts[k] || 0;
        ctx.globalAlpha = 0.18 + 0.82 * (v / max);
        ctx.fillStyle = colorOf(k);
        ctx.beginPath();
        ctx.arc(cx, cy, r1, a0 + 0.01, a1 - 0.01);
        ctx.arc(cx, cy, r0, a1 - 0.01, a0 + 0.01, true);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        const am = (a0 + a1) / 2, rm = (r0 + r1) / 2;
        ctx.fillStyle = v ? "#0b0b0b" : css("--muted");
        ctx.fillText(v ? `${k} · ${v}` : k, cx + Math.cos(am) * rm, cy + Math.sin(am) * rm);
        void ring;
      }
    }
  };

  // Full-screen visualizer: a ring of spectrum bars around a glowing core.
  const ring = (c, an, color, t) => {
    const { w, h, dpr, ctx } = c.__fit && c.__fit.w === Math.round(c.getBoundingClientRect().width * (window.devicePixelRatio || 1)) ? c.__fit : (c.__fit = fit(c));
    ctx.clearRect(0, 0, w, h);
    if (!an) return;
    const data = c.__buf || (c.__buf = new Uint8Array(an.frequencyBinCount));
    an.getByteFrequencyData(data);
    const cx = w * 0.72, cy = h * 0.42, R = Math.min(w, h) * 0.16;
    let energy = 0;
    for (let i = 0; i < 40; i++) energy += data[i];
    energy /= 40 * 255;
    const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * (1.6 + energy));
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.35 + energy * 0.5;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, R * (1.6 + energy), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    const n = 120;
    ctx.lineCap = "round";
    ctx.lineWidth = 4 * dpr;
    for (let i = 0; i < n; i++) {
      const f = Math.floor(Math.pow(i / n, 1.8) * data.length * 0.7);
      const v = data[f] / 255;
      const a = (i / n) * Math.PI * 2 + t * 0.00015;
      const r0 = R + 6 * dpr, r1 = r0 + v * R * 1.15 + 2 * dpr;
      ctx.strokeStyle = `hsla(${(i / n) * 360 + t * 0.02}, 95%, ${55 + v * 15}%, ${0.55 + v * 0.45})`;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  };

  window.Viz = { treemap, bars, columns, wheel, ring, squarify };
})();
