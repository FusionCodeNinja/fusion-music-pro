// node tests/smartdj_test.js  - Smart DJ rules, no app needed.
const S = require("../web/smartdj.js");
let fails = 0, n = 0;
const check = (name, ok, info = "") => { n++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info !== "" ? `  [${JSON.stringify(info)}]` : ""}`); };
const T = (id, title, artist, extra = {}) => ({ id, title, artist, duration: 200, analysed: true, bpm: 124, camelot: "8A", energy: 6, ...extra });

// ---- names
const p = (title, artist = "A") => S.parse({ title, artist });
check("clean tag", p("Hello (Clean)").tags.has("clean") && p("Hello (Clean)").core === "hello");
check("dirty = explicit", p("Hello [Dirty]").tags.has("explicit"));
check("explicit after a dash", p("Hello - Explicit").tags.has("explicit") && p("Hello - Explicit").core === "hello");
check("record pool style", (() => { const x = p("Hello (Intro - Clean)"); return x.core === "hello" && x.tags.has("clean") && x.tags.has("dj"); })());
check("radio edit", p("Hello (Radio Edit)").tags.has("radio") && !p("Hello (Radio Edit)").related);
check("remaster is the same song", p("Hello - 2011 Remaster").core === "hello" && !p("Hello - 2011 Remaster").related);
check("remix is related", p("Hello (Club Remix)").related && p("Hello (Club Remix)").core === "hello");
check("live is related", p("Hello (Live at Wembley)").related);
check("extended mix is not a remix", !p("Hello (Extended Mix)").related && p("Hello (Extended Mix)").tags.has("dj"));
check("dub mix is related", p("Hello (Dub Mix)").related);
check("feat. is dropped", p("Hello (feat. Someone)").core === "hello" && p("Hello feat. Someone").core === "hello");
check("official video dropped", p("Hello (Official Video)").core === "hello" && p("Hello (Official Video)").tags.size === 0);
check("a subtitle stays (Part 2 is another song)", p("Hello (Part 2)").core === "hello part 2");
check("artist from the file name", (() => { const x = S.parse({ title: "07 - Adele - Hello (Clean)", artist: "" }); return x.core === "hello" && x.artists[0] === "adele" && x.tags.has("clean"); })());
check("artists split on feat, &, x", JSON.stringify(S.parse({ title: "x", artist: "Drake feat. Rihanna & Future" }).artists) === JSON.stringify(["drake", "rihanna", "future"]));
check("bare Clean at the end", p("Hello Clean").core === "hello" && p("Hello Clean").tags.has("clean"));
check("file tag says explicit", S.parse({ title: "Hello", artist: "A", advisory: "explicit" }).tags.has("explicit"));

// ---- families
const lib = [
  T("o", "Hello", "Adele"),
  T("c", "Hello (Clean)", "Adele"),
  T("d", "Hello (Dirty)", "Adele feat. X"),
  T("r", "Hello (Radio Edit)", "Adele", { duration: 180 }),
  T("m", "Hello (Club Remix)", "Adele"),
  T("m2", "Hello (Club Remix) [Clean]", "Adele"),
  T("l", "Hello (Lionel)", "Lionel Richie"),
  T("lr", "Hello", "Lionel Richie", { duration: 250 }),
  T("i1", "Intro", "Band", { duration: 60 }),
  T("i2", "Intro", "Band", { duration: 140 }),
  T("s", "track07", "", { sameAs: [["o", 0.9]] }),
  T("x", "Other Song", "Adele", { camelot: "8A", bpm: 124 }),
  T("mx", "Hello (Extended Remix)", "Adele", { sameAs: [["o", 0.7]] }),
];
const byId = new Map(lib.map((t) => [t.id, t]));
const fam = S.families(lib);
const f = (a, b) => fam.same(a) === fam.same(b);
const g = (a, b) => fam.group(a) === fam.group(b);
check("original, clean, dirty and radio edit are one song", f("o", "c") && f("o", "d") && f("o", "r"));
check("a file matched by sound joins them", f("o", "s"));
check("remix is related, not the same", !f("o", "m") && g("o", "m"));
check("a remix that sounds close is still its own song", !f("o", "mx") && g("o", "mx"));
check("clean remix = remix", f("m", "m2"));
check("same title, other artist: different song", !f("o", "lr") && !g("o", "lr"));
check("two Intros of different lengths stay apart", !f("i1", "i2"));
check("different song by the same artist stays apart", !f("o", "x"));
check("prefer clean picks the clean one", S.bestVersion(fam.members("o"), byId, fam, "clean") === "c");
check("prefer explicit picks the dirty one", S.bestVersion(fam.members("o"), byId, fam, "explicit") === "d");
check("prefer explicit, no dirty file: the original", S.bestVersion(["o", "c", "r"], byId, fam, "explicit") === "o");

// ---- picking
const dj = { versions: "clean", skipVersions: true, artistGap: 2, repeatHours: 3, energy: "steady", flow: true, learn: true, djVersions: true };
const base = (over = {}) => ({ fam, dj, tracksById: byId, recent: [], random: () => 0, now: 1e9, ...over });
let r = S.pick(base({ last: byId.get("x"), pool: lib }));
check("picks the clean version of Hello", r && r.id === "c", r);
r = S.pick(base({ last: byId.get("x"), pool: lib, recent: ["x", "o"] }));
check("never a version of a song that just played", r && !f(r.id, "o"), r);
check("...nor its remix right after", r && !g(r.id, "o"), r);
const lib2 = [
  T("a1", "One", "Alpha", { bpm: 124, camelot: "8A" }),
  T("a2", "Two", "Alpha", { bpm: 124, camelot: "8A" }),
  T("b1", "Three", "Beta", { bpm: 126, camelot: "9A" }),
  T("c1", "Four", "Gamma", { bpm: 140, camelot: "2B", energy: 9 }),
];
const id2 = new Map(lib2.map((t) => [t.id, t]));
const fam2 = S.families(lib2);
const b2 = (over) => ({ fam: fam2, dj, tracksById: id2, random: () => 0, now: 1e9, ...over });
r = S.pick(b2({ last: id2.get("a1"), pool: lib2, recent: ["a1"] }));
check("same artist is spaced out even when it fits better", r.id === "b1", r);
check("why it picked", r.why.includes("key fits (8A → 9A)") && r.why.some((w) => /124 → 126/.test(w)) && r.why.includes("new artist"), r.why);
r = S.pick(b2({ last: id2.get("a1"), pool: [id2.get("a2")], recent: ["a1"] }));
check("artist rule gives way when nothing else is left", r && r.id === "a2", r);
const c1b = { ...id2.get("c1"), bpm: 128, camelot: "8B", energy: 7 };
r = S.pick(b2({ last: id2.get("a1"), pool: [id2.get("b1"), c1b], tracksById: new Map([...id2, ["c1", c1b]]), recent: ["a1"] }));
check("positive control: without the skip it picks the better fit", r.id === "b1", r);
r = S.pick(b2({ last: id2.get("a1"), pool: [id2.get("b1"), c1b], tracksById: new Map([...id2, ["c1", c1b]]), recent: ["a1"], badPairs: new Set(["a1>b1"]) }));
check("a pair you skipped is avoided", r.id !== "b1", r);
const played = { ...id2.get("b1"), lastPlayed: 1e9 - 600 };
r = S.pick(b2({ last: id2.get("a1"), pool: [played, id2.get("c1")], tracksById: new Map([...id2, ["b1", played]]), recent: ["a1"] }));
check("a song played 10 minutes ago waits", r.id === "c1", r);
const skipped = { ...id2.get("b1"), skips: 4, lastSkipped: 1e9 - 3600 };
r = S.pick(b2({ last: id2.get("a1"), pool: [skipped, { ...id2.get("c1"), bpm: 126, camelot: "9A", energy: 6 }], tracksById: new Map([...id2, ["b1", skipped], ["c1", { ...id2.get("c1"), bpm: 126, camelot: "9A", energy: 6 }]]), recent: ["a1"] }));
check("a song you keep skipping comes up less", r.id === "c1", r);
check("energy build target rises", S.energyTarget("build", 4, null, 5) === 7 && S.energyTarget("down", 5, null, 8) === 6);

// ---- DJ order
const ord = S.order(byId.get("x"), lib.filter((t) => t.id !== "x"), { fam, dj, tracksById: byId });
const hellos = ord.filter((id) => f(id, "o"));
check("DJ order keeps one version of each song", hellos.length === 1 && hellos[0] === "c", ord);
check("DJ order keeps every other song", ord.length === lib.length - 1 - (fam.members("o").length - 1) - (fam.members("m").length - 1), ord);

// ---- review fixes (1.3.0)
{
  const P = (title, artist) => S.parse({ title, artist });
  check("artist in the title doesn't merge songs", P("Drake - One Dance - Radio Edit", "Drake").core === "one dance" && P("Drake - Hotline Bling - Radio Edit", "Drake").core === "hotline bling");
  check("...and the version word is still read", P("Drake - One Dance - Radio Edit", "Drake").tags.has("radio"));
  check("a subtitle with a version word stays", P("Song - The Single Life", "A").core === "song the single life");
  check("'Song - Single Version' is still a version", P("Song - Single Version", "A").core === "song");
  check("two dashes and a clean tag", P("Song - Radio Edit - Clean", "A").core === "song" && P("Song - Radio Edit - Clean", "A").tags.has("clean"));
  check("non-Latin titles keep their name", P("Лето 2", "Группа").core === "лето 2" && P("Зима 2", "Группа").core === "зима 2" && P("晴天", "周杰伦").core === "晴天");
  check("non-Latin artists are known", P("x", "周杰伦").artists[0] === "周杰伦");
  const L = [T("u1", "Лето 2", "Группа"), T("u2", "Зима 2", "Группа")];
  const FU = S.families(L);
  check("'Лето 2' and 'Зима 2' are two songs", FU.same("u1") !== FU.same("u2"));
  const D = [T("d1", "One Dance - Radio Edit", "Drake", { duration: 170 }), T("d2", "Hotline Bling - Radio Edit", "Drake", { duration: 260 })];
  const FD = S.families(D);
  check("two Drake radio edits are two songs", FD.same("d1") !== FD.same("d2"));
  // Artist gap 0 = any time: the same artist may come straight back if it fits best.
  const lib3 = [T("a1", "One", "Alpha", { bpm: 124, camelot: "8A" }), T("a2", "Two", "Alpha", { bpm: 124, camelot: "8A" }), T("b1", "Three", "Beta", { bpm: 140, camelot: "2B", energy: 9 })];
  const id3 = new Map(lib3.map((t) => [t.id, t]));
  const r0 = S.pick({ fam: S.families(lib3), dj: { ...dj, artistGap: 0 }, tracksById: id3, random: () => 0, now: 1e9, last: id3.get("a1"), pool: lib3, recent: ["a1"] });
  check("artist gap 'any time' allows the same artist", r0 && r0.id === "a2", r0);
  const r1 = S.pick({ fam: S.families(lib3), dj: { ...dj, artistGap: 2 }, tracksById: id3, random: () => 0, now: 1e9, last: id3.get("a1"), pool: lib3, recent: ["a1"] });
  check("positive control: gap 2 spaces the artist", r1 && r1.id === "b1", r1);
  // Big library: DJ order on 20,000 songs.
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const big = Array.from({ length: 20000 }, (_, i) => T(`s${i}`, `Song ${i}`, `Artist ${i % 900}`, { bpm: 80 + Math.floor(rnd() * 90), camelot: `${1 + Math.floor(rnd() * 12)}${rnd() < 0.5 ? "A" : "B"}`, energy: 1 + Math.floor(rnd() * 9), genre: ["House", "Pop", "Rock"][i % 3] }));
  const bigId = new Map(big.map((t) => [t.id, t]));
  let t0 = Date.now();
  const bf = S.families(big);
  const famMs = Date.now() - t0;
  t0 = Date.now();
  const o = S.order(big[0], big.slice(1), { fam: bf, dj, tracksById: bigId });
  const ms = Date.now() - t0;
  check("DJ order of 20,000 songs places every song", o.length === 19999 && new Set(o).size === 19999, o.length);
  check("...in under 20 s", ms < 20000, `${ms} ms (families ${famMs} ms)`);
  let smooth = 0; for (let i = 1; i < 2000; i++) { const a = bigId.get(o[i - 1]), b = bigId.get(o[i]); if (Math.min(...[1, 2, 0.5].map((k) => Math.abs(a.bpm * k - b.bpm) / b.bpm)) <= 0.03) smooth++; }
  check("...and the tempos still flow (first 2,000 steps within 3%)", smooth > 1800, smooth);
}

// Sound matches between properly named songs by different artists need 0.5.
{
  const L = [T("v1", "Sing Along", "Mira Vale", { sameAs: [["v2", 0.36], ["v3", 0.9]] }), T("v2", "Into the Blue", "Cassia Reed", { sameAs: [["v1", 0.36]] }), T("v3", "track07", "", { sameAs: [["v1", 0.9]] }), T("v4", "Night Song", "Other Artist", { sameAs: [["v1", 0.62]] })];
  const FV = S.families(L);
  check("a weak sound match between two named songs by different artists doesn't merge them", FV.same("v1") !== FV.same("v2"));
  check("a badly named copy is still caught", FV.same("v1") === FV.same("v3"));
  check("positive control: a strong match between named songs still merges", FV.same("v1") === FV.same("v4"));
}

console.log(`${n - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
