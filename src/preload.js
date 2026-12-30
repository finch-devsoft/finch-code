'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('finch', {
  platform: () => ipcRenderer.invoke('fs:platform'),

  // Dialogs
  dialog: {
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
    chooseDir: (defaultPath) => ipcRenderer.invoke('dialog:chooseDir', defaultPath),
  },

  // Filesystem
  fs: {
    readDir: (dirPath) => ipcRenderer.invoke('fs:readDir', dirPath),
    readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
    writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
    stat: (p) => ipcRenderer.invoke('fs:stat', p),
    getHome: () => ipcRenderer.invoke('fs:getHome'),
    watch: (filePath) => ipcRenderer.invoke('fs:watch', filePath),
    unwatch: (filePath) => ipcRenderer.invoke('fs:unwatch', filePath),
    onFileChanged: (cb) => on('fs:file-changed', cb),
  },
  getHome: () => ipcRenderer.invoke('fs:getHome'),

  // Product identity, RAM, editability, cross-IDE launching
  product: {
    get: () => ipcRenderer.invoke('product:get'),
    list: () => ipcRenderer.invoke('product:list'),
    canEdit: (name) => ipcRenderer.invoke('product:canEdit', name),
    openInIde: (slug, targetPath) => ipcRenderer.invoke('product:openInIde', { slug, targetPath }),
  },

  // Terminal
  term: {
    exec: (cmd, cwd) => ipcRenderer.invoke('term:exec', { cmd, cwd }),
    execCapture: (cmd, cwd) => ipcRenderer.invoke('term:execCapture', { cmd, cwd }),
    openShell: (cwd) => ipcRenderer.invoke('term:openShell', { cwd }),
    write: (id, data) => ipcRenderer.invoke('term:write', { id, data }),
    kill: (id) => ipcRenderer.invoke('term:kill', { id }),
    onData: (cb) => on('term:data', cb),
    onExit: (cb) => on('term:exit', cb),
  },

  // AI (managed local Ollama + qwen2.5-coder:0.5b, env keys, server-side chat proxy)
  ai: {
    localStatus: () => ipcRenderer.invoke('ai:localStatus'),
    setupLocal: (model) => ipcRenderer.invoke('ai:setupLocal', { model: model || 'qwen2.5-coder:0.5b' }),
    pullModel: (model) => ipcRenderer.invoke('ai:pullModel', { model }),
    stopLocal: () => ipcRenderer.invoke('ai:stopLocal'),
    envKeys: () => ipcRenderer.invoke('ai:envKeys'),
    chat: (opts) => ipcRenderer.invoke('ai:chat', opts),
    onLocalEvent: (cb) => on('ai:local-event', cb),
  },

  // Encrypted API key storage (OS keychain via safeStorage)
  keys: {
    get: (provider) => ipcRenderer.invoke('keys:get', { provider }),
    set: (provider, key) => ipcRenderer.invoke('keys:set', { provider, key }),
  },

  // GitHub OAuth + repository browsing / editing
  gh: {
    status: () => ipcRenderer.invoke('gh:status'),
    loginToken: (token) => ipcRenderer.invoke('gh:loginToken', token),
    logout: () => ipcRenderer.invoke('gh:logout'),
    loginWeb: () => ipcRenderer.invoke('gh:loginWeb'),
    startDeviceFlow: (clientId, scope) => ipcRenderer.invoke('gh:startDeviceFlow', clientId, scope),
    pollDeviceFlow: (clientId, deviceCode) => ipcRenderer.invoke('gh:pollDeviceFlow', clientId, deviceCode),
    listRepos: (opts) => ipcRenderer.invoke('gh:listRepos', opts || {}),
    listOrgRepos: (org) => ipcRenderer.invoke('gh:listOrgRepos', org),
    getRepo: (owner, repo) => ipcRenderer.invoke('gh:getRepo', owner, repo),
    listBranches: (owner, repo) => ipcRenderer.invoke('gh:listBranches', owner, repo),
    getTree: (owner, repo, ref) => ipcRenderer.invoke('gh:getTree', owner, repo, ref),
    getFile: (owner, repo, p, ref) => ipcRenderer.invoke('gh:getFile', owner, repo, p, ref),
    putFile: (owner, repo, p, content, message, sha, branch) => ipcRenderer.invoke('gh:putFile', owner, repo, p, content, message, sha, branch),
    createBranch: (owner, repo, branch, from) => ipcRenderer.invoke('gh:createBranch', owner, repo, branch, from),
    cloneRepo: (owner, repo, parentDir, branch) => ipcRenderer.invoke('gh:cloneRepo', { owner, repo, parentDir, branch }),
    openUrl: (url) => ipcRenderer.invoke('gh:openUrl', url),
    onLoginEvent: (cb) => on('gh:login-event', cb),
    onCloneProgress: (cb) => on('gh:clone-progress', cb),
  },

  // Docker
  docker: {
    status: () => ipcRenderer.invoke('docker:status'),
    installSetup: (taskId) => ipcRenderer.invoke('docker:installSetup', { taskId }),
    action: (action, arg, taskId, cwd) => ipcRenderer.invoke('docker:action', { action, arg, taskId, cwd }),
    execCapture: (container, command, cwd, taskId) => ipcRenderer.invoke('docker:execCapture', { container, command, cwd, taskId }),
  },

  // Upgrades (works on macOS, Windows, Linux — including APT repo setup)
  upgrade: {
    run: (taskId) => ipcRenderer.invoke('upgrade:run', { taskId }),
    setupAptRepo: (taskId) => ipcRenderer.invoke('upgrade:setupAptRepo', { taskId }),
  },

  // Streaming background task output
  tasks: {
    onOutput: (cb) => on('task:output', cb),
  },

  shell: {
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },

  // Native menu events
  menu: {
    onOpenFolder: (cb) => on('menu:open-folder', () => cb()),
    onOpenFile: (cb) => on('menu:open-file', () => cb()),
    onSave: (cb) => on('menu:save', () => cb()),
    onToggleTerminal: (cb) => on('menu:toggle-terminal', () => cb()),
    onNewShell: (cb) => on('menu:new-shell', () => cb()),
    onOpenFamily: (cb) => on('menu:open-family', () => cb()),
    onOpenDocker: (cb) => on('menu:open-docker', () => cb()),
    onCheckUpdates: (cb) => on('menu:check-updates', () => cb()),
    onRunUpgrade: (cb) => on('menu:run-upgrade', () => cb()),
  },

  app: {
    onOpenPath: (cb) => on('app:open-path', (p) => cb(p)),
    version: () => ipcRenderer.invoke('app:version'),
    installInfo: () => ipcRenderer.invoke('app:getInstallInfo'),
  },
});
