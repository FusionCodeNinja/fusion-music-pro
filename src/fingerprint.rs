//! A sound fingerprint, so the DJ can tell when two files are the same
//! recording (clean and explicit, radio edit and extended, a badly named
//! copy). Like the song-recognition apps: the sharpest peaks in the spectrum
//! are paired up into "landmarks" (two pitches and the time between them).
//! The same recording shares hundreds of landmarks at a steady time offset,
//! even re-encoded or with words muted; two different songs in the same key
//! and tempo share almost none. A radio edit lines up in a few pieces, one
//! offset per piece. No Windows code here.

use std::collections::HashMap;

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

/// Bumped when the fingerprint changes, so old tracks are redone.
pub const VERSION: u64 = 2;
const WIN: usize = 2048;
const HOP: usize = 512; // 23 ms at 22.05 kHz
const LO: usize = 6; // 65 Hz
const HI: usize = 518; // 5.6 kHz
const PER_FRAME: usize = 5;
const FAN: usize = 5;
const MAX_DT: usize = 63;
const MAX_DF: i32 = 120;

/// Landmarks as (hash, frame) pairs, 8 bytes each.
pub fn make(x: &[f32]) -> Vec<u8> {
    let frames = if x.len() > WIN { (x.len() - WIN) / HOP + 1 } else { 0 };
    let nb = HI - LO;
    let fft = FftPlanner::<f32>::new().plan_fft_forward(WIN);
    let w: Vec<f32> = (0..WIN).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / WIN as f32).cos()).collect();
    let mut buf = vec![Complex::new(0f32, 0f32); WIN];
    let mut spec = vec![0f32; frames * nb];
    for f in 0..frames {
        let s = f * HOP;
        for i in 0..WIN {
            buf[i] = Complex::new(x[s + i] * w[i], 0.0);
        }
        fft.process(&mut buf);
        for k in 0..nb {
            spec[f * nb + k] = (1.0 + buf[LO + k].norm()).ln();
        }
    }
    // Peaks: a local maximum across nearby pitches that is louder than the
    // same pitch just before it (an onset, not a held note) and not beaten
    // just after. The strongest few per frame are kept.
    let mut peaks: Vec<(usize, usize)> = Vec::new();
    for f in 0..frames {
        let row = &spec[f * nb..(f + 1) * nb];
        let mean = row.iter().sum::<f32>() / nb as f32;
        let mut cands: Vec<(f32, usize)> = Vec::new();
        for k in 3..nb - 3 {
            let v = row[k];
            if v <= mean + 0.5 || (k - 3..=k + 3).any(|j| j != k && row[j] >= v) {
                continue;
            }
            let before = (f.saturating_sub(3)..f).all(|g| spec[g * nb + k] < v - 0.05);
            let after = (f + 1..(f + 4).min(frames)).all(|g| spec[g * nb + k] <= v);
            if (f == 0 || before) && after {
                cands.push((v - mean, k));
            }
        }
        cands.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
        for c in cands.into_iter().take(PER_FRAME) {
            peaks.push((f, c.1));
        }
    }
    let mut out = Vec::with_capacity(peaks.len() * FAN * 8);
    for i in 0..peaks.len() {
        let (t1, f1) = peaks[i];
        let mut n = 0;
        for &(t2, f2) in &peaks[i + 1..] {
            if t2 <= t1 {
                continue;
            }
            if t2 - t1 > MAX_DT || n >= FAN {
                break;
            }
            if (f2 as i32 - f1 as i32).abs() > MAX_DF {
                continue;
            }
            let h = ((f1 as u32) << 15) | ((f2 as u32 & 0x1ff) << 6) | ((t2 - t1) as u32 & 0x3f);
            out.extend_from_slice(&h.to_le_bytes());
            out.extend_from_slice(&(t1 as u32).to_le_bytes());
            n += 1;
        }
    }
    out
}

fn unpack(b: &[u8]) -> Vec<(u32, i32)> {
    b.chunks_exact(8).map(|c| (u32::from_le_bytes([c[0], c[1], c[2], c[3]]), u32::from_le_bytes([c[4], c[5], c[6], c[7]]) as i32)).collect()
}

/// How alike two recordings are, 0..1: the share of the shorter one's
/// 10-second pieces that turn up in the other. A piece "turns up" when most
/// of its landmarks line up at one offset. Two songs that share only a vocal
/// (a remix and its original) line up partly, piece by piece, and don't count.
/// The result is the average piece likeness, or 0 unless nearly every piece
/// turned up (a radio edit's pieces all turn up; a remix's don't).
pub fn similarity(a: &[u8], b: &[u8]) -> f32 {
    let (found, avg) = detail(a, b);
    if found >= ALL_PIECES {
        avg
    } else {
        0.0
    }
}

