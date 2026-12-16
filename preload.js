'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { pathToFileURL } = require('url');

const api = {
  toOutput: (targets, msg) => ipcRenderer.send('to-output', targets, msg),
  toControl: msg => ipcRenderer.send('to-control', msg),
  gpuLost: () => ipcRenderer.send('output-gpu-lost'),
  toStage: msg => ipcRenderer.send('to-stage', msg),
  peerSend: msg => ipcRenderer.send('peer-send', msg),
  mapLive: m => ipcRenderer.send('mapping-live', m),
  mapSave: () => ipcRenderer.send('mapping-save'),
  remoteState: s => ipcRenderer.send('remote-state', s),
  onCmd: cb => ipcRenderer.on('cmd', (_e, m) => cb(m)),
  onStatus: cb => ipcRenderer.on('status', (_e, m) => cb(m)),
  setDirty: v => ipcRenderer.send('set-dirty', v),
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  fileUrl: p => pathToFileURL(p).href,
  pathForFile: f => webUtils.getPathForFile(f)
};

// La régie est isolée ; les fenêtres de sortie (contenu local uniquement) ont accès à Node pour piloter ffmpeg
if (process.contextIsolated) contextBridge.exposeInMainWorld('api', api);
else window.api = api;
