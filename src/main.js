const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const APP_ROOT = path.join(__dirname, '..');
const PRODUCTS_DIR = path.join(APP_ROOT, 'products');

function readJsonSafe(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

function resolveProduct() {
  // 1) packaged product.json in resources
  if (app.isPackaged && process.resourcesPath) {
    const pj = readJsonSafe(path.join(process.resourcesPath, 'product.json'));
    if (pj && pj.slug) return pj;
  }
  // 2) env FINCH_PRODUCT or --product=<slug> / --ide=<slug>
  let slug = process.env.FINCH_PRODUCT || null;
  for (const a of process.argv) {
    const m = a.match(/^--(?:product|ide)=(.+)$/);
    if (m) slug = m[1];
  }
  slug = slug || 'finch-code';
  const pj = readJsonSafe(path.join(PRODUCTS_DIR, `${slug}.json`));
  if (pj) return pj;
  return readJsonSafe(path.join(PRODUCTS_DIR, 'finch-code.json')) || {
    slug: 'finch-code', name: 'Finch Code IDE', shortName: 'Finch Code', tagline: 'AI-native IDE',
    languages: ['All'], extensions: ['*'], minRamGb: 1.5, accent: '#f28a2e', accent2: '#ff5e3a',
    features: { docker: true, dockerPanelFull: true, github: true },
  };
}

const PRODUCT = resolveProduct();
// Give each Finch IDE its own userData dir (separate windows/session/settings & single-instance lock),
// while ~/.finch-ai (Ollama binary + models) and GitHub tokens can be shared safely.
try {
  app.setName(PRODUCT.name);
  const perProductData = path.join(app.getPath('appData'), PRODUCT.name);
  fs.mkdirSync(perProductData, { recursive: true });
  app.setPath('userData', perProductData);
} catch (_) {}
let mainWindow = null;
const running = new Map(); // id -> { proc, kind }
const watchers = new Map(); // filePath -> fs.FSWatcher
let procId = 0;
let aiRuntime = null;
let githubClient = null;

function canEditName(name) {
  if (!name) return false;
  if (PRODUCT.slug === 'finch-code') return true;
  const base = String(name).split(/[\\/]/).pop();
  const lower = base.toLowerCase();
  const exts = PRODUCT.extensions || [];
  if (exts.includes('*')) return true;
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  const lowerExts = exts.map(e => String(e).toLowerCase());
  if (lowerExts.includes(lower)) return true;
  if (ext && lowerExts.includes(ext)) return true;
  if (Array.isArray(PRODUCT.extraNames) && PRODUCT.extraNames.map(n => String(n).toLowerCase()).includes(lower)) return true;
  if (Array.isArray(PRODUCT.prefixNames) && PRODUCT.prefixNames.some(p => lower.startsWith(String(p).toLowerCase()))) return true;
  // also .dockerfile suffix or docker-compose.yml handled by yaml already
  if (PRODUCT.slug === 'finch-docker' && lower.endsWith('.dockerfile')) return true;
  return false;
}

function getProductIconPath() {
  const packagedIcon = process.resourcesPath ? path.join(process.resourcesPath, 'product-icon.png') : null;
  if (packagedIcon && fs.existsSync(packagedIcon)) return packagedIcon;
  const devIcon = path.join(APP_ROOT, 'brandkits', PRODUCT.slug, 'icon.png');
  if (fs.existsSync(devIcon)) return devIcon;
  return path.join(APP_ROOT, 'assets', 'icon.png');
}

function getArgPath() {
  const args = process.argv.slice(app.isPackaged ? 1 : 2);
  const cleaned = args.filter(a => a && !a.startsWith('-') && !/^(?:finch-code|electron|default_app\.asar)$/i.test(path.basename(a)));
  // ignore app directory arg in dev (e.g. `electron .`)
  const nonDot = cleaned.find(a => a !== '.' && a !== '..');
  const pick = nonDot || (cleaned.includes('.') ? '.' : null) || (cleaned.includes('..') ? '..' : null);
  if (!pick) return null;
  try {
    const resolved = path.resolve(process.cwd(), pick);
    if (APP_ROOT && path.resolve(resolved) === APP_ROOT && !app.isPackaged) return null;
    return resolved;
  } catch (_) { return null; }
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: PRODUCT.bigApp ? 1440 : 1320,
    height: 900,
    minWidth: 920,
    minHeight: 600,
    backgroundColor: '#0b0f14',
    title: PRODUCT.name,
    icon: getProductIconPath(),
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

  mainWindow.loadFile(path.join(APP_ROOT, 'ui', 'index.html'));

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
        { label: 'Open File...', accelerator: 'CmdOrCtrl+Shift+O', click: () => mainWindow && mainWindow.webContents.send('menu:open-file') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => mainWindow && mainWindow.webContents.send('menu:save') },
        { type: 'separator' },
        { role: 'quit', label: `Quit ${PRODUCT.name}` },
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
        { label: 'New Interactive Shell Session', click: () => mainWindow && mainWindow.webContents.send('menu:new-shell') },
        { label: 'IDE Family & Downloads', click: () => mainWindow && mainWindow.webContents.send('menu:open-family') },
        { label: 'Docker Panel', click: () => mainWindow && mainWindow.webContents.send('menu:open-docker') },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Check for Updates', click: () => mainWindow && mainWindow.webContents.send('menu:check-updates') },
        { label: `Upgrade ${PRODUCT.name}`, click: () => mainWindow && mainWindow.webContents.send('menu:run-upgrade') },
        { type: 'separator' },
        { label: 'All Finch IDEs (JetBrains-style family)', click: () => shell.openExternal('https://finchdev.surge.sh/#family') },
        { label: 'Finch Code Website', click: () => shell.openExternal('https://finchdev.surge.sh') },
        { label: 'Documentation', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code#readme') },
        { label: 'Report an Issue', click: () => shell.openExternal('https://github.com/finch-devsoft/finch-code/issues') },
        { type: 'separator' },
        { label: `About ${PRODUCT.name}`, click: () => {
          const { dialog: d } = require('electron');
          const gb = (os.totalmem() / 1073741824).toFixed(1);
          d.showMessageBox(mainWindow, {
            type: 'info',
            title: `About ${PRODUCT.name}`,
            message: PRODUCT.name,
            detail: `Version ${app.getVersion()} — Finch IDE Family (JetBrains approach)\n${PRODUCT.tagline}\n\nLanguages: ${(PRODUCT.languages || []).join(', ')}\nMinimum total RAM: ${PRODUCT.minRamGb} GB (Detected total RAM: ${gb} GB)\n\nA fast, AI-native IDE by Finch Developer Software.\nFree forever for personal, educational, and commercial use.\n\n© 2026 Finch Developer Software.`,
          });
        }},
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  try { app.setName(PRODUCT.name); } catch (_) {}
  try { app.userAgentFallback = `${PRODUCT.name}/${app.getVersion()}`; } catch (_) {}
  try {
    const { createAiRuntime } = require('./ai-runtime');
    const sharedBase = path.join(os.homedir(), '.finch-ai');
    aiRuntime = createAiRuntime({
      userDataDir: sharedBase,
      sharedRoot: path.join(sharedBase, 'ollama'),
      modelsDir: path.join(sharedBase, 'models'),
      bundledDir: process.resourcesPath ? path.join(process.resourcesPath, 'bundled-ollama') : null,
      onEvent: (ev) => sendToRenderer('ai:local-event', ev),
    });
  } catch (e) { console.error('AI runtime init failed:', e.message); }
  try {
    const { createGitHubClient } = require('./github');
    const sharedFinchDir = path.join(os.homedir(), '.finch');
    fs.mkdirSync(sharedFinchDir, { recursive: true });
    githubClient = createGitHubClient({ userDataDir: sharedFinchDir });
  } catch (e) { console.error('GitHub client init failed:', e.message); }

  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  for (const [, w] of watchers) { try { w.close(); } catch (_) {} }
  watchers.clear();
  for (const [, entry] of running) { try { entry.proc.kill(); } catch (_) {} }
  running.clear();
  if (aiRuntime && typeof aiRuntime.stop === 'function') { try { aiRuntime.stop(); } catch (_) {} }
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

ipcMain.handle('dialog:chooseDir', async (_e, defaultPath) => {
  const res = await dialog.showOpenDialog(mainWindow, { defaultPath, properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  return res.filePaths[0];
});

const IGNORE = new Set(['node_modules', '.git', 'dist', '.cache', '.next', '__pycache__', '.DS_Store', '.idea']);

function safeReadDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter(e => e.name !== '.git')
    .map(e => ({
      name: e.name,
      path: path.join(dir, e.name),
      type: e.isDirectory() ? 'dir' : 'file',
      editable: e.isDirectory() ? true : canEditName(e.name),
    }))
    .sort((a, b) => (a.type !== b.type ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name)));
}

ipcMain.handle('fs:readDir', async (_e, dirPath) => {
  try { return { ok: true, entries: safeReadDir(dirPath) }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 4 * 1024 * 1024) return { ok: false, error: 'File too large to open (4MB limit).' };
    const content = fs.readFileSync(filePath, 'utf8');
    return { ok: true, content, path: filePath, editable: canEditName(filePath), mtimeMs: stat.mtimeMs };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:writeFile', async (_e, filePath, content) => {
  try {
    if (!canEditName(filePath)) {
      return { ok: false, readOnly: true, error: `${path.basename(filePath)} is view-only in ${PRODUCT.name} (it does not support editing this language). Open it in a matching Finch IDE to edit — changes stay synced in this folder.` };
    }
    fs.writeFileSync(filePath, content, 'utf8');
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Cross-IDE live sync: watch open files so edits saved in another Finch IDE appear automatically
ipcMain.handle('fs:watch', async (_e, filePath) => {
  try {
    if (watchers.has(filePath)) return { ok: true };
    let timer = null;
    const w = fs.watch(filePath, { persistent: false }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => sendToRenderer('fs:file-changed', { path: filePath }), 220);
    });
    w.on('error', () => { try { w.close(); } catch (_) {} watchers.delete(filePath); });
    watchers.set(filePath, w);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:unwatch', async (_e, filePath) => {
  const w = watchers.get(filePath);
  if (w) { try { w.close(); } catch (_) {} watchers.delete(filePath); }
  return { ok: true };
});

ipcMain.handle('fs:getHome', async () => os.homedir());
ipcMain.handle('fs:platform', async () => process.platform);
ipcMain.handle('app:version', async () => app.getVersion());
ipcMain.handle('app:getInstallInfo', async () => {
  return { version: app.getVersion(), platform: process.platform, arch: process.arch, packaged: app.isPackaged, execPath: process.execPath };
});
ipcMain.handle('shell:openExternal', async (_e, url) => {
  if (/^https?:\/\//i.test(String(url || ''))) { await shell.openExternal(String(url)); return { ok: true }; }
  return { ok: false, error: 'Only http(s) links allowed' };
});

ipcMain.handle('product:get', async () => {
  const totalMemGb = os.totalmem() / (1024 ** 3);
  let iconDataUrl = null;
  try {
    const candidates = [
      path.join(APP_ROOT, 'brandkits', PRODUCT.slug, 'icon-128.png'),
      process.resourcesPath ? path.join(process.resourcesPath, 'product-icon.png') : '',
      path.join(APP_ROOT, 'brandkits', PRODUCT.slug, 'icon.png'),
      path.join(APP_ROOT, 'assets', 'icon.png'),
    ].filter(Boolean);
    for (const p of candidates) {
      if (fs.existsSync(p)) { iconDataUrl = 'data:image/png;base64,' + fs.readFileSync(p).toString('base64'); break; }
    }
  } catch (_) {}
  return {
    product: { ...PRODUCT, iconDataUrl },
    ram: {
      totalGb: Math.round(totalMemGb * 100) / 100,
      freeGb: Math.round((os.freemem() / (1024 ** 3)) * 100) / 100,
      meetsMinimum: totalMemGb >= (PRODUCT.minRamGb || 1.0),
      minGb: PRODUCT.minRamGb || 1.0,
    },
    system: { platform: process.platform, arch: process.arch, cpus: (os.cpus() || []).length, release: os.release(), homedir: os.homedir() },
    canEditExtensions: PRODUCT.extensions,
    canEditFile: null,
  };
});

// Renderer helper: check editability of a file path/name by product rules (mirrors canEditName)
ipcMain.handle('product:canEdit', async (_e, name) => ({ editable: canEditName(String(name || '')) }));

ipcMain.handle('product:list', async () => {
  const cat = readJsonSafe(path.join(PRODUCTS_DIR, 'catalog.json'));
  const out = [];
  if (cat && Array.isArray(cat.products)) {
    for (const s of cat.products) {
      const p = readJsonSafe(path.join(PRODUCTS_DIR, `${s}.json`));
      if (p) out.push(p);
    }
  }
  return { catalog: cat, products: out };
});

ipcMain.handle('product:openInIde', async (_e, { slug, targetPath }) => {
  const info = targetPath || stateHome();
  const targetProd = readJsonSafe(path.join(PRODUCTS_DIR, `${slug}.json`)) || {};
  const execName = targetProd.executableName || slug;
  const prodName = targetProd.productName || targetProd.name || slug;
  const displayName = targetProd.name || slug;

  const trySpawn = (cmd, args) => new Promise((resolve) => {
    try {
      const p = spawn(cmd, args, { detached: true, stdio: 'ignore' });
      p.on('error', () => resolve(false));
      p.on('spawn', () => { p.unref(); resolve(true); });
      setTimeout(() => resolve(false), 2500);
    } catch (_) { resolve(false); }
  });

  if (process.platform === 'darwin') {
    for (const appName of [prodName, displayName]) {
      if (await trySpawn('open', ['-a', appName, info])) return { ok: true, launched: appName };
      const appPath = `/Applications/${appName}.app`;
      if (fs.existsSync(appPath) && await trySpawn('open', ['-a', appPath, info])) return { ok: true, launched: appPath };
    }
  } else if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const candidates = [
      path.join(local, 'Programs', prodName, `${prodName}.exe`),
      path.join(local, 'Programs', execName, `${execName}.exe`),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c) && await trySpawn(c, [info])) return { ok: true, launched: c };
    }
  }

  const cmds = [execName, slug];
  for (const c of cmds) {
    try {
      await execFileAsync(process.platform === 'win32' ? 'where' : 'which', [c], { timeout: 3000 });
      if (await trySpawn(c, [info])) return { ok: true, launched: c };
    } catch (_) {}
  }
  // Linux /opt fallback
  if (process.platform === 'linux') {
    for (const dir of [`/opt/${prodName}`, `/opt/${execName}`, `/opt/${slug}`]) {
      const bin = path.join(dir, execName);
      if (fs.existsSync(bin) && await trySpawn(bin, [info])) return { ok: true, launched: bin };
    }
  }
  return { ok: false, error: `${displayName} (${slug}) is not installed. Download it free from https://finchdev.surge.sh/#family` };
});
function stateHome() { return os.homedir(); }

ipcMain.handle('fs:stat', async (_e, p) => {
  try {
    const s = fs.statSync(p);
    return { ok: true, isDir: s.isDirectory(), isFile: s.isFile(), size: s.size, mtimeMs: s.mtimeMs, editable: canEditName(p) };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ---------- Terminal (streaming exec + interactive PTY shell sessions) ----------
function cleanEnv() {
  return { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

function spawnShellProcess(cmdOrNull, cwd, usePty) {
  const isWin = process.platform === 'win32';
  if (isWin) {
    const proc = cmdOrNull
      ? spawn('powershell.exe', ['-NoProfile', '-Command', cmdOrNull], { cwd: cwd || os.homedir(), env: cleanEnv() })
      : spawn('powershell.exe', ['-NoLogo'], { cwd: cwd || os.homedir(), env: cleanEnv() });
    return { proc, pty: false };
  }
  const sh = process.env.SHELL || '/bin/bash';
  if (usePty) {
    // Allocate a real PTY without native node-gyp modules using system `script`
    try {
      const inner = cmdOrNull ? `${sh} -lc ${JSON.stringify(cmdOrNull)}` : `${sh}`;
      const args = process.platform === 'darwin'
        ? ['-q', '/dev/null', '/bin/sh', '-c', inner]
        : ['-qec', inner, '/dev/null'];
      const proc = spawn('script', args, { cwd: cwd || os.homedir(), env: cleanEnv() });
      return { proc, pty: true };
    } catch (_) {}
  }
  const args = cmdOrNull ? ['-lc', cmdOrNull] : ['-i'];
  const proc = spawn(sh, args, { cwd: cwd || os.homedir(), env: cleanEnv() });
  return { proc, pty: false };
}

ipcMain.handle('term:exec', async (_e, { cmd, cwd }) => {
  const id = ++procId;
  const { proc, pty } = spawnShellProcess(cmd, cwd, true);
  running.set(id, { proc, pty });
  proc.stdout.on('data', d => sendToRenderer('term:data', { id, data: d.toString('utf8') }));
  proc.stderr.on('data', d => sendToRenderer('term:data', { id, data: d.toString('utf8') }));
  proc.on('close', (code) => { sendToRenderer('term:exit', { id, data: String(code ?? 0) }); running.delete(id); });
  proc.on('error', (err) => { sendToRenderer('term:data', { id, data: `\n${err.message}\n` }); sendToRenderer('term:exit', { id, data: '1' }); running.delete(id); });
  return { id };
});

ipcMain.handle('term:openShell', async (_e, { cwd }) => {
  const id = ++procId;
  const { proc, pty } = spawnShellProcess(null, cwd, true);
  running.set(id, { proc, pty });
  if (pty) {
    setTimeout(() => { try { proc.stdin.write("export PS1='finch❯ '\n"); } catch (_) {} }, 250);
  }
  proc.stdout.on('data', d => sendToRenderer('term:data', { id, data: d.toString('utf8') }));
  proc.stderr.on('data', d => sendToRenderer('term:data', { id, data: d.toString('utf8') }));
  proc.on('close', (code) => { sendToRenderer('term:exit', { id, data: String(code ?? 0) }); running.delete(id); });
  proc.on('error', (err) => { sendToRenderer('term:data', { id, data: `\n${err.message}\n` }); sendToRenderer('term:exit', { id, data: '1' }); running.delete(id); });
  return { id, pty };
});

ipcMain.handle('term:write', async (_e, { id, data }) => {
  const entry = running.get(id);
  if (!entry) return { ok: false, error: 'Process not running' };
  try { entry.proc.stdin.write(data); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('term:kill', async (_e, { id }) => {
  const entry = running.get(id);
  if (entry) {
    try { entry.proc.kill('SIGTERM'); } catch (_) {}
    setTimeout(() => { try { entry.proc.kill('SIGKILL'); } catch (_) {} }, 1500).unref();
    running.delete(id);
  }
  return { ok: true };
});

ipcMain.handle('term:execCapture', async (_e, { cmd, cwd }) => {
  const shellPath = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');
  const args = process.platform === 'win32' ? ['-NoProfile', '-Command', cmd] : ['-lc', cmd];
  return await new Promise((resolve) => {
    let out = ''; let err = '';
    let proc;
    try {
      proc = spawn(shellPath, args, { cwd: cwd || os.homedir(), env: cleanEnv() });
    } catch (e) {
      return resolve({ ok: false, code: 1, out: '', err: String(e.message || e), output: String(e.message || e) });
    }
    const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} }, 10 * 60 * 1000);
    proc.stdout.on('data', d => { out += d.toString('utf8'); if (out.length > 2_000_000) out = out.slice(-1_000_000); });
    proc.stderr.on('data', d => { err += d.toString('utf8'); if (err.length > 2_000_000) err = err.slice(-1_000_000); });
    proc.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, code: code ?? 0, out, err, output: (out + (err ? (out ? '\n' : '') + err : '')) }); });
    proc.on('error', (e) => { clearTimeout(t); resolve({ ok: false, code: 1, out, err: String(e.message || e), output: String(e.message || e) }); });
  });
});

// ---------- Local AI Runtime (Ollama + qwen2.5-coder:0.5b) ----------
ipcMain.handle('ai:localStatus', async () => {
  if (!aiRuntime) return { ok: false, error: 'AI runtime unavailable' };
  try { return { ok: true, status: await aiRuntime.status() }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ai:setupLocal', async (_e, { model } = {}) => {
  if (!aiRuntime) return { ok: false, error: 'AI runtime unavailable' };
  try {
    const m = model || 'qwen2.5-coder:0.5b';
    const res = await aiRuntime.setupDefaultModel(m);
    return { ok: res.ok !== false, ...res };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ai:pullModel', async (_e, { model }) => {
  if (!aiRuntime) return { ok: false, error: 'AI runtime unavailable' };
  try { return await aiRuntime.pullModel(model || 'qwen2.5-coder:0.5b'); }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ai:stopLocal', async () => {
  if (aiRuntime && aiRuntime.stop) aiRuntime.stop();
  return { ok: true };
});

// API keys from environment variables (so users can use shell-exported provider keys too!)
ipcMain.handle('ai:envKeys', async () => {
  const out = {};
  for (const k of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY']) {
    if (process.env[k]) out[k] = process.env[k];
  }
  return out;
});

// Server-side AI chat proxy — avoids CORS issues for Ollama/OpenAI/Anthropic/Gemini and never exposes keys to network page context
ipcMain.handle('ai:chat', async (_e, { provider, endpoint, apiKey, model, messages, maxTokens }) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180000);
  try {
    if (provider === 'ollama') {
      const base = (endpoint || 'http://127.0.0.1:11434').replace(/\/$/, '').replace('localhost', '127.0.0.1');
      const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || 'qwen2.5-coder:0.5b', messages, stream: false }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || `Ollama HTTP ${res.status}` };
      return { ok: true, text: (data.message && data.message.content) || data.response || '' };
    }
    if (provider === 'anthropic') {
      const base = (endpoint || 'https://api.anthropic.com').replace(/\/$/, '');
      const res = await fetch(`${base}/v1/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: model || 'claude-3-5-haiku-latest', max_tokens: maxTokens || 2048, messages }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: (data.error && data.error.message) || `Anthropic HTTP ${res.status}` };
      const text = Array.isArray(data.content) ? data.content.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
      return { ok: true, text };
    }
    if (provider === 'gemini') {
      const m = model || 'gemini-2.0-flash';
      const base = (endpoint || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
      const url = `${base}/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey || '')}`;
      const contents = (messages || []).map(msg => ({ role: msg.role === 'assistant' ? 'model' : 'user', parts: [{ text: msg.content }] }));
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: (data.error && data.error.message) || `Gemini HTTP ${res.status}` };
      const text = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || []).map(p => p.text || '').join('');
      return { ok: true, text };
    }
    // OpenAI-compatible / OpenRouter
    const defaultBase = provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : 'https://api.openai.com/v1';
    const base = (endpoint || defaultBase).replace(/\/$/, '');
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    if (provider === 'openrouter') { headers['HTTP-Referer'] = 'https://finchdev.surge.sh'; headers['X-Title'] = PRODUCT.name; }
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: model || (provider === 'openrouter' ? 'qwen/qwen-2.5-coder-7b-instruct' : 'gpt-4o-mini'), messages, temperature: 0.2 }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: (data.error && data.error.message) || `Provider HTTP ${res.status}` };
    return { ok: true, text: (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '' };
  } catch (err) {
    const msg = err && err.name === 'AbortError' ? 'AI request timed out after 180s.' : (err && err.message ? err.message : String(err));
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
});

// OS-encrypted API key storage via Electron safeStorage (macOS Keychain / Windows DPAPI / Linux libsecret)
function secretsFile() {
  const dir = path.join(os.homedir(), '.finch');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  return path.join(dir, 'api-keys.json');
}
function readSecretsMap() {
  try { return JSON.parse(fs.readFileSync(secretsFile(), 'utf8')); } catch (_) { return {}; }
}
function writeSecretsMap(obj) {
  try { fs.writeFileSync(secretsFile(), JSON.stringify(obj, null, 2), { mode: 0o600 }); return true; } catch (_) { return false; }
}
ipcMain.handle('keys:set', async (_e, { provider, key }) => {
  if (!provider) return { ok: false, error: 'Missing provider' };
  const map = readSecretsMap();
  if (!key) { delete map[provider]; writeSecretsMap(map); return { ok: true, removed: true }; }
  let encrypted = false;
  let stored = String(key);
  try {
    if (require('electron').safeStorage && require('electron').safeStorage.isEncryptionAvailable()) {
      stored = 'enc:' + require('electron').safeStorage.encryptString(String(key)).toString('base64');
      encrypted = true;
    }
  } catch (_) {}
  if (!encrypted) stored = 'plain:' + Buffer.from(String(key), 'utf8').toString('base64');
  map[provider] = stored;
  writeSecretsMap(map);
  return { ok: true, encrypted };
});
ipcMain.handle('keys:get', async (_e, { provider }) => {
  const map = readSecretsMap();
  const raw = map[provider];
  if (!raw) return { ok: true, key: '' };
  try {
    if (String(raw).startsWith('enc:')) {
      const buf = Buffer.from(String(raw).slice(4), 'base64');
      return { ok: true, key: require('electron').safeStorage.decryptString(buf) };
    }
    if (String(raw).startsWith('plain:')) return { ok: true, key: Buffer.from(String(raw).slice(6), 'base64').toString('utf8') };
    return { ok: true, key: String(raw) };
  } catch (err) { return { ok: false, error: err.message || 'Cannot decrypt key' }; }
});

// ---------- GitHub OAuth + API (view repos, edit remote files, push commits) ----------
function ghWrap(fn) {
  return async (_e, ...args) => {
    if (!githubClient) return { ok: false, error: 'GitHub client unavailable' };
    try {
      const data = await fn(...args);
      // Pass through results that already carry an explicit `ok` boolean (login/poll/branch results)
      if (data && typeof data === 'object' && !Array.isArray(data) && typeof data.ok === 'boolean') return data;
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  };
}

ipcMain.handle('gh:status', ghWrap(() => githubClient.getStatus()));
ipcMain.handle('gh:loginToken', ghWrap((token) => githubClient.loginWithToken(token)));
ipcMain.handle('gh:logout', ghWrap(() => githubClient.logout()));
ipcMain.handle('gh:listRepos', ghWrap((opts) => githubClient.listRepos(opts)));
ipcMain.handle('gh:listOrgRepos', ghWrap((org) => githubClient.listOrgRepos(org)));
ipcMain.handle('gh:getRepo', ghWrap((owner, repo) => githubClient.getRepo(owner, repo)));
ipcMain.handle('gh:listBranches', ghWrap((owner, repo) => githubClient.listBranches(owner, repo)));
ipcMain.handle('gh:getTree', ghWrap((owner, repo, ref) => githubClient.getTree(owner, repo, ref)));
ipcMain.handle('gh:getFile', ghWrap((owner, repo, p, ref) => githubClient.getFile(owner, repo, p, ref)));
ipcMain.handle('gh:putFile', ghWrap((owner, repo, p, content, message, sha, branch) => githubClient.putFile(owner, repo, p, content, message, sha, branch)));
ipcMain.handle('gh:createBranch', ghWrap((owner, repo, branch, from) => githubClient.createBranch(owner, repo, branch, from)));

ipcMain.handle('gh:startDeviceFlow', ghWrap((clientId, scope) => githubClient.startDeviceFlow(clientId, scope)));
ipcMain.handle('gh:pollDeviceFlow', ghWrap((clientId, deviceCode) => githubClient.pollDeviceFlow(clientId, deviceCode)));

// OAuth web flow via GitHub CLI (`gh auth login --web`) — real OAuth, no client secret required in app
function runCmdCapture(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let out = '';
    let p;
    try { p = spawn(cmd, args, { env: cleanEnv() }); } catch (e) { return resolve({ ok: false, code: 1, out: String(e.message || e) }); }
    const t = setTimeout(() => { try { p.kill(); } catch (_) {} }, timeoutMs);
    p.stdout.on('data', d => { out += d.toString(); });
    p.stderr.on('data', d => { out += d.toString(); });
    p.on('close', code => { clearTimeout(t); resolve({ ok: code === 0, code: code ?? 1, out }); });
    p.on('error', e => { clearTimeout(t); resolve({ ok: false, code: 1, out: String(e.message || e) }); });
  });
}

ipcMain.handle('gh:loginWeb', async () => {
  // 1) Fast path: gh already authenticated
  const st = await runCmdCapture('gh', ['auth', 'status', '--hostname', 'github.com'], 10000);
  if (st.ok) {
    const tk = await runCmdCapture('gh', ['auth', 'token'], 10000);
    const token = (tk.out || '').trim().split(/\s+/)[0];
    if (tk.ok && token) {
      const r = await githubClient.loginWithToken(token);
      if (r && r.ok) { sendToRenderer('gh:login-event', { type: 'done', ok: true }); return { ...r, via: 'gh-existing' }; }
    }
  }

  // 2) Full OAuth web flow in a PTY so `gh` opens the browser and gets Enter presses
  return await new Promise((resolve) => {
    const shCmd = 'gh auth login --hostname github.com --git-protocol https --web';
    let proc;
    try {
      if (process.platform === 'win32') {
        proc = spawn('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], { env: cleanEnv() });
      } else if (process.platform === 'darwin') {
        proc = spawn('script', ['-q', '/dev/null', 'gh', 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], { env: cleanEnv() });
      } else {
        proc = spawn('script', ['-qec', shCmd, '/dev/null'], { env: cleanEnv() });
      }
    } catch (e) {
      return resolve({ ok: false, error: 'GitHub CLI (gh) not found. Install gh from https://cli.github.com, paste a token, or use Device Flow. (' + (e.message || e) + ')' });
    }

    let all = '';
    let clean = '';
    let pressedEnter = false;
    let answeredGit = false;
    let openedBrowser = false;
    let settled = false;

    const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*(\x07|\x1b\\)|\r/g, '');

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGTERM'); } catch (_) {}
      resolve({ ok: false, error: 'GitHub OAuth timed out after 240s. You can paste a Personal Access Token in the GitHub panel instead.', output: clean.slice(-1500) });
    }, 240000);

    const onChunk = (buf) => {
      const text = buf.toString('utf8');
      all += text;
      const c = stripAnsi(text);
      clean += c;
      if (clean.length > 20000) clean = clean.slice(-10000);
      sendToRenderer('gh:login-event', { type: 'output', text: c });

      if (!pressedEnter && /press enter/i.test(clean)) {
        pressedEnter = true;
        setTimeout(() => { try { proc.stdin.write('\n'); } catch (_) {} }, 350);
      }
      if (!answeredGit && /authenticate git with your github credentials/i.test(clean)) {
        answeredGit = true;
        setTimeout(() => { try { proc.stdin.write('\n'); } catch (_) {} }, 300);
      }
      const m = clean.match(/\b([0-9A-F]{4}-[0-9A-F]{4})\b/i);
      if (m && !openedBrowser) {
        openedBrowser = true;
        const userCode = m[1].toUpperCase();
        sendToRenderer('gh:login-event', { type: 'code', userCode, url: 'https://github.com/login/device' });
        shell.openExternal('https://github.com/login/device');
      }
    };

    proc.stdout.on('data', onChunk);
    proc.stderr.on('data', onChunk);
    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: `Could not start gh (${err.message}). Install GitHub CLI or paste a token in the GitHub panel.` });
    });
    proc.on('close', async (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        return resolve({ ok: false, error: `GitHub OAuth did not complete (exit ${code}).`, output: clean.slice(-1200) });
      }
      const tk = await runCmdCapture('gh', ['auth', 'token'], 10000);
      const token = (tk.out || '').trim().split(/\s+/)[0];
      if (!token) return resolve({ ok: false, error: 'Signed into gh, but could not read OAuth token.' });
      const r = await githubClient.loginWithToken(token);
      sendToRenderer('gh:login-event', { type: 'done', ok: !!(r && r.ok) });
      resolve(r && r.ok ? { ...r, via: 'gh-oauth-web' } : { ok: false, error: 'Token validation failed after OAuth.' });
    });
  });
});

// Clone repository locally using gh (if present) or git with Bearer header so token isn't saved into remote URL
ipcMain.handle('gh:cloneRepo', async (_e, { owner, repo, parentDir, branch }) => {
  const destParent = parentDir || os.homedir();
  try { fs.mkdirSync(destParent, { recursive: true }); } catch (_) {}
  const dest = path.join(destParent, repo);
  return await new Promise((resolve) => {
    const token = githubClient ? githubClient.getAuthToken() : null;
    let proc;
    const gitArgs = branch
      ? ['-c', 'credential.helper=', 'clone', '--branch', branch, `https://github.com/${owner}/${repo}.git`, dest]
      : ['-c', 'credential.helper=', 'clone', `https://github.com/${owner}/${repo}.git`, dest];
    if (token) gitArgs.unshift('-c', `http.https://github.com/.extraheader=AUTHORIZATION: bearer ${token}`);
    proc = spawn('git', gitArgs, { cwd: destParent, env: cleanEnv() });
    let out = '';
    proc.stdout.on('data', d => { out += d.toString('utf8'); sendToRenderer('gh:clone-progress', out.slice(-500)); });
    proc.stderr.on('data', d => { out += d.toString('utf8'); sendToRenderer('gh:clone-progress', out.slice(-500)); });
    proc.on('close', (code) => {
      if (code === 0) resolve({ ok: true, path: dest, output: out });
      else resolve({ ok: false, error: out || `git clone exited with code ${code}` });
    });
    proc.on('error', (err) => resolve({ ok: false, error: err.message }));
  });
});

// Open a repo in browser
ipcMain.handle('gh:openUrl', async (_e, url) => { await shell.openExternal(String(url)); return { ok: true }; });

// ---------- Docker integration (docker.sh on any platform) ----------
ipcMain.handle('docker:status', async () => {
  const run = async (cmd) => new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const p = spawn(isWin ? 'powershell.exe' : '/bin/sh', isWin ? ['-NoProfile', '-Command', cmd] : ['-lc', cmd], { env: cleanEnv() });
    let out = '';
    p.stdout.on('data', d => out += d.toString());
    p.stderr.on('data', d => out += d.toString());
    p.on('close', code => resolve({ code: code ?? 0, out }));
    p.on('error', e => resolve({ code: 1, out: String(e.message || e) }));
  });
  const ver = await run('docker --version');
  const info = await run('docker info --format "{{.ServerVersion}}"');
  const ps = await run('docker ps --format "{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}"');
  const images = await run('docker images --format "{{.Repository}}:{{.Tag}}|{{.Size}}"');
  return {
    installed: ver.code === 0,
    running: info.code === 0,
    version: ver.out.trim().split('\n')[0],
    serverVersion: info.out.trim().split('\n')[0],
    containers: ps.out.trim() ? ps.out.trim().split('\n').map(l => { const [name, image, status, ports] = l.split('|'); return { name, image, status, ports }; }) : [],
    images: images.out.trim() ? images.out.trim().split('\n').slice(0, 40).map(l => { const [name, size] = l.split('|'); return { name, size }; }) : [],
  };
});

