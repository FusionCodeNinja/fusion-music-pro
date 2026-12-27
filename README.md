<div align="center">

<img src="assets/fusionmusic-256.png" width="112" alt="Fusion Music Pro icon">

# Fusion Music Pro

**A music player for Windows that mixes your playlist like a DJ.**

It organises your library, draws every song as a big coloured waveform,
and blends each song into the next on the beat, phrase to phrase, around the singing.

![Version 1.6.0](https://img.shields.io/badge/version-1.6.0-ff2d87?style=flat-square)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-2b88d8?style=flat-square)
![Rust](https://img.shields.io/badge/built%20with-Rust%20%2B%20WebView2-f46623?style=flat-square)
![Price: free](https://img.shields.io/badge/price-free-3ddc84?style=flat-square)
![Licence: MIT](https://img.shields.io/badge/licence-MIT-8a8f98?style=flat-square)

### [Download for Windows](../../releases/latest) &nbsp;·&nbsp; [Website and demo video](https://fusionmusic.linderfusion.net) &nbsp;·&nbsp; [How it was built](docs/HOW-IT-WAS-BUILT.md)

<br>

<img src="docs/media/fusion-music-pro-demo.gif" alt="Fusion Music Pro blending one song into the next on two waveforms" width="920">

<br><br>

<img src="docs/images/d3-decks-mixing.png" alt="Fusion Music Pro mixing Night Drive into Deep Current on two decks" width="920">

</div>

<br>

## Watch the promo

<div align="center">

<a href="https://fusioncodeninja.github.io/fusion-music-pro/"><img src="docs/media/promo-poster.jpg" alt="Play the one-minute Fusion Music Pro promo video" width="920"></a>

**[Play the one-minute promo](https://fusioncodeninja.github.io/fusion-music-pro/)** &nbsp;·&nbsp; [the party cut](https://fusioncodeninja.github.io/fusion-music-pro/#party) &nbsp;·&nbsp; [the short reel](https://fusioncodeninja.github.io/fusion-music-pro/#reel) &nbsp;·&nbsp; full 1080p copy on the [release page](../../releases/latest)

</div>

## What it does

Point it at your music folders. It listens to every song once, in the background, and works out the
tempo, the key, the energy, where the beats and bars fall, and where the singing starts and stops.
Then you press play, and it does the rest.

| | |
|---|---|
| **Mixes like a DJ** | Beatmatched blends of 4 to 32 bars that start on a phrase of the old song and bring the new one in on a phrase of its own. |
| **Listens for the singing** | It waits for the last words before it leaves a song, and times the new song so its first words land as the mix ends. Two voices never sing over each other. |
| **Two decks you can read** | The playing song on top, the incoming song below, on one scrolling timeline, with the mix zone, both volume curves, both beat grids and a countdown. |
| **Picks the next song** | When the queue runs out, Smart DJ chooses what fits: tempo, key, energy, artist spacing. It tells you why it picked it. |
| **Harmonic mixing** | A key wheel of your whole library. Pick a song and see every song that goes with it by key, tempo and energy, including the ones that fit once pitched a semitone or two. |
| **Cue points** | Up to eight per song, found for you: the start, the drop, the breakdown, where the singing comes in, the outro. Click one or press 1 to 8 to jump there. |
| **Mashups** | Lay one song over another. The second is matched to the first one's tempo, pitched to a key that fits and started on the bar. Record the result to a file. |
| **Knows a clean edit from a dirty one** | Finds different versions of the same song by name, by tag and by sound, and plays only the one you prefer. |
| **Learns from your skips** | Songs and pairs you skip early get played less. |
| **A real library** | Songs, albums, artists, genres, a folder tree, playlists, smart playlists, ratings, colour tags, duplicates, play history and M3U import and export. |
| **Yours to style** | 18 themes, per-area colours, four waveform styles, a full-screen visualizer and a 10-band equaliser. |

Everything runs on your PC. No account, no cloud, no tracking, and your files stay exactly where they are.

## See a mix happen

The two decks show what the DJ is about to do, before it does it.

**1. The next song is lined up.** The part that will play during the mix is lit.

<img src="docs/images/d1b-wave.png" alt="Decks with the next song previewed" width="920">

**2. The mix is coming.** Both songs are on screen, beat grids aligned, countdown running.

<img src="docs/images/d2b-wave.png" alt="Decks just before the mix" width="920">

**3. Mixing.** One volume line falls, the other rises, and the bass swaps half way.

<img src="docs/images/d3b-wave.png" alt="Decks during the mix" width="920">

**4. Done.** The new song is on the top deck and the tempo eases back to its own.

<img src="docs/images/d4b-after.png" alt="Decks after the mix" width="920">

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/02-songs.png" alt="Song list"><br><sub><b>Songs</b>, each with its colour and mini waveform</sub></td>
<td width="50%"><img src="docs/images/03-albums.png" alt="Albums"><br><sub><b>Albums</b> with cover art</sub></td>
</tr>
<tr>
<td><img src="docs/images/32-dj-set.png" alt="Smart DJ set"><br><sub><b>Smart DJ</b> building a set and saying why</sub></td>
<td><img src="docs/images/33-versions.png" alt="Duplicates and versions"><br><sub><b>Versions</b> found by name and by sound</sub></td>
</tr>
<tr>
<td><img src="docs/images/07-insights.png" alt="Insights"><br><sub><b>Insights</b>: genres, keys, tempo, energy</sub></td>
<td><img src="docs/images/06-folders.png" alt="Folders and storage"><br><sub><b>Folders and storage</b></sub></td>
</tr>
<tr>
<td><img src="docs/images/12-settings-mix.png" alt="Mix settings"><br><sub><b>Auto-DJ settings</b>, from Radio to Club DJ</sub></td>
<td><img src="docs/images/24-colours-tab.png" alt="Colours"><br><sub><b>Colours</b> for every part of the window</sub></td>
</tr>
<tr>
<td><img src="docs/images/40-harmonic-mixing.png" alt="Harmonic mixing"><br><sub><b>Harmonic mixing</b>: the key wheel and the songs that fit</sub></td>
<td><img src="docs/images/41-mashup.png" alt="Mashup builder"><br><sub><b>Mashups</b>: two songs, one tempo, one key</sub></td>
</tr>
<tr>
<td><img src="docs/images/15-visualizer.png" alt="Visualizer"><br><sub><b>Full-screen visualizer</b></sub></td>
<td><img src="docs/images/d5-fullscreen.png" alt="Full-screen decks"><br><sub><b>Full-screen decks</b></sub></td>
</tr>
</table>

## Install

1. Download **FusionMusic-Pro-1.6.0.zip** from [Releases](../../releases/latest).
2. Unzip it anywhere (Documents is fine). Keep the `tools` folder next to `FusionMusic.exe`.
3. Double-click `FusionMusic.exe` and pick your music folders.

Want to try it first? Add the `Demo music` folder that comes in the zip.

**Needs:** Windows 10 or 11, 64-bit. The Microsoft Edge WebView2 runtime, which Windows 11 and current
Windows 10 already have. There is no installer and it does not need administrator rights. Its settings and library index live in
`%LOCALAPPDATA%\FusionMusic`, and mixes you record go to `Music\Fusion Music Mixes`.

> The download is not code-signed yet, so Windows SmartScreen may ask before it runs. The SHA-256 of
> every file is listed on the release page so you can check what you downloaded.

## How the mixing works

```
 your music folders
        |
        v
  +-------------------+     ffmpeg decodes each file once
  |  Library scan     |
  +-------------------+
        |
        v
  +-------------------+     tempo to 0.001 BPM, beat grid, bar 1, key (Camelot),
  |  Analysis         |     energy, intro and outro, 3-band waveform
  +-------------------+
        |
        +--> Fingerprint   same recording under another name? (clean, dirty, radio edit)
        |
        +--> Singing map   a small neural network finds where the voice is
        |
        v
  +-------------------+     tries every phrase of song A against every phrase of
  |  Phrase engine    |     song B at 32, 16, 8 and 4 bars, and scores each like a DJ
  +-------------------+
        |
        v
  +-------------------+     two decks, tempo matched, key lock, bass swap,
  |  Audio engine     |     volume curves, echo, brake and spinback
  +-------------------+
```

- **Tempo and beats** come from spectral-flux onsets, autocorrelation and a comb filter, written from scratch in Rust.
- **Key** is a chroma profile matched against Temperley key profiles and shown as a Camelot code.
- **Singing** is found with the vocal half of Deezer's Spleeter model, run in pure Rust with `tract`. No Python, no GPU.
- **Same song, different version** uses a landmark fingerprint in the style of Shazam.
- **The decks** are AudioWorklets with their own time-stretch (WSOLA), so tempo changes without changing pitch.

The longer story, with what went wrong along the way, is in [How it was built](docs/HOW-IT-WAS-BUILT.md).

## What is in this repo

```
src/        Rust: window, library, analysis, fingerprint, singing detection, recorder
web/        The interface and audio engine: plain JavaScript, HTML and CSS, no framework
vendor/     A patched copy of webview2-com-sys, so the app ships as a single exe
tests/      Rule tests (Node), audio engine tests, and end-to-end tests that drive the real app
assets/     Icon
licenses/   Licences of the third-party parts that ship with the app
docs/       How it was built, how to build it, and the screenshots
```

About 3,700 lines of Rust and 4,900 lines of JavaScript, HTML and CSS. No web framework, no Electron.
The exe is one file.

## Build it yourself

Cross-compiled from Linux to Windows:

```bash
rustup target add x86_64-pc-windows-gnu
sudo apt install mingw-w64
cargo build --release --target x86_64-pc-windows-gnu
```

The full steps, including the `tools` folder the app needs beside it, are in [docs/BUILDING.md](docs/BUILDING.md).

## Tested, and not tested

Every release was driven end to end on a Windows Server 2022 test machine, through the real exe.
For 1.5: 150 interface checks, 73 rule checks in Node, 14 Rust tests and 10 audio engine checks.
Measured in those runs: beats within 3 ms of each other through a mix, and mixes starting on the bar they were planned for.

What has **not** been tested, said plainly:

- The test machine has no sound card. The audio was measured, not listened to there.
- Singing detection was checked on a small set of test songs, not a large commercial library.
- It detects singing, not words. Rap, ad-libs and vocal chops may count as singing.
- Music with no steady beat (orchestral, ambient) gets a meaningless tempo and is mixed with a plain crossfade.
- Windows only. No macOS or Linux build.

## Version history

See [CHANGELOG.md](CHANGELOG.md). Seven releases, 1.0 to 1.6.0.

## Credits

Made by [LinderFusion Tech](https://linderfusion.net).

Third-party parts, with thanks: [FFmpeg](https://ffmpeg.org), [Spleeter](https://github.com/deezer/spleeter) by Deezer,
[tract](https://github.com/sonos/tract) by Sonos, [RustFFT](https://github.com/ejmahler/RustFFT),
[wry and tao](https://github.com/tauri-apps/wry) by the Tauri team, [webview2-rs](https://github.com/wravery/webview2-rs),
and the [Inter](https://rsms.me/inter/) typeface. Their licences are in [`licenses/`](licenses).
"Big Buck Bunny" in the screenshots is (c) Blender Foundation, CC BY 3.0.

## Licence

Fusion Music Pro is free to download and use. The source code is under the [MIT licence](LICENSE): read it, learn from it, build on it. The third-party parts keep their own licences, all in [`licenses/`](licenses).
