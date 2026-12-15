"use strict";
// Smart DJ for Fusion Music Pro: knows when two files are versions of the
// same song, chooses which version to play, and picks the next song the way
// a DJ would (tempo, key, energy, artist spacing, no repeats, learns skips).
// Pure functions: the page passes tracks in, nothing here touches the page.
(() => {
  // ------------------------------------------------------------ names
  const fold = (s) => (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const squash = (s) => fold(s).replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); // any script, not only a-z

  // Words in brackets (or after " - ") that name a version.
  const FEAT = /^(feat\.?|ft\.?|featuring|with|prod\.?|produced by)\s/;
  const EXPLICIT = /\b(explicit|dirty|uncensored|parental advisory|xplicit)\b/;
  const CLEAN = /\b(clean|censored)\b/;
  // Different recordings of a song: play them, but never near each other.
  const RELATED = /\b(re ?mix|rmx|bootleg|re ?work|re ?edit|flip|vip|mash ?up|cover|live|acoustic|unplugged|instrumental|acapella|a cappella|karaoke|sped up|slowed|nightcore|reverb|demo|dub|stripped|piano|orchestral|symphonic|session|version 2|sessions)\b/;
  // The same recording, cut or labelled differently: play only one.
  const SAME = /\b(radio|edit|single|album|original|extended|club edit|intro|outro|quick hit|short|main|remaster(ed)?|\d{4}|mono|stereo|official|music video|video|audio|lyrics?|visuali[sz]er|hq|hd|4k|transition|dj|mixed|full|version|clean|dirty|explicit|uncensored|censored)\b/;
  const RELATED_MIX = /\b(?!(?:original|extended|radio|main|clean|dirty|explicit|album|single|club edit)\b)[a-z0-9]+ mix\b/;

  const classify = (txt) => {
    const t = squash(txt);
    if (!t) return null;
    if (FEAT.test(fold(txt).trim() + " ")) return { feat: true };
    const tags = new Set();
    if (EXPLICIT.test(t)) tags.add("explicit");
    if (CLEAN.test(t)) tags.add("clean");
    if (/\bextended\b|\bintro\b|\bclub edit\b|\bdj\b/.test(t)) tags.add("dj");
    if (/\bradio\b|\bshort\b|\bquick hit\b/.test(t)) tags.add("radio");
    if (/\b(from|taken from|official|music video|lyrics?|visuali[sz]er|audio|hq|hd|4k)\b/.test(t) && !RELATED.test(t)) return { drop: true, tags };
    if (RELATED.test(t) || RELATED_MIX.test(t)) return { related: true, tags, label: t };
    // "2011 Remaster" or "Single Version" is a version; "The Single Life" is a
    // subtitle that happens to contain a version word, and stays in the name.
    if (SAME.test(t) && t.replace(new RegExp(SAME.source, "g"), " ").split(" ").filter((w) => w && !/^(the|a|an|of|and|mix|cut|copy)$/.test(w)).length === 0) return { same: true, tags, label: t };
    return null; // A subtitle, not a version: it stays part of the name.
  };

  const splitArtists = (a) => fold(a)
    .replace(/\b(feat\.?|ft\.?|featuring|with|vs\.?)\s/g, ",")
    .replace(/\s(x|and)\s/g, ",")
    .split(/[,&;\/+]/).map(squash).filter((x) => x && !/^(various|various artists|unknown|unknown artist|va)$/.test(x));

  // { core, artists, tags:Set, related, label }
  const parse = (t) => {
    let title = t.title || "";
    let artist = t.artist || "";
    title = title.replace(/^\s*\d{1,3}\s*[-.]\s+/, "");
    if (!artist && / [-–] /.test(title)) {
      const i = title.search(/ [-–] /);
      artist = title.slice(0, i);
      title = title.slice(i + 3);
    }
    // "Drake - One Dance - Radio Edit" with Drake as the artist tag.
    if (artist && / [-–] /.test(title)) {
      const i = title.search(/ [-–] /);
      if (squash(title.slice(0, i)) === squash(artist)) title = title.slice(i + 3);
    }
    const tags = new Set();
    let related = false;
    const labels = [];
    const feats = [];
    const take = (txt) => {
      const c = classify(txt);
      if (!c) return false;
      if (c.feat) { feats.push(txt.replace(FEAT, "")); return true; }
      (c.tags || []).forEach((x) => tags.add(x));
      if (c.related) { related = true; labels.push(c.label); }
      return true;
    };
    // Bracketed parts.
    title = title.replace(/[([{]([^)\]}]*)[)\]}]/g, (m, inner) => (take(inner) ? " " : m));
    // " - Radio Edit", " - 2011 Remaster", " - Clean": the last part only, twice
    // at most ("Song - Radio Edit - Clean"), so "A - B - Radio Edit" keeps "A - B".
    for (let k = 0; k < 2; k++) {
      const before = title;
      title = title.replace(/^(.*\S)\s[-–]\s(.+?)\s*$/, (m, head, tail) => (take(tail) ? head : m));
      if (title === before) break;
    }
    // "Song feat. Someone" without brackets.
    title = title.replace(/\s(feat\.?|ft\.?|featuring)\s.+$/i, (m) => { feats.push(m.replace(/^\s*(feat\.?|ft\.?|featuring)\s/i, "")); return " "; });
    // A bare "Clean"/"Dirty"/"Explicit" at the very end.
    title = title.replace(/\s(clean|dirty|explicit)(\s(version|edit))?\s*$/i, (m) => { take(m); return " "; });
    if (t.advisory === "explicit") tags.add("explicit");
    if (t.advisory === "clean") tags.add("clean");
    return { core: squash(title), artists: splitArtists(artist), tags, related, label: labels.join(", ") };
  };

  // ------------------------------------------------------------ families
  class UF {
    constructor() { this.p = new Map(); }
    find(x) { let r = x; while (this.p.has(r) && this.p.get(r) !== r) r = this.p.get(r); let y = x; while (y !== r) { const n = this.p.get(y); this.p.set(y, r); y = n; } return r; }
    join(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra < rb ? rb : ra, ra < rb ? ra : rb); }
  }

  // tracks: iterable of track objects (with id). Returns
  // { same(id): family id, group(id): wider group (remixes, live...), info: Map id -> parsed, members(id): ids in family }
  const families = (tracks) => {
    const list = [...tracks].filter((t) => t && !t.missing);
    const info = new Map(list.map((t) => [t.id, parse(t)]));
    const same = new UF(), group = new UF();
    const byCore = new Map();
    for (const t of list) {
      const p = info.get(t.id);
      if (!p.core) continue;
      if (!byCore.has(p.core)) byCore.set(p.core, []);
      byCore.get(p.core).push(t);
    }
    const groups = [];
    for (const g of byCore.values()) {
      if (g.length <= 60) { groups.push(g); continue; }
      // Thousands of "Track 01": compare within each artist only.
      const byArtist = new Map();
      for (const t of g) for (const a of info.get(t.id).artists.slice(0, 1)) { if (!byArtist.has(a)) byArtist.set(a, []); byArtist.get(a).push(t); }
      for (const sub of byArtist.values()) if (sub.length > 1) groups.push(sub);
    }
    for (const g of groups) {
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j], pa = info.get(a.id), pb = info.get(b.id);
        const sharedArtist = pa.artists.some((x) => pb.artists.includes(x));
        const noArtist = !pa.artists.length || !pb.artists.length;
        if (!sharedArtist && !noArtist) continue;
        const da = a.duration || 0, db = b.duration || 0;
        const close = da && db && Math.abs(da - db) <= Math.max(10, 0.12 * Math.max(da, db));
        // A name that is only the artist's name proves nothing: lengths must agree.
        const versionWords = (pa.tags.size || pb.tags.size) && !pa.artists.includes(pa.core) && !pb.artists.includes(pb.core);
        if (pa.related || pb.related) {
          // "Song (Club Remix)" and "Song (Club Remix) [Clean]" are one recording.
          if (pa.related && pb.related && pa.label === pb.label && (sharedArtist || close)) { same.join(a.id, b.id); group.join(a.id, b.id); }
          else group.join(a.id, b.id);
          continue;
        }
        // Same name, no version words: copies of one song only if the lengths agree
        // (two different songs called "Intro" stay apart).
        if (versionWords || close) {
          if (noArtist && !close && !versionWords) continue;
          same.join(a.id, b.id); group.join(a.id, b.id);
        }
      }
    }
    // Matched by sound (from the fingerprint pass).
    for (const t of list) for (const x of t.sameAs || []) {
      const o = Array.isArray(x) ? x[0] : x;
      if (!info.has(o)) continue;
      // A file named as a remix (or live...) stays its own song even if it sounds close.
      const pa = info.get(t.id), pb = info.get(o);
      // Two properly named songs by different artists need a much closer match:
      // dance tracks share stock drums and samples. A badly named copy
      // ("track07", no artist) is still caught at the normal level.
      const sim = Array.isArray(x) ? x[1] : 1;
      const named = (q) => q.core && q.artists.length;
      if (named(pa) && named(pb) && pa.core !== pb.core && !pa.artists.some((a) => pb.artists.includes(a)) && sim < 0.5) continue;
      if ((pa.related || pb.related) && !(pa.related && pb.related && pa.label === pb.label)) { group.join(t.id, o); continue; }
      same.join(t.id, o); group.join(t.id, o);
    }
    // Looked up once here: the DJ asks these thousands of times per pick.
    const sameOf = new Map(), groupOf = new Map();
    for (const t of list) { sameOf.set(t.id, same.find(t.id)); groupOf.set(t.id, group.find(t.id)); }
    const members = new Map();
    for (const t of list) { const f = sameOf.get(t.id); if (!members.has(f)) members.set(f, []); members.get(f).push(t.id); }
    const sameF = (id) => sameOf.get(id) ?? same.find(id);
    return {
      info,
      same: sameF,
      group: (id) => groupOf.get(id) ?? group.find(id),
      members: (id) => members.get(sameF(id)) || [id],
      sets: () => [...members.values()].filter((m) => m.length > 1),
    };
  };

  // Which version of a song to play. pref: "clean" | "explicit".
  const versionScore = (t, p, pref, djVersions) => {
    let s = 0;
    const clean = p.tags.has("clean"), dirty = p.tags.has("explicit");
    if (pref === "clean") s += clean ? 100 : dirty ? -100 : 0;
    else s += dirty ? 100 : clean ? -100 : p.tags.has("radio") ? 5 : 20; // the plain original is usually the explicit one
    if (djVersions && p.tags.has("dj")) s += 8;
    if (p.tags.has("radio")) s += djVersions ? -2 : 2;
    if (t.loved) s += 3;
    s += (t.rating || 0) * 0.6;
    const kbps = t.size && t.duration ? (t.size * 8) / t.duration / 1000 : 0;
    s += Math.min(4, kbps / 80);
    if (!t.analysed) s -= 30;
    return s;
  };
  const bestVersion = (ids, tracksById, fam, pref, djVersions) => {
    let best = null, bs = -Infinity;
    for (const id of ids) {
      const t = tracksById.get(id);
      if (!t || t.missing) continue;
      const s = versionScore(t, fam.info.get(id) || parse(t), pref, djVersions);
      if (s > bs || (s === bs && id < best)) { bs = s; best = id; }
    }
    return best;
  };
  const versionName = (t, fam) => {
    const p = fam.info.get(t.id) || parse(t);
    return p.tags.has("clean") ? "Clean" : p.tags.has("explicit") ? "Explicit" : p.tags.has("dj") ? "Extended" : p.tags.has("radio") ? "Radio edit" : "Original";
  };

  // ------------------------------------------------------------ picking
  const CAM = /^(\d{1,2})([AB])$/;
  const keyMatch = (a, b) => {
    const x = CAM.exec(a || ""), y = CAM.exec(b || "");
    if (!x || !y) return 1;
    const na = +x[1], nb = +y[1];
    if (na === nb && x[2] === y[2]) return 3;
    const d = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
    if (x[2] === y[2] && d === 1) return 2;
    if (na === nb) return 2;
    if (d === 2 && x[2] === y[2]) return 1;
    return 0;
  };
  const tempoGap = (a, b) => (a && b ? Math.min(...[1, 2, 0.5].map((k) => Math.abs(a * k - b) / b)) : null);
  const decade = (y) => { const n = parseInt(y, 10); return n > 1900 && n < 2200 ? n : null; };
  const genreKey = (g) => squash(g).split(" ")[0] || "";
  const gkCache = new Map();
  const genreKeyOf = (t) => { let k = gkCache.get(t.genre); if (k === undefined) { k = genreKey(t.genre); if (gkCache.size > 5000) gkCache.clear(); gkCache.set(t.genre, k); } return k; };

  // The energy the next song should have.
  const energyTarget = (shape, n, last, startE) => {
    const s = startE || 5;
    if (shape === "build") return Math.min(10, s + n * 0.5);
    if (shape === "down") return Math.max(2, s - n * 0.4);
    if (shape === "wave") return Math.max(2, Math.min(10, s + 2 * Math.sin(n / 2)));
    if (shape === "peak") return n < 12 ? Math.min(9, s + n * 0.5) : n < 24 ? 9 : Math.max(4, 9 - (n - 24) * 0.5);
    return last && last.energy ? last.energy : null;
  };

  // ctx: { last, pool:[tracks], recent:[ids newest last], fam, dj:{...}, now (s), badPairs:Set, sessionCount, startE, tracksById }
  // Returns { id, why:[...], cost } or null.
  const pick = (ctx) => {
    const { last, fam, dj } = ctx;
    const now = ctx.now || Date.now() / 1000;
    const recent = ctx.recent || [];
    const recentFams = new Set(recent.map((id) => fam.same(id)));
    const rg = dj.relatedGap ?? 8;
    const recentGroups = new Set((rg ? recent.slice(-rg) : []).map((id) => fam.group(id)));
    const artistsOf = (id) => (fam.info.get(id) || { artists: [] }).artists;
    const recentArtists = new Set((dj.artistGap ? recent.slice(-dj.artistGap) : []).flatMap(artistsOf)); // 0 = any time
    const target = energyTarget(dj.energy, ctx.sessionCount || 0, last, ctx.startE);
    // One candidate per song: the version you'd want.
    const seen = new Set();
    const cands = [];
    const inPool = ctx.inPool || new Set(ctx.pool.filter(Boolean).map((t) => t.id));
    for (const t of ctx.pool) {
      if (!t || t.missing || (last && t.id === last.id)) continue;
      const f = fam.same(t.id);
      if (seen.has(f)) continue;
      seen.add(f);
      const m = fam.members(t.id);
      const ids = m.length === 1 ? m : m.filter((id) => inPool.has(id));
      const best = dj.skipVersions === false || ids.length === 1 ? t.id : bestVersion(ids.length ? ids : [t.id], ctx.tracksById, fam, dj.versions, dj.djVersions);
      cands.push({ t: ctx.tracksById.get(best) || t, others: ids.length - 1 });
    }
    const repeatS = (dj.repeatHours ?? 3) * 3600;
    const lastFam = last ? fam.same(last.id) : null;
    const tiers = [
      (c) => !recentFams.has(fam.same(c.t.id)) && !recentGroups.has(fam.group(c.t.id)) && !(c.t.lastPlayed && now - c.t.lastPlayed < repeatS) && !artistsOf(c.t.id).some((a) => recentArtists.has(a)),
      (c) => !recentFams.has(fam.same(c.t.id)) && !recentGroups.has(fam.group(c.t.id)) && !(c.t.lastPlayed && now - c.t.lastPlayed < repeatS),
      (c) => !recentFams.has(fam.same(c.t.id)) && !(c.t.lastPlayed && now - c.t.lastPlayed < repeatS / 4),
      (c) => fam.same(c.t.id) !== lastFam,
    ];
    let pool = [];
    let tier = 0;
    for (; tier < tiers.length; tier++) { pool = cands.filter(tiers[tier]); if (pool.length) break; }
    if (!pool.length) return null;
    // The best three, without sorting the whole pool.
    const scored = [];
    for (const c of pool) {
      const x = { c, cost: cost(last, c.t, target, ctx) };
      if (scored.length < 3 || x.cost < scored[2].cost) { scored.push(x); scored.sort((a, b) => a.cost - b.cost); if (scored.length > 3) scored.pop(); }
    }
    // A little variety: one of the best three, the best most often.
    const top = scored.slice(0, Math.min(3, scored.length)).filter((x) => x.cost <= scored[0].cost + 3);
    const w = top.map((_, i) => [0.6, 0.27, 0.13][i]);
    let r = (ctx.random || Math.random)() * w.reduce((a, b) => a + b, 0), k = 0;
    while (k < top.length - 1 && r > w[k]) { r -= w[k]; k++; }
    const ch = top[k];
    return { id: ch.c.t.id, cost: ch.cost, tier, why: reasons(last, ch.c, target, ctx, tier) };
  };

  const cost = (a, b, target, ctx) => {
    const dj = ctx.dj;
    let c = 0;
    if (a) {
      const g = tempoGap(a.bpm, b.bpm);
      c += g == null ? 4 : g * 60;
      c += (3 - keyMatch(a.camelot, b.camelot)) * 3;
      if (target != null && b.energy) c += Math.abs(b.energy - target) * 1.5;
      else if (a.energy && b.energy) c += Math.abs(a.energy - b.energy) * 0.6;
      if (dj.flow !== false) {
        if (a.genre && b.genre && genreKeyOf(a) !== genreKeyOf(b)) c += 2;
        const ya = decade(a.year), yb = decade(b.year);
        if (ya && yb) c += Math.min(3, Math.abs(ya - yb) / 10);
      }
      if (dj.learn !== false && ctx.badPairs && ctx.badPairs.has(`${a.id}>${b.id}`)) c += 15;
    }
    if (dj.learn !== false && b.skips) {
      const age = b.lastSkipped ? ((ctx.now || Date.now() / 1000) - b.lastSkipped) / 86400 : 0;
      const plays = b.plays || 0;
      c += Math.min(6, (b.skips * 1.5) / (1 + plays * 0.3)) * (age > 60 ? 0.5 : 1);
    }
    if (b.loved) c -= 1.5;
    if ((b.rating || 0) >= 4) c -= 1;
    if (!b.analysed) c += 6;
    return c;
  };

  const reasons = (a, c, target, ctx, tier) => {
    const b = c.t, out = [];
    if (a) {
      const km = keyMatch(a.camelot, b.camelot);
      if (a.camelot && b.camelot) out.push(km === 3 ? `same key ${b.camelot}` : km === 2 ? `key fits (${a.camelot} → ${b.camelot})` : km === 1 ? `key ${b.camelot}` : `key change ${a.camelot} → ${b.camelot}`);
      const g = tempoGap(a.bpm, b.bpm);
      if (g != null) out.push(g < 0.005 ? `same tempo ${Math.round(b.bpm)} BPM` : `${Math.round(a.bpm)} → ${Math.round(b.bpm)} BPM`);
      if (b.energy && a.energy) {
        const d = b.energy - a.energy;
        out.push(target != null && ctx.dj.energy && ctx.dj.energy !== "steady" ? (d > 0 ? "energy going up" : d < 0 ? "energy coming down" : "energy holds") : d >= 2 ? "more energy" : d <= -2 ? "calmer" : "same energy");
      }
      const pa = ctx.fam.info.get(a.id), pb = ctx.fam.info.get(b.id);
      if (pa && pb && pa.artists.length && pb.artists.length && !pb.artists.some((x) => pa.artists.includes(x))) out.push("new artist");
    }
    if (b.loved) out.push("a favourite");
    if (c.others > 0) out.push(`${versionName(b, ctx.fam)} version`);
    if (tier >= 2) out.push("running low on fresh songs");
    return out;
  };

  // Up next order for a list (the DJ order button): each song picked after the last.
  // Each step only looks at the songs nearest in tempo (and at half and
  // double time), so 20,000 songs take seconds, not half an hour.
  const NEAR = 80;
  const order = (first, rest, ctx) => {
    const out = [];
    let last = first;
    const left = new Map(rest.map((t) => [t.id, t]));
    const byBpm = rest.filter((t) => t.bpm).sort((a, b) => a.bpm - b.bpm);
    const noBpm = rest.filter((t) => !t.bpm);
    const lower = (v) => { let lo = 0, hi = byBpm.length; while (lo < hi) { const m = (lo + hi) >> 1; if (byBpm[m].bpm < v) lo = m + 1; else hi = m; } return lo; };
    const drop = (t) => {
      if (!t.bpm) { const i = noBpm.indexOf(t); if (i >= 0) noBpm.splice(i, 1); return; }
      for (let i = lower(t.bpm); i < byBpm.length && byBpm[i].bpm === t.bpm; i++) if (byBpm[i] === t) { byBpm.splice(i, 1); return; }
    };
    const candidates = () => {
      if (left.size <= NEAR * 4 || !last || !last.bpm) return [...left.values()];
      const got = new Set();
      for (const v of [last.bpm, last.bpm * 2, last.bpm / 2]) {
        let hi = lower(v), lo = hi - 1, k = 0;
        while (k < NEAR && (lo >= 0 || hi < byBpm.length)) {
          const useLo = hi >= byBpm.length || (lo >= 0 && v - byBpm[lo].bpm <= byBpm[hi].bpm - v);
          got.add(useLo ? byBpm[lo--] : byBpm[hi++]);
          k++;
        }
      }
      for (const t of noBpm.slice(0, 40)) got.add(t);
      return [...got];
    };
    const recent = first ? [first.id] : [];
    let n = 0;
    while (left.size) {
      const r = pick({ ...ctx, last, pool: candidates(), recent: recent.slice(-40), sessionCount: n++, random: () => 0, dj: { ...ctx.dj, repeatHours: 0 } });
      if (!r) break;
      out.push(r.id);
      // The chosen song and its other versions leave the pool.
      for (const id of ctx.fam.members(r.id)) { const t = left.get(id); if (t) { left.delete(id); drop(t); } }
      recent.push(r.id);
      last = ctx.tracksById.get(r.id);
    }
    return out;
  };

  const api = { parse, families, bestVersion, versionName, pick, order, keyMatch, energyTarget };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else self.SmartDJ = api; // the page, or the DJ order worker

})();
