# Building Fusion Music Pro

The app is cross-compiled from Linux to 64-bit Windows. That is the only setup that has been used and
tested. Building on Windows itself with the GNU toolchain should work, but has not been tried.

## 1. Tools

```bash
# Rust, with the Windows target
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add x86_64-pc-windows-gnu

# The Windows linker and resource compiler (Debian or Ubuntu)
sudo apt install mingw-w64
```

`build.rs` calls `x86_64-w64-mingw32-windres` to embed the icon, the version details and the manifest.

## 2. Build

```bash
cargo build --release --target x86_64-pc-windows-gnu
```

The result is `target/x86_64-pc-windows-gnu/release/fusionmusic.exe`. Rename it `FusionMusic.exe`.

The release profile uses full link-time optimisation, so expect several minutes.

## 3. The tools folder

The exe expects a `tools` folder beside it:

```
FusionMusic.exe
tools/
    ffmpeg.exe      decoding, recording
    ffprobe.exe     tags and durations
    vocals.onnx     singing detection (optional: without it, songs just have no singing map)
```

- **FFmpeg:** any recent 64-bit Windows build from [ffmpeg.org](https://ffmpeg.org/download.html). The release uses 8.1.
- **vocals.onnx:** the vocal half of the Spleeter 2-stems model, converted to ONNX. It is in the
  `sherpa-onnx-spleeter-2stems` archive on the
  [sherpa-onnx source separation models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/source-separation-models)
  release page. Spleeter is by Deezer, under the MIT licence.

The simplest route is to copy the `tools` folder out of a [release zip](../../../releases/latest).

## 4. Tests

```bash
cargo test                      # analysis, fingerprint, library (runs on Linux)
node tests/smartdj_test.js      # version naming rules and the song picker
node tests/mixplan_test.js      # the phrase engine
node tests/harmonic_test.js     # key matching, tempo fit and cue points
```

The `tests/ui_*.py` scripts drive the real exe on a Windows machine over the Chrome DevTools Protocol,
using Playwright. They need a build made with `--features test-hooks`, which opens a debugging port and
reads a few `FMP_TEST_*` environment variables. A release build contains none of that.

The audio fixtures those scripts play are not in this repo. Some are built from third-party vocal
recordings, so they are not ours to publish. `tests/make_phrase_songs.js` shows how the phrase test
songs are put together.

## About `vendor/webview2-com-sys`

This is [webview2-com-sys](https://github.com/wravery/webview2-rs) 0.33.0 (MIT) with one change in
`src/Microsoft.rs`: it no longer imports `WebView2Loader.dll`. `src/wv2loader.rs` supplies those
functions instead, from a copy of the DLL embedded in the exe. That is why the app is one file.
`Cargo.toml` points at it with `[patch.crates-io]`.
