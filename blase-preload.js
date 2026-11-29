// Bubble-Fenster: nur Zustand empfangen, Maus melden, Klicks zurueckgeben
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('blase', {
  an: (cb) => ipcRenderer.on('blase', (_e, z) => cb(z)),
  form: (r) => ipcRenderer.send('blase:form', r),
  klick: (a) => ipcRenderer.send('blase:klick', a),
});
