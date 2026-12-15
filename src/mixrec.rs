//! Recording the master output: the page sends 16-bit PCM in chunks, this
//! pipes it into ffmpeg (FLAC, WAV or MP3), keeps a tracklist and writes a
//! .cue next to the mix when it stops.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::analysis::{exe, hidden};

pub struct MixRec {
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    pub path: PathBuf,
    rate: u32,
    ch: u16,
    bytes: AtomicU64,
    markers: Mutex<Vec<(f64, String)>>,
    title: String,
}

pub fn codec(format: &str) -> Result<Vec<&'static str>, String> {
    Ok(match format {
        "flac" => vec!["-c:a", "flac", "-compression_level", "5", "-f", "flac"],
        "wav" => vec!["-c:a", "pcm_s16le", "-rf64", "auto", "-f", "wav"],
        "mp3" => vec!["-c:a", "libmp3lame", "-b:a", "320k", "-id3v2_version", "3", "-f", "mp3"],
        _ => return Err("Pick FLAC, WAV or MP3.".into()),
    })
}

impl MixRec {
    pub fn start(tools: &Path, path: PathBuf, format: &str, rate: u32, ch: u16, title: &str) -> Result<MixRec, String> {
        let c = codec(format)?;
        if !(8000..=192000).contains(&rate) || !(1..=2).contains(&ch) {
            return Err("bad audio format".into());
        }
        if let Some(d) = path.parent() {
            std::fs::create_dir_all(d).map_err(|e| format!("Couldn't use the folder: {e}"))?;
        }
        let mut child = hidden(Command::new(tools.join(exe("ffmpeg"))).args(["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-f", "s16le", "-ar", &rate.to_string(), "-ac", &ch.to_string(), "-i", "pipe:0", "-metadata"]).arg(format!("title={title}")).args(&c).arg(&path))
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Couldn't start ffmpeg: {e}"))?;
        #[cfg(windows)]
        crate::native::assign_to_job(child.id());
        let stdin = child.stdin.take();
        Ok(MixRec { stdin: Mutex::new(stdin), child: Mutex::new(Some(child)), path, rate, ch, bytes: AtomicU64::new(0), markers: Mutex::new(Vec::new()), title: title.to_string() })
    }

    pub fn seconds(&self) -> f64 {
        self.bytes.load(Ordering::SeqCst) as f64 / (self.rate as f64 * self.ch as f64 * 2.0)
    }

    pub fn write(&self, pcm: &[u8]) -> Result<(), String> {
        let mut g = self.stdin.lock().unwrap();
        let s = g.as_mut().ok_or("The recording has stopped.")?;
        s.write_all(&pcm[..pcm.len() - pcm.len() % (2 * self.ch as usize)]).map_err(|_| "The recording stopped (is the disk full?).".to_string())?;
        self.bytes.fetch_add((pcm.len() - pcm.len() % (2 * self.ch as usize)) as u64, Ordering::SeqCst);
        Ok(())
    }

    /// A tracklist entry at the current length of the mix.
    pub fn marker(&self, name: &str) -> f64 {
        let t = self.seconds();
        let mut m = self.markers.lock().unwrap();
        // The same track twice in a row (fader wiggles) counts once.
        if m.last().map(|(_, n)| n == name).unwrap_or(false) {
            return t;
        }
        m.push((t, name.chars().filter(|c| !c.is_control()).take(200).collect()));
        t
    }

    pub fn stop(&self) -> Result<Value, String> {
        drop(self.stdin.lock().unwrap().take());
        let ok = match self.child.lock().unwrap().take() {
            Some(mut c) => c.wait().map(|s| s.success()).unwrap_or(false),
            None => false,
        };
        if !ok || !self.path.is_file() {
            return Err("The mix couldn't be saved.".into());
        }
        let markers = self.markers.lock().unwrap().clone();
        if !markers.is_empty() {
            let name = self.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let _ = std::fs::write(self.path.with_extension("cue"), cue(&name, &self.title, &markers));
            let list: String = markers.iter().map(|(t, n)| format!("{}  {}\r\n", clock(*t), n)).collect();
            let _ = std::fs::write(self.path.with_extension("tracklist.txt"), list);
        }
        Ok(json!({"path": self.path.display().to_string(), "seconds": self.seconds(), "size": std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0), "tracks": markers.len()}))
    }
}

pub fn clock(t: f64) -> String {
    let s = t.max(0.0).round() as u64;
    if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) }
}

pub fn cue(audio: &str, title: &str, m: &[(f64, String)]) -> String {
    let mut o = format!("TITLE \"{}\"\nFILE \"{}\" WAVE\n", title.replace('"', "'"), audio.replace('"', "'"));
    for (i, (t, n)) in m.iter().enumerate() {
        let f = (t * 75.0).round() as u64;
        let (performer, name) = match n.split_once(" - ") {
            Some((a, b)) => (a.to_string(), b.to_string()),
            None => (String::new(), n.clone()),
        };
        o.push_str(&format!("  TRACK {:02} AUDIO\n    TITLE \"{}\"\n", i + 1, name.replace('"', "'")));
        if !performer.is_empty() {
            o.push_str(&format!("    PERFORMER \"{}\"\n", performer.replace('"', "'")));
        }
        o.push_str(&format!("    INDEX 01 {:02}:{:02}:{:02}\n", f / 75 / 60, f / 75 % 60, f % 75));
    }
    o
}

/// "Fusion Music mix 2026-12-05 22.10.flac" in `dir`, unique.
pub fn new_path(dir: &Path, stamp: &str, ext: &str) -> PathBuf {
    for n in 1..1000 {
        let p = dir.join(if n == 1 { format!("Fusion Music mix {stamp}.{ext}") } else { format!("Fusion Music mix {stamp} {n}.{ext}") });
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("Fusion Music mix {stamp}.{ext}"))
}
