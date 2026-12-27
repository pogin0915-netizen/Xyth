# Xyth

An MP3-first desktop music player. Your local files, synced lyrics and the right
cover, inside a Liquid Glass interface.

![Player view](docs/screenshots/player.png)
![Lyrics view](docs/screenshots/lyrics.png)

*Screenshots use generated test covers and test lyrics.*

## Features

- Plays local MP3s: add files or folders, or drop them on the window
- Reads ID3 title, artist, album, duration, embedded cover and embedded lyrics;
  falls back to `Artist - Title.mp3` file names
- Synced lyrics that follow the audio clock, with word-by-word fill when the file
  has word timestamps, click-to-seek and a per-song timing correction
- Automatic lyric and cover matching, with manual search when a match is uncertain
- Your choices are cached and remembered
- Queue with reordering, shuffle and repeat; position and volume survive a restart
- Media keys, and an illuminated frame that responds to the music

## Install on Windows

**Ready-made build:** open the repository's **Actions** tab, pick the latest
`build` run whose `windows` job passed and download the **Xyth-Windows** artifact
(GitHub asks you to sign in). It holds an installer and a portable `.exe`.
GitHub keeps it for a limited time; **Run workflow** on the `build` workflow
makes a fresh one. The build is not code-signed, so Windows SmartScreen will warn
you; choose *More info*, then *Run anyway*.

**From source:** install [Node.js](https://nodejs.org) 24 (22.12 or newer works)
and Git, then:

```bash
git clone https://github.com/pogin0915-netizen/Xyth.git
cd Xyth
npm ci
npm start
```

The first start downloads the Electron runtime.

## Build

| Command | Result |
|---|---|
| `npm run build` | Type-check and bundle into `dist/` |
| `npm run dist:win` | Installer and portable app in `release/` (run on Windows) |
| `npm run pack` | Unpacked app for the current system |
| `npm run dist` | Package for the current system (AppImage or dmg elsewhere; untested) |

## Lyrics, covers and API configuration

No API key or account is needed. Sources are switched on and off in the
**Sources** panel (top right).

| Source | For | Default | Notes |
|---|---|---|---|
| `.lrc` beside the MP3 | lyrics | always | Same file name, e.g. `Song.mp3` and `Song.lrc` |
| ID3 tags | lyrics, cover | always | |
| [LRCLIB](https://lrclib.net/docs) | lyrics | on | Open database |
| NetEase Cloud Music | lyrics | **off** | Undocumented, unofficial web API; may break or be refused. Turn it on only if you accept that. |
| [iTunes Search API](https://performance-partners.apple.com/search-api) | covers | on | About 20 requests a minute. Apple supplies artwork to promote its store; the cover picker links back to it. |
| [Deezer API](https://developers.deezer.com/api) | covers | on | Subject to Deezer's API terms |
| [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) and [Cover Art Archive](https://coverartarchive.org) | covers | on | One MusicBrainz request a second; free for non-commercial use |

Cover images remain the property of their owners. Xyth is meant for personal use
with music you own; check each service's terms before any other use.

**iTunes store country** defaults to your system region and can be changed in the
same panel, which helps with local releases.

**Privacy:** with *Search online automatically* on, song titles, artist names and
album names are sent to the enabled services. Files and audio never leave your
computer. Turn the option off to stay offline.

## Keyboard

| Key | Action |
|---|---|
| Space | Play or pause |
| Left, Right | Seek 5 seconds |
| Up, Down | Volume |
| L | Lyrics |
| Esc | Close a panel or leave lyrics |
| Ctrl+O, Ctrl+Shift+O | Add files, add a folder |
| Alt+Up, Alt+Down | Move the focused song in the queue |

## Where things are kept

`%APPDATA%\Xyth` on Windows: the library list, settings, chosen lyrics and the
cover cache. Deleting that folder resets the app. Your MP3s are only read.
Removing a song from the queue forgets it in Xyth and leaves the file on disk.

## Tests

The tests create real MP3 files, so [ffmpeg](https://ffmpeg.org) must be on your
`PATH`.

```bash
npm test             # parsing, matching and services
npm run test:e2e     # drives the real app (on a headless Linux box: xvfb-run -a)
npm run test:live    # calls the real lyrics and artwork services
```

The end-to-end tests replace the online services with fixed replies.
`test:live` is the check that the real services still behave as expected.

## Layout

```
src/shared/     LRC parsing, matching, queue order, types
src/main/       library, metadata, lyrics and artwork engines, media protocol
src/preload/    the typed bridge to the window
src/renderer/   playback engine and interface
tests/          unit, end-to-end and live service tests
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the parts connect.

## Known limits

- MP3 only, by design.
- Tags saved in a legacy code page (some old Big5 or GBK files) may show garbled
  text; re-save them as Unicode. `.lrc` files in those encodings are read fine.
- Lyrics matching does not convert between Traditional and Simplified Chinese.

## Credits

[Sora](https://github.com/sora-xor/sora-font) typeface (SIL Open Font License),
[music-metadata](https://github.com/Borewit/music-metadata),
[Electron](https://www.electronjs.org) and [React](https://react.dev).