// Streams Docker / setup / upgrade commands to a live output panel via 'task:output'
function streamTask(taskId, cmd, cwd) {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const shellPath = isWin ? 'powershell.exe' : '/bin/bash';
    const args = isWin ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd] : ['-lc', cmd];
    const proc = spawn(shellPath, args, { cwd: cwd || os.homedir(), env: cleanEnv() });
    let full = '';
    const push = (chunk) => {
      const s = chunk.toString('utf8');
      full += s;
      if (full.length > 1_500_000) full = full.slice(-750_000);
      sendToRenderer('task:output', { taskId, data: s });
    };
    proc.stdout.on('data', push);
    proc.stderr.on('data', push);
    proc.on('close', code => resolve({ ok: code === 0, code: code ?? 0, output: full }));
    proc.on('error', err => resolve({ ok: false, code: 1, error: err.message, output: full + String(err.message || err) }));
  });
}

ipcMain.handle('docker:installSetup', async (_e, { taskId }) => {
  const id = taskId || `docker-setup-${Date.now()}`;
  const url = 'https://raw.githubusercontent.com/finch-devsoft/finch-code/main/docker.sh';
  const psUrl = 'https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/docker.ps1';
  const cmd = process.platform === 'win32'
    ? `irm ${psUrl} | iex`
    : `curl -fsSL ${url} -o /tmp/finch-docker-setup.sh && bash /tmp/finch-docker-setup.sh --yes --verify && rm -f /tmp/finch-docker-setup.sh`;
  return streamTask(id, cmd);
});

