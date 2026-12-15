//! Track analysis: tempo (BPM), beat grid, musical key (and its Camelot
//! code), energy, a suggested gain, and a three-band colour waveform.
//! Audio comes from ffmpeg as mono 22.05 kHz floats. No Windows code here.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

pub const SR: f64 = 22050.0;
/// Waveform columns per second of audio.
pub const WAVE_RATE: f64 = 150.0;

#[derive(Debug, Clone, PartialEq)]
pub struct Analysis {
    pub bpm: f64,
    /// Seconds to the first downbeat (beat 1 of a bar).
    pub grid: f64,
    pub key: String,
    pub camelot: String,
    pub key_conf: f64,
    pub energy: u8,
    pub gain_db: f64,
    pub duration: f64,
    /// Where the sound starts and stops (silence trimmed), and where the
    /// intro has built up and the outro starts to drop: the player mixes there.
    pub start_sound: f64,
    pub end_sound: f64,
    pub intro_end: f64,
    pub outro_start: f64,
}

/// Bumped when analysis learns something new, so old tracks are redone.
pub const VERSION: u64 = 3;

/// (start_sound, end_sound, intro_end, outro_start) from 100 ms loudness.
pub fn sections(x: &[f32]) -> (f64, f64, f64, f64) {
    let win = (SR / 10.0) as usize;
    let db: Vec<f64> = x
        .chunks(win)
        .map(|c| {
            let e = c.iter().map(|v| (*v as f64) * (*v as f64)).sum::<f64>() / c.len().max(1) as f64;
            10.0 * e.max(1e-12).log10()
        })
        .collect();
    let n = db.len();
    if n < 20 {
        let d = x.len() as f64 / SR;
        return (0.0, d, 0.0, d);
    }
    let peak = db.iter().cloned().fold(-120.0, f64::max);
    let thr = (peak - 45.0).max(-60.0);
    let first = db.iter().position(|v| *v > thr).unwrap_or(0);
    let last = db.iter().rposition(|v| *v > thr).unwrap_or(n - 1);
    let start = first as f64 / 10.0;
    let end = ((last + 1) as f64 / 10.0).min(x.len() as f64 / SR);
    // 3-second average, against the typical level of the middle of the song.
    let r = 15usize;
    let smooth: Vec<f64> = (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(r), (i + r + 1).min(n));
            db[a..b].iter().sum::<f64>() / (b - a) as f64
        })
        .collect();
    let mut mid: Vec<f64> = smooth[first..=last].to_vec();
    mid.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let median = mid[mid.len() / 2];
    let span = (last - first).max(1);
    let intro_cap = first + span / 4;
    let intro = (first..=intro_cap.min(last)).find(|i| smooth[*i] >= median - 4.0).unwrap_or(first);
    let outro_floor = first + span * 3 / 4;
    let outro = (outro_floor..=last).rev().find(|i| smooth[*i] >= median - 4.0).unwrap_or(last);
    (start, end, intro as f64 / 10.0, (outro as f64 / 10.0).min(end))
}

pub fn exe(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
}

pub fn hidden(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c.stdin(Stdio::null())
}

/// The whole track as mono samples at 22.05 kHz.
pub fn decode(tools: &Path, file: &Path) -> Result<Vec<f32>, String> {
    let mut child = hidden(Command::new(tools.join(exe("ffmpeg"))).args(["-hide_banner", "-nostdin", "-loglevel", "error", "-i"]).arg(file).args(["-map", "0:a:0", "-ac", "1", "-ar", "22050", "-t", "2400", "-f", "f32le", "pipe:1"])) // 40 minutes at most: a 2 hour mix would need gigabytes
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Couldn't start ffmpeg: {e}"))?;
    let mut bytes = Vec::new();
    child.stdout.take().unwrap().read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let _ = child.wait();
    if bytes.len() < 4 * 22050 {
        return Err("The track is too short or can't be read.".into());
    }
    // Float files can carry NaN or huge values; they would break the maths.
    Ok(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).map(|v| if v.is_finite() { v.clamp(-4.0, 4.0) } else { 0.0 }).collect())
}

fn hann(n: usize) -> Vec<f32> {
    (0..n).map(|i| (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / n as f64).cos()) as f32).collect()
}

