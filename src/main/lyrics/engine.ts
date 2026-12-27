import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { decodeText } from '../../shared/decode';
import { parseLrc } from '../../shared/lrc';
import { compareMatches, matchRecording } from '../../shared/match';
import { cleanTitle, compact } from '../../shared/text';
import type {
  Confidence, LyricsCandidate, LyricsDoc, LyricsResult, LyricsSource, ProviderError, SearchQuery, Settings, Track,
} from '../../shared/types';
import type { JsonStore } from '../store';
import type { LyricsProvider, RawLyrics } from './providers';

export interface LyricsData {
  byTrack: Record<string, LyricsDoc>;
  /** Manual choices keyed by artist and title, so a moved or re-imported file keeps them. */
  bySong: Record<string, LyricsDoc>;
  /** When a search last came up empty, to avoid asking again on every play. */
  misses: Record<string, number>;
}

export const emptyLyricsData = (): LyricsData => ({ byTrack: {}, bySong: {}, misses: {} });

const MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_LRC_BYTES = 512 * 1024;

const songKey = (t: { artist: string; title: string }) =>
  t.artist ? `${compact(t.artist)}|${compact(cleanTitle(t.title))}` : '';

export async function readLrcFile(path: string): Promise<string> {
  const info = await stat(path);
  if (info.size > MAX_LRC_BYTES) throw new Error('That file is too large to be a lyrics file');
  return decodeText(await readFile(path));
}

/** An .lrc next to the song with the same name, in any letter case. */
async function findSidecar(mp3: string): Promise<string | null> {
  const wanted = `${basename(mp3, extname(mp3))}.lrc`.toLowerCase();
  try {
    const name = (await readdir(dirname(mp3))).find((entry) => entry.toLowerCase() === wanted);
    return name ? join(dirname(mp3), name) : null;
  } catch {
    return null;
  }
}

function localDoc(source: LyricsSource, text: string, track: Track, manual = false): LyricsDoc | null {
  const parsed = parseLrc(text);
  if (!parsed.synced && parsed.plain.length === 0) return null;
  return {
    source,
    title: track.title,
    artist: track.artist,
    text,
    synced: parsed.synced,
    instrumental: false,
    confidence: 'exact',
    manual,
    userOffsetMs: 0,
  };
}

const previewOf = (raw: RawLyrics): string => {
  if (raw.instrumental) return 'Instrumental';
  const parsed = parseLrc(raw.synced || raw.plain);
  const lines = parsed.synced ? parsed.lines.map((l) => l.text) : parsed.plain;
  return lines.filter(Boolean).slice(0, 3).join('\n');
};

const ready = (doc: LyricsDoc): LyricsResult => ({ status: 'ready', doc, candidates: [], errors: [] });

interface Found {
  candidate: LyricsCandidate;
  raw: RawLyrics;
}

export class LyricsEngine {
  /** Results of the last search per track, so a choice needs only a key from the window. */
  private offered = new Map<string, Map<string, Found>>();
  private inFlight = new Map<string, Promise<LyricsResult>>();

  constructor(
    private readonly store: JsonStore<LyricsData>,
    private readonly providers: LyricsProvider[],
    private readonly settings: () => Settings,
    private readonly embedded: (track: Track) => Promise<{ text: string; synced: boolean } | null>,
  ) {}

  get(track: Track): Promise<LyricsResult> {
    let pending = this.inFlight.get(track.id);
    if (!pending) {
      pending = this.resolve(track).finally(() => this.inFlight.delete(track.id));
      this.inFlight.set(track.id, pending);
    }
    return pending;
  }

  /**
   * Order of trust: the listener's own choice, a sidecar file, synced lyrics in
   * the tags, the cached match, then an online search.
   */
  private async resolve(track: Track): Promise<LyricsResult> {
    const stored = this.store.data.byTrack[track.id];
    const chosen = stored?.manual ? stored : this.store.data.bySong[songKey(track)];
    if (chosen) return ready(chosen);

    const offset = stored?.userOffsetMs ?? 0;
    const sidecarPath = await findSidecar(track.path);
    if (sidecarPath) {
      const doc = localDoc('sidecar', await readLrcFile(sidecarPath).catch(() => ''), track);
      if (doc) return ready({ ...doc, userOffsetMs: stored?.source === 'sidecar' ? offset : 0 });
    }
    const tagged = await this.embedded(track).catch(() => null);
    const taggedDoc = tagged ? localDoc('embedded', tagged.text, track) : null;
    if (taggedDoc?.synced) {
      return ready({ ...taggedDoc, userOffsetMs: stored?.source === 'embedded' ? offset : 0 });
    }

    const fallback = (result: LyricsResult): LyricsResult =>
      taggedDoc && result.status !== 'ready' ? { ...result, status: 'ready', doc: taggedDoc } : result;

    if (stored && (stored.source === 'lrclib' || stored.source === 'netease')) return ready(stored);
    if (!this.settings().autoSearch) return fallback({ status: 'disabled', doc: null, candidates: [], errors: [] });
    const missedAt = this.store.data.misses[track.id];
    if (missedAt && Date.now() - missedAt < MISS_TTL_MS) {
      return fallback({ status: 'none', doc: null, candidates: [], errors: [] });
    }

    const { found, errors, asked } = await this.query(track, track);
    const candidates = found.map((f) => f.candidate);
    const usable = found.filter((f) => f.candidate.confidence !== 'uncertain');
    const best = usable.find((f) => f.candidate.synced || f.candidate.instrumental) ?? usable[0];
    if (best) {
      const doc = this.toDoc(best, false);
      // A source that failed may hold a better version, so only cache a synced result.
      if (doc.synced || errors.length === 0) {
        this.store.data.byTrack[track.id] = doc;
        this.store.save();
      }
      return { status: 'ready', doc, candidates, errors };
    }
    if (candidates.length) return fallback({ status: 'uncertain', doc: null, candidates, errors });
    if (errors.length && errors.length === asked) return fallback({ status: 'error', doc: null, candidates, errors });
    if (asked === 0) return fallback({ status: 'disabled', doc: null, candidates, errors });
    if (errors.length === 0) {
      this.store.data.misses[track.id] = Date.now();
      this.store.save();
    }
    return fallback({ status: 'none', doc: null, candidates, errors });
  }

