import { useEffect, useState } from 'react';
import type { Track } from '../../shared/types';
import { artworkUrl } from '../player/player';

/** A plain disc drawn for songs that have no cover yet. */
export function NoCover() {
  return (
    <svg className="no-cover" viewBox="0 0 200 200" aria-hidden="true">
      {[78, 62, 46, 30].map((r) => <circle key={r} cx="100" cy="100" r={r} />)}
      <circle className="hub" cx="100" cy="100" r="9" />
    </svg>
  );
}

/** Keeps the previous cover underneath while the next one fades in over it. */
export function Artwork({ track }: { track: Track | null }) {
  const file = track?.artwork ?? null;
  const [layers, setLayers] = useState<(string | null)[]>([file]);

  useEffect(() => {
    setLayers((previous) => (previous.at(-1) === file ? previous : [previous.at(-1) ?? null, file]));
  }, [file]);

  return (
    <div className="artwork">
      {layers.map((layer, i) =>
        layer ? (
          <img key={layer} src={artworkUrl(layer)} draggable={false}
            alt={i === layers.length - 1 ? `Cover of ${track?.album || track?.title || 'this song'}` : ''} />
        ) : (
          <NoCover key={`none-${i}`} />
        ),
      )}
    </div>
  );
}