/// Magnitude spectra, frame by frame.
fn stft(x: &[f32], win: usize, hop: usize, mut each: impl FnMut(usize, &[f32])) {
    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(win);
    let w = hann(win);
    let mut buf = vec![Complex::new(0.0, 0.0); win];
    let mut mag = vec![0f32; win / 2];
    let frames = if x.len() > win { (x.len() - win) / hop + 1 } else { 0 };
    for f in 0..frames {
        let s = f * hop;
        for i in 0..win {
            buf[i] = Complex::new(x[s + i] * w[i], 0.0);
        }
        fft.process(&mut buf);
        for i in 0..win / 2 {
            mag[i] = buf[i].norm();
        }
        each(f, &mag);
    }
}

const ONSET_WIN: usize = 1024;
const ONSET_HOP: usize = 128;

/// Onset strength (all bands) and kick strength (lows), one value per hop.
fn onsets(x: &[f32]) -> (Vec<f32>, Vec<f32>) {
    let mut prev = vec![0f32; ONSET_WIN / 2];
    let (mut all, mut low) = (Vec::new(), Vec::new());
    let top = (8000.0 / SR * ONSET_WIN as f64) as usize;
    let lowtop = (150.0 / SR * ONSET_WIN as f64).ceil() as usize;
    stft(x, ONSET_WIN, ONSET_HOP, |_, mag| {
        let (mut a, mut l) = (0f32, 0f32);
        for i in 1..top {
            let v = (1.0 + 100.0 * mag[i]).ln();
            let d = v - prev[i];
            if d > 0.0 {
                a += d;
                if i <= lowtop {
                    l += d;
                }
            }
            prev[i] = v;
        }
        all.push(a);
        low.push(l);
    });
    // Remove the slow trend so only the hits are left.
    let detrend = |v: &mut Vec<f32>| {
        let r = 40usize;
        let mut out = vec![0f32; v.len()];
        let mut acc = 0f32;
        let mut q = std::collections::VecDeque::new();
        for i in 0..v.len() + r {
            if i < v.len() {
                acc += v[i];
                q.push_back(v[i]);
            }
            if q.len() > 2 * r + 1 {
                acc -= q.pop_front().unwrap();
            }
            if i >= r {
                let j = i - r;
                out[j] = (v[j] - acc / q.len() as f32).max(0.0);
            }
        }
        *v = out;
    };
    detrend(&mut all);
    detrend(&mut low);
    (all, low)
}

fn fps() -> f64 {
    SR / ONSET_HOP as f64
}

/// How strongly the onsets line up with a beat period (in frames): onsets
/// folded onto one beat and the sharpest phase taken. Returns (score, phase).
fn comb(env: &[f32], period: f64) -> (f64, f64) {
    const BINS: usize = 96;
    let mut h = [0f64; BINS];
    for (i, &v) in env.iter().enumerate() {
        if v <= 0.0 {
            continue;
        }
        let ph = (i as f64 / period).fract();
        h[((ph * BINS as f64) as usize).min(BINS - 1)] += v as f64;
    }
    let total: f64 = h.iter().sum::<f64>().max(1e-9);
    // Peak over a small window, so a hit split across two bins still counts.
    let mut best = (0.0, 0usize);
    for b in 0..BINS {
        let s = h[(b + BINS - 1) % BINS] * 0.5 + h[b] + h[(b + 1) % BINS] * 0.5;
        if s > best.0 {
            best = (s, b);
        }
    }
    // Centre of mass of the peak for a finer phase.
    let (l, c, r) = (h[(best.1 + BINS - 1) % BINS], h[best.1], h[(best.1 + 1) % BINS]);
    let off = if l + c + r > 0.0 { (r - l) / (l + c + r) } else { 0.0 };
    let phase = ((best.1 as f64 + 0.5 + off) / BINS as f64).rem_euclid(1.0);
    (best.0 / total, phase * period)
}

