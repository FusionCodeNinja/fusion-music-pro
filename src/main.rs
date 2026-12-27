//! Fusion Music Pro for Windows: organise, see and play your music, with a
//! player that mixes one song into the next like a DJ. ffmpeg decodes.

#![cfg_attr(windows, windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))]

mod analysis;
mod fingerprint;
mod core;
mod library;
mod look;
mod mixrec;
mod vocals;
#[cfg(windows)]
mod native;
#[cfg(windows)]
mod shell;
#[cfg(windows)]
mod wv2loader;

/// The page's files, compiled into the exe.
pub fn web_file(path: &str) -> Option<(&'static [u8], &'static str)> {
    Some(match path {
        "index.html" => (include_bytes!("../web/index.html"), "text/html; charset=utf-8"),
        "app.css" => (include_bytes!("../web/app.css"), "text/css"),
        "app.js" => (include_bytes!("../web/app.js"), "text/javascript"),
        "deck-worklet.js" => (include_bytes!("../web/deck-worklet.js"), "text/javascript"),
        "viz.js" => (include_bytes!("../web/viz.js"), "text/javascript"),
        "smartdj.js" => (include_bytes!("../web/smartdj.js"), "text/javascript"),
        "mixplan.js" => (include_bytes!("../web/mixplan.js"), "text/javascript"),
        "harmonic.js" => (include_bytes!("../web/harmonic.js"), "text/javascript"),
        "harmony-ui.js" => (include_bytes!("../web/harmony-ui.js"), "text/javascript"),
        "djworker.js" => (include_bytes!("../web/djworker.js"), "text/javascript"),
        "theme.js" => (include_bytes!("../../mediagrab/shared/theme.js"), "text/javascript"),
        "theme.css" => (include_bytes!("../../mediagrab/shared/theme.css"), "text/css"),
        "inter.woff2" => (include_bytes!("../web/inter.woff2"), "font/woff2"),
        "Inter-OFL.txt" => (include_bytes!("../web/Inter-OFL.txt"), "text/plain; charset=utf-8"),
        _ => return None,
    })
}

#[cfg(windows)]
fn main() {
    if let Err(e) = shell::run() {
        native::fatal(&e);
    }
}

#[cfg(not(windows))]
fn main() {
    // Linux: analyse files from the command line (for checking the detector).
    let tools = std::path::PathBuf::from(std::env::var("FUSIONDJ_TOOLS").unwrap_or_default());
    if std::env::var("FMP_FP").is_ok() {
        // Compare every pair of files by sound.
        let files: Vec<String> = std::env::args().skip(1).collect();
        let fps: Vec<Vec<u8>> = files.iter().map(|f| fingerprint::make(&analysis::decode(&tools, std::path::Path::new(f)).expect("decode"))).collect();
        for i in 0..files.len() {
            for j in i + 1..files.len() {
                let t = std::time::Instant::now();
                let (s, avg) = fingerprint::detail(&fps[i], &fps[j]);
                println!("{:.2} avg {:.2}  {} | {}  ({} ms)", s, avg, files[i], files[j], t.elapsed().as_millis());
            }
        }
        return;
    }
    for f in std::env::args().skip(1) {
        match analysis::decode(&tools, std::path::Path::new(&f)) {
            Ok(x) => {
                let a = analysis::analyse(&x);
                println!("{f}: {} BPM, grid {:.3}s, {} ({}), conf {:.2}, energy {}, gain {} dB", a.bpm, a.grid, a.key, a.camelot, a.key_conf, a.energy, a.gain_db);
                if let Ok(m) = std::env::var("FMP_VOCAL_MODEL") {
                    let t = std::time::Instant::now();
                    let model = vocals::load(std::path::Path::new(&m)).expect("model");
                    let act = vocals::activity(&model, &x).expect("vocals");
                    if std::env::var("FMP_VOCAL_ACT").is_ok() {
                        // Voice share every 2 s, 0-9.
                        let line: String = act.chunks(8).map(|c| { let m = c.iter().sum::<f32>() / c.len() as f32; char::from(b'0' + ((m * 10.0) as u8).min(9)) }).collect();
                        println!("  share/2s {line}");
                    }
                    let v = vocals::map(&act);
                    println!("  vocals in {:?} out {:?} segments {:?} ({:.1} s)", v.vocal_in, v.vocal_out, v.segments, t.elapsed().as_secs_f64());
                }
            }
            Err(e) => println!("{f}: {e}"),
        }
    }
}

/// A name that's safe as a Windows file name.
pub fn analysis_safe_name(s: &str) -> String {
    let t: String = s.chars().map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c }).collect();
    let t = t.trim().trim_end_matches('.').trim().chars().take(100).collect::<String>();
    if t.is_empty() { "Playlist".into() } else { t }
}

#[cfg(test)]
mod tests;