ipcMain.handle('docker:action', async (_e, { action, arg, taskId, cwd }) => {
  const id = taskId || `docker-${Date.now()}`;
  const helperUrl = 'https://raw.githubusercontent.com/finch-devsoft/finch-code/main/scripts/finch-docker.sh';
  if (process.platform === 'win32') {
    const ps1Url = 'https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/docker.ps1';
    const map = {
      ps: 'docker ps -a',
      composeUp: 'docker compose up -d',
      composeDown: 'docker compose down',
      pull: `docker pull ${JSON.stringify(String(arg || 'hello-world'))}`,
      start: `docker start ${JSON.stringify(String(arg || ''))}`,
      stop: `docker stop ${JSON.stringify(String(arg || ''))}`,
      restart: `docker restart ${JSON.stringify(String(arg || ''))}`,
      rm: `docker rm -f ${JSON.stringify(String(arg || ''))}`,
      logs: `docker logs --tail 150 ${JSON.stringify(String(arg || ''))}`,
      setupHelper: `New-Item -ItemType Directory -Force -Path "$HOME\\.local\\bin" | Out-Null; Invoke-WebRequest -UseBasicParsing ${ps1Url} -OutFile "$HOME\\.local\\bin\\finch-docker.ps1"`,
      runProject: `if (Test-Path .\\Dockerfile) { docker build -t finch-project .; docker run --rm -it -v \${PWD}:/workspace -w /workspace finch-project } else { docker run --rm -it -v \${PWD}:/workspace -w /workspace ubuntu:24.04 bash }`,
    };
    const c = map[action] || 'docker ps -a';
    return streamTask(id, c, cwd);
  }
  const map = {
    setupHelper: `mkdir -p "$HOME/.local/bin" && curl -fsSL ${helperUrl} -o "$HOME/.local/bin/finch-docker" && chmod +x "$HOME/.local/bin/finch-docker"`,
    runProject: `"$HOME/.local/bin/finch-docker" run-project ${JSON.stringify(String(arg || 'finch-code'))} ${JSON.stringify(cwd || os.homedir())}`,
    execContainer: `docker exec -it ${JSON.stringify(String(arg || ''))} sh`,
    start: `docker start ${JSON.stringify(String(arg || ''))}`,
    stop: `docker stop ${JSON.stringify(String(arg || ''))}`,
    restart: `docker restart ${JSON.stringify(String(arg || ''))}`,
    rm: `docker rm -f ${JSON.stringify(String(arg || ''))}`,
    logs: `docker logs --tail 150 ${JSON.stringify(String(arg || ''))}`,
    composeUp: `docker compose up -d`,
    composeDown: `docker compose down`,
    ps: `docker ps -a`,
  };
  return streamTask(id, map[action] || 'docker ps -a', cwd);
});