/// (bpm, seconds of the first beat, frames per beat). The phase comes from
/// the kicks (`low`) when they're clear, else from all onsets: hats and
/// claps between the beats would otherwise pull the grid off the kick.
fn tempo(env: &[f32], low: &[f32]) -> (f64, f64, f64) {
    let fps = fps();
    // Coarse: autocorrelation over 60..200 BPM.
    let n = env.len();
    let mean = env.iter().map(|v| *v as f64).sum::<f64>() / n.max(1) as f64;
    let e: Vec<f64> = env.iter().map(|v| *v as f64 - mean).collect();
    let acf = |lag: usize| -> f64 {
        if lag >= n {
            return 0.0;
        }
        let mut s = 0.0;
        for i in 0..n - lag {
            s += e[i] * e[i + lag];
        }
        s / (n - lag) as f64
    };
    let (lo, hi) = ((60.0 * fps / 200.0) as usize, (60.0 * fps / 60.0) as usize + 1);
    let acfs: Vec<f64> = (0..=hi * 2 + 2).map(|l| if l >= lo / 2 { acf(l) } else { 0.0 }).collect();
    let mut best = (f64::MIN, 0usize);
    for lag in lo..=hi {
        // A beat period also lines up at two and four beats.
        let s = acfs[lag] + 0.5 * acfs[lag * 2] + 0.25 * acfs.get(lag * 4).copied().unwrap_or(0.0);
        let bpm = 60.0 * fps / lag as f64;
        let prior = (-0.5 * ((bpm / 128.0).log2() / 0.9).powi(2)).exp();
        if s * prior > best.0 {
            best = (s * prior, lag);
        }
    }
    let mut bpm = 60.0 * fps / best.1 as f64;
    // DJ range: fold into 78..180.
    while bpm < 78.0 {
        bpm *= 2.0;
    }
    while bpm >= 180.0 {
        bpm /= 2.0;
    }
    // Fine: the sharpest comb within +-3 %, in 0.01 BPM steps, then 0.001.
    let fine = |centre: f64, span: f64, step: f64| -> f64 {
        let mut b = (f64::MIN, centre);
        let mut t = centre - span;
        while t <= centre + span {
            let (s, _) = comb(env, 60.0 * fps / t);
            if s > b.0 {
                b = (s, t);
            }
            t += step;
        }
        b.1
    };
    bpm = fine(bpm, bpm * 0.03, 0.01);
    bpm = fine(bpm, 0.02, 0.001);
    // Most dance music sits on whole numbers; take it if it fits as well.
    let r = bpm.round();
    if (bpm - r).abs() < 0.06 && comb(env, 60.0 * fps / r).0 >= comb(env, 60.0 * fps / bpm).0 * 0.995 {
        bpm = r;
    }
    let period = 60.0 * fps / bpm;
    let (ks, kphase) = comb(low, period);
    let (_, aphase) = comb(env, period);
    let phase = if ks > 0.12 { kphase } else { aphase };
    // Frame f's onset is the change into the frame centred at f*hop + win/2.
    // +15 ms: measured lag of the flux peak behind the start of a kick (100-140 BPM tests).
    let first = ((phase * ONSET_HOP as f64 + ONSET_WIN as f64 / 2.0 - ONSET_HOP as f64 / 2.0) / SR + 0.015).rem_euclid(60.0 / bpm);
    (bpm, first, period)
}

/// Short-time chroma (12 bins, normalised), one per `hop` samples.
pub fn chroma_frames(x: &[f32], win: usize, hop: usize) -> Vec<[f32; 12]> {
    chroma_range(x, win, hop, 60.0, 2100.0)
}

/// Pitch classes from `lo` to `hi` Hz, frame by frame.
fn chroma_range(x: &[f32], win: usize, hop: usize, lo: f64, hi: f64) -> Vec<[f32; 12]> {
    let bins: Vec<Option<usize>> = (0..win / 2)
        .map(|i| {
            let f = i as f64 * SR / win as f64;
            if !(lo..=hi).contains(&f) {
                return None;
            }
            Some(((69.0 + 12.0 * (f / 440.0).log2()).round() as i64).rem_euclid(12) as usize)
        })
        .collect();
    let mut out = Vec::new();
    stft(x, win, hop, |_, mag| {
        let mut c = [0f32; 12];
        for (i, b) in bins.iter().enumerate() {
            if let Some(pc) = b {
                c[*pc] += mag[i].sqrt();
            }
        }
        let n = c.iter().map(|v| v * v).sum::<f32>().sqrt().max(1e-9);
        for v in c.iter_mut() {
            *v /= n;
        }
        out.push(c);
    });
    out
}

