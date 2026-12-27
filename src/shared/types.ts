export type ArtworkSource = 'embedded' | 'itunes' | 'deezer' | 'musicbrainz' | 'file';
export type LyricsSource = 'sidecar' | 'embedded' | 'import' | 'lrclib' | 'netease';
export type Confidence = 'exact' | 'likely' | 'uncertain';

export interface Track {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  /** Seconds; 0 when the file does not say. */
  duration: number;
  trackNo: number | null;
  addedAt: number;
  /** "filename" means the tags lacked a title or artist and the file name filled the gap. */
  metadataFrom: 'tags' | 'filename';
  /** File name inside the artwork cache. */
  artwork: string | null;
  artworkSource: ArtworkSource | null;
}

export interface ProviderError {
  source: string;
  message: string;
}

export interface LyricsCandidate {
  key: string;
  source: LyricsSource;
  title: string;
  artist: string;
  album: string;
  duration: number;
  synced: boolean;
  instrumental: boolean;
  confidence: Confidence;
  score: number;
  /** First few lines, so the listener can tell versions apart. */
  preview: string;
}

export interface LyricsDoc {
  source: LyricsSource;
  title: string;
  artist: string;
  /** LRC text when synced, otherwise plain lines. */
  text: string;
  synced: boolean;
  instrumental: boolean;
  confidence: Confidence;
  /** True when the listener picked or imported it; automatic search never replaces it. */
  manual: boolean;
  /** Listener timing correction. Positive shows lines earlier, like the LRC offset tag. */
  userOffsetMs: number;
}

export interface LyricsResult {
  status: 'ready' | 'uncertain' | 'none' | 'error' | 'disabled';
  doc: LyricsDoc | null;
  candidates: LyricsCandidate[];
  errors: ProviderError[];
}

export interface ArtworkCandidate {
  key: string;
  source: Exclude<ArtworkSource, 'embedded' | 'file'>;
  album: string;
  title: string;
  artist: string;
  thumbUrl: string;
  pageUrl: string;
  confidence: Confidence;
  score: number;
}

export interface SearchQuery {
  title: string;
  artist: string;
  album: string;
}

export interface Settings {
  autoSearch: boolean;
  lyrics: { lrclib: boolean; netease: boolean };
  artwork: { itunes: boolean; deezer: boolean; musicbrainz: boolean };
  /** Two-letter iTunes storefront. */
  storeRegion: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface PlaybackState {
  queue: string[];
  currentId: string | null;
  position: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  lyricsMode: boolean;
}

export interface ImportResult {
  added: Track[];
  /** Tracks that were already in the library. */
  existing: Track[];
  failed: { path: string; reason: string }[];
}
