//! Where the singing is. The vocal half of Spleeter's 2-stem model (Deezer,
//! MIT licence; the ONNX copy from sherpa-onnx) is run over the song's
//! spectrum, and the share of the sound that is voice gives a lyric map:
//! [[start, end], ...] in seconds, plus where the singing first comes in
//! and where it finally stops. No Windows code here.

use std::path::Path;

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;
use tract_onnx::prelude::*;

use crate::analysis::SR;

/// Bumped when the vocal map changes, so old tracks are redone.
pub const VERSION: u64 = 2;
/// Activity values per second.
pub const RATE: f64 = 4.0;
/// Songs longer than this (DJ mixes, audiobooks) are skipped.
pub const MAX_SECONDS: f64 = 20.0 * 60.0;

// At 22.05 kHz a 2048-point FFT with a 512 hop has the same bins (10.8 Hz)
// and frame time (23 ms) as the model's 4096 / 1024 at 44.1 kHz.
const N: usize = 2048;
const HOP: usize = 512;
const BINS: usize = 1024;
const BLOCK: usize = 512;
/// The share of voice is taken where voices are (150 Hz to 6 kHz): in dance
/// music the kick and sub-bass carry most of the power, and over the whole
/// spectrum a clearly sung line came to only 10-20% of the sound.
const VLO: usize = 14;
const VHI: usize = 557;

pub struct Model(TypedRunnableModel<TypedModel>);

pub fn load(p: &Path) -> Result<Model, String> {
    let m = tract_onnx::onnx()
        .model_for_path(p)
        .and_then(|m| m.with_input_fact(0, f32::fact([2, 1, BLOCK, BINS]).into()))
        .and_then(|m| m.into_optimized())
        .and_then(|m| m.into_runnable())
        .map_err(|e| format!("The vocal model couldn't be loaded: {e}"))?;
    Ok(Model(m))
}

/// Share of the sound that is voice, RATE values per second (0..1).
pub fn activity(model: &Model, x: &[f32]) -> Result<Vec<f32>, String> {
    let frames = 1 + x.len() / HOP;
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
    let win: Vec<f32> = (0..N).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos()).collect();
    let mut voice = vec![0f64; frames];
    let mut all = vec![0f64; frames];
    let mut buf = vec![Complex::new(0f32, 0f32); N];
    let mut inp = vec![0f32; 2 * BLOCK * BINS];
    for b0 in (0..frames).step_by(BLOCK) {
        let n = BLOCK.min(frames - b0);
        inp.iter_mut().for_each(|v| *v = 0.0);
        for f in 0..n {
            let c = (b0 + f) * HOP;
            for (i, s) in buf.iter_mut().enumerate() {
                let j = c as isize + i as isize - (N / 2) as isize;
                let v = if j >= 0 && (j as usize) < x.len() { x[j as usize] } else { 0.0 };
                *s = Complex::new(v * win[i], 0.0);
            }
            fft.process(&mut buf);
            let mut sum = 0f64;
            for k in 0..BINS {
                // x2: half the window of the model's, so half the size.
                let m = buf[k].norm() * 2.0;
                inp[f * BINS + k] = m;
                inp[(BLOCK + f) * BINS + k] = m;
                if (VLO..VHI).contains(&k) {
                    sum += 2.0 * (m as f64) * (m as f64);
                }
            }
            all[b0 + f] = sum;
        }
        let t = Tensor::from_shape(&[2, 1, BLOCK, BINS], &inp).map_err(|e| e.to_string())?;
        let out = model.0.run(tvec!(t.into())).map_err(|e| format!("The vocal model failed: {e}"))?;
        let y = out[0].to_array_view::<f32>().map_err(|e| e.to_string())?;
        let y = y.as_slice().ok_or("odd model output")?;
        for f in 0..n {
            let mut s = 0f64;
            for c in 0..2 {
                let row = &y[(c * BLOCK + f) * BINS..(c * BLOCK + f + 1) * BINS];
                s += row[VLO..VHI].iter().map(|v| (*v as f64) * (*v as f64)).sum::<f64>();
            }
            voice[b0 + f] = s;
        }
    }
    Ok(bin(&voice, &all, x.len() as f64 / SR))
}

