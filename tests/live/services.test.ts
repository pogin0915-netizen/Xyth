/**
 * Talks to the real lyrics and artwork services. Run with `npm run test:live`.
 * Only counts and match levels are printed, never lyrics.
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ArtworkCache } from '../../src/main/artwork/cache';
import { ArtworkEngine, emptyArtworkData } from '../../src/main/artwork/engine';
import { deezer, itunes, musicbrainz } from '../../src/main/artwork/providers';
import { Http } from '../../src/main/http';
import { Library } from '../../src/main/library';
import { emptyLyricsData, LyricsEngine } from '../../src/main/lyrics/engine';
import { lrclib, netease } from '../../src/main/lyrics/providers';
import { defaultSettings } from '../../src/main/settings';
import { JsonStore } from '../../src/main/store';
import { parseLrc } from '../../src/shared/lrc';
import type { Settings, Track } from '../../src/shared/types';

const track = (title: string, artist: string, album: string, duration: number): Track => ({
  id: `${artist}-${title}`, path: join(tmpdir(), 'not-a-real-file.mp3'), title, artist, album, duration,
  trackNo: null, addedAt: 0, metadataFrom: 'tags', artwork: null, artworkSource: null,
});
const known = () => track('Never Gonna Give You Up', 'Rick Astley', 'Whenever You Need Somebody', 213);

let dir: string;
beforeAll(() => (dir = mkdtempSync(join(tmpdir(), 'xyth-live-'))));
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const http = new Http();
let run = 0;

const lyricsEngine = (settings: Settings) =>
  new LyricsEngine(new JsonStore(join(dir, `lyrics-${run++}.json`), emptyLyricsData()), [lrclib(http), netease(http)],
    () => settings, async () => null);

describe('lyrics', () => {
  it('LRCLIB returns a confident synced match', async () => {
    const result = await lyricsEngine(defaultSettings('US')).get(known());
    console.log('LRCLIB:', result.status, result.doc?.confidence, result.candidates.length, 'candidates', result.errors);
    expect(result.status).toBe('ready');
    expect(result.doc).toMatchObject({ source: 'lrclib', synced: true });
    expect(parseLrc(result.doc!.text).lines.length).toBeGreaterThan(20);
  });

  // NetEase is unofficial and may refuse some regions, so this only reports.
  it('NetEase (report only)', async () => {
    const settings = defaultSettings('US');
    settings.lyrics = { lrclib: false, netease: true };
    const engine = lyricsEngine(settings);
    for (const song of [known(), track('晴天', '周杰倫', '葉惠美', 269)]) {
      const result = await engine.get(song);
      console.log(`NetEase [${song.title}]:`, result.status, result.candidates.filter((c) => c.synced).length, 'synced', result.errors);
    }
  });
});

describe('artwork', () => {
  const only = (id: keyof Settings['artwork']) => {
    const settings = defaultSettings('US');
    settings.artwork = { itunes: false, deezer: false, musicbrainz: false, [id]: true };
    return settings;
  };

  it.for(['itunes', 'deezer', 'musicbrainz'] as const)('%s finds and downloads the right cover', { timeout: 180_000 }, async (id, { skip }) => {
    const settings = only(id);
    const cache = new ArtworkCache(join(dir, `art-${id}`));
    const song = known();
    const library = new Library(new JsonStore(join(dir, `library-${id}.json`), { tracks: [song] }), cache);
    const engine = new ArtworkEngine(new JsonStore(join(dir, `artwork-${id}.json`), emptyArtworkData()), cache, library,
      [itunes(http, () => 'US'), deezer(http), musicbrainz(http)], http, () => settings, () => {});

    const query = { title: song.title, artist: song.artist, album: song.album };
    let { candidates, errors } = await engine.search(song, query);
    // Build machines share IP addresses, so a service can be busy through no fault of the app.
    const busy = () => errors.some((e) => /^(Busy right now|Rate limited)/.test(e.message));
    for (let attempt = 0; attempt < 2 && busy(); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 35_000));
      ({ candidates, errors } = await engine.search(song, query));
    }
    console.log(`${id}:`, candidates.length, 'candidates,', candidates.filter((c) => c.confidence !== 'uncertain').length, 'confident', errors);
    skip(busy(), `${id} stayed busy after three tries, so it was not verified in this run`);
    expect(errors).toEqual([]);
    const confident = candidates.filter((c) => c.confidence !== 'uncertain');
    expect(confident.length).toBeGreaterThan(0);

    // Not every release has an image in the Cover Art Archive; try a few.
    let saved = false;
    for (const candidate of confident.slice(0, 4)) {
      saved = await engine.choose(song, candidate.key, false).then(() => true, (error: Error) => {
        console.log(`${id}: ${error.message}`);
        return false;
      });
      if (saved) break;
    }
    expect(saved).toBe(true);
    const file = join(cache.dir, library.get(song.id)!.artwork!);
    console.log(`${id}: saved ${statSync(file).size} bytes`);
    expect(statSync(file).size).toBeGreaterThan(5_000);
  });
});