// Run project command inside a running container (non-interactive, captured output)
ipcMain.handle('docker:execCapture', async (_e, { container, command, cwd, taskId }) => {
  const safeC = String(container || '').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!safeC) return { ok: false, code: 1, output: 'Invalid container name' };
  return streamTask(taskId || `exec-${Date.now()}`, `docker exec ${safeC} sh -c ${JSON.stringify(String(command || 'ls -la'))}`, cwd);
});

// ---------- Upgrades (any OS) ----------
ipcMain.handle('upgrade:run', async (_e, { taskId }) => {
  const id = taskId || `upgrade-${Date.now()}`;
  const branchRaw = 'https://raw.githubusercontent.com/finch-devsoft/finch-code/main';
  const slug = PRODUCT.slug || 'finch-code';
  const aptPkg = (PRODUCT.aptPackage || slug).replace(/[^a-z0-9.+-]/gi, '');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  let cmd = '';
  if (process.platform === 'darwin') {
    cmd = `if command -v brew >/dev/null 2>&1 && brew list --cask ${slug} >/dev/null 2>&1; then brew upgrade --cask ${slug} || brew upgrade --cask --greedy ${slug} || true; fi; if ! (command -v brew >/dev/null 2>&1 && brew list --cask ${slug} >/dev/null 2>&1); then curl -fsSL ${branchRaw}/mac-dl/install.sh | bash -s -- ${slug}; fi`;
  } else if (process.platform === 'win32') {
    cmd = `irm ${branchRaw}/windows-dl/upgrade.ps1 | iex`;
  } else {
    // Linux: prefer real APT repository (so `sudo apt upgrade` keeps upgrading Finch!) or latest .deb
    cmd = [
      `if [ -f /etc/apt/sources.list.d/finch-code.list ] && command -v apt-get >/dev/null 2>&1; then`,
      `  sudo apt-get update && (sudo apt-get install -y --only-upgrade ${aptPkg} || sudo apt-get install -y ${aptPkg})`,
      `elif command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then`,
      `  URL=$(curl -fsSL https://api.github.com/repos/finch-devsoft/finch-code/releases/latest | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep -i "${slug}-" | grep -i linux | grep -i "${arch}" | grep '\\.deb$' | head -n1);`,
      `  if [ -n "$URL" ]; then TMPD=$(mktemp -d) && curl -fL "$URL" -o "$TMPD/${slug}.deb" && sudo apt-get install -y "$TMPD/${slug}.deb" && rm -rf "$TMPD"; else curl -fsSL ${branchRaw}/linux-dl/install.sh | bash -s -- ${slug}; fi`,
      `else curl -fsSL ${branchRaw}/linux-dl/install.sh | bash -s -- ${slug}; fi`,
    ].join('\n');
  }
  return streamTask(id, cmd);
});

ipcMain.handle('upgrade:setupAptRepo', async (_e, { taskId }) => {
  const id = taskId || `apt-setup-${Date.now()}`;
  const cmd = `curl -fsSL https://finch-devsoft.github.io/finch-apt/setup.sh | sudo bash`;
  return streamTask(id, cmd);
});

// Single-instance lock so `finch .` opens cleanly
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const paths = argv.filter(a => a && !a.startsWith('-') && path.isAbsolute(a));
      if (paths[0]) mainWindow.webContents.send('app:open-path', paths[0]);
    }
  });
}
