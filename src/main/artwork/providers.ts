import { compact } from '../../shared/text';
import type { ArtworkCandidate, SearchQuery } from '../../shared/types';
import type { Http } from '../http';

export interface RawArtwork {
  source: ArtworkCandidate['source'];
  id: string;
  album: string;
  title: string;
  artist: string;
  thumbUrl: string;
  /** Largest first; the first one that downloads wins. */
  fullUrls: string[];
  pageUrl: string;
}

export interface ArtworkProvider {
  id: 'itunes' | 'deezer' | 'musicbrainz';
  name: string;
  /** `patient` means nobody is waiting, so queue behind rate limits instead of failing. */
  search(query: SearchQuery, patient?: boolean): Promise<RawArtwork[]>;
}

interface ITunesResult {
  results?: {
    collectionId?: number;
    collectionName?: string;
    collectionViewUrl?: string;
    trackName?: string;
    artistName?: string;
    artworkUrl100?: string;
  }[];
}

/** https://performance-partners.apple.com/search-api — no key, about 20 calls a minute. */
export function itunes(http: Http, region: () => string): ArtworkProvider {
  const sized = (url: string, size: number) => url.replace(/\/\d+x\d+bb(?=\.\w+$)/, `/${size}x${size}bb`);
  return {
    id: 'itunes',
    name: 'iTunes',
    async search(query, patient) {
      const wantsAlbum = !query.title && !!query.album;
      const term = [query.artist, query.title || query.album].filter(Boolean).join(' ');
      if (!term) return [];
      const run = async (entity: 'song' | 'album', text: string) => {
        const params = new URLSearchParams({
          term: text, media: 'music', entity, limit: '15', country: region() || 'US',
        });
        return (await http.json<ITunesResult>(`https://itunes.apple.com/search?${params}`, undefined, patient))?.results ?? [];
      };
      const results = await run(wantsAlbum ? 'album' : 'song', term);
      if (!wantsAlbum && query.album) results.unshift(...(await run('album', `${query.artist} ${query.album}`.trim())));
      return results
        .filter((r) => r.artworkUrl100 && r.collectionName)
        .map((r) => ({
          source: 'itunes' as const,
          id: String(r.collectionId ?? r.artworkUrl100),
          album: r.collectionName!,
          title: r.trackName ?? '',
          artist: r.artistName ?? '',
          thumbUrl: sized(r.artworkUrl100!, 300),
          fullUrls: [sized(r.artworkUrl100!, 1200), sized(r.artworkUrl100!, 600), r.artworkUrl100!],
          pageUrl: r.collectionViewUrl ?? '',
        }));
    },
  };
}

interface DeezerResult {
  error?: { message?: string };
  data?: {
    id: number;
    title?: string;
    link?: string;
    cover_medium?: string;
    cover_xl?: string;
    artist?: { name?: string };
    album?: { id?: number; title?: string; cover_medium?: string; cover_xl?: string };
  }[];
}

/** https://developers.deezer.com/api/search — no key, 50 calls per 5 seconds. */
export function deezer(http: Http): ArtworkProvider {
  const get = async (path: string, q: string, patient?: boolean) => {
    const url = `https://api.deezer.com/${path}?${new URLSearchParams({ q, limit: '15' })}`;
    const data = await http.json<DeezerResult>(url, undefined, patient);
    // Deezer reports quota and query errors inside a 200 response.
    if (data?.error) throw new Error(data.error.message ?? 'Search failed');
    return data?.data ?? [];
  };
  const quoted = (value: string) => `"${value.replace(/"/g, ' ')}"`;
  return {
    id: 'deezer',
    name: 'Deezer',
    async search(query, patient) {
      const results: RawArtwork[] = [];
      if (query.album) {
        const q = [query.artist && `artist:${quoted(query.artist)}`, `album:${quoted(query.album)}`].filter(Boolean).join(' ');
        for (const a of await get('search/album', q, patient)) {
          if (!a.cover_xl) continue;
          results.push({
            source: 'deezer', id: String(a.id), album: a.title ?? '', title: '', artist: a.artist?.name ?? '',
            thumbUrl: a.cover_medium ?? a.cover_xl, fullUrls: [a.cover_xl], pageUrl: a.link ?? '',
          });
        }
      }
      if (query.title || (!query.album && query.artist)) {
        const q = [query.artist, query.title].filter(Boolean).join(' ');
        for (const t of await get('search', q, patient)) {
          const album = t.album;
          if (!album?.cover_xl) continue;
          results.push({
            source: 'deezer', id: String(album.id), album: album.title ?? '', title: t.title ?? '',
            artist: t.artist?.name ?? '', thumbUrl: album.cover_medium ?? album.cover_xl,
            fullUrls: [album.cover_xl], pageUrl: t.link ?? '',
          });
        }
      }
      return results;
    },
  };
}

interface MbCredit {
  'artist-credit'?: { name: string; joinphrase?: string }[];
}
interface MbRelease extends MbCredit {
  id: string;
  title: string;
  'release-group'?: { id: string };
}
interface MbSearch {
  releases?: MbRelease[];
  recordings?: (MbCredit & { title: string; releases?: MbRelease[] })[];
}

const credit = (entry: MbCredit) => (entry['artist-credit'] ?? []).map((c) => c.name + (c.joinphrase ?? '')).join('');
const lucene = (value: string) => `"${value.replace(/(["\\])/g, '\\$1')}"`;

/** MusicBrainz finds the release; the Cover Art Archive holds its image. */
export function musicbrainz(http: Http): ArtworkProvider {
  return {
    id: 'musicbrainz',
    name: 'Cover Art Archive',
    async search(query, patient) {
      const byAlbum = !!query.album;
      const subject = byAlbum ? query.album : query.title;
      if (!subject) return [];
      const parts = [`${byAlbum ? 'release' : 'recording'}:${lucene(subject)}`];
      if (query.artist) parts.push(`artist:${lucene(query.artist)}`);
      const params = new URLSearchParams({ query: parts.join(' AND '), fmt: 'json', limit: '8' });
      const data = await http.json<MbSearch>(
        `https://musicbrainz.org/ws/2/${byAlbum ? 'release' : 'recording'}/?${params}`,
        undefined,
        patient,
      );
      const releases = byAlbum
        ? (data?.releases ?? []).map((r) => ({ release: r, title: '', artist: credit(r) }))
        : (data?.recordings ?? []).flatMap((rec) =>
            (rec.releases ?? []).slice(0, 3).map((r) => ({ release: r, title: rec.title, artist: credit(rec) })),
          );
      const seen = new Set<string>();
      const results: RawArtwork[] = [];
      for (const { release, title, artist } of releases) {
        const group = release['release-group']?.id;
        const path = group ? `release-group/${group}` : `release/${release.id}`;
        if (seen.has(path) || seen.has(compact(`${release.title}|${artist}`))) continue;
        seen.add(path);
        seen.add(compact(`${release.title}|${artist}`));
        const base = `https://coverartarchive.org/${path}`;
        results.push({
          source: 'musicbrainz', id: path, album: release.title, title, artist,
          thumbUrl: `${base}/front-250`, fullUrls: [`${base}/front-1200`, `${base}/front-500`],
          pageUrl: `https://musicbrainz.org/${path}`,
        });
      }
      return results.slice(0, 8);
    },
  };
}
