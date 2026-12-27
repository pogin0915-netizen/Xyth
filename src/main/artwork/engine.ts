import { compareMatches, matchCover } from '../../shared/match';
import { cleanTitle, compact } from '../../shared/text';
import type { ArtworkCandidate, ProviderError, SearchQuery, Settings, Track } from '../../shared/types';
import type { Http } from '../http';
import type { Library } from '../library';
import type { JsonStore } from '../store';
import type { ArtworkCache } from './cache';
import type { ArtworkProvider, RawArtwork } from './providers';

export interface ArtworkData {
  /** Chosen or matched cover per album or song, so it is downloaded once. */
  byKey: Record<string, { file: string; source: Track['artworkSource']; manual: boolean }>;
  misses: Record<string, number>;
}

export const emptyArtworkData = (): ArtworkData => ({ byKey: {}, misses: {} });

const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const IMAGE_HOSTS = /(^|\.)(mzstatic\.com|dzcdn\.net|deezer\.com|coverartarchive\.org|archive\.org)$/;

export function artworkKey(track: { artist: string; album: string; title: string }): string {
  const artist = compact(track.artist);
  if (!artist) return '';
  return track.album
    ? `album|${artist}|${compact(cleanTitle(track.album))}`
    : `song|${artist}|${compact(cleanTitle(track.title))}`;
}

interface Found {
  candidate: ArtworkCandidate;
  raw: RawArtwork;
}

export class ArtworkEngine {
  private offered = new Map<string, Map<string, Found>>();
  private queue: string[] = [];
  private working = false;

  constructor(
    private readonly store: JsonStore<ArtworkData>,
    private readonly cache: ArtworkCache,
    private readonly library: Library,
    private readonly providers: ArtworkProvider[],
    private readonly http: Http,
    private readonly settings: () => Settings,
    private readonly changed: (track: Track) => void,
  ) {}

  private apply(track: Track, file: string, source: Track['artworkSource']): void {
    const updated = this.library.update(track.id, { artwork: file, artworkSource: source });
    if (updated) this.changed(updated);
  }

  /** Finds covers for tracks that have none, one at a time in the background. */
  enqueue(ids: string[]): void {
    for (const id of ids) if (!this.queue.includes(id)) this.queue.push(id);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      for (let id = this.queue.shift(); id; id = this.queue.shift()) {
        const track = this.library.get(id);
        if (track) await this.autoMatch(track).catch((error) => console.warn('Artwork search failed:', error));
      }
    } finally {
      this.working = false;
    }
  }

  /** Applies a cover only when the match is confident. */
  async autoMatch(track: Track): Promise<boolean> {
    if (track.artwork) return true;
    const key = artworkKey(track);
    const known = this.store.data.byKey[key];
    if (known) {
      this.apply(track, known.file, known.source);
      return true;
    }
    if (!this.settings().autoSearch || !key) return false;
    const missedAt = this.store.data.misses[key];
    if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return false;

    const { found, errors, asked } = await this.query(track, track, true);
    let downloadFailed = false;
    for (const { candidate, raw } of found.filter((f) => f.candidate.confidence !== 'uncertain').slice(0, 4)) {
      try {
        const file = await this.download(raw);
        // The listener may have chosen a cover while this was downloading.
        if (this.library.get(track.id)?.artwork) return true;
        this.store.data.byKey[key] = { file, source: candidate.source, manual: false };
        this.store.save();
        this.apply(track, file, candidate.source);
        return true;
      } catch {
        downloadFailed = true;
      }
    }
    if (asked > 0 && errors.length === 0 && !downloadFailed) {
      this.store.data.misses[key] = Date.now();
      this.store.save();
    }
    return false;
  }

  private async query(track: Track, query: SearchQuery, automatic: boolean) {
    const enabled = this.providers.filter((p) => this.settings().artwork[p.id]);
    const clean: SearchQuery = {
      title: cleanTitle(query.title),
      artist: query.artist.trim(),
      album: query.album.trim(),
    };
    const settled = await Promise.allSettled(enabled.map((p) => p.search(clean, automatic)));
    const errors: ProviderError[] = [];
    const found = new Map<string, Found>();
    settled.forEach((outcome, i) => {
      if (outcome.status === 'rejected') {
        errors.push({ source: enabled[i]!.name, message: (outcome.reason as Error).message });
        return;
      }
      for (const raw of outcome.value) {
        // Automatic matching judges against the file's tags; a manual search against what was typed.
        const match = matchCover(automatic ? { ...track } : { ...clean, duration: track.duration }, { ...raw, duration: 0 });
        const key = `${raw.source}:${raw.id}`;
        const candidate: ArtworkCandidate = {
          key, source: raw.source, album: raw.album, title: raw.title, artist: raw.artist,
          thumbUrl: raw.thumbUrl, pageUrl: raw.pageUrl, confidence: match.confidence, score: match.score,
        };
        const previous = found.get(key);
        if (!previous || compareMatches(candidate, previous.candidate) < 0) found.set(key, { candidate, raw });
      }
    });
    const sorted = [...found.values()].sort((a, b) => compareMatches(a.candidate, b.candidate)).slice(0, 30);
    return { found: sorted, errors, asked: enabled.length };
  }

  async search(track: Track, query: SearchQuery) {
    const { found, errors } = await this.query(track, query, false);
    this.offered.set(track.id, new Map(found.map((f) => [f.candidate.key, f])));
    return { candidates: found.map((f) => f.candidate), errors };
  }

  private async download(raw: RawArtwork): Promise<string> {
    let last: Error = new Error('No image available');
    for (const url of raw.fullUrls) {
      try {
        const address = new URL(url);
        if (address.protocol === 'http:') address.protocol = 'https:';
        if (!IMAGE_HOSTS.test(address.hostname)) throw new Error('Unexpected image host');
        const response = await this.http.request(address.href);
        if (!response.ok) throw new Error(`Image request returned HTTP ${response.status}`);
        return await this.cache.put(new Uint8Array(await response.arrayBuffer()));
      } catch (error) {
        last = error as Error;
      }
    }
    throw last;
  }

  /** Tracks that share a chosen cover: the same album by the same artist. */
  private targets(track: Track, wholeAlbum: boolean): Track[] {
    if (!wholeAlbum || !track.album) return [track];
    const key = artworkKey(track);
    return this.library.tracks.filter((t) => t.id === track.id || (key && artworkKey(t) === key));
  }

  private assign(track: Track, file: string, source: Track['artworkSource'], wholeAlbum: boolean): Track[] {
    const key = artworkKey(track);
    if (key && (wholeAlbum || !track.album)) {
      this.store.data.byKey[key] = { file, source, manual: true };
      delete this.store.data.misses[key];
      this.store.save();
    }
    const targets = this.targets(track, wholeAlbum);
    for (const target of targets) this.apply(target, file, source);
    return targets;
  }

  async choose(track: Track, candidateKey: string, wholeAlbum: boolean): Promise<Track[]> {
    const found = this.offered.get(track.id)?.get(candidateKey);
    if (!found) throw new Error('That result has expired. Search again.');
    return this.assign(track, await this.download(found.raw), found.candidate.source, wholeAlbum);
  }

  async chooseFile(track: Track, data: Uint8Array, wholeAlbum: boolean): Promise<Track[]> {
    return this.assign(track, await this.cache.put(data), 'file', wholeAlbum);
  }
}
