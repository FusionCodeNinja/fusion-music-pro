# How Fusion Music Pro was built

Fusion Music Pro went from an idea to version 1.5.1 in one day, 6 December 2026. This is the honest
account of how: what was asked for, what was built, what broke, and what is still not proven.

It was built by one person and an AI working as a pair. The founder of LinderFusion Tech decided
what the app should be and judged every result. [Claude Code](https://claude.com/claude-code) wrote the
code, ran the tests and reported back. Every version below started with a plain-English request.

## The starting point

The day before, the same pair had built a DJ tool: two decks, a mixer, hot cues, loops. It worked, and
it was the wrong product. The request that started this app was:

> A music organiser and player, not a DJ tool. Keep the big waveform. Give every song a colour.
> And above all, fade each song into the next automatically, like the app is DJing the playlist.

So the DJ tool's engine was kept and the app around it was rebuilt for listening instead of performing.

## The stack, and why

| Choice | Why |
|---|---|
| **Rust** for the program | One small exe, no runtime to install, fast enough to analyse a library in the background. |
| **WebView2** for the window (`wry` and `tao`) | Windows already has it. The interface is plain HTML, CSS and JavaScript. No Electron, no bundled browser. |
| **No JavaScript framework** | The interface is one page and a few thousand lines. A framework would have been more code than the app. |
| **AudioWorklet** for the decks | Sample-accurate audio on its own thread, so the mix never stutters when the page is busy. |
| **FFmpeg** beside the exe | It decodes every format there is. Nothing else comes close. |
| **`tract`** for the neural network | Runs an ONNX model in pure Rust. No Python, no DLL, no GPU needed. |
| **Cross-compiled from Linux** | Built on a Linux box with `mingw-w64`, tested on a real Windows machine. |

One patch was needed. The WebView2 bindings normally need a `WebView2Loader.dll` next to the exe. The
copy in `vendor/` was changed so the DLL is embedded in the exe, written out on first run, checked byte
for byte, and loaded by full path. That is what makes the app a single file.

## Version by version

### 1.0: a player that mixes

The analysis was written from scratch: onsets from spectral flux, tempo from autocorrelation refined
with a comb filter to 0.001 BPM, beat phase from the kick, bar 1 from chord changes, key from a chroma
profile. On synthetic tracks with known answers it got eight tempos within 0.06 BPM and eight keys exactly.

The first test run on Windows found three bugs: a crash when the queue changed while the next song was
loading, a mistimed bass swap, and the word "null" appearing in page titles. All fixed before release.

**Measured:** a 124 to 128 BPM mix started on a bar, held the beats within 2.9 ms, and eased the tempo
back to exactly 1.0 afterwards.

### 1.1: it should know when the singing stops

> Make it smarter. A real DJ waits for the lyrics to finish and brings the next song in before its
> lyrics start.

That needs to know where the singing is. The answer was the vocal half of Spleeter, Deezer's open
source separation model, run through `tract`. It does not transcribe anything. It estimates how much of
each quarter second is voice.

Test songs were made by laying real vocal recordings over demo beats at known times, so there was a
right answer to check against. Singing laid from 12 to 86 seconds was found from 12.75 to 85.75.

### 1.2: is it really smart?

> If the next song is the same song in a clean version, will it know to skip it?

It did not. So Smart DJ was built: it recognises versions of a song, picks the next song when the queue
is empty, and learns from skips.

**What went wrong:** the first fingerprint compared harmony. It declared two different songs in the
same key to be the same recording. It was thrown away and replaced with a landmark fingerprint in the
style of Shazam, which compares the exact pattern of peaks in time. Different songs now score near zero.

### 1.3: review everything

> Have the whole app reviewed, then fix what it finds.

A second AI read every line of the source, read-only, and wrote a report: 11 mixing faults, 10 ways a
big library would grind, 13 wrong results. Nearly all were fixed. The largest was DJ order on a big
library: about 30 minutes for 20,000 songs, down to about 9 seconds in a background worker.

Drag and drop from File Explorer was added here, and it had a trap. The window library offers its own
drop handler, but using it replaces the page's drop target and breaks dragging songs around inside the
app. The fix was to let the page take the drop and ask WebView2 for the real file paths.

### 1.4: show me the mix

> I want to see the incoming song's waveform at the same time, and how the two are being mixed.

The two decks view: both songs on one timeline that scrolls with the music. The volume lines drawn on
screen come from the same function that drives the audio, so what you see is what you hear.

### 1.5: it still is not smart enough

> The singing-aware mixing does not seem to work. I want the 16 bars after the vocals end matched to
> the new song's 16 bars before its vocals.

Three real causes were found, and each was verified before it was fixed:

1. **Singing was being missed in dance music.** The voice was measured as a share of the whole sound.
   Under a loud kick and sub-bass, a clearly sung line read 10 to 20 percent against a 35 percent
   threshold. Measuring only where voices live, 150 Hz to 6 kHz, fixed it.
2. **Bar 1 was one beat late** on songs with a free-moving melody. A vote from the bass line fixed it,
   and 17 other test songs kept their grids.
3. **There were no phrases.** The old planner started a mix on the first bar after the last word, in
   the middle of a phrase, so the two songs never changed section together.

The phrase engine (`web/mixplan.js`) is the answer to the third. It is a pure function: give it two
analysed songs and it returns a plan. It tries every exit phrase of the old song against every entry
phrase of the new one at 32, 16, 8 and 4 bars, and scores each pairing the way a DJ would.

### 1.5.1: a false match

Two different songs built on the same stock drum loop were being called versions of each other. Songs
with proper, different names now need a much closer sound match.

## How it was tested

Unit tests pass easily and prove little about an app like this. So the real exe was run on a Windows
Server 2022 machine with a debugging port open, and a script drove it like a person would: clicking,
dragging files in, waiting for mixes, and reading the audio engine's own numbers back.

For 1.5 that was:

| Suite | Checks | What it proves |
|---|---|---|
| `tests/ui_test.py` | 84 | The whole app from a fresh profile: library, playback, every mix style, Smart DJ |
| `tests/ui_130.py` | 19 | The review fixes, Brake, the folder browser |
| `tests/ui_drop.py` | 25 | Drag and drop with real file paths |
| `tests/ui_decks.py` | 9 | The two decks view |
| `tests/ui_phrase.py` | 13 | Phrase mixes on songs with a known structure |
| `tests/smartdj_test.js` | 55 | Version naming rules and the song picker |
| `tests/mixplan_test.js` | 18 | The phrase engine |
| `tests/dsp_test.py` | 10 | Tempo change without pitch change, loops, no clicks |
| `cargo test` | 14 | Analysis, fingerprint, library |

Two habits mattered more than the count:

- **Every check needs a way to fail.** When a test showed the mix waiting for the singing, it was run
  again with that setting off, to see the mix move back. A check that cannot fail is not a check.
- **Test the thing that ships.** The release exe was scanned for leftover test code and smoke-tested
  straight out of the zip.

## What is still not proven

- **Nobody has verified it by ear on the test machine.** It has no sound card. Beat alignment and
  volume curves were measured from the engine.
- **A large real library.** The singing detector and fingerprint were checked on a few dozen test
  songs, most of them synthetic.
- **A real mouse drag from File Explorer.** The test used the browser's own drag input.
- **Left for later:** sample-accurate gapless playback (it needs a mixer worklet), smaller
  fingerprints, a confidence score for beats, a set planner, and bouncing a whole mix to a file.

## What we would tell someone doing the same

1. Say what you want in plain words, and say when it is not good enough. "It still is not smart
   enough" produced the best feature in the app.
2. Ask for the cause before the fix. All three faults behind 1.5 were measurable, and guessing would
   have fixed none of them.
3. Be ready to throw work away. The first fingerprint and the first mix planner both went in the bin.
4. Write down what was not tested. It is the most useful part of any release note.