/// Which of the four beats is "1": chords usually change on it, and the
/// kick often lands hardest there.
fn downbeat(x: &[f32], low: &[f32], first: f64, beat: f64) -> usize {
    const WIN: usize = 4096;
    const HOP: usize = 1024;
    let ch = chroma_frames(x, WIN, HOP);
    // The bass line on its own: bass notes change on beat 1 far more reliably
    // than a melody or a voice, which move freely across the bar.
    let bch = chroma_range(x, WIN, HOP, 35.0, 260.0);
    let frame_at = |t: f64| ((t * SR - WIN as f64 / 2.0) / HOP as f64).round();
    let avg_of = |ch: &Vec<[f32; 12]>, a: f64, b: f64| -> Option<[f32; 12]> {
        let (fa, fb) = (frame_at(a).max(0.0) as usize, frame_at(b).max(0.0) as usize);
        if fb <= fa || fb > ch.len() {
            return None;
        }
        let mut c = [0f32; 12];
        for f in &ch[fa..fb] {
            for k in 0..12 {
                c[k] += f[k];
            }
        }
        Some(c)
    };
    let cos = |a: &[f32; 12], b: &[f32; 12]| -> f32 {
        let d: f32 = (0..12).map(|k| a[k] * b[k]).sum();
        let na = a.iter().map(|v| v * v).sum::<f32>().sqrt();
        let nb = b.iter().map(|v| v * v).sum::<f32>().sqrt();
        d / (na * nb).max(1e-9)
    };
    let avg = |a: f64, b: f64| avg_of(&ch, a, b);
    let (mut change, mut kick, mut bass) = ([0f64; 4], [0f64; 4], [0f64; 4]);
    let lfps = fps();
    let mut k = 0usize;
    loop {
        let t = first + k as f64 * beat;
        if t + beat >= x.len() as f64 / SR {
            break;
        }
        if t - beat > 0.0 {
            if let (Some(before), Some(after)) = (avg(t - beat, t), avg(t, t + beat)) {
                change[k % 4] += (1.0 - cos(&before, &after)) as f64;
            }
            if let (Some(before), Some(after)) = (avg_of(&bch, t - beat, t), avg_of(&bch, t, t + beat)) {
                bass[k % 4] += (1.0 - cos(&before, &after)) as f64;
            }
        }
        let i = ((t * SR - ONSET_WIN as f64 / 2.0 + ONSET_HOP as f64 / 2.0) / ONSET_HOP as f64).round() as isize;
        let mut m = 0f32;
        for d in -2..=2isize {
            if let Some(v) = low.get((i + d).max(0) as usize) {
                m = m.max(*v);
            }
        }
        kick[k % 4] += m as f64;
        k += 1;
    }
    let _ = lfps;
    let norm = |v: [f64; 4]| -> [f64; 4] {
        let mx = v.iter().cloned().fold(1e-9, f64::max);
        let mn = v.iter().cloned().fold(f64::MAX, f64::min);
        let span = (mx - mn).max(1e-9);
        [(v[0] - mn) / span, (v[1] - mn) / span, (v[2] - mn) / span, (v[3] - mn) / span]
    };
    let (c, kk, bb) = (norm(change), norm(kick), norm(bass));
    let score = |i: usize| c[i] + 0.5 * kk[i] + 1.2 * bb[i];
    (0..4).max_by(|a, b| score(*a).partial_cmp(&score(*b)).unwrap_or(std::cmp::Ordering::Equal)).unwrap()
}

const NOTES: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
// Camelot numbers for major keys by tonic (C=8B ...); minor keys use the relative major's number.
const CAMELOT_MAJOR: [u8; 12] = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];

pub fn camelot(tonic: usize, minor: bool) -> String {
    if minor {
        format!("{}A", CAMELOT_MAJOR[(tonic + 3) % 12])
    } else {
        format!("{}B", CAMELOT_MAJOR[tonic % 12])
    }
}

