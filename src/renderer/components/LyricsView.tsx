import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activeLineIndex, parseLrc, type LrcLine } from '../../shared/lrc';
import type { LyricsDoc, LyricsResult } from '../../shared/types';
import { useFrame } from '../player/hooks';
import type { Player } from '../player/player';
import { Minus, Plus } from './icons';

const SOURCE_NAMES: Record<LyricsDoc['source'], string> = {
  lrclib: 'LRCLIB',
  netease: 'NetEase',
  sidecar: 'the .lrc file beside this song',
  embedded: 'this file’s tags',
  import: 'your imported file',
};

interface Props {
  player: Player;
  visible: boolean;
  loading: boolean;
  result: LyricsResult | null;
  onSearch(): void;
  onImport(): void;
  onRetry(): void;
  onOffset(offsetMs: number): void;
}

export function LyricsView({ player, visible, loading, result, onSearch, onImport, onRetry, onOffset }: Props) {
  const doc = result?.doc ?? null;
  const parsed = useMemo(() => (doc ? parseLrc(doc.text) : null), [doc?.text]);

  let body;
  if (loading) {
    body = <Message title="Finding lyrics" />;
  } else if (!result) {
    body = <Message title="Lyrics appear here when a song is playing" />;
  } else if (doc?.instrumental) {
    body = <Message title="This one is instrumental" action="Choose different lyrics" onAction={onSearch} />;
  } else if (doc && parsed?.synced) {
    body = <SyncedLines player={player} lines={parsed.lines} offsetMs={doc.userOffsetMs} visible={visible} />;
  } else if (doc && parsed) {
    body = (
      <div className="plain-lyrics">
        <p className="note">These lyrics have no timing, so they won't follow the song.</p>
        {parsed.plain.map((line, i) => <p key={i}>{line}</p>)}
      </div>
    );
  } else if (result.status === 'uncertain') {
    body = <Message title="Not sure which lyrics match"
      detail={`${result.candidates.length} possible versions were found.`} action="Choose lyrics" onAction={onSearch}
      second="Import .lrc file" onSecond={onImport} />;
  } else if (result.status === 'error') {
    body = <Message title="Couldn't reach the lyrics sources"
      detail={result.errors.map((e) => `${e.source}: ${e.message}`).join('. ')} action="Try again" onAction={onRetry}
      second="Import .lrc file" onSecond={onImport} />;
  } else if (result.status === 'disabled') {
    body = <Message title="Online lyrics search is off" detail="Turn it on in Sources, or add your own file."
      action="Import .lrc file" onAction={onImport} />;
  } else {
    body = <Message title="No lyrics found" detail="Try another spelling of the title or artist."
      action="Search by hand" onAction={onSearch} second="Import .lrc file" onSecond={onImport} />;
  }

  return (
    <section className="lyrics" aria-label="Lyrics">
      {body}
      {doc && !loading && (
        <div className="lyrics-source">
          <span>
            From {SOURCE_NAMES[doc.source]}
            {doc.manual ? ', chosen by you' : doc.confidence === 'likely' ? ', likely match' : ''}
          </span>
          {parsed?.synced && !doc.instrumental && (
            <span className="nudge">
              <button className="icon-button minor" aria-label="Show lyrics later" title="Show lyrics 0.25 s later"
                onClick={() => onOffset(doc.userOffsetMs - 250)}><Minus /></button>
              <span aria-live="polite">
                Timing {doc.userOffsetMs > 0 ? '+' : ''}{(doc.userOffsetMs / 1000).toFixed(2)} s
              </span>
              <button className="icon-button minor" aria-label="Show lyrics earlier" title="Show lyrics 0.25 s earlier"
                onClick={() => onOffset(doc.userOffsetMs + 250)}><Plus /></button>
            </span>
          )}
          <button className="text-button" onClick={onSearch}>Change lyrics</button>
        </div>
      )}
    </section>
  );
}

function Message(props: {
  title: string; detail?: string; action?: string; onAction?: () => void; second?: string; onSecond?: () => void;
}) {
  return (
    <div className="lyrics-message" role="status">
      <h2>{props.title}</h2>
      {props.detail && <p>{props.detail}</p>}
      <div className="actions">
        {props.action && <button className="button" onClick={props.onAction}>{props.action}</button>}
        {props.second && <button className="text-button" onClick={props.onSecond}>{props.second}</button>}
      </div>
    </div>
  );
}

function SyncedLines({ player, lines, offsetMs, visible }: {
  player: Player; lines: LrcLine[]; offsetMs: number; visible: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(-1);
  const [browse, setBrowse] = useState(0);
  const [layout, setLayout] = useState(0);
  const offset = offsetMs / 1000;

  useFrame(() => {
    const time = player.time + offset;
    const index = activeLineIndex(lines, time);
    if (index !== active) setActive(index);
    const line = lines[index];
    const element = column.current?.children[index] as HTMLElement | undefined;
    if (!line || !element) return;
    // Word stamps fill each word; an instrumental gap fills its dots.
    if (line.words) {
      element.querySelectorAll<HTMLElement>('.word').forEach((span, i) => {
        const start = line.words![i]!.time;
        const end = line.words![i + 1]?.time ?? lines[index + 1]?.time ?? start + 1;
        const filled = Math.max(0, Math.min(1, (time - start) / Math.max(0.05, end - start)));
        span.style.setProperty('--sung', `${filled * 100}%`);
      });
    } else if (!line.text) {
      const end = lines[index + 1]?.time ?? line.time + 8;
      element.style.setProperty('--gap', String(Math.max(0, Math.min(1, (time - line.time) / (end - line.time)))));
    }
  }, visible);

  useEffect(() => {
    const observer = new ResizeObserver(() => setLayout((n) => n + 1));
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  // After the listener scrolls away to read, drift back to the current line.
  useEffect(() => {
    if (!browse) return;
    const timer = window.setTimeout(() => setBrowse(0), 3000);
    return () => window.clearTimeout(timer);
  }, [browse]);

  useLayoutEffect(() => {
    const list = column.current;
    const box = viewport.current;
    if (!list || !box) return;
    const target = list.children[Math.max(0, active)] as HTMLElement | undefined;
    if (!target) return;
    const centre = target.offsetTop + target.offsetHeight / 2;
    list.style.transform = `translateY(${box.clientHeight * 0.46 - centre + browse}px)`;
  }, [active, browse, layout, lines, visible]);

  return (
    <div className="lyrics-viewport" ref={viewport}
      onWheel={(event) => {
        const height = column.current?.offsetHeight ?? 0;
        setBrowse((value) => Math.max(-height, Math.min(height, value - event.deltaY)));
      }}>
      <ol ref={column}>
        {lines.map((line, i) => {
          const distance = active < 0 ? i + 1 : i - active;
          return (
            <li key={`${line.time}-${i}`} className={distance === 0 ? 'is-active' : distance < 0 ? 'is-past' : ''}
              data-near={Math.min(4, Math.abs(distance))}>
              <button tabIndex={visible && Math.abs(distance) <= 3 ? 0 : -1}
                onClick={() => { setBrowse(0); player.seek(line.time - offset); }}>
                {line.words ? (
                  line.words.map((word, w) => <span className="word" key={w}>{word.text}</span>)
                ) : line.text ? (
                  line.text
                ) : (
                  <span className="gap-dots" aria-label="Instrumental break"><i /><i /><i /></span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
