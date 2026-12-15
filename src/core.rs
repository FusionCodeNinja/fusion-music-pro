//! Page commands. Windows dialogs and Explorer come through `Host`, so this
//! runs in Linux tests with the real ffmpeg.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use crate::library::{Library, Notify};
use crate::mixrec::{self, MixRec};

pub trait Host: Send {
    fn pick_folder(&self, start: &Path) -> Option<PathBuf>;
    /// Open a playlist file (.m3u / .m3u8).
    fn open_playlist(&self) -> Option<PathBuf>;
    /// Where to save a playlist file.
    fn save_playlist(&self, suggested: &str) -> Option<PathBuf>;
    fn show_file(&self, p: &Path);
    fn music_dir(&self) -> PathBuf;
    fn downloads_dirs(&self) -> Vec<PathBuf>;
    fn look_window(&self, _resolved: &Value) {}
}

pub struct Core {
    host: Box<dyn Host>,
    pub lib: Library,
    pub tools: PathBuf,
    dir: PathBuf,
    cfg: Value,
    pub rec: Arc<Mutex<Option<Arc<MixRec>>>>,
    notify: Notify,
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

const SETTINGS: &[(&str, &str)] = &[("recFormat", "fmt"), ("prefs", "obj")];

impl Core {
    pub fn new(host: Box<dyn Host>, tools: PathBuf, dir: PathBuf, notify: Notify) -> Core {
        let mut cfg = std::fs::read(dir.join("settings.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).filter(|v| v.is_object()).unwrap_or(json!({}));
        let defaults = json!({"recFormat": "flac", "prefs": {}});
        for (k, v) in defaults.as_object().unwrap() {
            if cfg.get(k).is_none() {
                cfg[k] = v.clone();
            }
        }
        if s(&cfg, "recFolder").is_empty() {
            cfg["recFolder"] = json!(host.music_dir().join("Fusion Music Mixes").display().to_string());
        }
        // First run: take the music folders from FusionDJ Pro, if it was used.
        if !dir.join("library.json").exists() {
            if let Some(old) = dir.parent().map(|p| p.join("FusionDJ").join("library.json")) {
                if let Some(f) = std::fs::read(&old).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v.get("folders").cloned()) {
                    let _ = std::fs::create_dir_all(&dir);
                    let _ = std::fs::write(dir.join("library.json"), serde_json::to_vec(&json!({"folders": f, "tracks": {}, "crates": []})).unwrap());
                }
            }
        }
        let lib = Library::open(dir.clone(), tools.clone(), notify.clone());
        Core { host, lib, tools, dir, cfg, rec: Arc::new(Mutex::new(None)), notify }
    }

    fn save(&self) {
        let tmp = self.dir.join("settings.json.tmp");
        if std::fs::write(&tmp, serde_json::to_vec_pretty(&self.cfg).unwrap()).is_ok() {
            let _ = std::fs::rename(&tmp, self.dir.join("settings.json"));
        }
    }

    pub fn missing_tools(&self) -> Vec<String> {
        ["ffmpeg", "ffprobe"].iter().filter(|n| !self.tools.join(crate::analysis::exe(n)).is_file()).map(|n| crate::analysis::exe(n)).collect()
    }

    /// Folders worth offering on first run: Music, and MediaGrab's downloads.
    fn suggestions(&self) -> Vec<String> {
        let mut v = vec![self.host.music_dir()];
        v.extend(self.host.downloads_dirs());
        let have: Vec<String> = self.lib.inner.lock().unwrap().folders.iter().map(|f| f.to_lowercase()).collect();
        v.into_iter().filter(|p| p.is_dir()).map(|p| p.display().to_string()).filter(|p| !have.contains(&p.to_lowercase())).collect()
    }

    pub fn handle(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "init" => {
                let first = {
                    let l = self.lib.inner.lock().unwrap();
                    l.folders.is_empty() && l.files.is_empty()
                };
                // Pick up anything added to the folders since last time.
                if !first {
                    self.lib.rescan();
                }
                Ok(json!({"version": env!("CARGO_PKG_VERSION"), "settings": self.cfg, "missing": self.missing_tools(), "first": first, "suggest": self.suggestions()}))
            }
            "library" => Ok(self.lib.list()),
            "status" => Ok(self.lib.status()),
            "set" => {
                let k = s(a, "key");
                let v = a.get("value").cloned().unwrap_or(Value::Null);
                let kind = SETTINGS.iter().find(|(n, _)| *n == k).map(|(_, t)| *t).ok_or("That setting can't be changed.")?;
                let ok = match kind {
                    "bool" => v.is_boolean(),
                    "fmt" => mixrec::codec(v.as_str().unwrap_or("")).is_ok(),
                    "obj" => v.is_object() && serde_json::to_vec(&v).map(|b| b.len() < 262_144).unwrap_or(false),
                    _ => false,
                };
                if !ok {
                    return Err("That value isn't allowed.".into());
                }
                self.cfg[k.as_str()] = v;
                self.save();
                Ok(Value::Null)
            }
            "add_folder" => {
                let p = match s(a, "path") {
                    p if !p.is_empty() => PathBuf::from(p),
                    _ => match self.host.pick_folder(&self.host.music_dir()) {
                        Some(p) => p,
                        None => return Ok(Value::Null),
                    },
                };
                self.lib.add_folder(&p)?;
                Ok(json!(p.display().to_string()))
            }
            "import_paths" => {
                // Files and folders dropped onto the window (paths come from
                // WebView2, never from the page itself).
                let paths: Vec<PathBuf> = a["paths"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(PathBuf::from)).collect()).unwrap_or_default();
                if paths.is_empty() {
                    return Err("Nothing there could be added. Drop music files, folders or M3U playlists.".into());
                }
                let r = self.lib.import_paths(&paths);
                #[cfg(feature = "test-hooks")]
                if let Ok(d) = std::env::var("FMP_TEST_SAVE") {
                    use std::io::Write;
                    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(Path::new(&d).join("drops.log")) {
                        let _ = writeln!(f, "import {r}");
                    }
                }
                Ok(r)
            }
            "remove_folder" => {
                self.lib.remove_folder(&s(a, "path"));
                Ok(self.lib.list())
            }
            "rescan" => {
                self.lib.rescan();
                Ok(Value::Null)
            }
            "analyse" => {
                let ids: Vec<String> = a["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
                {
                    let mut l = self.lib.inner.lock().unwrap();
                    for id in &ids {
                        if let Some(t) = l.tracks.get_mut(id) {
                            t["analysed"] = json!(false);
                            t["error"] = Value::Null;
                            if a["resetGrid"].as_bool().unwrap_or(false) {
                                t["bpmLocked"] = json!(false);
                            }
                        }
                    }
                }
                self.lib.enqueue(ids, true);
                Ok(Value::Null)
            }
            "update" => self.lib.update(&s(a, "id"), &a["patch"]),
            "played" => self.lib.played(&s(a, "id")),
            "skipped" => self.lib.skipped(&s(a, "id")),
            "m3u_export" => {
                let name = s(a, "name");
                let ids: Vec<String> = a["ids"].as_array().map(|x| x.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
                let Some(out) = self.host.save_playlist(&format!("{}.m3u8", crate::analysis_safe_name(&name))) else { return Ok(Value::Null) };
                let l = self.lib.inner.lock().unwrap();
                let mut body = String::from("#EXTM3U\r\n");
                for id in &ids {
                    if let Some(t) = l.tracks.get(id) {
                        let secs = t["duration"].as_f64().unwrap_or(0.0).round() as i64;
                        body.push_str(&format!("#EXTINF:{secs},{} - {}\r\n{}\r\n", s(t, "artist"), s(t, "title"), s(t, "path")));
                    }
                }
                drop(l);
                std::fs::write(&out, body).map_err(|e| format!("Couldn't save the playlist: {e}"))?;
                Ok(json!(out.display().to_string()))
            }
            "m3u_import" => {
                let Some(file) = self.host.open_playlist() else { return Ok(Value::Null) };
                let text = std::fs::read(&file).map(|b| String::from_utf8_lossy(&b).to_string()).map_err(|e| e.to_string())?;
                let base = file.parent().map(Path::to_path_buf).unwrap_or_default();
                let by_path: std::collections::HashMap<String, String> = {
                    let l = self.lib.inner.lock().unwrap();
                    l.tracks.iter().map(|(id, t)| (s(t, "path").to_lowercase().replace('/', "\\"), id.clone())).collect()
                };
                let (mut ids, mut missing) = (Vec::new(), 0);
                for line in text.lines().map(|l| l.trim().trim_start_matches('\u{feff}')).filter(|l| !l.is_empty() && !l.starts_with('#')) {
                    let p = PathBuf::from(line);
                    let full = crate::library::tidy(&if p.is_absolute() { p } else { base.join(p) });
                    match by_path.get(&full.display().to_string().to_lowercase().replace('/', "\\")) {
                        Some(id) => ids.push(json!(id)),
                        None => missing += 1,
                    }
                }
                let mut name = file.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_else(|| "Imported".into());
                let existing: Vec<String> = self.lib.inner.lock().unwrap().crates.iter().map(|c| s(c, "name")).collect();
                let stem = name.clone();
                let mut n = 2;
                while existing.contains(&name) {
                    name = format!("{stem} {n}");
                    n += 1;
                }
                let crates = self.lib.crate_op("create", &json!({"name": name, "ids": ids}))?;
                Ok(json!({"name": name, "found": ids.len(), "missing": missing, "crates": crates}))
            }
            "crate" => self.lib.crate_op(&s(a, "op"), a),
            "show_file" => {
                let p = match s(a, "id") {
                    id if !id.is_empty() => self.lib.path_of(&id).ok_or("That track isn't in the library.")?,
                    _ => {
                        let p = PathBuf::from(s(a, "path"));
                        let ok = self.rec.lock().unwrap().as_ref().map(|r| r.path == p).unwrap_or(false) || s(a, "path") == self.last_mix();
                        if !ok {
                            return Err("That isn't a file Fusion Music made.".into());
                        }
                        p
                    }
                };
                if !p.is_file() {
                    return Err("That file has been moved or deleted.".into());
                }
                self.host.show_file(&p);
                Ok(Value::Null)
            }
            "rec_folder" => {
                let start = PathBuf::from(s(&self.cfg, "recFolder"));
                let _ = std::fs::create_dir_all(&start);
                match self.host.pick_folder(&start) {
                    Some(p) => {
                        self.cfg["recFolder"] = json!(p.display().to_string());
                        self.save();
                        Ok(json!(p.display().to_string()))
                    }
                    None => Ok(Value::Null),
                }
            }
            "rec_start" => {
                let mut g = self.rec.lock().unwrap();
                if g.is_some() {
                    return Err("Already recording.".into());
                }
                let fmt = s(a, "format");
                let stamp: String = s(a, "stamp").chars().filter(|c| c.is_ascii_digit() || "-. ".contains(*c)).take(20).collect();
                let dir = PathBuf::from(s(&self.cfg, "recFolder"));
                let path = mixrec::new_path(&dir, if stamp.is_empty() { "now" } else { &stamp }, &fmt);
                let rate = a["rate"].as_u64().unwrap_or(48000) as u32;
                let title = path.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
                let r = MixRec::start(&self.tools, path.clone(), &fmt, rate, 2, &title)?;
                *g = Some(Arc::new(r));
                self.cfg["recFormat"] = json!(fmt);
                self.save();
                Ok(json!({"path": path.display().to_string()}))
            }
            "rec_marker" => {
                let g = self.rec.lock().unwrap();
                let r = g.as_ref().ok_or("Not recording.")?;
                Ok(json!(r.marker(&s(a, "name"))))
            }
            "rec_stop" => {
                let r = self.rec.lock().unwrap().take().ok_or("Not recording.")?;
                let out = r.stop()?;
                self.cfg["lastMix"] = out["path"].clone();
                self.save();
                Ok(out)
            }
            "look_set" => {
                crate::look::save(&self.dir, "fusionmusic", a)?;
                Ok(Value::Null)
            }
            "look_window" => {
                self.host.look_window(a);
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }

    fn last_mix(&self) -> String {
        s(&self.cfg, "lastMix")
    }

    /// Binary chunk of the master output (POST /rec).
    pub fn rec_chunk(rec: &Arc<Mutex<Option<Arc<MixRec>>>>, body: &[u8]) -> Result<f64, String> {
        let r = rec.lock().unwrap().clone().ok_or("Not recording.")?;
        r.write(body)?;
        Ok(r.seconds())
    }

    #[allow(dead_code)]
    pub fn notify(&self, v: Value) {
        (self.notify)(v)
    }
}