pub fn key_name(tonic: usize, minor: bool) -> String {
    format!("{}{}", NOTES[tonic % 12], if minor { "m" } else { "" })
}

/// (tonic 0=C, minor, confidence 0..1)
fn key(x: &[f32]) -> (usize, bool, f64) {
    const WIN: usize = 8192;
    let mut chroma = [0f64; 12];
    let bass_top = (260.0 / SR * WIN as f64) as usize;
    let bins: Vec<Option<usize>> = (0..WIN / 2)
        .map(|i| {
            let f = i as f64 * SR / WIN as f64;
            if !(60.0..=2100.0).contains(&f) {
                return None;
            }
            let midi = 69.0 + 12.0 * (f / 440.0).log2();
            Some((midi.round() as i64).rem_euclid(12) as usize)
        })
        .collect();
    stft(x, WIN, WIN / 2, |_, mag| {
        let mut c = [0f64; 12];
        for (i, b) in bins.iter().enumerate() {
            // Only spectral peaks: a low note's skirt spills into its neighbours.
            if i == 0 || i + 1 >= mag.len() || mag[i] < mag[i - 1] || mag[i] < mag[i + 1] {
                continue;
            }
            if let Some(pc) = b {
                // Bass notes count double: they usually spell the root.
                let w = if i <= bass_top { 2.0 } else { 1.0 };
                c[*pc] += w * (mag[i] as f64).sqrt();
            }
        }
        let tot: f64 = c.iter().sum();
        if tot > 1e-6 {
            for k in 0..12 {
                chroma[k] += c[k] / tot * tot.sqrt();
            }
        }
    });
    // Temperley (Kostka-Payne) key profiles: they weigh the third clearly,
    // which is what tells A minor from A major.
    let maj = [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0];
    let min = [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0];
    let corr = |p: &[f64; 12], rot: usize| -> f64 {
        let pm = p.iter().sum::<f64>() / 12.0;
        let cm = chroma.iter().sum::<f64>() / 12.0;
        let (mut num, mut a, mut b) = (0.0, 0.0, 0.0);
        for i in 0..12 {
            let x = chroma[(i + rot) % 12] - cm;
            let y = p[i] - pm;
            num += x * y;
            a += x * x;
            b += y * y;
        }
        num / (a * b).sqrt().max(1e-12)
    };
    let mut scores: Vec<(f64, usize, bool)> = Vec::new();
    for r in 0..12 {
        scores.push((corr(&maj, r), r, false));
        scores.push((corr(&min, r), r, true));
    }
    scores.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
    if std::env::var_os("KEYDBG").is_some() {
        let tot: f64 = chroma.iter().sum();
        eprintln!("CHROMA {:?}", chroma.iter().enumerate().map(|(i, c)| format!("{}={:.2}", NOTES[i], c / tot)).collect::<Vec<_>>());
        eprintln!("TOP {:?}", scores.iter().take(4).map(|(s, r, m)| format!("{}:{:.3}", key_name(*r, *m), s)).collect::<Vec<_>>());
    }
    let conf = ((scores[0].0 - scores[1].0) * 5.0).clamp(0.0, 1.0);
    (scores[0].1, scores[0].2, conf)
}

/// Three-band waveform: per column [low, mid, high] loudness 0..255.
pub fn wave(x: &[f32]) -> Vec<u8> {
    // One-pole filters: lows under ~250 Hz, highs over ~3 kHz, mids in between.
    let a_lo = (-std::f64::consts::TAU * 250.0 / SR).exp() as f32;
    let a_hi = (-std::f64::consts::TAU * 3000.0 / SR).exp() as f32;
    let per = (SR / WAVE_RATE).round() as usize;
    let mut out = Vec::with_capacity(x.len() / per * 3 + 3);
    let (mut lp, mut lp2) = (0f32, 0f32);
    let (mut s_lo, mut s_mid, mut s_hi, mut n) = (0f32, 0f32, 0f32, 0usize);
    for &v in x {
        lp = lp * a_lo + v * (1.0 - a_lo);
        lp2 = lp2 * a_hi + v * (1.0 - a_hi);
        let hi = v - lp2;
        let mid = lp2 - lp;
        s_lo = s_lo.max(lp.abs());
        s_mid = s_mid.max(mid.abs());
        s_hi = s_hi.max(hi.abs());
        n += 1;
        if n == per {
            for s in [s_lo, s_mid, s_hi] {
                out.push((s.min(1.0).sqrt() * 255.0) as u8);
            }
            s_lo = 0.0;
            s_mid = 0.0;
            s_hi = 0.0;
            n = 0;
        }
    }
    out
}

