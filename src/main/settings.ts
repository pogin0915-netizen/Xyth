import type { PlaybackState, Settings } from '../shared/types';

export const defaultSettings = (region: string): Settings => ({
  autoSearch: true,
  lyrics: { lrclib: true, netease: false },
  artwork: { itunes: true, deezer: true, musicbrainz: true },
  storeRegion: /^[A-Z]{2}$/.test(region) ? region : 'US',
});

/** Fills gaps and drops junk, whether it came from disk or from the window. */
export function sanitizeSettings(input: Partial<Settings> | null | undefined, base: Settings): Settings {
  const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
  const region = String(input?.storeRegion ?? '').toUpperCase();
  return {
    autoSearch: flag(input?.autoSearch, base.autoSearch),
    lyrics: {
      lrclib: flag(input?.lyrics?.lrclib, base.lyrics.lrclib),
      netease: flag(input?.lyrics?.netease, base.lyrics.netease),
    },
    artwork: {
      itunes: flag(input?.artwork?.itunes, base.artwork.itunes),
      deezer: flag(input?.artwork?.deezer, base.artwork.deezer),
      musicbrainz: flag(input?.artwork?.musicbrainz, base.artwork.musicbrainz),
    },
    storeRegion: /^[A-Z]{2}$/.test(region) ? region : base.storeRegion,
  };
}

export const defaultState = (): PlaybackState => ({
  queue: [], currentId: null, position: 0, volume: 0.8, muted: false, repeat: 'off', shuffle: false, lyricsMode: false,
});

export function sanitizeState(input: Partial<PlaybackState> | null | undefined): PlaybackState {
  const base = defaultState();
  const queue = Array.isArray(input?.queue) ? input.queue.filter((id) => typeof id === 'string') : base.queue;
  const number = (value: unknown, fallback: number) => (Number.isFinite(value) ? (value as number) : fallback);
  return {
    queue,
    currentId: typeof input?.currentId === 'string' && queue.includes(input.currentId) ? input.currentId : null,
    position: Math.max(0, number(input?.position, 0)),
    volume: Math.min(1, Math.max(0, number(input?.volume, base.volume))),
    muted: input?.muted === true,
    repeat: input?.repeat === 'all' || input?.repeat === 'one' ? input.repeat : 'off',
    shuffle: input?.shuffle === true,
    lyricsMode: input?.lyricsMode === true,
  };
}
