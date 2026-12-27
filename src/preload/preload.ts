import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { XythApi } from '../shared/api';
import type { Track } from '../shared/types';

const api: XythApi = {
  load: () => ipcRenderer.invoke('app:load'),
  saveState: (state) => ipcRenderer.send('state:save', state),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),

  pickFiles: () => ipcRenderer.invoke('library:pickFiles'),
  pickFolder: () => ipcRenderer.invoke('library:pickFolder'),
  importPaths: (paths) => ipcRenderer.invoke('library:import', paths),
  pathForFile: (file) => webUtils.getPathForFile(file),
  removeTrack: (id) => ipcRenderer.invoke('library:remove', id),
  onTrackUpdated: (listener) => {
    const handler = (_event: unknown, track: Track) => listener(track);
    ipcRenderer.on('track:updated', handler);
    return () => ipcRenderer.off('track:updated', handler);
  },

  getLyrics: (id) => ipcRenderer.invoke('lyrics:get', id),
  searchLyrics: (id, query) => ipcRenderer.invoke('lyrics:search', id, query),
  chooseLyrics: (id, key) => ipcRenderer.invoke('lyrics:choose', id, key),
  importLrc: (id, path) => ipcRenderer.invoke('lyrics:import', id, path),
  setLyricsOffset: (id, offset) => ipcRenderer.invoke('lyrics:offset', id, offset),
  resetLyrics: (id) => ipcRenderer.invoke('lyrics:reset', id),

  searchArtwork: (id, query) => ipcRenderer.invoke('artwork:search', id, query),
  chooseArtwork: (id, key, wholeAlbum) => ipcRenderer.invoke('artwork:choose', id, key, wholeAlbum),
  pickArtworkFile: (id, wholeAlbum) => ipcRenderer.invoke('artwork:file', id, wholeAlbum),

  openExternal: (url) => ipcRenderer.send('shell:open', url),
  windowControl: (action) => ipcRenderer.send('window:control', action),
};

contextBridge.exposeInMainWorld('xyth', api);
