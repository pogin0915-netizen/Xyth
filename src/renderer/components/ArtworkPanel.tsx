import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ArtworkCandidate, ProviderError, Track } from '../../shared/types';
import { Sheet } from './Sheet';

const SOURCES = { itunes: 'iTunes', deezer: 'Deezer', musicbrainz: 'Cover Art Archive' } as const;

export function ArtworkPanel({ track, onClose, onChanged }: {
  track: Track; onClose(): void; onChanged(tracks: Track[]): void;
}) {
  const [query, setQuery] = useState({ title: track.title, artist: track.artist, album: track.album });
  const [candidates, setCandidates] = useState<ArtworkCandidate[] | null>(null);
  const [errors, setErrors] = useState<ProviderError[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [wholeAlbum, setWholeAlbum] = useState(!!track.album);
  const [busy, setBusy] = useState<'search' | 'save' | null>(null);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState('');
  const run = useRef(0);

  const search = async () => {
    const id = ++run.current;
    setBusy('search');
    setProblem('');
    setSelected(null);
    try {
      const result = await window.xyth.searchArtwork(track.id, query);
      if (id !== run.current) return;
      setCandidates(result.candidates);
      setErrors(result.errors);
      setBroken(new Set());
    } catch (error) {
      if (id === run.current) setProblem((error as Error).message);
    } finally {
      if (id === run.current) setBusy(null);
    }
  };

  useEffect(() => {
    void search();
    return () => void run.current++;
  }, []);

  const save = async (action: () => Promise<Track[] | null>) => {
    setBusy('save');
    setProblem('');
    try {
      const tracks = await action();
      if (tracks) {
        onChanged(tracks);
        onClose();
      }
    } catch (error) {
      setProblem(`Couldn't save that cover: ${(error as Error).message.replace(/^.*Error: /, '')}`);
    } finally {
      setBusy(null);
    }
  };

  const shown = candidates?.filter((c) => !broken.has(c.key)) ?? [];
  const chosen = shown.find((c) => c.key === selected);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void search();
  };

  return (
    <Sheet title="Find a cover" className="wide" onClose={onClose}>
      <form className="search-form" onSubmit={submit}>
        {(['title', 'artist', 'album'] as const).map((field) => (
          <label key={field}>
            <span>{field === 'title' ? 'Song title' : field === 'artist' ? 'Artist' : 'Album'}</span>
            <input value={query[field]} data-autofocus={field === 'title' || undefined}
              onChange={(event) => setQuery({ ...query, [field]: event.target.value })} />
          </label>
        ))}
        <button className="button" type="submit" disabled={busy !== null}>Search</button>
      </form>

      {errors.length > 0 && <p className="note">{errors.map((e) => `${e.source}: ${e.message}`).join('. ')}</p>}
      {problem && <p className="note problem" role="alert">{problem}</p>}

      <div className="scroll">
        {busy === 'search' && <p className="note" role="status">Searching for covers</p>}
        {busy !== 'search' && candidates && shown.length === 0 && (
          <p className="note">No covers found. Try the album name alone, or choose an image file.</p>
        )}
        {busy !== 'search' && (
          <ul className="covers">
            {shown.map((c) => (
              <li key={c.key}>
                <button className={c.key === selected ? 'is-selected' : ''} aria-pressed={c.key === selected}
                  onClick={() => setSelected(c.key)}>
                  <img src={c.thumbUrl} alt="" loading="lazy" onError={() => setBroken((set) => new Set(set).add(c.key))} />
                  <strong>{c.album}</strong>
                  <span>{c.artist}</span>
                  <small>{SOURCES[c.source]}{c.confidence !== 'uncertain' ? ', matches' : ''}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer>
        {track.album && (
          <label className="check">
            <input type="checkbox" checked={wholeAlbum} onChange={(event) => setWholeAlbum(event.target.checked)} />
            Use for every song on this album
          </label>
        )}
        <span className="spacer" />
        {chosen?.pageUrl && (
          <button className="text-button" onClick={() => window.xyth.openExternal(chosen.pageUrl)}>
            View on {chosen.source === 'itunes' ? 'Apple Music' : SOURCES[chosen.source]}
          </button>
        )}
        <button className="text-button" disabled={busy !== null}
          onClick={() => void save(() => window.xyth.pickArtworkFile(track.id, wholeAlbum))}>
          Choose image file
        </button>
        <button className="button primary" disabled={!chosen || busy !== null}
          onClick={() => chosen && void save(() => window.xyth.chooseArtwork(track.id, chosen.key, wholeAlbum))}>
          {busy === 'save' ? 'Saving cover' : 'Use this cover'}
        </button>
      </footer>
    </Sheet>
  );
}
