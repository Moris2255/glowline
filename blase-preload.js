// Bubble-Fenster: nur Zustand empfangen, Maus melden, Klicks zurueckgeben
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('blase', {
  an: (cb) => ipcRenderer.on('blase', (_e, z) => cb(z)),
  maus: (an) => ipcRenderer.send('blase:maus', !!an),
  klick: (a) => ipcRenderer.send('blase:klick', a),
});