/// Frame energies into RATE-per-second shares; quiet parts count as no voice.
fn bin(voice: &[f64], all: &[f64], dur: f64) -> Vec<f32> {
    let n = (dur * RATE).ceil().max(1.0) as usize;
    let mut v = vec![0f64; n];
    let mut a = vec![0f64; n];
    let hop = HOP as f64 / SR;
    for i in 0..voice.len() {
        let w = ((i as f64 * hop) * RATE) as usize;
        if w < n {
            v[w] += voice[i];
            a[w] += all[i];
        }
    }
    let loud = a.iter().cloned().fold(0f64, f64::max);
    // Quiet parts (fades, tails, gaps) say nothing about singing: a few
    // leftover partials there can look like voice.
    (0..n).map(|i| if a[i] > loud * 1e-2 { (v[i] / a[i]).min(1.0) as f32 } else { 0.0 }).collect()
}

pub struct Map {
    pub segments: Vec<(f64, f64)>,
    /// First and last singing that lasts: short ad-libs and blips don't count.
    pub vocal_in: Option<f64>,
    pub vocal_out: Option<f64>,
}

const ON: f32 = 0.5;
const SMOOTH: usize = 8; // windows (2 s)
const MERGE_GAP: f64 = 3.0;
const MIN_SEG: f64 = 2.0;
/// Singing that holds this long marks where the singing starts and stops; a
/// synth lead can look like a voice for a few seconds, a verse lasts longer.
const SOLID: f64 = 10.0;

/// The lyric map from activity (RATE per second).
pub fn map(act: &[f32]) -> Map {
    let n = act.len();
    let sm: Vec<f32> = (0..n)
        .map(|i| {
            let a = i.saturating_sub(SMOOTH / 2);
            let b = (i + SMOOTH / 2 + 1).min(n);
            act[a..b].iter().sum::<f32>() / (b - a) as f32
        })
        .collect();
    let mut runs: Vec<(f64, f64)> = Vec::new();
    let mut i = 0;
    while i < n {
        if sm[i] > ON {
            let s = i;
            while i < n && sm[i] > ON {
                i += 1;
            }
            // Sharpen the edges the smoothing blurred.
            let mut a = s;
            while a > 0 && s - a < 4 && act[a - 1] > ON * 0.85 {
                a -= 1;
            }
            let mut b = i;
            while b < n && b - i < 4 && act[b] > ON * 0.85 {
                b += 1;
            }
            let (ta, tb) = (a as f64 / RATE, b as f64 / RATE);
            match runs.last_mut() {
                Some(l) if ta - l.1 <= MERGE_GAP => l.1 = tb,
                _ => runs.push((ta, tb)),
            }
        } else {
            i += 1;
        }
    }
    runs.retain(|r| r.1 - r.0 >= MIN_SEG);
    let solid: Vec<&(f64, f64)> = runs.iter().filter(|r| r.1 - r.0 >= SOLID).collect();
    Map {
        vocal_in: solid.first().map(|r| r.0),
        vocal_out: solid.last().map(|r| r.1),
        segments: runs,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn act(spans: &[(f64, f64, f32)], dur: f64) -> Vec<f32> {
        (0..(dur * RATE) as usize)
            .map(|i| {
                let t = i as f64 / RATE;
                spans.iter().find(|s| t >= s.0 && t < s.1).map(|s| s.2).unwrap_or(0.05)
            })
            .collect()
    }

    #[test]
    fn map_finds_lines_merges_breaths_and_ignores_blips() {
        // Verse 20-50 s with a 1 s breath at 35, a 0.5 s synth blip at 60,
        // a chorus 70-90, a 2.5 s ad-lib at 110.
        let a = act(&[(20.0, 35.0, 0.7), (36.0, 50.0, 0.65), (60.0, 60.5, 0.9), (70.0, 90.0, 0.8), (110.0, 112.5, 0.6)], 130.0);
        let m = map(&a);
        assert_eq!(m.segments.len(), 3, "{:?}", m.segments);
        assert!((m.segments[0].0 - 20.0).abs() < 0.6 && (m.segments[0].1 - 50.0).abs() < 0.6, "{:?}", m.segments);
        assert!((m.vocal_in.unwrap() - 20.0).abs() < 0.6);
        // The ad-lib is a segment but not "the singing stops".
        assert!((m.vocal_out.unwrap() - 90.0).abs() < 0.6, "{:?}", m.vocal_out);
        // Positive control: an instrumental has no singing at all.
        let none = map(&act(&[(60.0, 60.5, 0.9)], 130.0));
        assert!(none.segments.is_empty() && none.vocal_in.is_none());
    }
}
