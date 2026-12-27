import { useState } from 'react';
import { formatTime } from '../player/hooks';
import { artworkUrl, type Player, type PlayerSnapshot } from '../player/player';
import { Close } from './icons';
import { NoCover } from './Artwork';
import { Sheet } from './Sheet';

export function QueuePanel({ player, snapshot, onClose, onRemove }: {
  player: Player; snapshot: PlayerSnapshot; onClose(): void; onRemove(ids: string[]): void;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const rows = snapshot.queue
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => !needle || `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(needle));

  return (
    <Sheet title="Queue" className="queue" onClose={onClose}>
      {snapshot.queue.length > 8 && (
        <input className="filter" placeholder="Find in queue" aria-label="Find in queue" value={filter}
          onChange={(event) => setFilter(event.target.value)} />
      )}
      <div className="scroll">
        {snapshot.queue.length === 0 && <p className="note">The queue is empty. Drop MP3 files anywhere to fill it.</p>}
        <ul className="tracks">
          {rows.map(({ track, index }) => (
            <li key={track.id} className={track.id === snapshot.current?.id ? 'is-current' : ''} draggable={!needle}
              onDragStart={(event) => {
                setDragged(index);
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => dragged !== null && event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged !== null) player.move(dragged, index);
                setDragged(null);
              }}
              onDragEnd={() => setDragged(null)}>
              <button className="track" onClick={() => player.playTrack(track.id)}
                title="Play. Alt and arrow keys move it."
                onKeyDown={(event) => {
                  if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
                  event.preventDefault();
                  event.stopPropagation();
                  player.move(index, index + (event.key === 'ArrowUp' ? -1 : 1));
                }}>
                <span className="thumb">{track.artwork ? <img src={artworkUrl(track.artwork)} alt="" /> : <NoCover />}</span>
                <span className="text">
                  <strong>{track.title}</strong>
                  <span>{track.artist || 'Unknown artist'}</span>
                </span>
                <span className="length">{formatTime(track.duration)}</span>
              </button>
              <button className="icon-button minor" aria-label={`Remove ${track.title}`} title="Remove (the file stays on disk)"
                onClick={() => onRemove([track.id])}>
                <Close />
              </button>
            </li>
          ))}
        </ul>
      </div>
      {snapshot.queue.length > 0 && (
        <footer>
          <span className="note">{snapshot.queue.length} {snapshot.queue.length === 1 ? 'song' : 'songs'}</span>
          <span className="spacer" />
          <button className="text-button" onClick={() => onRemove(snapshot.queue.map((t) => t.id))}>Clear queue</button>
        </footer>
      )}
    </Sheet>
  );
}
