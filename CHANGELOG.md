# Changelog

Releases 1.0 to 1.5.1 were built on the same day, 6 December 2026; 1.6.0 followed on 27 December. Each one was tested on a Windows test
machine before it shipped. The story behind them is in [docs/HOW-IT-WAS-BUILT.md](docs/HOW-IT-WAS-BUILT.md).

## 1.6.0: harmonic mixing, cue points and mashups

- **Harmonic mixing view.** A key wheel shows how many of your songs sit in each key. Pick a song and
  the keys that go with it light up, beside a ranked list of the songs that fit by key, tempo and
  energy. Half and double time count as a tempo match, and songs that fit once pitched up or down a
  semitone or two are found as well. Each one can be played next or opened in a mashup.
- **Cue points.** Every song gets up to eight cues worked out from its bars, phrases and waveform:
  the start, the end of the intro, the drops, the breakdown, where the singing comes in, the outro.
  They sit on the waveform. Click one or press 1 to 8 to jump. Shift+click sets your own, and a
  right-click brings the automatic ones back.
- **Mashup builder.** Song A plays as it is. Song B is stretched to A's tempo, pitched to the key
  that fits best and started on a bar line. Choose where each song starts, set both volumes, cut B's
  bass, nudge B by a beat or by 10 ms, and record the result to a file.
- Other versions of the same song are left out of the match lists, as Smart DJ would skip them.

## 1.5.1

- Two different songs that only sound a little alike (the same stock drums, a shared sample) are no
  longer taken for versions of each other. Properly named songs by different artists now need a much
  closer sound match. A badly named copy such as `track07` is still caught.

## 1.5.0: mixes phrase to phrase

- **Phrase engine.** Music is built in phrases of 8 and 16 bars. The app finds each song's phrases,
  tries every way of joining the two songs, and picks what a DJ would do: both songs change section
  together, the old song's words are finished first, the new song's singing arrives as the mix ends,
  and two voices never overlap. Under the player it says what it chose.
- **Singing is found far more reliably.** It used to measure the voice against the whole sound, where
  the kick and bass of dance music drowned it out. It now listens where voices are (150 Hz to 6 kHz),
  ignores fades and quiet tails, and does not mistake a synth lead for a voice.
- **Bar 1 is found more reliably.** A vote from the bass line fixes songs whose melody moves freely.
- Phrase lines are numbered on the two decks.

## 1.4.0: two decks

- The big waveform shows two decks on one scrolling timeline: the song playing on top, the song
  coming in below.
- The mix zone with a countdown, each song's volume curve, both beat and bar grids, tempo as played,
  key, singing and the bass swap are all drawn.
- Far from the mix, the next song shows as a preview with the mixed part lit. The view widens as the
  mix approaches so both songs are on screen.
- Full screen shows the two decks too.

## 1.3.0: review, drag and drop, folders

- **A full code review**, then the fixes, across mixing faults, big-library slowdowns and wrong
  results. Building a DJ order for 20,000 songs went from about 30 minutes to about 9 seconds, off the
  main thread.
- **Drag and drop from File Explorer.** Drop songs, folders or M3U playlists onto a playlist, Up next,
  the player or the library. Songs stay where they are on disk.
- **Music folders tree** in the sidebar, so you can browse by how your music is stored.
- **Brake and Spinback** transitions.
- Smart playlist rules for how much singing a song has and how long its intro is, with ready-made
  lists: Focus, Workout, Dinner, Singalongs, Easy to mix.

## 1.2.0: Smart DJ

- **Versions of the same song** are recognised by name (clean, explicit, radio edit, extended,
  remaster), by the iTunes advisory tag, and by sound with a landmark fingerprint. Only your preferred
  version plays.
- **Picks the next song** when Up next runs out, by tempo, key, energy, artist spacing and what you
  love, and shows why.
- **Learns from skips.** Songs and pairs you skip early are played less.
- **Echo-out** for pairs that will not blend.
- New Smart DJ settings tab, and a Duplicates and versions view.

## 1.1.0: singing-aware mixing

- **Singing detection.** A small neural network (the vocal half of Spleeter) maps where each song is
  sung, in pure Rust.
- The mix planner leaves the old song after its last words and starts the new one so its words arrive
  as the mix ends.
- Finer waveform, a Both view (whole song above, close-up below) and mouse wheel zoom.
- 18 themes, per-area colours and a Colours settings tab.

## 1.0.0: first release

- Library: songs, albums, artists, genres, folders and storage, insights, playlists, smart playlists,
  ratings, colour tags, duplicates, history, M3U import and export.
- Analysis: tempo, beat grid, key, energy, intro and outro, album art.
- Auto-DJ: presets (Radio, Club DJ, Chill, Party, Fade, Album), beatmatched smart mixes of 4 to 32
  bars, crossfades, gapless albums, key clash handling, bass swap, filter sweep, per-transition
  overrides.
- Big waveform in four styles, full-screen visualizer, 10-band equaliser, night mode, volume
  levelling, sleep timer, mix recording with a tracklist.