/// Share of pieces that must turn up.
const ALL_PIECES: f32 = 0.8;

/// (score, average piece likeness) for checking the thresholds.
pub fn detail(a: &[u8], b: &[u8]) -> (f32, f32) {
    let (mut a, mut b) = (unpack(a), unpack(b));
    if a.len() > b.len() {
        std::mem::swap(&mut a, &mut b);
    }
    if a.len() < 200 {
        return (0.0, 0.0);
    }
    let mut index: HashMap<u32, Vec<i32>> = HashMap::with_capacity(b.len());
    for (h, t) in &b {
        index.entry(*h).or_default().push(*t);
    }
    a.sort_by_key(|x| x.1);
    let piece = PIECE_FRAMES as i32;
    let last = a.last().map(|x| x.1).unwrap_or(0);
    let (mut tried, mut found, mut sum) = (0usize, 0usize, 0f32);
    let mut i = 0;
    let mut p0 = 0;
    while p0 <= last {
        let mut offsets: HashMap<i32, u32> = HashMap::new();
        let mut n = 0u32;
        while i < a.len() && a[i].1 < p0 + piece {
            let (h, t) = a[i];
            n += 1;
            if let Some(ts) = index.get(&h) {
                for tb in ts.iter().take(400) {
                    *offsets.entry(tb - t).or_default() += 1;
                }
            }
            i += 1;
        }
        p0 += piece;
        if n < 40 {
            continue;
        }
        let best = offsets.iter().map(|(o, c)| c + offsets.get(&(o - 1)).copied().unwrap_or(0) + offsets.get(&(o + 1)).copied().unwrap_or(0)).max().unwrap_or(0);
        let r = (best as f32 / n as f32).min(1.0);
        tried += 1;
        sum += r;
        if r >= PIECE {
            found += 1;
        }
    }
    if tried == 0 {
        return (0.0, 0.0);
    }
    (found as f32 / tried as f32, sum / tried as f32)
}

const PIECE_FRAMES: usize = 430; // 10 s
/// A piece is there when this share of its landmarks line up.
const PIECE: f32 = 0.3;

/// Two files are the same recording at or above this.
pub const SAME: f32 = 0.3;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::SR;

    // A "song": its own melody of plucked notes over a beat, from a seed.
    fn song(seed: u64, secs: f64, bpm: f64) -> Vec<f32> {
        let mut r = seed;
        let mut rnd = || {
            r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (r >> 33) as f64 / (1u64 << 31) as f64
        };
        let n = (secs * SR) as usize;
        let mut x = vec![0f32; n];
        let step = 60.0 / bpm / 2.0;
        let mut t = 0.0;
        while t < secs {
            let note = 57.0 + (rnd() * 24.0).floor();
            let hz = 440.0 * 2f64.powf((note - 69.0) / 12.0);
            let s0 = (t * SR) as usize;
            for i in 0..(0.4 * SR) as usize {
                if s0 + i >= n {
                    break;
                }
                let ts = i as f64 / SR;
                x[s0 + i] += ((std::f64::consts::TAU * hz * ts).sin() * (-ts * 6.0).exp() * 0.3) as f32;
            }
            t += step;
        }
        x
    }

    #[test]
    fn same_recording_matches_and_other_songs_do_not() {
        let a = song(7, 150.0, 124.0);
        let fa = make(&a);
        // Clean: 0.5 s muted every 15 s, a little quieter, a little noise.
        let mut clean: Vec<f32> = a.iter().enumerate().map(|(i, v)| v * 0.8 + ((i * 7919 % 1000) as f32 / 1000.0 - 0.5) * 0.002).collect();
        for k in 1..10 {
            let s = (k as f64 * 15.0 * SR) as usize;
            for v in &mut clean[s..s + (0.5 * SR) as usize] {
                *v = 0.0;
            }
        }
        // Radio edit: the first 20 s and 30 s in the middle cut out.
        let cut = (20.0 * SR) as usize;
        let mid = (70.0 * SR) as usize;
        let radio: Vec<f32> = a[cut..mid].iter().chain(&a[mid + (30.0 * SR) as usize..]).cloned().collect();
        // Another song at the same tempo and in the same range of notes.
        let other = song(99, 150.0, 124.0);
        let s_clean = similarity(&fa, &make(&clean));
        let s_radio = similarity(&fa, &make(&radio));
        let s_other = similarity(&fa, &make(&other));
        assert!(s_clean >= SAME, "clean {s_clean}");
        assert!(s_radio >= SAME, "radio {s_radio}");
        assert!(s_other < 0.05, "other {s_other}");
    }
}
