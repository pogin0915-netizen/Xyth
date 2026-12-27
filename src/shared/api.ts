import type {
  ArtworkCandidate,
  ImportResult,
  LyricsCandidate,
  LyricsResult,
  PlaybackState,
  ProviderError,
  SearchQuery,
  Settings,
  Track,
} from './types';

/** Everything the window is allowed to ask of the background process. */
export interface XythApi {
  load(): Promise<{ tracks: Track[]; state: PlaybackState; settings: Settings; platform: string }>;
  saveState(state: PlaybackState): void;
  saveSettings(settings: Settings): Promise<Settings>;

  pickFiles(): Promise<ImportResult | null>;
  pickFolder(): Promise<ImportResult | null>;
  importPaths(paths: string[]): Promise<ImportResult>;
  pathForFile(file: File): string;
  removeTrack(id: string): Promise<void>;
  onTrackUpdated(listener: (track: Track) => void): () => void;

  getLyrics(trackId: string): Promise<LyricsResult>;
  searchLyrics(trackId: string, query: SearchQuery): Promise<{ candidates: LyricsCandidate[]; errors: ProviderError[] }>;
  chooseLyrics(trackId: string, key: string): Promise<LyricsResult>;
  importLrc(trackId: string, path?: string): Promise<LyricsResult | null>;
  setLyricsOffset(trackId: string, offsetMs: number): Promise<void>;
  resetLyrics(trackId: string): Promise<LyricsResult>;

  searchArtwork(trackId: string, query: SearchQuery): Promise<{ candidates: ArtworkCandidate[]; errors: ProviderError[] }>;
  chooseArtwork(trackId: string, key: string, wholeAlbum: boolean): Promise<Track[]>;
  pickArtworkFile(trackId: string, wholeAlbum: boolean): Promise<Track[] | null>;

  openExternal(url: string): void;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
}
