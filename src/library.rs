//! The music library: folders to watch, tracks with tags and analysis,
//! crates, hot cues. Kept in library.json; waveforms in cache\<id>.wave.
//! Scanning and analysis run in the background and report progress.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use crate::analysis::{self, exe, hidden};
use crate::{fingerprint, vocals};

pub const AUDIO_EXT: &[&str] = &["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "aiff", "aif", "wma", "alac"];

pub type Notify = Arc<dyn Fn(Value) + Send + Sync>;

/// Is path `p` (lower case) inside folder `dir` (lower case), or the folder itself?
fn inside(p: &str, dir: &str) -> bool {
    let d = dir.trim_end_matches(['\\', '/']);
    p == d || (p.starts_with(d) && matches!(p.as_bytes().get(d.len()), Some(b'\\') | Some(b'/')))
}

/// The path with `.` and `..` worked out, so a song reached through an M3U's
/// relative path is the same song as the one already in the library.
pub fn tidy(p: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if !matches!(out.components().next_back(), None | Some(Component::RootDir) | Some(Component::Prefix(_))) {
                    out.pop();
                }
            }
            c => out.push(c.as_os_str()),
        }
    }
    out
}

pub fn track_id(p: &Path) -> String {
    let h = Sha256::digest(p.display().to_string().to_lowercase().as_bytes());
    h[..8].iter().map(|b| format!("{b:02x}")).collect()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn mtime(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// Fields the page may change on a track.
const EDITABLE: &[&str] = &["title", "artist", "album", "genre", "rating", "comment", "cues", "loops", "bpm", "grid", "camelot", "key", "color", "plays", "lastPlayed", "loved", "year", "skips"];

pub struct Lib {
    pub folders: Vec<String>,
    /// Songs added on their own (dropped onto the window), outside the folders.
    pub files: Vec<String>,
    pub tracks: Map<String, Value>,
    pub crates: Vec<Value>,
    /// Recently played: [{id, t}], newest last.
    pub history: Vec<Value>,
    dirty: bool,
    /// Background results (analysis, versions, singing): saved at most once a
    /// minute, so a big library isn't rewritten every 3 seconds for days.
    dirty_bg: bool,
    last_save: Instant,
}

#[derive(Clone)]
pub struct Library {
    pub inner: Arc<Mutex<Lib>>,
    dir: PathBuf,
    tools: PathBuf,
    notify: Notify,
    scanning: Arc<AtomicBool>,
    /// A folder was added during a scan: scan again when this one ends.
    scan_again: Arc<AtomicBool>,
    queue: Arc<Mutex<Vec<String>>>,
    /// Second pass, after every track has its waveform: where the singing is.
    vqueue: Arc<Mutex<Vec<String>>>,
    /// Sound fingerprints, compared to find other versions of each song.
    fqueue: Arc<Mutex<Vec<String>>>,
    vmodel: Arc<std::sync::OnceLock<Option<Arc<vocals::Model>>>>,
    workers: Arc<AtomicUsize>,
    done_count: Arc<AtomicUsize>,
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

impl Library {
    pub fn open(dir: PathBuf, tools: PathBuf, notify: Notify) -> Library {
        let _ = std::fs::create_dir_all(dir.join("cache"));
        let v: Value = std::fs::read(dir.join("library.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(json!({}));
        let folders = v["folders"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let files = v["files"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let tracks = v["tracks"].as_object().cloned().unwrap_or_default();
        let crates = v["crates"].as_array().cloned().unwrap_or_default();
        let history = v["history"].as_array().cloned().unwrap_or_default();
        let lib = Library {
            inner: Arc::new(Mutex::new(Lib { folders, files, tracks, crates, history, dirty: false, dirty_bg: false, last_save: Instant::now() })),
            dir,
            tools,
            notify,
            scanning: Arc::new(AtomicBool::new(false)),
            scan_again: Arc::new(AtomicBool::new(false)),
            queue: Arc::new(Mutex::new(Vec::new())),
            vqueue: Arc::new(Mutex::new(Vec::new())),
            fqueue: Arc::new(Mutex::new(Vec::new())),
            vmodel: Arc::new(std::sync::OnceLock::new()),
            workers: Arc::new(AtomicUsize::new(0)),
            done_count: Arc::new(AtomicUsize::new(0)),
        };
        // Saves changes every few seconds, off the page's thread.
        let l2 = lib.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(3));
            l2.save(false);
        });
        lib
    }

    /// Everything not yet on disk (on quitting, after a scan).
    pub fn save_if_dirty(&self) {
        self.save(true);
    }

    fn save(&self, all: bool) {
        let body = {
            let mut l = self.inner.lock().unwrap();
            let due = l.dirty || (l.dirty_bg && (all || l.last_save.elapsed() > Duration::from_secs(60)));
            if !due {
                return;
            }
            l.dirty = false;
            l.dirty_bg = false;
            l.last_save = Instant::now();
            // Written straight from the library, without copying it first.
            let mut b = Vec::with_capacity(1 << 20);
            b.extend_from_slice(b"{\"folders\":");
            let _ = serde_json::to_writer(&mut b, &l.folders);
            b.extend_from_slice(b",\"files\":");
            let _ = serde_json::to_writer(&mut b, &l.files);
            b.extend_from_slice(b",\"tracks\":");
            let _ = serde_json::to_writer(&mut b, &l.tracks);
            b.extend_from_slice(b",\"crates\":");
            let _ = serde_json::to_writer(&mut b, &l.crates);
            b.extend_from_slice(b",\"history\":");
            let _ = serde_json::to_writer(&mut b, &l.history);
            b.push(b'}');
            b
        };
        let tmp = self.dir.join("library.json.tmp");
        if std::fs::write(&tmp, body).is_ok() {
            let _ = std::fs::rename(&tmp, self.dir.join("library.json"));
        }
    }

    fn touch(l: &mut Lib) {
        l.dirty = true;
    }

    fn touch_bg(l: &mut Lib) {
        l.dirty_bg = true;
    }

    pub fn cover_path(&self, id: &str) -> PathBuf {
        self.dir.join("cache").join(format!("{id}.jpg"))
    }

    /// A play: count, time, and the history list (500 kept).
    pub fn played(&self, id: &str) -> Result<Value, String> {
        let mut l = self.inner.lock().unwrap();
        let t = l.tracks.get_mut(id).ok_or("That track isn't in the library.")?;
        let plays = t["plays"].as_u64().unwrap_or(0) + 1;
        t["plays"] = json!(plays);
        t["lastPlayed"] = json!(now());
        let mut out = t.clone();
        out["id"] = json!(id);
        l.history.push(json!({"id": id, "t": now()}));
        let n = l.history.len();
        if n > 500 {
            l.history.drain(..n - 500);
        }
        Self::touch(&mut l);
        Ok(out)
    }

    pub fn wave_path(&self, id: &str) -> PathBuf {
        self.dir.join("cache").join(format!("{id}.wave"))
    }

    /// The song as 16-bit WAV through ffmpeg, for formats the player can't
    /// decode itself (WMA, AIFF, ALAC) and as a second try after a failure.
    pub fn wav_of(&self, id: &str) -> Option<Vec<u8>> {
        use std::io::Read;
        let p = self.path_of(id)?;
        let mut child = analysis::hidden(std::process::Command::new(self.tools.join(analysis::exe("ffmpeg"))).args(["-hide_banner", "-nostdin", "-loglevel", "error", "-i"]).arg(&p).args(["-map", "0:a:0", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"]))
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .ok()?;
        let mut b = Vec::new();
        child.stdout.take()?.read_to_end(&mut b).ok()?;
        let _ = child.wait();
        // A streamed WAV has no length in its header; fill it in.
        if b.len() > 44 && &b[0..4] == b"RIFF" {
            let n = (b.len() - 8) as u32;
            b[4..8].copy_from_slice(&n.to_le_bytes());
            if let Some(i) = b.windows(4).position(|w| w == b"data") {
                let d = (b.len() - i - 8) as u32;
                b[i + 4..i + 8].copy_from_slice(&d.to_le_bytes());
            }
        }
        (b.len() > 44).then_some(b)
    }

    pub fn path_of(&self, id: &str) -> Option<PathBuf> {
        self.inner.lock().unwrap().tracks.get(id).map(|t| PathBuf::from(s(t, "path")))
    }

    pub fn list(&self) -> Value {
        let l = self.inner.lock().unwrap();
        let tracks: Vec<Value> = l.tracks.iter().filter(|(_, t)| !t["missing"].as_bool().unwrap_or(false)).map(|(id, t)| {
            let mut t = t.clone();
            t["id"] = json!(id);
            t
        }).collect();
        json!({"tracks": tracks, "crates": l.crates, "folders": l.folders, "files": l.files, "history": l.history})
    }

    pub fn status(&self) -> Value {
        let q = self.queue.lock().unwrap().len();
        let vq = self.vqueue.lock().unwrap().len();
        let fq = self.fqueue.lock().unwrap().len();
        json!({"type": "libStatus", "scanning": self.scanning.load(Ordering::SeqCst), "queued": q, "vocals": vq, "versions": fq,
               "analysing": self.workers.load(Ordering::SeqCst), "analysed": self.done_count.load(Ordering::SeqCst)})
    }

    pub fn add_folder(&self, p: &Path) -> Result<(), String> {
        if !p.is_dir() {
            return Err("That folder can't be found.".into());
        }
        let ps = p.display().to_string();
        {
            let mut l = self.inner.lock().unwrap();
            if l.folders.iter().any(|f| f.eq_ignore_ascii_case(&ps)) {
                return Err("That folder is already in the library.".into());
            }
            l.folders.push(ps);
            Self::touch(&mut l);
        }
        self.rescan();
        Ok(())
    }

    pub fn remove_folder(&self, p: &str) {
        let mut l = self.inner.lock().unwrap();
        l.folders.retain(|f| f != p);
        let prefix = p.to_lowercase();
        // D:\Music2 is not inside D:\Music.
        l.tracks.retain(|_, t| !inside(&s(t, "path").to_lowercase(), &prefix));
        Self::touch(&mut l);
    }

    /// Walks every folder: new files are added (tags from ffprobe), changed
    /// ones re-read, vanished ones marked missing. Then analysis catches up.
    pub fn rescan(&self) {
        if self.scanning.swap(true, Ordering::SeqCst) {
            self.scan_again.store(true, Ordering::SeqCst);
            return;
        }
        let me = self.clone();
        std::thread::spawn(move || {
            (me.notify)(me.status());
            let (folders, files) = {
                let l = me.inner.lock().unwrap();
                (l.folders.clone(), l.files.clone())
            };
            let mut seen = HashSet::new();
            let mut found: Vec<(String, PathBuf, std::fs::Metadata)> = Vec::new();
            for f in &files {
                let p = Path::new(f);
                if let Ok(m) = std::fs::metadata(p) {
                    let id = track_id(p);
                    if m.is_file() && seen.insert(id.clone()) {
                        found.push((id, p.to_path_buf(), m));
                    }
                }
            }
            for f in &folders {
                for e in walkdir::WalkDir::new(f).follow_links(true).into_iter().filter_map(|e| e.ok()) {
                    if !e.file_type().is_file() {
                        continue;
                    }
                    let p = e.path();
                    let ext = p.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
                    if !AUDIO_EXT.contains(&ext.as_str()) || p.file_name().map(|n| n.to_string_lossy().starts_with('.')).unwrap_or(true) {
                        continue;
                    }
                    let Ok(m) = e.metadata() else { continue };
                    let id = track_id(p);
                    if seen.insert(id.clone()) {
                        found.push((id, p.to_path_buf(), m));
                    }
                }
            }
            let total = found.len();
            // Only new or changed files are read, several at a time (one
            // ffprobe after another took 20 minutes for 20,000 songs).
            let todo: Vec<&(String, PathBuf, std::fs::Metadata)> = {
                let l = me.inner.lock().unwrap();
                found.iter().filter(|(id, _, m)| !l.tracks.get(id).map(|t| t["size"].as_u64() == Some(m.len()) && t["mtime"].as_u64() == Some(mtime(m)) && !t["missing"].as_bool().unwrap_or(false)).unwrap_or(false)).collect()
            };
            let next = AtomicUsize::new(0);
            let done = AtomicUsize::new(total - todo.len());
            let last = Mutex::new((Instant::now(), Instant::now()));
            let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(2, 6);
            std::thread::scope(|sc| {
                for _ in 0..threads {
                    sc.spawn(|| loop {
                        let i = next.fetch_add(1, Ordering::SeqCst);
                        let Some((id, p, m)) = todo.get(i).copied() else { break };
                        me.ingest(id, p, m);
                        let d = done.fetch_add(1, Ordering::SeqCst) + 1;
                        let mut lt = last.lock().unwrap();
                        if lt.0.elapsed() > Duration::from_millis(400) {
                            lt.0 = Instant::now();
                            (me.notify)(json!({"type": "scan", "done": d, "total": total}));
                        }
                        // Songs show up while a long first scan is still going.
                        if lt.1.elapsed() > Duration::from_secs(8) {
                            lt.1 = Instant::now();
                            (me.notify)(json!({"type": "scanPart"}));
                        }
                    });
                }
            });
            {
                let mut l = me.inner.lock().unwrap();
                for (id, t) in l.tracks.iter_mut() {
                    if !seen.contains(id) && !t["missing"].as_bool().unwrap_or(false) {
                        t["missing"] = json!(true);
                    }
                }
                Self::touch_bg(&mut l);
            }
            me.scanning.store(false, Ordering::SeqCst);
            me.save_if_dirty();
            (me.notify)(json!({"type": "scanDone", "total": total}));
            if me.scan_again.swap(false, Ordering::SeqCst) {
                me.rescan();
                return;
            }
            me.queue_unanalysed();
        });
    }

    pub fn queue_unanalysed(&self) {
        let ids: Vec<String> = {
            let l = self.inner.lock().unwrap();
            let mut v: Vec<(u64, String)> = l.tracks.iter().filter(|(_, t)| (!t["analysed"].as_bool().unwrap_or(false) || t["av"].as_u64().unwrap_or(0) < analysis::VERSION) && !t["missing"].as_bool().unwrap_or(false) && t["error"].is_null()).map(|(id, t)| (t["added"].as_u64().unwrap_or(0), id.clone())).collect();
            v.sort();
            v.into_iter().map(|(_, id)| id).collect()
        };
        self.enqueue(ids, false);
        let vids: Vec<String> = {
            let l = self.inner.lock().unwrap();
            l.tracks.iter().filter(|(_, t)| t["analysed"].as_bool().unwrap_or(false) && t["vx"].as_u64().unwrap_or(0) < vocals::VERSION && !t["missing"].as_bool().unwrap_or(false)).map(|(id, _)| id.clone()).collect()
        };
        self.enqueue_vocals(vids);
        let fids: Vec<String> = {
            let l = self.inner.lock().unwrap();
            l.tracks.iter().filter(|(_, t)| t["analysed"].as_bool().unwrap_or(false) && t["fpv"].as_u64().unwrap_or(0) < fingerprint::VERSION && !t["missing"].as_bool().unwrap_or(false)).map(|(id, _)| id.clone()).collect()
        };
        self.enqueue_fp(fids);
    }

    pub fn enqueue_fp(&self, ids: Vec<String>) {
        if ids.is_empty() {
            return;
        }
        {
            let mut q = self.fqueue.lock().unwrap();
            for id in ids {
                q.retain(|x| x != &id);
                q.insert(0, id);
            }
        }
        self.spawn_workers();
        (self.notify)(self.status());
    }

    pub fn fp_path(&self, id: &str) -> PathBuf {
        self.dir.join("cache").join(format!("{id}.fp"))
    }

    /// Fingerprints one song (if analysis didn't already) and looks for other
    /// versions of it among the songs that sound close enough to be worth a listen.
    pub fn fp_one(&self, id: &str) {
        let Some(path) = self.path_of(id) else { return };
        let fp = match std::fs::read(self.fp_path(id)) {
            Ok(b) if !b.is_empty() => b,
            _ => match analysis::decode(&self.tools, &path) {
                Ok(x) => {
                    let f = fingerprint::make(&x);
                    let _ = std::fs::write(self.fp_path(id), &f);
                    f
                }
                Err(_) => Vec::new(),
            },
        };
        // Songs it could be: tempo, key and length close.
        // A key only counts when it was read with confidence and is a real
        // Camelot key (one typed by hand may be anything).
        let cam_ok = |k: &str| {
            let b = k.as_bytes();
            b.len() >= 2 && b.len() <= 3 && matches!(b[b.len() - 1], b'A' | b'B') && k[..k.len() - 1].parse::<u8>().map(|n| (1..=12).contains(&n)).unwrap_or(false)
        };
        let me_info = |t: &Value| {
            let k = s(t, "camelot");
            let sure = t["keyConf"].as_f64().unwrap_or(1.0) >= 0.15 && cam_ok(&k);
            (t["bpm"].as_f64().unwrap_or(0.0), if sure { k } else { String::new() }, t["duration"].as_f64().unwrap_or(0.0))
        };
        let (cands, mine) = {
            let l = self.inner.lock().unwrap();
            let Some(t) = l.tracks.get(id) else { return };
            let mine = me_info(t);
            let c: Vec<String> = l
                .tracks
                .iter()
                .filter(|(oid, o)| *oid != id && o.get("fpv").map(|v| !v.is_null()).unwrap_or(false) && !o["missing"].as_bool().unwrap_or(false))
                .filter(|(_, o)| {
                    let (b, k, d) = me_info(o);
                    let tempo_ok = mine.0 <= 0.0 || b <= 0.0 || [1.0, 2.0, 0.5, 1.5, 2.0 / 3.0, 4.0 / 3.0, 0.75].iter().any(|m| ((mine.0 * m - b) / b).abs() <= 0.03); // tempo read as 3:2 or 4:3 too
                    let key_ok = mine.1.is_empty() || k.is_empty() || analysis::key_match(&mine.1, &k) >= 2;
                    let len_ok = mine.2 <= 0.0 || d <= 0.0 || (d / mine.2 > 0.4 && d / mine.2 < 2.5);
                    tempo_ok && key_ok && len_ok
                })
                .map(|(oid, _)| oid.clone())
                .collect();
            (c, mine)
        };
        let _ = mine;
        let mut found: Vec<(String, f32)> = Vec::new();
        if !fp.is_empty() {
            for oid in cands {
                let Ok(of) = std::fs::read(self.fp_path(&oid)) else { continue };
                let sim = fingerprint::similarity(&fp, &of);
                if sim >= fingerprint::SAME {
                    found.push((oid, (sim * 100.0).round() / 100.0));
                }
            }
        }
        let mut l = self.inner.lock().unwrap();
        let mut changed: Vec<String> = Vec::new();
        // Forget old matches with this song, then record the new ones both ways.
        for (oid, o) in l.tracks.iter_mut() {
            if oid == id {
                continue;
            }
            let had = o["sameAs"].as_array().map(|a| a.iter().any(|x| x[0].as_str() == Some(id))).unwrap_or(false);
            let now = found.iter().find(|f| &f.0 == oid);
            if had || now.is_some() {
                let mut v: Vec<Value> = o["sameAs"].as_array().cloned().unwrap_or_default().into_iter().filter(|x| x[0].as_str() != Some(id)).collect();
                if let Some(f) = now {
                    v.push(json!([id, f.1]));
                }
                o["sameAs"] = json!(v);
                changed.push(oid.clone());
            }
        }
        let Some(t) = l.tracks.get_mut(id) else { return };
        t["sameAs"] = json!(found.iter().map(|f| json!([f.0, f.1])).collect::<Vec<_>>());
        t["fpv"] = json!(fingerprint::VERSION);
        changed.push(id.to_string());
        let outs: Vec<Value> = changed.iter().filter_map(|cid| l.tracks.get(cid).map(|t| { let mut o = t.clone(); o["id"] = json!(cid); o })).collect();
        Self::touch_bg(&mut l);
        drop(l);
        for o in outs {
            (self.notify)(json!({"type": "track", "track": o}));
        }
        (self.notify)(self.status());
    }

    /// A song skipped early: the DJ picks it less.
    pub fn skipped(&self, id: &str) -> Result<Value, String> {
        let mut l = self.inner.lock().unwrap();
        let t = l.tracks.get_mut(id).ok_or("That track isn't in the library.")?;
        t["skips"] = json!(t["skips"].as_u64().unwrap_or(0) + 1);
        t["lastSkipped"] = json!(now());
        let mut out = t.clone();
        out["id"] = json!(id);
        Self::touch(&mut l);
        Ok(out)
    }

    pub fn has_vocal_model(&self) -> bool {
        self.tools.join("vocals.onnx").is_file()
    }

    fn vocal_model(&self) -> Option<Arc<vocals::Model>> {
        self.vmodel.get_or_init(|| vocals::load(&self.tools.join("vocals.onnx")).ok().map(Arc::new)).clone()
    }

    pub fn enqueue_vocals(&self, ids: Vec<String>) {
        if ids.is_empty() || !self.has_vocal_model() {
            return;
        }
        {
            let mut q = self.vqueue.lock().unwrap();
            for id in ids {
                q.retain(|x| x != &id);
                q.insert(0, id);
            }
        }
        self.spawn_workers();
        (self.notify)(self.status());
    }

    /// `front`: analyse these first (a track just loaded on a deck).
    /// Reads one file's tags into the library (new, or changed on disk).
    fn ingest(&self, id: &str, p: &Path, m: &std::fs::Metadata) {
        let (size, mt) = (m.len(), mtime(m));
        let tags = probe(&self.tools, p);
        let mut l = self.inner.lock().unwrap();
        let fresh = !l.tracks.contains_key(id);
        let t = l.tracks.entry(id.to_string()).or_insert_with(|| json!({"added": now(), "rating": 0, "cues": [null, null, null, null, null, null, null, null]}));
        let changed_audio = t["size"].as_u64() != Some(size) || t["mtime"].as_u64() != Some(mt);
        t["path"] = json!(p.display().to_string());
        t["size"] = json!(size);
        t["mtime"] = json!(mt);
        t["missing"] = json!(false);
        for k in ["title", "artist", "album", "genre", "year"] {
            // Tags from the file, unless the user changed them here.
            if fresh || !t["edited"].as_bool().unwrap_or(false) {
                t[k] = tags[k].clone();
            }
        }
        if s(t, "title").is_empty() {
            t["title"] = json!(p.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_default());
        }
        t["duration"] = tags["duration"].clone();
        t["advisory"] = tags["advisory"].clone();
        if changed_audio && !fresh {
            t["analysed"] = json!(false);
            // A file that failed while it was still being written gets another go.
            t["error"] = Value::Null;
        }
        Self::touch_bg(&mut l);
    }

    /// Files and folders dropped onto the window. Songs join the library
    /// where they are (their location is remembered, nothing is copied); a
    /// dropped folder is watched like one added in Settings; a dropped M3U
    /// playlist brings its songs. Tags are read in the background, so this
    /// returns at once with the songs' ids in the order they were dropped.
    pub fn import_paths(&self, paths: &[PathBuf]) -> Value {
        let mut files: Vec<PathBuf> = Vec::new();
        let mut lists: Vec<Value> = Vec::new();
        let mut new_folders: Vec<String> = Vec::new();
        let mut ignored = 0;
        let audio = |p: &Path| {
            let ext = p.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
            AUDIO_EXT.contains(&ext.as_str()) && !p.file_name().map(|n| n.to_string_lossy().starts_with('.')).unwrap_or(true)
        };
        let walk = |d: &Path, out: &mut Vec<PathBuf>| {
            let mut v: Vec<PathBuf> = walkdir::WalkDir::new(d).follow_links(true).into_iter().filter_map(|e| e.ok()).filter(|e| e.file_type().is_file() && audio(e.path())).map(|e| e.into_path()).collect();
            v.sort_by_key(|p| p.display().to_string().to_lowercase());
            out.extend(v);
        };
        for p in paths {
            let p = &tidy(p);
            if p.is_dir() {
                let ps = p.display().to_string();
                {
                    let mut l = self.inner.lock().unwrap();
                    let low = ps.to_lowercase();
                    let covered = l.folders.iter().any(|f| inside(&low, &f.to_lowercase()));
                    if !covered {
                        // A watched folder inside the new one is now covered by it.
                        l.folders.retain(|f| !inside(&f.to_lowercase(), &low));
                        l.folders.push(ps.clone());
                        new_folders.push(ps);
                        Self::touch(&mut l);
                    }
                }
                walk(p, &mut files);
            } else if p.is_file() && audio(p) {
                files.push(p.clone());
            } else if p.is_file() && matches!(p.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).as_deref(), Some("m3u") | Some("m3u8")) {
                let base = p.parent().map(Path::to_path_buf).unwrap_or_default();
                let text = std::fs::read(p).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default();
                let mut mine = Vec::new();
                let mut missing = 0;
                for line in text.lines().map(|l| l.trim().trim_start_matches('\u{feff}')).filter(|l| !l.is_empty() && !l.starts_with('#')) {
                    let e = PathBuf::from(line);
                    let full = tidy(&if e.is_absolute() { e } else { base.join(e) });
                    if full.is_file() && audio(&full) {
                        mine.push(full);
                    } else {
                        missing += 1;
                    }
                }
                let ids: Vec<String> = mine.iter().map(|f| track_id(f)).collect();
                files.extend(mine);
                lists.push(json!({"name": p.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_else(|| "Imported".into()), "ids": ids, "missing": missing}));
            } else {
                ignored += 1;
            }
        }
        let mut ids: Vec<String> = Vec::new();
        let mut fresh: Vec<(String, PathBuf)> = Vec::new();
        {
            let mut l = self.inner.lock().unwrap();
            let roots: Vec<String> = l.folders.iter().map(|f| f.to_lowercase()).collect();
            for f in &files {
                let id = track_id(f);
                if ids.contains(&id) {
                    continue;
                }
                ids.push(id.clone());
                let fs = f.display().to_string();
                let low = fs.to_lowercase();
                if !roots.iter().any(|r| inside(&low, r)) && !l.files.iter().any(|x| x.to_lowercase() == low) {
                    l.files.push(fs.clone());
                }
                let have = l.tracks.get(&id).map(|t| !t["missing"].as_bool().unwrap_or(false)).unwrap_or(false);
                if !have {
                    // Shown straight away under its file name; tags follow.
                    let t = l.tracks.entry(id.clone()).or_insert_with(|| json!({"added": now(), "rating": 0, "cues": [null, null, null, null, null, null, null, null]}));
                    t["path"] = json!(fs);
                    t["missing"] = json!(false);
                    if s(t, "title").is_empty() {
                        t["title"] = json!(f.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_default());
                    }
                    fresh.push((id, f.clone()));
                }
            }
            Self::touch(&mut l);
        }
        let added = fresh.len();
        if !fresh.is_empty() {
            let me = self.clone();
            std::thread::spawn(move || {
                for (id, p) in &fresh {
                    if let Ok(m) = std::fs::metadata(p) {
                        me.ingest(id, p, &m);
                    }
                }
                me.save_if_dirty();
                (me.notify)(json!({"type": "scanDone", "total": fresh.len()}));
                me.queue_unanalysed();
            });
        }
        json!({"ids": ids, "added": added, "folders": new_folders.len(), "newFolders": new_folders, "lists": lists, "ignored": ignored})
    }

    pub fn enqueue(&self, ids: Vec<String>, front: bool) {
        {
            let mut q = self.queue.lock().unwrap();
            for id in ids {
                q.retain(|x| x != &id);
                if front { q.push(id) } else { q.insert(0, id) }
            }
        }
        self.spawn_workers();
        (self.notify)(self.status());
    }

    fn spawn_workers(&self) {
        let want = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(1, 3);
        while self.workers.load(Ordering::SeqCst) < want {
            self.workers.fetch_add(1, Ordering::SeqCst);
            let me = self.clone();
            std::thread::spawn(move || {
                loop {
                    // One bad file must not take a worker down for good: a
                    // panic is caught, recorded on the song, and work goes on.
                    let job = |kind: &str, id: &str| {
                        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match kind {
                            "a" => me.analyse_one(id),
                            "f" => me.fp_one(id),
                            _ => me.vocals_one(id),
                        }));
                        if r.is_err() {
                            let mut l = me.inner.lock().unwrap_or_else(|e| e.into_inner());
                            if let Some(t) = l.tracks.get_mut(id) {
                                match kind {
                                    "a" => {
                                        t["error"] = json!("This file couldn't be analysed.");
                                        t["analysed"] = json!(false);
                                    }
                                    "f" => t["fpv"] = json!(fingerprint::VERSION),
                                    _ => t["vx"] = json!(vocals::VERSION),
                                }
                            }
                            Self::touch_bg(&mut l);
                        }
                    };
                    let next = me.queue.lock().unwrap().pop();
                    if let Some(id) = next {
                        job("a", &id);
                        continue;
                    }
                    let next = me.fqueue.lock().unwrap().pop();
                    if let Some(id) = next {
                        job("f", &id);
                        continue;
                    }
                    let Some(id) = me.vqueue.lock().unwrap().pop() else { break };
                    job("v", &id);
                }
                me.workers.fetch_sub(1, Ordering::SeqCst);
                // Work queued just as this worker was leaving still gets done.
                let more = !me.queue.lock().unwrap().is_empty() || !me.fqueue.lock().unwrap().is_empty() || !me.vqueue.lock().unwrap().is_empty();
                if more {
                    me.spawn_workers();
                }
                (me.notify)(me.status());
            });
        }
    }

    /// The lyric map of one track (the second pass).
    pub fn vocals_one(&self, id: &str) {
        let Some(path) = self.path_of(id) else { return };
        let long = self.inner.lock().unwrap().tracks.get(id).map(|t| t["duration"].as_f64().unwrap_or(0.0) > vocals::MAX_SECONDS).unwrap_or(true);
        let r: Result<Option<vocals::Map>, String> = if long {
            Ok(None)
        } else {
            match self.vocal_model() {
                None => return,
                Some(m) => analysis::decode(&self.tools, &path).and_then(|x| vocals::activity(&m, &x)).map(|a| Some(vocals::map(&a))),
            }
        };
        let mut l = self.inner.lock().unwrap();
        let Some(t) = l.tracks.get_mut(id) else { return };
        let r2 = |v: f64| (v * 100.0).round() / 100.0;
        match r {
            Ok(Some(m)) => {
                t["vocals"] = json!(m.segments.iter().take(80).map(|s| json!([r2(s.0), r2(s.1)])).collect::<Vec<_>>());
                t["vocalIn"] = m.vocal_in.map(|v| json!(r2(v))).unwrap_or(Value::Null);
                t["vocalOut"] = m.vocal_out.map(|v| json!(r2(v))).unwrap_or(Value::Null);
            }
            Ok(None) => {
                t["vocals"] = Value::Null;
                t["vocalIn"] = Value::Null;
                t["vocalOut"] = Value::Null;
            }
            Err(e) => t["vocalError"] = json!(e),
        }
        t["vx"] = json!(vocals::VERSION);
        let mut out = t.clone();
        out["id"] = json!(id);
        Self::touch_bg(&mut l);
        drop(l);
        (self.notify)(json!({"type": "track", "track": out}));
        (self.notify)(self.status());
    }

    pub fn analyse_one(&self, id: &str) {
        let Some(path) = self.path_of(id) else { return };
        let r = analysis::decode(&self.tools, &path).map(|x| {
            let a = analysis::analyse(&x);
            let w = analysis::wave(&x);
            let f = fingerprint::make(&x);
            (a, w, f)
        });
        // Album art, when the file has a picture.
        let cover = self.cover_path(id);
        let _ = std::fs::remove_file(&cover);
        let _ = hidden(std::process::Command::new(self.tools.join(exe("ffmpeg"))).args(["-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-i"]).arg(&path).args(["-an", "-map", "0:v:0?", "-frames:v", "1", "-vf", "scale=320:320:force_original_aspect_ratio=increase,crop=320:320", "-q:v", "4"]).arg(&cover))
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
        let has_cover = std::fs::metadata(&cover).map(|m| m.len() > 100).unwrap_or(false);
        let mut l = self.inner.lock().unwrap();
        let Some(t) = l.tracks.get_mut(id) else { return };
        match r {
            Ok((a, w, f)) => {
                let _ = std::fs::write(self.wave_path(id), &w);
                let _ = std::fs::write(self.fp_path(id), &f);
                t["fpv"] = json!(0);
                // A BPM or grid set by hand stays.
                if !t["bpmLocked"].as_bool().unwrap_or(false) {
                    t["bpm"] = json!(a.bpm);
                    t["grid"] = json!((a.grid * 10000.0).round() / 10000.0);
                }
                // A key typed by hand stays too.
                if !t["keyLocked"].as_bool().unwrap_or(false) {
                    t["key"] = json!(a.key);
                    t["camelot"] = json!(a.camelot);
                    t["keyConf"] = json!((a.key_conf * 100.0).round() / 100.0);
                }
                t["energy"] = json!(a.energy);
                t["gain"] = json!(a.gain_db);
                if t["duration"].as_f64().unwrap_or(0.0) <= 0.0 {
                    t["duration"] = json!(a.duration);
                }
                t["startSound"] = json!((a.start_sound * 100.0).round() / 100.0);
                t["endSound"] = json!((a.end_sound * 100.0).round() / 100.0);
                t["introEnd"] = json!((a.intro_end * 100.0).round() / 100.0);
                t["outroStart"] = json!((a.outro_start * 100.0).round() / 100.0);
                if t["duration"].as_f64().unwrap_or(0.0) > 2390.0 {
                    // Only the first 40 minutes were analysed: the end isn't known.
                    t["endSound"] = Value::Null;
                    t["outroStart"] = Value::Null;
                }
                t["cover"] = json!(has_cover);
                t["av"] = json!(analysis::VERSION);
                t["analysed"] = json!(true);
                t["vx"] = json!(0);
                t["error"] = Value::Null;
            }
            Err(e) => {
                t["error"] = json!(e);
                t["analysed"] = json!(false);
            }
        }
        let mut out = t.clone();
        out["id"] = json!(id);
        Self::touch_bg(&mut l);
        drop(l);
        self.done_count.fetch_add(1, Ordering::SeqCst);
        let ok = out["analysed"].as_bool().unwrap_or(false);
        (self.notify)(json!({"type": "track", "track": out}));
        (self.notify)(self.status());
        if ok {
            self.enqueue_fp(vec![id.to_string()]);
            self.enqueue_vocals(vec![id.to_string()]);
        }
    }

    pub fn update(&self, id: &str, patch: &Value) -> Result<Value, String> {
        let mut l = self.inner.lock().unwrap();
        let t = l.tracks.get_mut(id).ok_or("That track isn't in the library.")?;
        let o = patch.as_object().ok_or("bad patch")?;
        for (k, v) in o {
            if !EDITABLE.contains(&k.as_str()) {
                return Err(format!("{k} can't be changed."));
            }
            match k.as_str() {
                "bpm" => {
                    let b = v.as_f64().filter(|b| (40.0..=250.0).contains(b)).ok_or("BPM must be between 40 and 250.")?;
                    t["bpm"] = json!((b * 1000.0).round() / 1000.0);
                    t["bpmLocked"] = json!(true);
                }
                "grid" => {
                    t["grid"] = json!(v.as_f64().filter(|g| g.is_finite() && *g >= 0.0).ok_or("bad grid")?);
                    t["bpmLocked"] = json!(true);
                }
                "rating" => t["rating"] = json!(v.as_u64().unwrap_or(0).min(5)),
                "cues" => {
                    let a = v.as_array().filter(|a| a.len() == 8).ok_or("bad cues")?;
                    if a.iter().any(|c| !(c.is_null() || c.as_f64().map(|x| x.is_finite() && x >= 0.0).unwrap_or(false))) {
                        return Err("bad cues".into());
                    }
                    t["cues"] = v.clone();
                }
                "loved" => t["loved"] = json!(v.as_bool().unwrap_or(false)),
                "skips" => t["skips"] = json!(v.as_u64().unwrap_or(0).min(10000)),
                "title" | "artist" | "album" | "genre" | "comment" | "camelot" | "key" | "color" | "year" => {
                    let s: String = v.as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(300).collect();
                    t[k.as_str()] = json!(s);
                    if k == "camelot" || k == "key" {
                        t["keyLocked"] = json!(true);
                    } else if k != "comment" && k != "color" {
                        t["edited"] = json!(true);
                    }
                }
                _ => t[k.as_str()] = v.clone(),
            }
        }
        let mut out = t.clone();
        out["id"] = json!(id);
        Self::touch(&mut l);
        Ok(out)
    }

    pub fn crate_op(&self, op: &str, a: &Value) -> Result<Value, String> {
        let mut l = self.inner.lock().unwrap();
        let name: String = s(a, "name").trim().chars().filter(|c| !c.is_control()).take(80).collect();
        let idx = |l: &Lib, n: &str| l.crates.iter().position(|c| s(c, "name") == n);
        match op {
            "create" => {
                if name.is_empty() {
                    return Err("Give the playlist a name.".into());
                }
                if idx(&l, &name).is_some() {
                    return Err("There's already a playlist with that name.".into());
                }
                let ids: Vec<String> = a["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).filter(|id| l.tracks.contains_key(id)).collect()).unwrap_or_default();
                l.crates.push(json!({"name": name, "ids": ids}));
            }
            "rename" => {
                let to: String = s(a, "to").trim().chars().take(80).collect();
                if to.is_empty() || idx(&l, &to).is_some() {
                    return Err("Pick a different name.".into());
                }
                let i = idx(&l, &name).ok_or("No such playlist.")?;
                l.crates[i]["name"] = json!(to);
            }
            "delete" => {
                let i = idx(&l, &name).ok_or("No such playlist.")?;
                l.crates.remove(i);
            }
            "add" | "remove" => {
                let i = idx(&l, &name).ok_or("No such playlist.")?;
                let ids: Vec<String> = a["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
                let mut cur: Vec<String> = l.crates[i]["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
                for id in ids {
                    if op == "add" {
                        if !cur.contains(&id) && l.tracks.contains_key(&id) {
                            cur.push(id);
                        }
                    } else {
                        cur.retain(|x| x != &id);
                    }
                }
                l.crates[i]["ids"] = json!(cur);
            }
            // Smart playlist: rules the page applies; stored with the playlist.
            "smart" => {
                let rules = a.get("rules").filter(|r| r.is_object()).cloned().ok_or("bad rules")?;
                if serde_json::to_vec(&rules).map(|b| b.len()).unwrap_or(0) > 4096 {
                    return Err("rules too big".into());
                }
                match idx(&l, &name) {
                    Some(i) => l.crates[i]["rules"] = rules,
                    None => {
                        if name.is_empty() {
                            return Err("Give the playlist a name.".into());
                        }
                        l.crates.push(json!({"name": name, "ids": [], "rules": rules}));
                    }
                }
            }
            "order" => {
                let i = idx(&l, &name).ok_or("No such playlist.")?;
                let ids: Vec<String> = a["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
                l.crates[i]["ids"] = json!(ids);
            }
            _ => return Err("unknown".into()),
        }
        Self::touch(&mut l);
        Ok(json!(l.crates))
    }
}

/// Tags and length from ffprobe.
pub fn probe(tools: &Path, p: &Path) -> Value {
    let o = hidden(std::process::Command::new(tools.join(exe("ffprobe"))).args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-select_streams", "a:0"]).arg(p))
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .output();
    let v: Value = o.ok().and_then(|o| serde_json::from_slice(&o.stdout).ok()).unwrap_or(json!({}));
    // Ogg and Opus keep their tags on the audio stream, not the file.
    let mut tags: HashMap<String, String> = HashMap::new();
    for src in [&v["streams"][0]["tags"], &v["format"]["tags"]] {
        if let Some(m) = src.as_object() {
            for (k, x) in m {
                tags.insert(k.to_lowercase(), x.as_str().unwrap_or("").to_string());
            }
        }
    }
    let g = |k: &str| tags.get(k).cloned().unwrap_or_default();
    let year = { let d = g("date"); if d.is_empty() { g("year") } else { d } };
    // iTunes and others mark explicit (1 or 4) and clean (2) versions.
    let adv = ["itunesadvisory", "rtng", "explicit", "contentadvisory", "content advisory"].iter().map(|k| g(k).to_lowercase()).find(|v| !v.is_empty()).unwrap_or_default();
    let advisory = match adv.as_str() { "1" | "4" | "explicit" | "yes" | "true" => "explicit", "2" | "clean" => "clean", _ => "" };
    json!({
        "title": g("title"), "artist": g("artist"), "album": g("album"), "genre": g("genre"),
        "year": year.chars().take(4).collect::<String>(), "advisory": advisory,
        "duration": v["format"]["duration"].as_str().and_then(|d| d.parse::<f64>().ok()).unwrap_or(0.0),
    })
}
