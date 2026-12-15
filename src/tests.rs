//! Library, analysis and mix-recording tests with the real ffmpeg.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::core::{Core, Host};

fn tools() -> PathBuf {
    PathBuf::from(std::env::var("FUSIONDJ_TOOLS").unwrap_or_else(|_| format!("{}/work/mediagrab/dl/linux-tools", std::env::var("HOME").unwrap())))
}

fn root(name: &str) -> PathBuf {
    let r = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/test-tmp").join(format!("{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&r);
    std::fs::create_dir_all(&r).unwrap();
    r
}

/// A click-and-chord track through ffmpeg: kick at `bpm`, A minor pad.
fn make_track(p: &Path, bpm: f64, secs: f64, title: &str) {
    let beat = 60.0 / bpm;
    // aevalsrc: decaying 55 Hz kick every beat + A minor triad.
    let expr = format!(
        "0.7*sin(2*PI*55*mod(t,{beat}))*exp(-30*mod(t,{beat}))+0.05*sin(2*PI*220*t)+0.04*sin(2*PI*261.63*t)+0.04*sin(2*PI*329.63*t)+0.06*sin(2*PI*110*t)"
    );
    let st = std::process::Command::new(tools().join("ffmpeg"))
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i"])
        .arg(format!("aevalsrc={}:s=44100:d={secs}", expr.replace(',', "\\,")))
        .args(["-ac", "2", "-metadata"])
        .arg(format!("title={title}"))
        .args(["-metadata", "artist=Test DJ", "-c:a", "libmp3lame", "-b:a", "192k"])
        .arg(p)
        .status()
        .unwrap();
    assert!(st.success());
}

struct FakeHost(PathBuf);
impl Host for FakeHost {
    fn pick_folder(&self, _s: &Path) -> Option<PathBuf> {
        Some(self.0.join("music"))
    }
    fn open_playlist(&self) -> Option<PathBuf> {
        Some(self.0.join("music/My List.m3u8"))
    }
    fn save_playlist(&self, s: &str) -> Option<PathBuf> {
        Some(self.0.join("music").join(s))
    }
    fn show_file(&self, _p: &Path) {}
    fn music_dir(&self) -> PathBuf {
        self.0.join("music")
    }
    fn downloads_dirs(&self) -> Vec<PathBuf> {
        vec![self.0.join("nope")]
    }
}

fn core(r: &Path) -> (Core, Arc<Mutex<Vec<Value>>>) {
    let ev = Arc::new(Mutex::new(Vec::new()));
    let e2 = ev.clone();
    let c = Core::new(Box::new(FakeHost(r.to_path_buf())), tools(), r.join("data"), Arc::new(move |v| e2.lock().unwrap().push(v)));
    (c, ev)
}

