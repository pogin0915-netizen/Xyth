import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArtworkCache } from '../../src/main/artwork/cache';
import { ArtworkEngine, emptyArtworkData } from '../../src/main/artwork/engine';
import { deezer, itunes, musicbrainz } from '../../src/main/artwork/providers';
import { Http } from '../../src/main/http';
import { Library } from '../../src/main/library';
import { emptyLyricsData, LyricsEngine } from '../../src/main/lyrics/engine';
import { lrclib, netease } from '../../src/main/lyrics/providers';
import { readMetadata } from '../../src/main/metadata';
import { defaultSettings, sanitizeState } from '../../src/main/settings';
import { JsonStore } from '../../src/main/store';
import type { Settings } from '../../src/shared/types';
import { makeCover, makeMp3 } from '../helpers';

let dir: string;
let settings: Settings;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'xyth-'));
  settings = defaultSettings('TW');
  // Write at once, so no delayed save lands after the temporary folder is gone.
  vi.spyOn(JsonStore.prototype, 'save').mockImplementation(function (this: JsonStore<unknown>) {
    this.flush();
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const setup = () => {
  const cache = new ArtworkCache(join(dir, 'art'));
  const library = new Library(new JsonStore(join(dir, 'library.json'), { tracks: [] }), cache);
  return { cache, library };
};

/** A stand-in for the network that records what was asked for. */
function fakeHttp(route: (url: URL) => Response | object | undefined) {
  const calls: string[] = [];
  const http = new Http(async (address) => {
    calls.push(address);
    const reply = route(new URL(address));
    if (reply instanceof Response) return reply;
    if (reply === undefined) return new Response('', { status: 404 });
    return Response.json(reply);
  });
  return { http, calls };
}

const song = (name: string, tags: Record<string, string>, options = {}) => {
  const path = join(dir, name);
  makeMp3(path, tags, options);
  return path;
};
const tags = { title: 'Night Drive', artist: 'The Testers', album: 'Signals' };

describe('library', () => {
  it('reads ID3 tags, embedded art and duration, and walks folders', async () => {
    makeCover(join(dir, 'cover.jpg'));
    mkdirSync(join(dir, 'music', 'sub'), { recursive: true });
    song('music/02 b.mp3', tags, { cover: join(dir, 'cover.jpg') });
    song('music/sub/Someone - Untagged.mp3', {});
    writeFileSync(join(dir, 'music', 'notes.txt'), 'x');
    writeFileSync(join(dir, 'music', 'broken.mp3'), 'not audio');
    const { library, cache } = setup();
    const result = await library.import([join(dir, 'music')]);

    expect(result.failed.map((f) => f.path.endsWith('broken.mp3'))).toEqual([true]);
    const [tagged, untagged] = result.added;
    expect(tagged).toMatchObject({ ...tags, metadataFrom: 'tags', artworkSource: 'embedded' });
    expect(tagged!.duration).toBeGreaterThan(2.9);
    expect(readdirSync(cache.dir)).toEqual([tagged!.artwork]);
    expect(untagged).toMatchObject({ title: 'Untagged', artist: 'Someone', metadataFrom: 'filename', artwork: null });

    expect((await library.import([join(dir, 'music')])).existing).toHaveLength(2);
    library.remove(tagged!.id);
    expect(library.tracks).toHaveLength(1);
  });

  it('refuses a file that is not an image as a cover', async () => {
    await expect(setup().cache.put(new TextEncoder().encode('<html>not an image</html>'))).rejects.toThrow();
  });
});

describe('storage', () => {
  it('sets a damaged file aside and starts clean', () => {
    writeFileSync(join(dir, 'x.json'), '{oops');
    const store = new JsonStore(join(dir, 'x.json'), { ok: 1 });
    expect(store.data).toEqual({ ok: 1 });
    expect(readdirSync(dir).some((f) => f.startsWith('x.json.corrupt'))).toBe(true);
    store.flush();
    expect(JSON.parse(readFileSync(join(dir, 'x.json'), 'utf8'))).toEqual({ ok: 1 });
  });
  it('drops junk from saved playback state', () => {
    expect(sanitizeState({ queue: ['a', 2 as never], currentId: 'zz', volume: 9, position: -4 }))
      .toMatchObject({ queue: ['a'], currentId: null, volume: 1, position: 0, repeat: 'off' });
  });
});

const record = (over: object = {}) => ({
  id: 1, trackName: 'Night Drive', artistName: 'The Testers', albumName: 'Signals', duration: 3,
  syncedLyrics: '[00:00.50]first\n[00:01.50]second', plainLyrics: 'first\nsecond', ...over,
});

describe('rate limits', () => {
  it('lets background work queue but keeps room for a search by hand', async () => {
    vi.useFakeTimers();
    try {
      const http = new Http(async () => Response.json({}));
      const url = 'https://itunes.apple.com/search?term=x';
      let done = 0;
      for (let i = 0; i < 13; i++) void http.json(url, undefined, true).then(() => done++);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(done).toBe(12);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(done).toBe(13);
    } finally {
      vi.useRealTimers();
    }
  });
  it('lets a search by hand through while background work holds its share', async () => {
    vi.useFakeTimers();
    try {
      const http = new Http(async () => Response.json({}));
      const url = 'https://itunes.apple.com/search?term=x';
      for (let i = 0; i < 12; i++) void http.json(url, undefined, true);
      await vi.advanceTimersByTimeAsync(5_000);
      let done = false;
      void http.json(url).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('lyrics engine', () => {
  const engine = (http: Http) =>
    new LyricsEngine(
      new JsonStore(join(dir, 'lyrics.json'), emptyLyricsData()),
      [lrclib(http), netease(http)],
      () => settings,
      async (track) => (await readMetadata(track.path)).lyrics,
    );
  const track = async (name = 'song.mp3') => (await setup().library.import([song(name, tags)])).added[0]!;

  it('applies a confident synced match, caches it and identifies itself', async () => {
    const { http, calls } = fakeHttp((url) => (url.pathname === '/api/get' ? record() : [record()]));
    const lyrics = engine(http);
    const song1 = await track();
    const result = await lyrics.get(song1);
    expect(result).toMatchObject({ status: 'ready', doc: { source: 'lrclib', synced: true, confidence: 'exact' } });
    expect(calls[0]).toContain('/api/get?track_name=Night+Drive&artist_name=The+Testers&album_name=Signals&duration=3');
    const count = calls.length;
    await lyrics.get(song1);
    expect(calls).toHaveLength(count);
  });

  it('asks the listener when nothing is a confident match, and remembers the choice', async () => {
    const other = record({ id: 7, artistName: 'Another Band' });
    const { http } = fakeHttp((url) => (url.pathname === '/api/get' ? undefined : [other]));
    const lyrics = engine(http);
    const song1 = await track();
    const result = await lyrics.get(song1);
    expect(result).toMatchObject({ status: 'uncertain', doc: null });
    expect(lyrics.choose(song1, result.candidates[0]!.key)).toMatchObject({ doc: { manual: true, artist: 'Another Band' } });
    // The same song imported from another place keeps the correction.
    expect(await lyrics.get({ ...song1, id: 'moved' })).toMatchObject({ doc: { artist: 'Another Band' } });
  });

  it('prefers a sidecar file over the network', async () => {
    const song1 = await track();
    writeFileSync(join(dir, 'SONG.LRC'), '[00:01.00]from disk');
    const { http, calls } = fakeHttp(() => [record()]);
    expect(await engine(http).get(song1)).toMatchObject({ doc: { source: 'sidecar' } });
    expect(calls).toEqual([]);
  });

  it('imports an .lrc by hand and keeps a timing correction', async () => {
    const lyrics = engine(fakeHttp(() => []).http);
    const song1 = await track();
    writeFileSync(join(dir, 'other.lrc'), '[00:01.00]mine');
    await lyrics.importFile(song1, join(dir, 'other.lrc'));
    lyrics.setOffset(song1, 250, null);
    expect(await lyrics.get(song1)).toMatchObject({ doc: { source: 'import', userOffsetMs: 250 } });
  });

  it('reports an unreachable source without recording a miss', async () => {
    let online = false;
    const { http } = fakeHttp((url) => (!online ? new Response('', { status: 500 }) : url.pathname === '/api/get' ? record() : []));
    const lyrics = engine(http);
    const song1 = await track();
    expect(await lyrics.get(song1)).toMatchObject({ status: 'error', errors: [{ source: 'LRCLIB', message: 'HTTP 500' }] });
    online = true;
    expect(await lyrics.get(song1)).toMatchObject({ status: 'ready' });
  });

  it('leaves NetEase alone until it is switched on', async () => {
    const { http, calls } = fakeHttp((url) => {
      if (url.hostname === 'lrclib.net') return [];
      if (url.pathname === '/api/search/get') {
        return { code: 200, result: { songs: [{ id: 9, name: 'Night Drive', duration: 3000, artists: [{ name: 'The Testers' }] }] } };
      }
      return { lrc: { lyric: '[00:01.00]line' } };
    });
    const lyrics = engine(http);
    const song1 = await track();
    await lyrics.get(song1);
    expect(calls.some((c) => c.includes('163.com'))).toBe(false);
    settings.lyrics.netease = true;
    expect(await lyrics.reset(song1)).toMatchObject({ doc: { source: 'netease' } });
  });

  it('stays offline when automatic search is off', async () => {
    settings.autoSearch = false;
    const { http, calls } = fakeHttp(() => []);
    expect(await engine(http).get(await track())).toMatchObject({ status: 'disabled' });
    expect(calls).toEqual([]);
  });
});

describe('artwork engine', () => {
  const image = () => {
    makeCover(join(dir, 'remote.jpg'), '0x803080');
    return new Response(readFileSync(join(dir, 'remote.jpg')), { headers: { 'content-type': 'image/jpeg' } });
  };
  const build = (http: Http, changed = vi.fn()) => {
    const { cache, library } = setup();
    const engine = new ArtworkEngine(
      new JsonStore(join(dir, 'artwork.json'), emptyArtworkData()), cache, library,
      [itunes(http, () => 'TW'), deezer(http), musicbrainz(http)], http, () => settings, changed,
    );
    return { engine, library, changed };
  };
  const appleHit = (artist: string) => ({
    results: [{ collectionId: 5, collectionName: 'Signals', artistName: artist, trackName: 'Night Drive',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg' }],
  });

  it('downloads the matching album cover once at high resolution', async () => {
    const { http, calls } = fakeHttp((url) => {
      if (url.hostname === 'itunes.apple.com') return appleHit('The Testers');
      if (url.hostname.endsWith('mzstatic.com')) return image();
      return {};
    });
    const { engine, library, changed } = build(http);
    const { added } = await library.import([song('a.mp3', tags), song('b.mp3', { ...tags, title: 'Second' })]);
    expect(await engine.autoMatch(added[0]!)).toBe(true);
    expect(await engine.autoMatch(added[1]!)).toBe(true);
    expect(added[0]!.artwork).toBe(added[1]!.artwork);
    expect(added[0]!.artworkSource).toBe('itunes');
    expect(calls.filter((c) => c.includes('mzstatic'))).toEqual(['https://is1-ssl.mzstatic.com/a/1200x1200bb.jpg']);
    expect(calls[0]).toContain('country=TW');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('does not apply another artist’s cover, but lets the listener choose it', async () => {
    const { http, calls } = fakeHttp((url) => {
      if (url.hostname === 'itunes.apple.com') return appleHit('Somebody Else');
      if (url.hostname.endsWith('mzstatic.com')) return image();
      return {};
    });
    const { engine, library } = build(http);
    const [track] = (await library.import([song('a.mp3', tags)])).added;
    expect(await engine.autoMatch(track!)).toBe(false);
    expect(calls.some((c) => c.includes('mzstatic'))).toBe(false);
    const { candidates } = await engine.search(track!, { ...tags });
    await engine.choose(track!, candidates[0]!.key, true);
    expect(track!.artwork).toBeTruthy();
  });

  it('reads Deezer and Cover Art Archive results and reports a source that fails', async () => {
    const { http } = fakeHttp((url) => {
      if (url.hostname === 'itunes.apple.com') return new Response('', { status: 403 });
      if (url.hostname === 'api.deezer.com') {
        return { data: [{ id: 2, title: 'Signals', artist: { name: 'The Testers' }, cover_xl: 'https://cdn-images.dzcdn.net/x.jpg' }] };
      }
      if (url.hostname === 'musicbrainz.org') {
        return { releases: [{ id: 'r1', title: 'Signals', 'release-group': { id: 'g1' }, 'artist-credit': [{ name: 'The Testers' }] }] };
      }
      return undefined;
    });
    const { engine, library } = build(http);
    const [track] = (await library.import([song('a.mp3', tags)])).added;
    const { candidates, errors } = await engine.search(track!, { title: '', artist: 'The Testers', album: 'Signals' });
    expect(errors).toEqual([{ source: 'iTunes', message: 'HTTP 403' }]);
    expect(candidates.map((c) => [c.source, c.confidence])).toEqual(
      expect.arrayContaining([['deezer', 'exact'], ['musicbrainz', 'exact']]),
    );
    expect(candidates.find((c) => c.source === 'musicbrainz')!.thumbUrl)
      .toBe('https://coverartarchive.org/release-group/g1/front-250');
  });

  it('will not download from an unexpected host', async () => {
    const { http, calls } = fakeHttp((url) => (url.hostname === 'api.deezer.com'
      ? { data: [{ id: 2, title: 'Signals', artist: { name: 'The Testers' }, cover_xl: 'https://evil.example/x.jpg' }] }
      : {}));
    const { engine, library } = build(http);
    const [track] = (await library.import([song('a.mp3', tags)])).added;
    expect(await engine.autoMatch(track!)).toBe(false);
    expect(calls.some((c) => c.includes('evil.example'))).toBe(false);
  });
});

describe('busy services', () => {
  const replies = (...statuses: number[]) => {
    let calls = 0;
    const http = new Http(async () => {
      const status = statuses[Math.min(calls++, statuses.length - 1)]!;
      return status === 200 ? Response.json({ ok: true }) : new Response('', { status });
    }, 10_000, 1);
    return { http, calls: () => calls };
  };

  it('tries once more when a service says it is busy', async () => {
    const { http, calls } = replies(503, 200);
    await expect(http.json('https://example.org/a')).resolves.toEqual({ ok: true });
    expect(calls()).toBe(2);
  });

  it('gives up after the second refusal with a message a person can act on', async () => {
    const { http, calls } = replies(503);
    await expect(http.json('https://example.org/a')).rejects.toThrow('Busy right now');
    expect(calls()).toBe(2);
    // The host is now resting, so another search does not reach it.
    await expect(http.json('https://example.org/b')).rejects.toThrow('Rate limited');
    expect(calls()).toBe(2);
  });
});

