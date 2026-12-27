import { parseFile } from 'music-metadata';
import { guessFromFileName } from '../shared/filename';
import { parseLrc } from '../shared/lrc';

export interface EmbeddedLyrics {
  text: string;
  synced: boolean;
}

export interface FileMetadata {
  title: string;
  artist: string;
  album: string;
  duration: number;
  trackNo: number | null;
  metadataFrom: 'tags' | 'filename';
  picture: Uint8Array | null;
  lyrics: EmbeddedLyrics | null;
}

const clean = (value: string | undefined) => (value ?? '').replace(/\0/g, '').trim();

const stamp = (ms: number) => {
  const total = ms / 1000;
  const min = Math.floor(total / 60);
  return `[${String(min).padStart(2, '0')}:${(total - min * 60).toFixed(2).padStart(5, '0')}]`;
};

export async function readMetadata(path: string): Promise<FileMetadata> {
  // `duration: true` scans VBR files that lack a length header.
  const { common, format } = await parseFile(path, { duration: true });
  if (!format.codec && !format.container) throw new Error('Not a readable audio file');
  if (!format.sampleRate) throw new Error('No audio found in this file');

  const guess = guessFromFileName(path);
  const title = clean(common.title);
  const artist = clean(common.artist) || clean(common.albumArtist);

  const picture =
    common.picture?.find((p) => /front/i.test(p.type ?? '')) ?? common.picture?.[0] ?? null;

  let lyrics: EmbeddedLyrics | null = null;
  for (const entry of common.lyrics ?? []) {
    const timed = entry.syncText?.filter((s) => typeof s.timestamp === 'number') ?? [];
    // timeStampFormat 2 is milliseconds; frame counts cannot be converted reliably.
    if (timed.length && entry.timeStampFormat === 2) {
      lyrics = { synced: true, text: timed.map((s) => `${stamp(s.timestamp!)}${clean(s.text)}`).join('\n') };
      break;
    }
    const text = clean(entry.text);
    if (text) {
      const synced = parseLrc(text).synced;
      if (!lyrics || synced) lyrics = { text, synced };
    }
  }

  return {
    title: title || guess.title,
    artist: artist || guess.artist,
    album: clean(common.album),
    duration: format.duration ?? 0,
    trackNo: common.trackNumber ?? null,
    metadataFrom: title && artist ? 'tags' : 'filename',
    picture: picture ? picture.data : null,
    lyrics,
  };
}
