import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import type { ImportResult, Track } from '../shared/types';
import type { ArtworkCache } from './artwork/cache';
import { readMetadata } from './metadata';
import type { JsonStore } from './store';

export interface LibraryData {
  tracks: Track[];
}

const MAX_DEPTH = 12;
const MAX_FILES = 20_000;

export const trackId = (path: string) =>
  createHash('sha1')
    .update(process.platform === 'win32' ? path.toLowerCase() : path)
    .digest('hex')
    .slice(0, 20);

/** Every MP3 under the given files and folders, in natural name order. */
export async function findMp3s(paths: string[]): Promise<string[]> {
  const found = new Set<string>();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  async function walk(path: string, depth: number): Promise<void> {
    if (found.size >= MAX_FILES) return;
    let info;
    try {
      info = await stat(path);
    } catch {
      return;
    }
    if (info.isFile()) {
      if (extname(path).toLowerCase() === '.mp3') found.add(path);
      return;
    }
    if (!info.isDirectory() || depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => collator.compare(a.name, b.name));
    for (const entry of entries) {
      // Symlinked folders are skipped so a loop cannot run forever.
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      await walk(join(path, entry.name), depth + 1);
    }
  }

  for (const path of paths) await walk(resolve(path), 0);
  return [...found];
}

export class Library {
  private byId = new Map<string, Track>();

  constructor(private readonly store: JsonStore<LibraryData>, private readonly art: ArtworkCache) {
    for (const track of store.data.tracks) this.byId.set(track.id, track);
  }

  get tracks(): Track[] {
    return this.store.data.tracks;
  }

  get(id: string): Track | undefined {
    return this.byId.get(id);
  }

  async import(paths: string[]): Promise<ImportResult> {
    const result: ImportResult = { added: [], existing: [], failed: [] };
    for (const path of await findMp3s(paths)) {
      const id = trackId(path);
      const known = this.byId.get(id);
      if (known) {
        result.existing.push(known);
        continue;
      }
      try {
        const meta = await readMetadata(path);
        let artwork: string | null = null;
        if (meta.picture) {
          // A broken embedded picture must not stop the song from importing.
          artwork = await this.art.put(meta.picture).catch(() => null);
        }
        const track: Track = {
          id,
          path,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          duration: meta.duration,
          trackNo: meta.trackNo,
          addedAt: Date.now(),
          metadataFrom: meta.metadataFrom,
          artwork,
          artworkSource: artwork ? 'embedded' : null,
        };
        // Two imports can overlap; the first one in wins.
        if (this.byId.has(id)) continue;
        this.byId.set(id, track);
        this.store.data.tracks.push(track);
        result.added.push(track);
      } catch (error) {
        result.failed.push({ path, reason: (error as Error).message });
      }
    }
    if (result.added.length) this.store.save();
    return result;
  }

  update(id: string, patch: Partial<Track>): Track | undefined {
    const track = this.byId.get(id);
    if (!track) return undefined;
    Object.assign(track, patch);
    this.store.save();
    return track;
  }

  /** Forgets the track. The MP3 on disk is never touched. */
  remove(id: string): void {
    if (!this.byId.delete(id)) return;
    this.store.data.tracks = this.store.data.tracks.filter((t) => t.id !== id);
    this.store.save();
  }

  exists(id: string): boolean {
    const track = this.byId.get(id);
    return !!track && existsSync(track.path);
  }
}
