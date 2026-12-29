const { app, BrowserWindow, ipcMain, dialog, nativeTheme, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const isDev = !app.isPackaged;
let mainWindow = null;
const ptySessions = new Map();
let ptyIdCounter = 0;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b0f14',
    title: 'Finch Code',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDev && process.argv.includes('--devtools')) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Folder...', accelerator: 'CmdOrCtrl+O', click: () => mainWindow && mainWindow.webContents.send('menu:open-folder') },
        { label: 'Open File...', accelerator: 'CmdOrCtrl+P', click: () => mainWindow && mainWindow.webContents.send('menu:open-file') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => mainWindow && mainWindow.webContents.send('menu:save') },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Finch Code' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools', label: 'Toggle Developer Tools' },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Finch Code Website', click: () => shell.openExternal('https://finchcode.surge.sh') },
        { label: 'GitHub Repository', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code') },
        { label: 'Report an Issue', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code/issues') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- Dialogs / FS ----------
ipcMain.handle('dialog:openFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  return res.filePaths[0];
});

ipcMain.handle('dialog:openFile', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'] });
  if (res.canceled || !res.filePaths[0]) return null;
  return res.filePaths[0];
});

function safeReadDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const ignore = new Set(['node_modules', '.git', 'dist', '.cache', '.next', '__pycache__', '.DS_Store']);
  return entries
    .filter(e => !ignore.has(e.name))
    .map(e => ({
      name: e.name,
      path: path.join(dir, e.name),
      type: e.isDirectory() ? 'dir' : 'file',
    }))
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

ipcMain.handle('fs:readDir', async (_e, dirPath) => {
  try { return { ok: true, entries: safeReadDir(dirPath) }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 2 * 1024 * 1024) return { ok: false, error: 'File too large to open (2MB limit).' };
    const content = fs.readFileSync(filePath, 'utf8');
    return { ok: true, content, path: filePath };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:writeFile', async (_e, filePath, content) => {
  try {
    fs.writeFileSync(filePath, content, 'utf8');
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:getHome', async () => os.homedir());
ipcMain.handle('fs:platform', async () => process.platform);

ipcMain.handle('fs:stat', async (_e, p) => {
  try {
    const s = fs.statSync(p);
    return { ok: true, isDir: s.isDirectory(), isFile: s.isFile(), size: s.size };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ---------- Terminal (simple child_process fallback) ----------
// Uses a plain shell process for portability (node-pty optional).
ipcMain.handle('term:create', async (_e, cwd) => {
  const id = ++ptyIdCounter;
  const shellPath = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
  const proc = spawn(shellPath, [], {
    cwd: cwd || os.homedir(),
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  ptySessions.set(id, proc);

  const send = (channel, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, { id, data });
  };
  proc.stdout.on('data', d => send('term:data', d.toString('utf8')));
  proc.stderr.on('data', d => send('term:data', d.toString('utf8')));
  proc.on('close', (code) => {
    send('term:exit', String(code));
    ptySessions.delete(id);
  });
  // send initial prompt hint
  setTimeout(() => send('term:data', ''), 50);
  return { id };
});

ipcMain.handle('term:write', async (_e, { id, data }) => {
  const proc = ptySessions.get(id);
  if (proc && proc.stdin && !proc.killed) {
    try { proc.stdin.write(data); } catch (_) {}
  }
  return { ok: true };
});

ipcMain.handle('term:resize', async () => ({ ok: true })); // no-op for basic shell

ipcMain.handle('term:kill', async (_e, { id }) => {
  const proc = ptySessions.get(id);
  if (proc) {
    try { proc.kill(); } catch (_) {}
    ptySessions.delete(id);
  }
  return { ok: true };
});
