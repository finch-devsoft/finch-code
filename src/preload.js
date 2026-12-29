const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('finch', {
  platform: () => ipcRenderer.invoke('fs:platform'),
  getHome: () => ipcRenderer.invoke('fs:getHome'),
  dialog: {
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
  },
  fs: {
    readDir: (dirPath) => ipcRenderer.invoke('fs:readDir', dirPath),
    readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
    writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
    stat: (p) => ipcRenderer.invoke('fs:stat', p),
  },
  term: {
    create: (cwd) => ipcRenderer.invoke('term:create', cwd),
    write: (id, data) => ipcRenderer.invoke('term:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.invoke('term:resize', { id, cols, rows }),
    kill: (id) => ipcRenderer.invoke('term:kill', { id }),
    onData: (cb) => {
      const handler = (_e, payload) => cb(payload);
      ipcRenderer.on('term:data', handler);
      return () => ipcRenderer.removeListener('term:data', handler);
    },
    onExit: (cb) => {
      const handler = (_e, payload) => cb(payload);
      ipcRenderer.on('term:exit', handler);
      return () => ipcRenderer.removeListener('term:exit', handler);
    },
  },
  menu: {
    onOpenFolder: (cb) => { const h = () => cb(); ipcRenderer.on('menu:open-folder', h); return () => ipcRenderer.removeListener('menu:open-folder', h); },
    onOpenFile: (cb) => { const h = () => cb(); ipcRenderer.on('menu:open-file', h); return () => ipcRenderer.removeListener('menu:open-file', h); },
    onSave: (cb) => { const h = () => cb(); ipcRenderer.on('menu:save', h); return () => ipcRenderer.removeListener('menu:save', h); },
  },
});
