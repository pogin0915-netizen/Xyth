import { app, BrowserWindow, dialog, ipcMain, screen, session, shell } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { ImportResult, LyricsDoc, SearchQuery, Track } from '../shared/types';
import { ArtworkCache } from './artwork/cache';
import { ArtworkEngine, emptyArtworkData } from './artwork/engine';
import { deezer, itunes, musicbrainz } from './artwork/providers';
import { Http } from './http';
import { Library } from './library';
import { emptyLyricsData, LyricsEngine } from './lyrics/engine';
import { lrclib, netease } from './lyrics/providers';
import { registerMediaScheme, serveMedia } from './media';
import { readMetadata } from './metadata';
import { defaultSettings, defaultState, sanitizeSettings, sanitizeState } from './settings';
import { JsonStore } from './store';

// Tests and portable setups can point the app at their own data folder.
if (process.env.XYTH_USER_DATA) app.setPath('userData', process.env.XYTH_USER_DATA);

registerMediaScheme();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

let window: BrowserWindow | null = null;

function createWindow(bounds: JsonStore<WindowBounds>): void {
  const { maximized, ...size } = bounds.data;
  const reachable =
    size.x !== undefined &&
    size.y !== undefined &&
    screen.getAllDisplays().some(({ workArea: a }) =>
      size.x! < a.x + a.width - 80 && size.x! + size.width > a.x + 80 && size.y! >= a.y - 20 && size.y! < a.y + a.height - 40,
    );
  if (!reachable) {
    delete size.x;
    delete size.y;
  }
  window = new BrowserWindow({
    ...size,
    minWidth: 380,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: '#050505',
    title: 'Xyth',
    icon: join(__dirname, '../renderer/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (maximized) window.maximize();
  window.once('ready-to-show', () => window?.show());
  window.on('close', () => {
    if (!window) return;
    bounds.data = { ...window.getNormalBounds(), maximized: window.isMaximized() };
    bounds.flush();
  });
  window.on('closed', () => (window = null));
  // The window only ever shows the bundled page.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  void window.loadFile(join(__dirname, '../renderer/index.html'));
}

async function start(): Promise<void> {
  const data = app.getPath('userData');
  const bounds = new JsonStore<WindowBounds>(join(data, 'window.json'), { width: 1100, height: 780, maximized: false });
  const libraryStore = new JsonStore(join(data, 'library.json'), { tracks: [] as Track[] });
  const stateStore = new JsonStore(join(data, 'state.json'), defaultState());
  const region = app.getLocaleCountryCode();
  const settingsStore = new JsonStore(join(data, 'settings.json'), defaultSettings(region));
  settingsStore.data = sanitizeSettings(settingsStore.data, defaultSettings(region));
  const lyricsStore = new JsonStore(join(data, 'lyrics.json'), emptyLyricsData());
  const artworkStore = new JsonStore(join(data, 'artwork.json'), emptyArtworkData());

  const artworkDir = join(data, 'artwork');
  const cache = new ArtworkCache(artworkDir);
  const library = new Library(libraryStore, cache);
  const http = new Http((url, init) => globalThis.fetch(url, init));
  const settings = () => settingsStore.data;

  const lyrics = new LyricsEngine(lyricsStore, [lrclib(http), netease(http)], settings, async (track) =>
    (await readMetadata(track.path)).lyrics,
  );
  const artwork = new ArtworkEngine(
    artworkStore,
    cache,
    library,
    [itunes(http, () => settings().storeRegion), deezer(http), musicbrainz(http)],
    http,
    settings,
    (track) => window?.webContents.send('track:updated', track),
  );

  const stores = [libraryStore, stateStore, settingsStore, lyricsStore, artworkStore];
  app.on('before-quit', () => stores.forEach((store) => store.flush()));

  serveMedia(library, artworkDir);
  // Stops Chromium fetching spelling dictionaries: song titles are not prose.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);

  const need = (id: unknown): Track => {
    const track = library.get(String(id));
    if (!track) throw new Error('That song is no longer in the library');
    return track;
  };
  const query = (input: SearchQuery): SearchQuery => ({
    title: String(input?.title ?? '').slice(0, 200),
    artist: String(input?.artist ?? '').slice(0, 200),
    album: String(input?.album ?? '').slice(0, 200),
  });

  const importPaths = async (paths: string[]): Promise<ImportResult> => {
    const result = await library.import(paths.filter((p) => typeof p === 'string' && p));
    artwork.enqueue(result.added.filter((t) => !t.artwork).map((t) => t.id));
    return result;
  };

  const pick = async (properties: Electron.OpenDialogOptions['properties']) => {
    const chosen = await dialog.showOpenDialog(window!, {
      properties,
      filters: [{ name: 'MP3 audio', extensions: ['mp3'] }],
    });
    return chosen.canceled ? null : importPaths(chosen.filePaths);
  };

  ipcMain.handle('app:load', () => {
    // Retry covers that were still missing when the app last closed.
    artwork.enqueue(library.tracks.filter((t) => !t.artwork).map((t) => t.id));
    return {
      tracks: library.tracks,
      state: sanitizeState(stateStore.data),
      settings: settings(),
      platform: process.platform,
    };
  });
  ipcMain.on('state:save', (_event, state) => {
    stateStore.data = sanitizeState(state);
    stateStore.save();
  });
  ipcMain.handle('settings:save', (_event, input) => {
    settingsStore.data = sanitizeSettings(input, settings());
    // A newly enabled source deserves another look at earlier misses.
    lyricsStore.data.misses = {};
    artworkStore.data.misses = {};
    settingsStore.save();
    lyricsStore.save();
    artworkStore.save();
    artwork.enqueue(library.tracks.filter((t) => !t.artwork).map((t) => t.id));
    return settingsStore.data;
  });

  ipcMain.handle('library:pickFiles', () => pick(['openFile', 'multiSelections']));
  ipcMain.handle('library:pickFolder', () => pick(['openDirectory', 'multiSelections']));
  ipcMain.handle('library:import', (_event, paths: string[]) => importPaths(Array.isArray(paths) ? paths : []));
  ipcMain.handle('library:remove', (_event, id) => library.remove(String(id)));

  ipcMain.handle('lyrics:get', (_event, id) => lyrics.get(need(id)));
  ipcMain.handle('lyrics:search', (_event, id, q) => lyrics.search(need(id), query(q)));
  ipcMain.handle('lyrics:choose', (_event, id, key) => lyrics.choose(need(id), String(key)));
  ipcMain.handle('lyrics:import', async (_event, id, path?: string) => {
    const track = need(id);
    let file = path;
    if (!file) {
      const chosen = await dialog.showOpenDialog(window!, {
        properties: ['openFile'],
        filters: [{ name: 'LRC lyrics', extensions: ['lrc'] }],
      });
      if (chosen.canceled) return null;
      file = chosen.filePaths[0]!;
    }
    if (extname(file).toLowerCase() !== '.lrc') throw new Error('Choose a .lrc file');
    return lyrics.importFile(track, file);
  });
  ipcMain.handle('lyrics:offset', async (_event, id, offsetMs) => {
    const track = need(id);
    const current: LyricsDoc | null = (await lyrics.get(track)).doc;
    lyrics.setOffset(track, Number(offsetMs) || 0, current);
  });
  ipcMain.handle('lyrics:reset', (_event, id) => lyrics.reset(need(id)));

  ipcMain.handle('artwork:search', (_event, id, q) => artwork.search(need(id), query(q)));
  ipcMain.handle('artwork:choose', (_event, id, key, wholeAlbum) => artwork.choose(need(id), String(key), !!wholeAlbum));
  ipcMain.handle('artwork:file', async (_event, id, wholeAlbum) => {
    const track = need(id);
    const chosen = await dialog.showOpenDialog(window!, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }],
    });
    if (chosen.canceled) return null;
    const file = chosen.filePaths[0]!;
    if ((await stat(file)).size > 20 * 1024 * 1024) throw new Error('Image is larger than 20 MB');
    return artwork.chooseFile(track, await readFile(file), !!wholeAlbum);
  });

  ipcMain.on('shell:open', (_event, url) => {
    if (typeof url === 'string' && url.startsWith('https://')) void shell.openExternal(url);
  });
  ipcMain.on('window:control', (_event, action) => {
    if (action === 'minimize') window?.minimize();
    else if (action === 'close') window?.close();
    else if (action === 'maximize') {
      if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
    }
  });

  createWindow(bounds);
  app.on('activate', () => {
    if (!window) createWindow(bounds);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  void app.whenReady().then(start);
}
