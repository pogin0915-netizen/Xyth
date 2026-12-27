import { playOrder, step } from '../../shared/queue';
import type { PlaybackState, RepeatMode, Track } from '../../shared/types';

export const trackUrl = (track: Track) => `xyth-media://app/track/${track.id}`;
export const artworkUrl = (file: string) => `xyth-media://app/art/${file}`;

export interface PlayerSnapshot {
  queue: Track[];
  current: Track | null;
  playing: boolean;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  /** Why the last file could not be played, if it could not. */
  error: string | null;
}

/**
 * Owns the one audio element. Its currentTime is the only clock in the app:
 * the timeline and the lyrics both read it rather than keeping their own.
 */
export class Player {
  readonly audio = new Audio();
  private tracks = new Map<string, Track>();
  private ids: string[] = [];
  private order: number[] = [];
  private currentId: string | null = null;
  private repeat: RepeatMode = 'off';
  private shuffle = false;
  private error: string | null = null;
  private pendingPosition: number | null = null;
  private failures = 0;
  /** Whether the listener wants sound, which survives a track change. */
  private intent = false;
  private listeners = new Set<() => void>();
  private snapshot: PlayerSnapshot;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;

  constructor() {
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    this.snapshot = this.build();
    const changed = () => this.emit();
    for (const event of ['play', 'pause', 'durationchange', 'volumechange', 'seeked']) {
      this.audio.addEventListener(event, changed);
    }
    this.audio.addEventListener('loadedmetadata', () => {
      if (this.pendingPosition !== null) {
        this.audio.currentTime = Math.min(this.pendingPosition, Math.max(0, this.audio.duration - 0.25));
        this.pendingPosition = null;
      }
      this.emit();
    });
    this.audio.addEventListener('playing', () => {
      this.failures = 0;
    });
    this.audio.addEventListener('ended', () => this.advance(1, true));
    this.audio.addEventListener('error', () => this.fail());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private build(): PlayerSnapshot {
    const current = this.currentId ? this.tracks.get(this.currentId) ?? null : null;
    const length = this.audio.duration;
    return {
      queue: this.ids.map((id) => this.tracks.get(id)!),
      current,
      playing: !this.audio.paused,
      duration: Number.isFinite(length) && length > 0 ? length : current?.duration ?? 0,
      volume: this.audio.volume,
      muted: this.audio.muted,
      repeat: this.repeat,
      shuffle: this.shuffle,
      error: this.error,
    };
  }

  private emit(): void {
    this.snapshot = this.build();
    this.listeners.forEach((listener) => listener());
  }

  get time(): number {
    return this.pendingPosition ?? this.audio.currentTime;
  }

  restore(tracks: Track[], state: PlaybackState): void {
    this.tracks = new Map(tracks.map((t) => [t.id, t]));
    this.ids = state.queue.filter((id) => this.tracks.has(id));
    // Anything in the library but missing from the saved queue is still reachable.
    for (const track of tracks) if (!this.ids.includes(track.id)) this.ids.push(track.id);
    this.repeat = state.repeat;
    this.shuffle = state.shuffle;
    this.audio.volume = state.volume;
    this.audio.muted = state.muted;
    this.reorder(state.currentId);
    // Show a song, paused, even when the saved state no longer names one.
    const resume = state.currentId && this.tracks.has(state.currentId) ? state.currentId : null;
    const first = resume ?? this.ids[0];
    if (first) this.load(first, false, resume ? state.position : 0);
    this.emit();
  }

  state(lyricsMode: boolean): PlaybackState {
    return {
      queue: this.ids,
      currentId: this.currentId,
      position: this.time,
      volume: this.audio.volume,
      muted: this.audio.muted,
      repeat: this.repeat,
      shuffle: this.shuffle,
      lyricsMode,
    };
  }

  private reorder(currentId = this.currentId): void {
    this.order = playOrder(this.ids.length, currentId ? this.ids.indexOf(currentId) : -1, this.shuffle);
  }

  private load(id: string, autoplay: boolean, position = 0): void {
    const track = this.tracks.get(id);
    if (!track) return;
    this.currentId = id;
    this.error = null;
    this.intent = autoplay;
    this.pendingPosition = position > 0 ? position : null;
    this.audio.src = trackUrl(track);
    if (autoplay) void this.play();
    this.emit();
  }

  async play(): Promise<void> {
    if (!this.currentId) {
      const first = this.ids[this.order[0] ?? 0];
      if (first) this.load(first, true);
      return;
    }
    this.intent = true;
    this.connectAnalyser();
    try {
      await this.context?.resume();
      await this.audio.play();
    } catch (error) {
      // AbortError only means another track replaced this one before it started.
      if ((error as Error).name !== 'AbortError' && !this.audio.error) {
        this.error = 'Playback could not start';
        this.emit();
      }
    }
  }

  pause(): void {
    this.intent = false;
    this.audio.pause();
  }

  toggle(): void {
    if (this.audio.paused) void this.play();
    else this.pause();
  }

  playTrack(id: string): void {
    this.failures = 0;
    if (this.shuffle) this.reorder(id);
    this.load(id, true);
  }

  seek(seconds: number): void {
    if (!this.currentId) return;
    const length = this.snapshot.duration;
    const target = Math.max(0, Math.min(seconds, length ? length - 0.05 : seconds));
    if (this.audio.readyState === 0) this.pendingPosition = target;
    else this.audio.currentTime = target;
    this.emit();
  }

  next(): void {
    this.failures = 0;
    this.advance(1, false);
  }

  previous(): void {
    if (this.time > 3) this.seek(0);
    else this.advance(-1, false);
  }

  private advance(direction: 1 | -1, ended: boolean): void {
    const play = ended || this.intent;
    const index = step(this.order, this.currentId ? this.ids.indexOf(this.currentId) : -1, direction, this.repeat, ended);
    if (index === null) {
      this.intent = false;
      this.audio.pause();
      this.seek(0);
      return;
    }
    const id = this.ids[index]!;
    if (id === this.currentId) {
      this.seek(0);
      if (play) void this.play();
    } else {
      this.load(id, play);
    }
  }

  private fail(): void {
    const track = this.currentId ? this.tracks.get(this.currentId) : null;
    if (!track) return;
    this.failures++;
    const message = `Couldn't play “${track.title}”. The file may be moved or damaged.`;
    // Move past a bad file, but stop once every file in the queue has failed.
    if (this.intent && this.failures < this.ids.length) this.advance(1, false);
    else this.intent = false;
    this.error = message;
    this.emit();
  }

  dismissError(): void {
    this.error = null;
    this.emit();
  }

  setVolume(volume: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume));
    this.audio.muted = false;
  }

  toggleMute(): void {
    this.audio.muted = !this.audio.muted;
  }

  cycleRepeat(): void {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this.emit();
  }

  toggleShuffle(): void {
    this.shuffle = !this.shuffle;
    this.reorder();
    this.emit();
  }

  /** Appends imported tracks; starts the first one if nothing is loaded. */
  add(tracks: Track[]): void {
    for (const track of tracks) {
      this.tracks.set(track.id, track);
      if (!this.ids.includes(track.id)) this.ids.push(track.id);
    }
    this.reorder();
    if (!this.currentId && tracks[0]) this.load(tracks[0].id, true);
    this.emit();
  }

  update(track: Track): void {
    if (!this.tracks.has(track.id)) return;
    this.tracks.set(track.id, track);
    this.emit();
  }

  remove(id: string): void {
    const at = this.ids.indexOf(id);
    if (at === -1) return;
    const wasCurrent = id === this.currentId;
    const play = this.intent;
    this.ids.splice(at, 1);
    this.tracks.delete(id);
    if (wasCurrent) {
      this.unload();
      const next = this.ids[Math.min(at, this.ids.length - 1)];
      this.reorder(next ?? null);
      if (next) this.load(next, play);
    } else {
      this.reorder();
    }
    this.emit();
  }

  private unload(): void {
    this.currentId = null;
    this.pendingPosition = null;
    this.error = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  clear(): void {
    this.intent = false;
    this.unload();
    this.ids = [];
    this.order = [];
    this.tracks.clear();
    this.emit();
  }

  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.ids.length || to >= this.ids.length) return;
    this.ids.splice(to, 0, ...this.ids.splice(from, 1));
    this.reorder();
    this.emit();
  }

  private connectAnalyser(): void {
    if (this.context) return;
    try {
      this.context = new AudioContext();
      const source = this.context.createMediaElementSource(this.audio);
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.75;
      source.connect(this.analyser);
      this.analyser.connect(this.context.destination);
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    } catch {
      // Without an analyser the frame simply stays calm; sound is unaffected.
      this.context = null;
    }
  }

  /** Low-frequency energy from 0 to 1, used to light the frame. */
  level(): number {
    if (!this.analyser || !this.bins || this.audio.paused) return 0;
    this.analyser.getByteFrequencyData(this.bins);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += this.bins[i]!;
    return sum / (12 * 255);
  }
}
