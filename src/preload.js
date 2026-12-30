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
    exec: (cmd, cwd) => ipcRenderer.invoke('term:exec', { cmd, cwd }),
    execCapture: (cmd, cwd) => ipcRenderer.invoke('term:execCapture', { cmd, cwd }),
    kill: (id) => ipcRenderer.invoke('term:kill', { id }),
    onData: (cb) => { const h = (_e, payload) => cb(payload); ipcRenderer.on('term:data', h); return () => ipcRenderer.removeListener('term:data', h); },
    onExit: (cb) => { const h = (_e, payload) => cb(payload); ipcRenderer.on('term:exit', h); return () => ipcRenderer.removeListener('term:exit', h); },
  },
  menu: {
    onOpenFolder: (cb) => { const h = () => cb(); ipcRenderer.on('menu:open-folder', h); return () => ipcRenderer.removeListener('menu:open-folder', h); },
    onOpenFile: (cb) => { const h = () => cb(); ipcRenderer.on('menu:open-file', h); return () => ipcRenderer.removeListener('menu:open-file', h); },
    onSave: (cb) => { const h = () => cb(); ipcRenderer.on('menu:save', h); return () => ipcRenderer.removeListener('menu:save', h); },
    onToggleTerminal: (cb) => { const h = () => cb(); ipcRenderer.on('menu:toggle-terminal', h); return () => ipcRenderer.removeListener('menu:toggle-terminal', h); },
  },
  app: {
    onOpenPath: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('app:open-path', h); return () => ipcRenderer.removeListener('app:open-path', h); },
  },
});