pub fn analyse(x: &[f32]) -> Analysis {
    let duration = x.len() as f64 / SR;
    let (env, low) = onsets(x);
    let (bpm, first, period) = tempo(&env, &low);
    let beat = 60.0 / bpm;
    let _ = period;
    let db = downbeat(x, &low, first, beat);
    let grid = (first + db as f64 * beat).rem_euclid(4.0 * beat);
    let (tonic, minor, key_conf) = key(x);
    // Loudness and energy.
    let rms = (x.iter().map(|v| (*v as f64) * (*v as f64)).sum::<f64>() / x.len() as f64).sqrt();
    let rms_db = 20.0 * rms.max(1e-9).log10();
    let mean_env = env.iter().map(|v| *v as f64).sum::<f64>() / env.len().max(1) as f64;
    let hits = env.iter().filter(|v| (**v as f64) > mean_env * 2.0).count() as f64 / duration.max(1.0);
    let loud = ((rms_db + 24.0) / 14.0).clamp(0.0, 1.0);
    let dens = (hits / 8.0).clamp(0.0, 1.0);
    let tempo_f = ((bpm - 80.0) / 90.0).clamp(0.0, 1.0);
    let energy = (1.0 + 9.0 * (0.5 * loud + 0.3 * dens + 0.2 * tempo_f)).round().clamp(1.0, 10.0) as u8;
    let (start_sound, end_sound, intro_end, outro_start) = sections(x);
    Analysis {
        start_sound,
        end_sound,
        intro_end,
        outro_start,
        bpm: (bpm * 100.0).round() / 100.0,
        grid,
        key: key_name(tonic, minor),
        camelot: camelot(tonic, minor),
        key_conf,
        energy,
        gain_db: ((-13.0 - rms_db) * 10.0).round() / 10.0,
        duration,
    }
}

