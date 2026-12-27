# Architecture

## Stack

| Choice | Why |
|---|---|
| Electron | Chromium gives real `backdrop-filter` blur and SVG refraction, identical on every machine. |
| TypeScript | One typed contract between the window and the background process. |
| React | Small, state-driven views. |
| esbuild and Vite | Everything is bundled; the packaged app carries no `node_modules`. |
| music-metadata | Reads ID3 tags, embedded art and lyrics. |

## Processes

```
Renderer (sandboxed window)              Main (Node)
──────────────────────────              ────────────────────────────
player/   one <audio> element            library.ts    import, track list
          queue, analyser     ── IPC ──► metadata.ts   ID3 extraction
components/ views and glass   preload    lyrics/       providers, engine, cache
                                         artwork/      providers, engine, cache
          ◄── xyth-media:// ───────────  media.ts      tracks and covers, byte ranges
                                         store.ts      atomic JSON files
shared/  LRC parsing, matching, queue order (pure, unit tested)
```

The window has no Node access. It asks for work through `window.xyth`
(`src/shared/api.ts`), and refers to tracks by id and to search results by key,
so it cannot make the background process read or download arbitrary things.

## Playback and sync

The audio element's `currentTime` is the only clock. The timeline and the lyrics
read it on each painted frame; nothing keeps its own timer. Seeking therefore
moves the lyrics immediately.

## Lyrics, in order of trust

1. Your own choice or imported `.lrc` (remembered by file, and by artist and title)
2. A `.lrc` file beside the MP3
3. Synced lyrics inside the MP3's tags
4. A previously cached match
5. LRCLIB, plus NetEase when enabled

A search result is applied by itself only when title, artist, length and version
(live, remix and so on) agree. Otherwise the listener chooses.

## Artwork

1. Embedded ID3 picture
2. A cover already saved for the same album
3. iTunes, Deezer and MusicBrainz with the Cover Art Archive

A cover is applied by itself only when the artist and the album (or, without an
album tag, the song title) agree.

## On disk

In Electron's `userData` folder (`%APPDATA%\Xyth` on Windows): `library.json`,
`state.json`, `settings.json`, `lyrics.json`, `artwork.json`, `window.json` and
the `artwork/` image cache. MP3 files are only ever read.
