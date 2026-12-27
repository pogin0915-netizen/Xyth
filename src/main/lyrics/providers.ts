import type { LyricsSource, SearchQuery } from '../../shared/types';
import type { Http } from '../http';

export interface RawLyrics {
  source: LyricsSource;
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  synced: string;
  plain: string;
  instrumental: boolean;
}

export interface LyricsProvider {
  id: 'lrclib' | 'netease';
  name: string;
  search(query: SearchQuery, duration: number): Promise<RawLyrics[]>;
}

interface LrclibRecord {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/** https://lrclib.net/docs — open database, no key. */
export function lrclib(http: Http): LyricsProvider {
  const base = 'https://lrclib.net/api';
  const toRaw = (r: LrclibRecord): RawLyrics => ({
    source: 'lrclib',
    id: String(r.id),
    title: r.trackName ?? '',
    artist: r.artistName ?? '',
    album: r.albumName ?? '',
    duration: r.duration ?? 0,
    synced: r.syncedLyrics ?? '',
    plain: r.plainLyrics ?? '',
    instrumental: r.instrumental ?? false,
  });

  return {
    id: 'lrclib',
    name: 'LRCLIB',
    async search(query, duration) {
      const found = new Map<number, LrclibRecord>();

      // The exact-signature endpoint first: it matches duration within two seconds.
      if (query.artist) {
        const params = new URLSearchParams({ track_name: query.title, artist_name: query.artist });
        if (query.album) params.set('album_name', query.album);
        if (duration >= 1 && duration <= 3600) params.set('duration', String(Math.round(duration)));
        const exact = await http.json<LrclibRecord>(`${base}/get?${params}`);
        if (exact?.id) found.set(exact.id, exact);
      }

      const params = new URLSearchParams({ track_name: query.title });
      if (query.artist) params.set('artist_name', query.artist);
      let list = (await http.json<LrclibRecord[]>(`${base}/search?${params}`)) ?? [];
      if (list.length === 0 && found.size === 0) {
        // Free text catches tags whose title and artist are swapped or merged.
        const q = new URLSearchParams({ q: `${query.artist} ${query.title}`.trim() });
        list = (await http.json<LrclibRecord[]>(`${base}/search?${q}`)) ?? [];
      }
      for (const record of list) found.set(record.id, record);
      return [...found.values()].map(toRaw);
    },
  };
}

interface NeteaseSearch {
  code?: number;
  result?: { songs?: { id: number; name: string; duration?: number; artists?: { name: string }[]; album?: { name?: string } }[] };
}

/**
 * NetEase Cloud Music web endpoints. They are undocumented and unofficial,
 * which is why this source is off until the listener turns it on.
 */
export function netease(http: Http): LyricsProvider {
  const headers = { Referer: 'https://music.163.com/' };
  return {
    id: 'netease',
    name: 'NetEase',
    async search(query) {
      const params = new URLSearchParams({ s: `${query.title} ${query.artist}`.trim(), type: '1', limit: '8' });
      const data = await http.json<NeteaseSearch>(`https://music.163.com/api/search/get?${params}`, { headers });
      if (data?.code !== undefined && data.code !== 200) throw new Error(`Refused the search (code ${data.code})`);
      const songs = (data?.result?.songs ?? []).slice(0, 4);
      const results: RawLyrics[] = [];
      for (const song of songs) {
        const lyric = await http.json<{ lrc?: { lyric?: string }; nolyric?: boolean }>(
          `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&kv=1&tv=-1`,
          { headers },
        );
        const text = lyric?.lrc?.lyric?.trim() ?? '';
        if (!text && !lyric?.nolyric) continue;
        results.push({
          source: 'netease',
          id: String(song.id),
          title: song.name,
          artist: (song.artists ?? []).map((a) => a.name).join(', '),
          album: song.album?.name ?? '',
          duration: (song.duration ?? 0) / 1000,
          synced: /\[\d+:\d+/.test(text) ? text : '',
          plain: /\[\d+:\d+/.test(text) ? '' : text,
          instrumental: !!lyric?.nolyric,
        });
      }
      return results;
    },
  };
}