/// How well two Camelot keys mix: 0 clash .. 3 same key (the page has the same rule).
#[allow(dead_code)]
pub fn key_match(a: &str, b: &str) -> u8 {
    let p = |k: &str| -> Option<(i32, char)> {
        let (n, l) = k.split_at(k.len().checked_sub(1)?);
        Some((n.parse().ok()?, l.chars().next()?))
    };
    let (Some((na, la)), Some((nb, lb))) = (p(a), p(b)) else { return 0 };
    let d = ((na - nb).rem_euclid(12)).min((nb - na).rem_euclid(12));
    match (d, la == lb) {
        (0, true) => 3,
        (0, false) | (1, true) => 2,
        (2, true) => 1,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A synthetic dance track: kick, hats, a chord loop in a key.
    fn track(bpm: f64, offset: f64, secs: f64, tonic: usize, minor: bool, halftime: bool) -> Vec<f32> {
        let n = (secs * SR) as usize;
        let mut x = vec![0f32; n];
        let beat = 60.0 / bpm;
        let mut seed = 12345u32;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed as f32 / u32::MAX as f32) * 2.0 - 1.0
        };
        // Drums.
        let mut b = 0usize;
        loop {
            let t = offset + b as f64 * beat;
            if t >= secs {
                break;
            }
            let i0 = (t * SR) as usize;
            let kick = if halftime { b % 4 == 0 || b % 4 == 2 } else { true };
            let snare = halftime && b % 2 == 1;
            for j in 0..(0.12 * SR) as usize {
                let tt = j as f64 / SR;
                if i0 + j >= n {
                    break;
                }
                let env = (-tt * 30.0).exp() as f32;
                if kick {
                    // A bit harder on beat 1 of each bar.
                    let acc = if b % 4 == 0 { 1.0 } else { 0.8 };
                    x[i0 + j] += acc * 0.8 * env * (std::f64::consts::TAU * (50.0 + 60.0 * (-tt * 40.0).exp()) * tt).sin() as f32;
                }
                if snare {
                    x[i0 + j] += 0.35 * env * rnd();
                }
            }
            // Off-beat hat.
            let ih = ((t + beat / 2.0) * SR) as usize;
            for j in 0..(0.03 * SR) as usize {
                if ih + j < n {
                    x[ih + j] += 0.12 * (-(j as f64 / SR) * 120.0).exp() as f32 * rnd();
                }
            }
            b += 1;
        }
        // Chords: i-iv-i-V (minor, harmonic) or I-IV-I-V (major), a bar each, with bass.
        let prog: [(i32, bool); 4] = if minor { [(0, true), (5, true), (0, true), (7, false)] } else { [(0, false), (5, false), (0, false), (7, false)] };
        let bar = 4.0 * beat;
        for (i, v) in x.iter_mut().enumerate() {
            let t = i as f64 / SR;
            let (root, mi) = prog[(((t - offset).max(0.0) / bar) as usize) % 4];
            let r = tonic as i32 + root;
            let third = if mi { 3 } else { 4 };
            let mut s = 0.0;
            for (k, semis) in [0, third, 7, 12].iter().enumerate() {
                let f = 261.63 * 2f64.powf(((r + semis) as f64) / 12.0);
                s += (std::f64::consts::TAU * f * t).sin() * if k == 0 { 0.06 } else { 0.05 };
            }
            let fb = 65.41 * 2f64.powf((r.rem_euclid(12)) as f64 / 12.0);
            s += (std::f64::consts::TAU * fb * t).sin() * 0.08;
            *v += s as f32 + 0.003 * rnd();
        }
        x
    }

    #[test]
    fn tempo_and_grid_on_dance_tempos() {
        for (bpm, off) in [(100.0, 0.21), (122.0, 0.05), (124.0, 0.37), (126.5, 0.12), (128.0, 0.0), (132.0, 0.44), (140.0, 0.3), (150.0, 0.18)] {
            let x = track(bpm, off, 60.0, 9, true, false);
            let a = analyse(&x);
            assert!((a.bpm - bpm).abs() < 0.06, "bpm {bpm}: got {}", a.bpm);
            let beat = 60.0 / bpm;
            // The grid lands on a kick (any beat), within 12 ms.
            let d = ((a.grid - off) / beat - ((a.grid - off) / beat).round()).abs() * beat;
            assert!(d < 0.012, "bpm {bpm}: grid {} vs kick at {off} ({:.1} ms)", a.grid, d * 1000.0);
            // ...and on beat 1 of the bar (accented kick).
            let bars = (a.grid - off) / (4.0 * beat);
            assert!((bars - bars.round()).abs() < 0.02, "bpm {bpm}: downbeat {} vs {off}", a.grid);
        }
    }

    #[test]
    fn half_and_double_time_land_in_an_octave() {
        for bpm in [86.0f64, 174.0] {
            let x = track(bpm, 0.1, 60.0, 0, false, bpm < 100.0);
            let a = analyse(&x);
            let ok = [bpm, bpm * 2.0, bpm / 2.0].iter().any(|b| (a.bpm - b).abs() < 0.1);
            assert!(ok, "{bpm}: got {}", a.bpm);
        }
    }

    #[test]
    fn keys() {
        for (tonic, minor) in [(9, true), (0, false), (6, true), (3, false), (7, true), (2, false), (11, true), (5, false)] {
            let x = track(124.0, 0.1, 40.0, tonic, minor, false);
            let a = analyse(&x);
            assert_eq!(a.key, key_name(tonic, minor), "expected {}, got {} ({})", key_name(tonic, minor), a.key, a.camelot);
        }
        assert_eq!(camelot(9, true), "8A");
        assert_eq!(camelot(0, false), "8B");
        assert_eq!(camelot(6, true), "11A");
        assert_eq!(camelot(3, false), "5B");
        assert_eq!(camelot(11, false), "1B");
        assert_eq!(camelot(8, true), "1A");
    }

    /// Writes demo tracks for UI tests: FUSIONDJ_DEMO=<dir> cargo test demo -- --ignored
    #[test]
    #[ignore]
    fn demo_tracks() {
        let dir = std::path::PathBuf::from(std::env::var("FUSIONDJ_DEMO").expect("FUSIONDJ_DEMO"));
        std::fs::create_dir_all(&dir).unwrap();
        for (name, bpm, tonic, minor, off) in [
            ("Night Drive", 124.0, 9, true, 0.12), ("Sunrise Groove", 126.0, 4, true, 0.3), ("Deep Current", 128.0, 9, true, 0.05),
            ("Open Skies", 128.0, 0, false, 0.21), ("Low Tide", 122.0, 2, true, 0.4), ("Warehouse", 132.0, 6, true, 0.15),
            ("Slow Burn", 100.0, 7, false, 0.25), ("Pulse", 125.0, 11, true, 0.08),
        ] {
            let x = track(bpm, off, 75.0, tonic, minor, false);
            let mut w = Vec::new();
            let n = x.len() as u32;
            w.extend_from_slice(b"RIFF");
            w.extend_from_slice(&(36 + n * 2).to_le_bytes());
            w.extend_from_slice(b"WAVEfmt ");
            w.extend_from_slice(&16u32.to_le_bytes());
            w.extend_from_slice(&1u16.to_le_bytes());
            w.extend_from_slice(&1u16.to_le_bytes());
            w.extend_from_slice(&22050u32.to_le_bytes());
            w.extend_from_slice(&44100u32.to_le_bytes());
            w.extend_from_slice(&2u16.to_le_bytes());
            w.extend_from_slice(&16u16.to_le_bytes());
            w.extend_from_slice(b"data");
            w.extend_from_slice(&(n * 2).to_le_bytes());
            for v in &x {
                w.extend_from_slice(&((v.clamp(-1.0, 1.0) * 32000.0) as i16).to_le_bytes());
            }
            std::fs::write(dir.join(format!("{name}|{bpm}|{}.wav", key_name(tonic, minor))), w).unwrap();
        }
    }

    #[test]
    fn sections_find_silence_intro_outro() {
        // 2 s silence, 10 s quiet intro, 40 s full, 10 s quiet outro, 3 s silence.
        let mut x = vec![0f32; (2.0 * SR) as usize];
        let tone = |secs: f64, amp: f32| -> Vec<f32> { (0..(secs * SR) as usize).map(|i| amp * (i as f32 * 0.05).sin()).collect() };
        x.extend(tone(10.0, 0.05));
        x.extend(tone(40.0, 0.5));
        x.extend(tone(10.0, 0.05));
        x.extend(vec![0f32; (3.0 * SR) as usize]);
        let (s, e, i, o) = sections(&x);
        assert!((s - 2.0).abs() < 0.15, "start {s}");
        assert!((e - 62.0).abs() < 0.15, "end {e}");
        assert!((i - 12.0).abs() < 2.0, "intro {i}");
        assert!((o - 52.0).abs() < 2.0, "outro {o}");
    }

    #[test]
    fn key_compatibility() {
        assert_eq!(key_match("8A", "8A"), 3);
        assert_eq!(key_match("8A", "8B"), 2);
        assert_eq!(key_match("8A", "9A"), 2);
        assert_eq!(key_match("12A", "1A"), 2);
        assert_eq!(key_match("8A", "10A"), 1);
        assert_eq!(key_match("8A", "3B"), 0);
        assert_eq!(key_match("", "3B"), 0);
    }

    #[test]
    fn energy_and_wave() {
        let quiet: Vec<f32> = track(124.0, 0.1, 30.0, 0, false, false).iter().map(|v| v * 0.1).collect();
        let loud = track(128.0, 0.1, 30.0, 0, false, false);
        let (a, b) = (analyse(&quiet), analyse(&loud));
        assert!(a.energy < b.energy, "{} vs {}", a.energy, b.energy);
        assert!(a.gain_db > b.gain_db + 15.0);
        let w = wave(&loud);
        assert_eq!(w.len() / 3, (30.0 * WAVE_RATE) as usize);
        // Kicks are mostly lows.
        let lows: u64 = w.chunks(3).map(|c| c[0] as u64).sum();
        let highs: u64 = w.chunks(3).map(|c| c[2] as u64).sum();
        assert!(lows > highs, "{lows} {highs}");
    }
}
