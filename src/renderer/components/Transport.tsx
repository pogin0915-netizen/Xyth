import { useRef, useState } from 'react';
import { formatTime, useFrame } from '../player/hooks';
import type { Player, PlayerSnapshot } from '../player/player';
import { Muted, Next, Pause, Play, Previous, Repeat, Shuffle, Volume } from './icons';

/** Progress is painted straight from the audio clock every frame. */
export function Timeline({ player, duration }: { player: Player; duration: number }) {
  const input = useRef<HTMLInputElement>(null);
  const elapsed = useRef<HTMLSpanElement>(null);
  const [scrubbing, setScrubbing] = useState(false);

  useFrame(() => {
    const element = input.current;
    if (!element) return;
    const time = scrubbing ? Number(element.value) : player.time;
    if (!scrubbing) element.value = String(time);
    element.style.setProperty('--fill', `${duration ? Math.min(100, (time / duration) * 100) : 0}%`);
    if (elapsed.current) elapsed.current.textContent = formatTime(time);
  });

  return (
    <div className="timeline">
      <input ref={input} className="slider" type="range" min={0} max={duration || 1} step={0.1} defaultValue={0}
        aria-label="Seek" disabled={!duration}
        onPointerDown={() => setScrubbing(true)}
        onPointerUp={() => setScrubbing(false)}
        onPointerCancel={() => setScrubbing(false)}
        onChange={(event) => player.seek(Number(event.target.value))}
        onKeyDown={(event) => {
          // The slider's own step is a tenth of a second; arrows should jump further.
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          player.seek(player.time + (event.key === 'ArrowLeft' ? -5 : 5));
        }} />
      <div className="times">
        <span ref={elapsed}>0:00</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}

export function Controls({ player, snapshot, compact = false }: { player: Player; snapshot: PlayerSnapshot; compact?: boolean }) {
  const idle = snapshot.queue.length === 0;
  const repeatLabel = { off: 'Repeat is off', all: 'Repeating queue', one: 'Repeating this song' }[snapshot.repeat];
  return (
    <div className="controls">
      {!compact && (
        <button className={`icon-button minor ${snapshot.shuffle ? 'is-on' : ''}`} onClick={() => player.toggleShuffle()}
          aria-label="Shuffle" aria-pressed={snapshot.shuffle} title="Shuffle">
          <Shuffle />
        </button>
      )}
      <button className="icon-button" onClick={() => player.previous()} disabled={idle} aria-label="Previous" title="Previous">
        <Previous />
      </button>
      <button className="play-button" onClick={() => player.toggle()} disabled={idle}
        aria-label={snapshot.playing ? 'Pause' : 'Play'} title={snapshot.playing ? 'Pause (Space)' : 'Play (Space)'}>
        {snapshot.playing ? <Pause /> : <Play />}
      </button>
      <button className="icon-button" onClick={() => player.next()} disabled={idle} aria-label="Next" title="Next">
        <Next />
      </button>
      {!compact && (
        <button className={`icon-button minor ${snapshot.repeat !== 'off' ? 'is-on' : ''}`}
          onClick={() => player.cycleRepeat()} aria-label={repeatLabel} title={repeatLabel}>
          <Repeat />
          {snapshot.repeat === 'one' && <span className="badge">1</span>}
        </button>
      )}
    </div>
  );
}

export function VolumeControl({ player, snapshot }: { player: Player; snapshot: PlayerSnapshot }) {
  const level = snapshot.muted ? 0 : snapshot.volume;
  return (
    <div className="volume">
      <button className="icon-button minor" onClick={() => player.toggleMute()}
        aria-label={snapshot.muted ? 'Unmute' : 'Mute'} title={snapshot.muted ? 'Unmute' : 'Mute'}>
        {level === 0 ? <Muted /> : <Volume />}
      </button>
      <input className="slider" type="range" min={0} max={1} step={0.01} value={level} aria-label="Volume"
        style={{ '--fill': `${level * 100}%` } as React.CSSProperties}
        onChange={(event) => player.setVolume(Number(event.target.value))} />
    </div>
  );
}
