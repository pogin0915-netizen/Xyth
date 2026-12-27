import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ImportResult, LyricsResult, Settings, Track } from '../shared/types';
import { ArtworkPanel } from './components/ArtworkPanel';
import { Artwork } from './components/Artwork';
import { Frame } from './components/Frame';
import { Glass } from './components/Glass';
import * as Icon from './components/icons';
import { LyricsPanel } from './components/LyricsPanel';
import { LyricsView } from './components/LyricsView';
import { QueuePanel } from './components/QueuePanel';
import { SourcesPanel } from './components/SourcesPanel';
import { Controls, Timeline, VolumeControl } from './components/Transport';
import { artworkUrl, Player } from './player/player';

type Panel = 'queue' | 'artwork' | 'lyrics' | 'sources' | null;

const player = new Player();

export function App() {
  const snapshot = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [lyricsMode, setLyricsMode] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [lyrics, setLyrics] = useState<{ id: string; result: LyricsResult | null } | null>(null);
  const [reload, setReload] = useState(0);
  const dragDepth = useRef(0);
  const current = snapshot.current;
  const currentId = current?.id ?? null;
  const modeRef = useRef(lyricsMode);
  modeRef.current = lyricsMode;

  useEffect(() => {
    let alive = true;
    void window.xyth.load().then((data) => {
      if (!alive) return;
      player.restore(data.tracks, data.state);
      setSettings(data.settings);
      setLyricsMode(data.state.lyricsMode);
      setReady(true);
    });
    const unsubscribe = window.xyth.onTrackUpdated((track) => player.update(track));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Save on every change, every few seconds while playing, and on the way out.
  useEffect(() => {
    if (!ready) return;
    const save = () => window.xyth.saveState(player.state(modeRef.current));
    save();
    const unsubscribe = player.subscribe(save);
    const timer = window.setInterval(save, 3000);
    window.addEventListener('beforeunload', save);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', save);
    };
  }, [ready, lyricsMode]);

  // Lyrics are fetched per song; a reply for a song we've left is ignored.
  useEffect(() => {
    if (!currentId) {
      setLyrics(null);
      return;
    }
    let alive = true;
    setLyrics({ id: currentId, result: null });
    window.xyth.getLyrics(currentId).then(
      (result) => alive && setLyrics({ id: currentId, result }),
      (error: Error) =>
        alive &&
        setLyrics({
          id: currentId,
          result: { status: 'error', doc: null, candidates: [], errors: [{ source: 'Lyrics', message: error.message }] },
        }),
    );
    return () => {
      alive = false;
    };
  }, [currentId, reload]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = current
      ? new MediaMetadata({ title: current.title, artist: current.artist, album: current.album })
      : null;
    navigator.mediaSession.setActionHandler('play', () => void player.play());
    navigator.mediaSession.setActionHandler('pause', () => player.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => player.previous());
    navigator.mediaSession.setActionHandler('nexttrack', () => player.next());
  }, [current]);

  const received = useCallback((result: ImportResult | null) => {
    if (!result) return;
    player.add([...result.added, ...result.existing]);
    if (result.failed.length) {
      const name = result.failed[0]!.path.split(/[\\/]/).pop();
      setNotice(
        result.failed.length === 1 ? `Couldn't import ${name}: ${result.failed[0]!.reason}`
          : `Couldn't import ${result.failed.length} files, starting with ${name}`,
      );
    } else if (!result.added.length && !result.existing.length) {
      setNotice('No MP3 files found there');
    }
  }, []);

  const guard = useCallback((action: Promise<unknown>) => {
    action.catch((error: Error) => setNotice(error.message.replace(/^.*Error: /, '')));
  }, []);

  const addFiles = () => guard(window.xyth.pickFiles().then(received));
  const addFolder = () => guard(window.xyth.pickFolder().then(received));

  const applyLyrics = (id: string, result: LyricsResult) => setLyrics({ id, result });

  const importLrc = (path?: string) => {
    if (!currentId) return;
    guard(
      window.xyth.importLrc(currentId, path).then((result) => {
        if (!result) return;
        applyLyrics(currentId, result);
        setLyricsMode(true);
        setPanel(null);
      }),
    );
  };

  const setOffset = (offsetMs: number) => {
    if (!lyrics?.result?.doc) return;
    const doc = { ...lyrics.result.doc, userOffsetMs: offsetMs };
    setLyrics({ id: lyrics.id, result: { ...lyrics.result, doc } });
    guard(window.xyth.setLyricsOffset(lyrics.id, offsetMs));
  };

  const retryLyrics = () => {
    if (!currentId) return;
    guard(window.xyth.resetLyrics(currentId).then((result) => applyLyrics(currentId, result)));
  };

  const removeTracks = (ids: string[]) => {
    if (ids.length === snapshot.queue.length) player.clear();
    else ids.forEach((id) => player.remove(id));
    ids.forEach((id) => guard(window.xyth.removeTrack(id)));
  };

  const changeSettings = (next: Settings) => {
    setSettings(next);
    guard(window.xyth.saveSettings(next).then(() => setReload((n) => n + 1)));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === 'Escape') {
        if (panel) setPanel(null);
        else setLyricsMode(false);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 'o') {
          event.preventDefault();
          if (event.shiftKey) addFolder();
          else addFiles();
        }
        return;
      }
      if (event.altKey || target.closest('input:not([type="range"]), [role="dialog"]')) return;
      // A button reached with Tab keeps Space for itself; sliders keep their arrows.
      if (event.code === 'Space' ? target.closest('button') : target.closest('input')) return;
      if (event.code === 'Space') player.toggle();
      else if (event.key === 'ArrowRight') player.seek(player.time + 5);
      else if (event.key === 'ArrowLeft') player.seek(player.time - 5);
      else if (event.key === 'ArrowUp') player.setVolume(player.audio.volume + 0.05);
      else if (event.key === 'ArrowDown') player.setVolume(player.audio.volume - 0.05);
      else if (event.key.toLowerCase() === 'l') setLyricsMode((on) => !on);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Clicking a player control doesn't move focus to it, so Space still means play or pause.
  useEffect(() => {
    const keepFocus = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('.titlebar button, .deck button, .dock button, .lyrics button')) {
        event.preventDefault();
      }
    };
    window.addEventListener('mousedown', keepFocus);
    return () => window.removeEventListener('mousedown', keepFocus);
  }, []);

  // Files dragged in from the desktop. Dragging rows inside the queue is ignored here.
  useEffect(() => {
    const isFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
    const enter = (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      dragDepth.current++;
      setDragging(true);
    };
    const over = (event: DragEvent) => isFiles(event) && event.preventDefault();
    const leave = (event: DragEvent) => {
      if (!isFiles(event)) return;
      if (--dragDepth.current <= 0) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const paths = [...event.dataTransfer!.files].map((file) => window.xyth.pathForFile(file)).filter(Boolean);
      const lrc = paths.find((path) => path.toLowerCase().endsWith('.lrc'));
      if (lrc) {
        if (currentId) importLrc(lrc);
        else setNotice('Play a song first, then drop its .lrc file');
      }
      const rest = paths.filter((path) => !path.toLowerCase().endsWith('.lrc'));
      if (rest.length) guard(window.xyth.importPaths(rest).then(received));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  });

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const message = snapshot.error ?? notice;
  const lyricsResult = lyrics && lyrics.id === currentId ? lyrics.result : null;
  const empty = ready && snapshot.queue.length === 0;

  return (
    <div className={`app ${lyricsMode ? 'mode-lyrics' : 'mode-player'}`}>
      <div className="ambient" aria-hidden="true">
        {current?.artwork && <img key={current.artwork} src={artworkUrl(current.artwork)} alt="" />}
      </div>

      <header className="titlebar">
        <span className="wordmark">xyth</span>
        <nav aria-label="Library and window">
          <button className="icon-button minor" onClick={addFiles} aria-label="Add MP3 files" title="Add MP3 files (Ctrl+O)"><Icon.AddFile /></button>
          <button className="icon-button minor" onClick={addFolder} aria-label="Add folder" title="Add folder (Ctrl+Shift+O)"><Icon.AddFolder /></button>
          <button className="icon-button minor" onClick={() => setPanel('queue')} aria-label="Queue" title="Queue"><Icon.Queue /></button>
          <button className="icon-button minor" onClick={() => setPanel('sources')} aria-label="Sources" title="Sources"><Icon.Settings /></button>
          <span className="divider" />
          <button className="icon-button minor" onClick={() => window.xyth.windowControl('minimize')} aria-label="Minimize" title="Minimize"><Icon.Minimize /></button>
          <button className="icon-button minor" onClick={() => window.xyth.windowControl('maximize')} aria-label="Maximize" title="Maximize"><Icon.Maximize /></button>
          <button className="icon-button minor close" onClick={() => window.xyth.windowControl('close')} aria-label="Close window" title="Close"><Icon.Close /></button>
        </nav>
      </header>

      <main>
        <div className="view player-view" inert={lyricsMode}>
          {empty ? (
            <div className="welcome">
              <h1>Drop your MP3s here</h1>
              <p>Files or whole folders. Covers and synced lyrics are matched as you go.</p>
              <div className="actions">
                <button className="button primary" onClick={addFolder}>Add a folder</button>
                <button className="button" onClick={addFiles}>Add files</button>
              </div>
            </div>
          ) : (
            <div className="stage">
              <Artwork track={current} />
              <Glass className="deck" refract>
                <div className="now">
                  <button className="icon-button minor" disabled={!current} onClick={() => setPanel('artwork')}
                    aria-label="Find a cover" title="Find a cover"><Icon.Picture /></button>
                  <div className="titles">
                    <h1 title={current?.title}>{current?.title ?? 'Nothing playing'}</h1>
                    <p title={current?.album}>{current ? current.artist || 'Unknown artist' : 'Pick a song from the queue'}</p>
                  </div>
                  <button className="icon-button minor" disabled={!current} onClick={() => setLyricsMode(true)}
                    aria-label="Show lyrics" title="Show lyrics (L)"><Icon.Lyrics /></button>
                </div>
                <Timeline key={currentId} player={player} duration={snapshot.duration} />
                <Controls player={player} snapshot={snapshot} />
                <VolumeControl player={player} snapshot={snapshot} />
              </Glass>
            </div>
          )}
        </div>

        <div className="view lyrics-mode" inert={!lyricsMode}>
          <LyricsView player={player} visible={lyricsMode} loading={!!current && !lyricsResult} result={lyricsResult}
            onSearch={() => current && setPanel('lyrics')} onImport={() => importLrc()} onRetry={retryLyrics}
            onOffset={setOffset} />
          <Glass className="dock" refract>
            <button className="icon-button minor" onClick={() => setLyricsMode(false)} aria-label="Back to player" title="Back to player (Esc)"><Icon.Back /></button>
            <div className="titles">
              <h1>{current?.title ?? 'Nothing playing'}</h1>
              <p>{current?.artist}</p>
            </div>
            <Timeline key={currentId} player={player} duration={snapshot.duration} />
            <Controls player={player} snapshot={snapshot} compact />
          </Glass>
        </div>
      </main>

      <Frame player={player} playing={snapshot.playing} />

      {panel === 'queue' && <QueuePanel player={player} snapshot={snapshot} onClose={() => setPanel(null)} onRemove={removeTracks} />}
      {panel === 'artwork' && current && (
        <ArtworkPanel key={current.id} track={current} onClose={() => setPanel(null)}
          onChanged={(tracks: Track[]) => tracks.forEach((t) => player.update(t))} />
      )}
      {panel === 'lyrics' && current && (
        <LyricsPanel key={current.id} track={current} onClose={() => setPanel(null)} onImport={() => importLrc()}
          onChosen={(result) => applyLyrics(current.id, result)} />
      )}
      {panel === 'sources' && settings && (
        <SourcesPanel settings={settings} onClose={() => setPanel(null)} onChange={changeSettings} />
      )}

      {dragging && <div className="drop-overlay">Drop to add to the queue</div>}
      {message && (
        <div className="toast" role="alert">
          <span>{message}</span>
          <button className="icon-button minor" aria-label="Dismiss" onClick={() => { setNotice(null); player.dismissError(); }}>
            <Icon.Close />
          </button>
        </div>
      )}
    </div>
  );
}
