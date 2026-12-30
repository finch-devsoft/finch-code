const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const isDev = !app.isPackaged;
let mainWindow = null;
const running = new Map();
let procId = 0;
let pendingOpenPath = null;

function getArgPath() {
  const args = process.argv.slice(app.isPackaged ? 1 : 2);
  // ignore electron/dev flags
  const candidate = args.find(a => a && !a.startsWith('-') && a !== '.' && a !== '..');
  const dot = args.find(a => a === '.' || a === '..');
  const pick = candidate || dot;
  if (!pick) return null;
  try { return path.resolve(process.cwd(), pick); } catch { return null; }
}


function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b0f14',
    title: 'Finch Code',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: false,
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
    const argPath = getArgPath();
    if (argPath && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:open-path', argPath);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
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
      label: 'Terminal',
      submenu: [
        { label: 'Toggle Terminal', accelerator: 'CmdOrCtrl+`', click: () => mainWindow && mainWindow.webContents.send('menu:toggle-terminal') },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Finch Code Website', click: () => shell.openExternal('https://finchcode.surge.sh') },
        { label: 'Documentation', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code#readme') },
        { label: 'Report an Issue', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code/issues') },
        { type: 'separator' },
        { label: 'About Finch Code', click: () => {
          const { dialog: d } = require('electron');
          d.showMessageBox(mainWindow, {
            type: 'info',
            title: 'About Finch Code',
            message: 'Finch Code',
            detail: 'Version 1.0.0\n\nA fast, AI-native IDE by Finch Developer Software.\n\nFree forever for personal, educational, and commercial use.\n\n© 2026 Finch Developer Software. All rights reserved.',
          });
        }}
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

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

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

const IGNORE = new Set(['node_modules', '.git', 'dist', '.cache', '.next', '__pycache__', '.DS_Store', '.idea', '.vscode']);

function safeReadDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter(e => !IGNORE.has(e.name))
    .map(e => ({ name: e.name, path: path.join(dir, e.name), type: e.isDirectory() ? 'dir' : 'file' }))
    .sort((a, b) => (a.type !== b.type ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name)));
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
  try { fs.writeFileSync(filePath, content, 'utf8'); return { ok: true }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:getHome', async () => os.homedir());
ipcMain.handle('fs:platform', async () => process.platform);

ipcMain.handle('fs:stat', async (_e, p) => {
  try { const s = fs.statSync(p); return { ok: true, isDir: s.isDirectory(), isFile: s.isFile(), size: s.size }; }
  catch (err) { return { ok: false, error: err.message }; }
});

// ---------- Terminal (one-shot command exec, streaming) ----------
ipcMain.handle('term:exec', async (_e, { cmd, cwd }) => {
  const id = ++procId;
  const shellPath = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');
  const args = process.platform === 'win32' ? ['-Command', cmd] : ['-lc', cmd];
  const proc = spawn(shellPath, args, {
    cwd: cwd || os.homedir(),
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  running.set(id, proc);

  const send = (channel, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, { id, data });
  };
  proc.stdout.on('data', d => send('term:data', d.toString('utf8')));
  proc.stderr.on('data', d => send('term:data', d.toString('utf8')));
  proc.on('close', (code) => {
    send('term:exit', String(code ?? 0));
    running.delete(id);
  });
  proc.on('error', (err) => {
    send('term:data', `\n${err.message}\n`);
    send('term:exit', '1');
    running.delete(id);
  });
  return { id };
});

ipcMain.handle('term:kill', async (_e, { id }) => {
  const proc = running.get(id);
  if (proc) { try { proc.kill(); } catch (_) {} running.delete(id); }
  return { ok: true };
});

ipcMain.handle('term:execCapture', async (_e, { cmd, cwd }) => {
  const shellPath = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');
  const args = process.platform === 'win32' ? ['-Command', cmd] : ['-lc', cmd];
  return await new Promise((resolve) => {
    const proc = spawn(shellPath, args, { cwd: cwd || os.homedir(), env: { ...process.env } });
    let out = ''; let err = '';
    proc.stdout.on('data', d => out += d.toString('utf8'));
    proc.stderr.on('data', d => err += d.toString('utf8'));
    proc.on('close', (code) => resolve({ ok: code === 0, code, out, err, output: (out + (err ? (out ? '\n' : '') + err : '')) }));
    proc.on('error', (e) => resolve({ ok: false, code: 1, out, err: String(e.message||e), output: String(e.message||e) }));
  });
});