  private async query(track: Track, query: SearchQuery) {
    const enabled = this.providers.filter((p) => this.settings().lyrics[p.id]);
    const clean: SearchQuery = { title: cleanTitle(query.title) || query.title, artist: query.artist.trim(), album: query.album.trim() };
    const settled = await Promise.allSettled(enabled.map((p) => p.search(clean, track.duration)));
    const errors: ProviderError[] = [];
    const found: Found[] = [];
    settled.forEach((outcome, i) => {
      if (outcome.status === 'rejected') {
        errors.push({ source: enabled[i]!.name, message: (outcome.reason as Error).message });
        return;
      }
      for (const raw of outcome.value) {
        const synced = parseLrc(raw.synced).synced;
        if (!synced && !raw.plain && !raw.instrumental) continue;
        const match = matchRecording({ ...clean, duration: track.duration }, raw);
        found.push({
          raw,
          candidate: {
            key: `${raw.source}:${raw.id}`,
            source: raw.source,
            title: raw.title,
            artist: raw.artist,
            album: raw.album,
            duration: raw.duration,
            synced,
            instrumental: raw.instrumental,
            confidence: match.confidence,
            score: match.score,
            preview: previewOf(raw),
          },
        });
      }
    });
    const tier: Record<Confidence, number> = { exact: 2, likely: 1, uncertain: 0 };
    found.sort(
      (a, b) =>
        tier[b.candidate.confidence] - tier[a.candidate.confidence] ||
        Number(b.candidate.synced) - Number(a.candidate.synced) ||
        compareMatches(a.candidate, b.candidate),
    );
    const top = found.slice(0, 20);
    this.offered.set(track.id, new Map(top.map((f) => [f.candidate.key, f])));
    return { found: top, errors, asked: enabled.length };
  }

  private toDoc({ candidate, raw }: Found, manual: boolean): LyricsDoc {
    return {
      source: raw.source,
      title: raw.title,
      artist: raw.artist,
      text: candidate.synced ? raw.synced : raw.plain,
      synced: candidate.synced,
      instrumental: raw.instrumental,
      confidence: candidate.confidence,
      manual,
      userOffsetMs: 0,
    };
  }

  async search(track: Track, query: SearchQuery) {
    const { found, errors } = await this.query(track, query);
    return { candidates: found.map((f) => f.candidate), errors };
  }

  private remember(track: Track, doc: LyricsDoc): LyricsResult {
    this.store.data.byTrack[track.id] = doc;
    const key = songKey(track);
    if (key) this.store.data.bySong[key] = doc;
    delete this.store.data.misses[track.id];
    this.store.save();
    return ready(doc);
  }

  choose(track: Track, key: string): LyricsResult {
    const found = this.offered.get(track.id)?.get(key);
    if (!found) throw new Error('That result has expired. Search again.');
    return this.remember(track, this.toDoc(found, true));
  }

  async importFile(track: Track, path: string): Promise<LyricsResult> {
    const doc = localDoc('import', await readLrcFile(path), track, true);
    if (!doc) throw new Error('No lyrics found in that file');
    return this.remember(track, doc);
  }

  setOffset(track: Track, offsetMs: number, current: LyricsDoc | null): void {
    const stored = this.store.data.byTrack[track.id] ?? current;
    if (!stored) return;
    const doc = { ...stored, userOffsetMs: Math.max(-30_000, Math.min(30_000, Math.round(offsetMs))) };
    this.store.data.byTrack[track.id] = doc;
    const key = songKey(track);
    if (doc.manual && key) this.store.data.bySong[key] = doc;
    this.store.save();
  }

  /** Forgets the choice and any cached miss, then matches from scratch. */
  reset(track: Track): Promise<LyricsResult> {
    delete this.store.data.byTrack[track.id];
    delete this.store.data.bySong[songKey(track)];
    delete this.store.data.misses[track.id];
    this.store.save();
    return this.get(track);
  }
}