fn wait_for(ev: &Arc<Mutex<Vec<Value>>>, secs: u64, f: impl Fn(&Value) -> bool) -> Value {
    let t = Instant::now();
    loop {
        if let Some(v) = ev.lock().unwrap().iter().find(|v| f(v)).cloned() {
            return v;
        }
        assert!(t.elapsed() < Duration::from_secs(secs), "timed out");
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn scan_analyse_edit_crates() {
    let r = root("lib");
    let music = r.join("music/sub");
    std::fs::create_dir_all(&music).unwrap();
    make_track(&music.join("one.mp3"), 128.0, 40.0, "One");
    make_track(&music.join("two.mp3"), 124.0, 40.0, "Two");
    std::fs::write(music.join("notes.txt"), "x").unwrap();
    let (mut c, ev) = core(&r);
    let init = c.handle("init", &json!({})).unwrap();
    assert_eq!(init["first"], true);
    assert_eq!(init["suggest"], json!([r.join("music").display().to_string()]));
    c.handle("add_folder", &json!({})).unwrap();
    assert!(c.handle("add_folder", &json!({})).is_err(), "twice");
    wait_for(&ev, 30, |v| v["type"] == "scanDone");
    // Both analysed in the background.
    let t0 = Instant::now();
    loop {
        let l = c.handle("library", &json!({})).unwrap();
        let ts = l["tracks"].as_array().unwrap();
        if ts.len() == 2 && ts.iter().all(|t| t["analysed"] == true) {
            for t in ts {
                let want = if t["title"] == "One" { 128.0 } else { 124.0 };
                assert!((t["bpm"].as_f64().unwrap() - want).abs() < 0.06, "{t}");
                assert_eq!(t["artist"], "Test DJ");
                assert_eq!(t["camelot"], "8A", "{t}");
                assert!(t["energy"].as_u64().unwrap() >= 1);
                assert!(c.lib.wave_path(t["id"].as_str().unwrap()).is_file());
            }
            break;
        }
        assert!(t0.elapsed() < Duration::from_secs(60), "{l}");
        std::thread::sleep(Duration::from_millis(200));
    }
    let l = c.handle("library", &json!({})).unwrap();
    let id = l["tracks"][0]["id"].as_str().unwrap().to_string();
    // Edits: rating, cues, BPM (locks the grid), refusals.
    let t = c.handle("update", &json!({"id": id, "patch": {"rating": 4, "cues": [1.5, null, null, null, null, null, null, 30.0], "bpm": 64.0}})).unwrap();
    assert_eq!((t["rating"].as_u64(), t["bpmLocked"].as_bool()), (Some(4), Some(true)));
    assert!(c.handle("update", &json!({"id": id, "patch": {"path": "/etc/passwd"}})).is_err());
    assert!(c.handle("update", &json!({"id": id, "patch": {"bpm": 999}})).is_err());
    assert!(c.handle("update", &json!({"id": id, "patch": {"cues": [1]}})).is_err());
    // Re-analysis keeps a BPM set by hand.
    c.handle("analyse", &json!({"ids": [id]})).unwrap();
    wait_for(&ev, 30, |v| v["type"] == "track" && v["track"]["id"] == id.as_str() && v["track"]["analysed"] == true);
    let l = c.handle("library", &json!({})).unwrap();
    let t = l["tracks"].as_array().unwrap().iter().find(|t| t["id"] == id.as_str()).unwrap().clone();
    assert_eq!(t["bpm"], 64.0);
    // Crates.
    c.handle("crate", &json!({"op": "create", "name": "Warm up"})).unwrap();
    assert!(c.handle("crate", &json!({"op": "create", "name": "Warm up"})).is_err());
    let cr = c.handle("crate", &json!({"op": "add", "name": "Warm up", "ids": [id, "nope"]})).unwrap();
    assert_eq!(cr[0]["ids"], json!([id]));
    c.handle("crate", &json!({"op": "rename", "name": "Warm up", "to": "Opening"})).unwrap();
    // Saved and reloaded.
    c.lib.save_if_dirty();
    let (c2, _) = core(&r);
    let l2 = c2.lib.list();
    assert_eq!(l2["crates"][0]["name"], "Opening");
    assert_eq!(l2["tracks"].as_array().unwrap().len(), 2);
    // A deleted file disappears from the list on rescan.
    std::fs::remove_file(music.join("two.mp3")).unwrap();
    let (mut c3, ev3) = core(&r);
    c3.handle("init", &json!({})).unwrap();
    wait_for(&ev3, 30, |v| v["type"] == "scanDone");
    assert_eq!(c3.lib.list()["tracks"].as_array().unwrap().len(), 1);
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn mix_recording_with_tracklist() {
    let r = root("rec");
    let (mut c, _) = core(&r);
    c.handle("init", &json!({})).unwrap();
    assert!(c.handle("rec_start", &json!({"format": "exe"})).is_err());
    let st = c.handle("rec_start", &json!({"format": "flac", "rate": 48000, "stamp": "2026-12-05 23.00"})).unwrap();
    let path = PathBuf::from(st["path"].as_str().unwrap());
    assert!(path.ends_with("music/Fusion Music Mixes/Fusion Music mix 2026-12-05 23.00.flac"));
    // 3 s of a 440 Hz tone in 0.5 s chunks, tracklist entries along the way.
    let mut n = 0u64;
    for chunk in 0..6 {
        let mut pcm = Vec::new();
        for _ in 0..24000 {
            let v = ((n as f64 / 48000.0 * 440.0 * std::f64::consts::TAU).sin() * 8000.0) as i16;
            pcm.extend_from_slice(&v.to_le_bytes());
            pcm.extend_from_slice(&v.to_le_bytes());
            n += 1;
        }
        let secs = Core::rec_chunk(&c.rec, &pcm).unwrap();
        assert!((secs - (chunk + 1) as f64 * 0.5).abs() < 1e-6);
        if chunk == 0 {
            c.handle("rec_marker", &json!({"name": "Test DJ - One"})).unwrap();
            c.handle("rec_marker", &json!({"name": "Test DJ - One"})).unwrap();
        }
        if chunk == 3 {
            c.handle("rec_marker", &json!({"name": "Test DJ - Two"})).unwrap();
        }
    }
    let out = c.handle("rec_stop", &json!({})).unwrap();
    assert_eq!(out["tracks"], 2);
    assert!((out["seconds"].as_f64().unwrap() - 3.0).abs() < 1e-6);
    let o = std::process::Command::new(tools().join("ffprobe")).args(["-v", "error", "-show_entries", "format=duration:stream=codec_name", "-of", "compact"]).arg(&path).output().unwrap();
    let t = String::from_utf8_lossy(&o.stdout);
    assert!(t.contains("codec_name=flac") && t.contains("duration=3.0"), "{t}");
    let cue = std::fs::read_to_string(path.with_extension("cue")).unwrap();
    assert!(cue.contains("TITLE \"Two\"") && cue.contains("PERFORMER \"Test DJ\"") && cue.contains("INDEX 01 00:02:00"), "{cue}");
    let tl = std::fs::read_to_string(path.with_extension("tracklist.txt")).unwrap();
    assert_eq!(tl, "0:01  Test DJ - One\r\n0:02  Test DJ - Two\r\n");
    assert!(Core::rec_chunk(&c.rec, &[0, 0, 0, 0]).is_err());
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn settings_validate() {
    let r = root("set");
    let (mut c, _) = core(&r);
    c.handle("set", &json!({"key": "prefs", "value": {"fade": 8, "style": "smart"}})).unwrap();
    assert!(c.handle("set", &json!({"key": "prefs", "value": "x"})).is_err());
    assert!(c.handle("set", &json!({"key": "prefs", "value": {"big": "x".repeat(300_000)}})).is_err());
    assert!(c.handle("set", &json!({"key": "recFolder", "value": "/etc"})).is_err());
    let (mut c2, _) = core(&r);
    let i = c2.handle("init", &json!({})).unwrap();
    assert_eq!(i["settings"]["prefs"]["fade"], 8);
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn history_playlists_m3u_sections_covers() {
    let r = root("pl");
    let music = r.join("music");
    std::fs::create_dir_all(&music).unwrap();
    make_track(&music.join("a.mp3"), 128.0, 30.0, "Aaa");
    make_track(&music.join("b.mp3"), 124.0, 30.0, "Bbb");
    // One with album art.
    let pic = r.join("pic.png");
    assert!(std::process::Command::new(tools().join("ffmpeg")).args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=500x400", "-frames:v", "1"]).arg(&pic).status().unwrap().success());
    assert!(std::process::Command::new(tools().join("ffmpeg")).args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(music.join("a.mp3")).arg("-i").arg(&pic).args(["-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "png", "-disposition:v", "attached_pic", "-id3v2_version", "3"]).arg(music.join("c.mp3")).status().unwrap().success());
    let (mut c, ev) = core(&r);
    c.handle("init", &json!({})).unwrap();
    c.handle("add_folder", &json!({})).unwrap();
    wait_for(&ev, 30, |v| v["type"] == "scanDone");
    let t0 = Instant::now();
    let tracks = loop {
        let l = c.handle("library", &json!({})).unwrap();
        let ts = l["tracks"].as_array().unwrap().clone();
        if ts.len() == 3 && ts.iter().all(|t| t["analysed"] == true) {
            break ts;
        }
        assert!(t0.elapsed() < Duration::from_secs(60));
        std::thread::sleep(Duration::from_millis(200));
    };
    for t in &tracks {
        assert_eq!(t["av"], crate::analysis::VERSION);
        assert!(t["startSound"].as_f64().unwrap() < 0.3 && t["endSound"].as_f64().unwrap() > 29.0, "{t}");
        let id = t["id"].as_str().unwrap();
        let has = c.lib.cover_path(id).is_file();
        assert_eq!(has, t["path"].as_str().unwrap().ends_with("c.mp3"), "{t}");
        assert_eq!(t["cover"], has);
    }
    let ids: Vec<String> = tracks.iter().map(|t| t["id"].as_str().unwrap().to_string()).collect();
    // History.
    c.handle("played", &json!({"id": ids[0]})).unwrap();
    let p = c.handle("played", &json!({"id": ids[0]})).unwrap();
    assert_eq!(p["plays"], 2);
    assert_eq!(c.lib.list()["history"].as_array().unwrap().len(), 2);
    // Playlist with songs, smart playlist.
    c.handle("crate", &json!({"op": "create", "name": "Road trip", "ids": [ids[1], ids[0], "nope"]})).unwrap();
    let cr = c.handle("crate", &json!({"op": "smart", "name": "Fast ones", "rules": {"bpmMin": 126}})).unwrap();
    assert_eq!(cr[0]["ids"].as_array().unwrap().len(), 2);
    assert_eq!(cr[1]["rules"]["bpmMin"], 126);
    // Export and import M3U.
    let out = c.handle("m3u_export", &json!({"name": "My: List", "ids": [ids[1], ids[0]]})).unwrap();
    let file = std::path::PathBuf::from(out.as_str().unwrap());
    assert!(file.ends_with("music/My- List.m3u8"), "{}", file.display());
    let body = std::fs::read_to_string(&file).unwrap();
    assert!(body.starts_with("#EXTM3U\r\n#EXTINF:30,Test DJ - "), "{body}");
    // Import a list with one relative path and one that isn't in the library.
    std::fs::write(music.join("My List.m3u8"), format!("#EXTM3U\n{}\nb.mp3\nC:\\nowhere\\x.mp3\n", tracks.iter().find(|t| t["title"] == "Aaa").unwrap()["path"].as_str().unwrap())).unwrap();
    let imp = c.handle("m3u_import", &json!({})).unwrap();
    assert_eq!((imp["name"].as_str(), imp["found"].as_u64(), imp["missing"].as_u64()), (Some("My List"), Some(2), Some(1)));
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn dropped_files_folders_and_m3u() {
    let r = root("drop");
    let loose = r.join("Downloads");
    let album = r.join("Albums/Mine");
    std::fs::create_dir_all(&loose).unwrap();
    std::fs::create_dir_all(&album).unwrap();
    make_track(&loose.join("single.mp3"), 120.0, 12.0, "Single");
    make_track(&album.join("a1.mp3"), 120.0, 12.0, "A1");
    make_track(&album.join("a2.mp3"), 124.0, 12.0, "A2");
    std::fs::write(loose.join("readme.txt"), "x").unwrap();
    std::fs::write(loose.join("set.m3u8"), format!("#EXTM3U\n../Albums/Mine/a2.mp3\n{}\nnot-here.mp3\n", loose.join("single.mp3").display())).unwrap();
    let (mut c, ev) = core(&r);
    assert!(c.handle("import_paths", &json!({"paths": []})).is_err());
    // A loose file and a text file.
    let res = c.handle("import_paths", &json!({"paths": [loose.join("single.mp3"), loose.join("readme.txt")]})).unwrap();
    assert_eq!(res["added"], 1);
    assert_eq!(res["ignored"], 1);
    let single = res["ids"][0].as_str().unwrap().to_string();
    // Shown at once under its file name, then its tags arrive.
    let l = c.handle("library", &json!({})).unwrap();
    assert_eq!(l["files"], json!([loose.join("single.mp3").display().to_string()]));
    assert!(l["tracks"].as_array().unwrap().iter().any(|t| t["id"] == single.as_str()));
    wait_for(&ev, 30, |v| v["type"] == "scanDone");
    // A folder: watched from now on, songs in name order.
    let res = c.handle("import_paths", &json!({"paths": [r.join("Albums")]})).unwrap();
    assert_eq!(res["added"], 2);
    assert_eq!(res["folders"], 1);
    let a1 = crate::library::track_id(&album.join("a1.mp3"));
    assert_eq!(res["ids"][0], json!(a1));
    // The same folder again, or one inside it, is not added twice.
    let res = c.handle("import_paths", &json!({"paths": [album]})).unwrap();
    assert_eq!((res["added"].clone(), res["folders"].clone()), (json!(0), json!(0)));
    // An M3U: its songs that exist, in its order, and how many are missing.
    let res = c.handle("import_paths", &json!({"paths": [loose.join("set.m3u8")]})).unwrap();
    let list = &res["lists"][0];
    assert_eq!(list["name"], "set");
    assert_eq!(list["missing"], 1);
    assert_eq!(list["ids"], json!([crate::library::track_id(&r.join("Albums/Mine/a2.mp3")), single]));
    // Remembered after a restart, and a rescan keeps the loose file.
    std::thread::sleep(Duration::from_secs(1));
    drop(c);
    let t0 = Instant::now();
    loop {
        let (mut c2, ev2) = core(&r);
        let init = c2.handle("init", &json!({})).unwrap();
        if init["first"] == false {
            wait_for(&ev2, 30, |v| v["type"] == "scanDone");
            let l = c2.handle("library", &json!({})).unwrap();
            let t = l["tracks"].as_array().unwrap().iter().find(|t| t["id"] == single.as_str()).cloned().unwrap();
            assert_eq!(t["title"], "Single");
            assert_eq!(t["missing"], false);
            assert_eq!(l["tracks"].as_array().unwrap().len(), 3);
            break;
        }
        assert!(t0.elapsed() < Duration::from_secs(10), "library not saved");
        std::thread::sleep(Duration::from_millis(500));
    }
}
