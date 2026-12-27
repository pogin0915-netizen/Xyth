import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LyricsCandidate, LyricsResult, ProviderError, Track } from '../../shared/types';
import { formatTime } from '../player/hooks';
import { Sheet } from './Sheet';

const SOURCES: Record<string, string> = { lrclib: 'LRCLIB', netease: 'NetEase' };
const CONFIDENCE = { exact: 'Exact match', likely: 'Likely match', uncertain: 'Check before using' };

export function LyricsPanel({ track, onClose, onChosen, onImport }: {
  track: Track; onClose(): void; onChosen(result: LyricsResult): void; onImport(): void;
}) {
  const [query, setQuery] = useState({ title: track.title, artist: track.artist });
  const [candidates, setCandidates] = useState<LyricsCandidate[] | null>(null);
  const [errors, setErrors] = useState<ProviderError[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = useRef(0);

  const search = async () => {
    const id = ++run.current;
    setBusy(true);
    setProblem('');
    try {
      // The album is left out so a hand search also finds singles and compilations.
      const result = await window.xyth.searchLyrics(track.id, { ...query, album: '' });
      if (id !== run.current) return;
      setCandidates(result.candidates);
      setErrors(result.errors);
    } catch (error) {
      if (id === run.current) setProblem((error as Error).message);
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  useEffect(() => {
    void search();
    return () => void run.current++;
  }, []);

  const choose = async (key: string) => {
    try {
      onChosen(await window.xyth.chooseLyrics(track.id, key));
      onClose();
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void search();
  };

  return (
    <Sheet title="Choose lyrics" className="wide" onClose={onClose}>
      <form className="search-form" onSubmit={submit}>
        <label>
          <span>Song title</span>
          <input data-autofocus value={query.title} onChange={(e) => setQuery({ ...query, title: e.target.value })} />
        </label>
        <label>
          <span>Artist</span>
          <input value={query.artist} onChange={(e) => setQuery({ ...query, artist: e.target.value })} />
        </label>
        <button className="button" type="submit" disabled={busy || !query.title.trim()}>Search</button>
      </form>

      {errors.length > 0 && <p className="note">{errors.map((e) => `${e.source}: ${e.message}`).join('. ')}</p>}
      {problem && <p className="note problem" role="alert">{problem}</p>}

      <div className="scroll">
        {busy && <p className="note" role="status">Searching for lyrics</p>}
        {!busy && candidates?.length === 0 && <p className="note">No lyrics found for that search.</p>}
        {!busy && (
          <ul className="results">
            {candidates?.map((c) => (
              <li key={c.key}>
                <div>
                  <strong>{c.title}</strong>
                  <span>{[c.artist, c.album].filter(Boolean).join(', ')}</span>
                  <small>
                    {SOURCES[c.source]}, {c.instrumental ? 'instrumental' : c.synced ? 'synced' : 'no timing'}
                    {c.duration > 0 && `, ${formatTime(c.duration)} (this song ${formatTime(track.duration)})`}. {CONFIDENCE[c.confidence]}
                  </small>
                  <pre>{c.preview}</pre>
                </div>
                <button className="button" onClick={() => void choose(c.key)}>Use these</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer>
        <span className="spacer" />
        <button className="text-button" onClick={onImport}>Import .lrc file</button>
      </footer>
    </Sheet>
  );
}
