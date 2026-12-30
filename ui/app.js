(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const hasFinch = () => !!(window.finch && window.finch.fs);
  const GH_RELEASES_PAGE = 'https://github.com/finch-devsoft/finch-code/releases/latest';
  const GH_API_LATEST = 'https://api.github.com/repos/finch-devsoft/finch-code/releases/latest';
  const SITE_URL = 'https://finchcode.surge.sh';
  // GitHub CLI's public OAuth client ID (Device Flow needs a public client_id and no client secret).
  const DEFAULT_GH_CLIENT_ID = '178c6fc778ccc68e1d6a';

  // Compact mapping for "Open in matching Finch IDE" (mirrors products/language-map.json)
  const EXT_TO_IDE = {
    js: 'finch-script', jsx: 'finch-script', mjs: 'finch-script', cjs: 'finch-script', ts: 'finch-script', tsx: 'finch-script', mts: 'finch-script', cts: 'finch-script',
    py: 'finch-pyde', pyw: 'finch-pyde', pyi: 'finch-pyde', ipynb: 'finch-pyde',
    rs: 'finch-rustygo', go: 'finch-rustygo',
    c: 'finch-cmonster', cpp: 'finch-cmonster', cc: 'finch-cmonster', cxx: 'finch-cmonster', h: 'finch-cmonster', hh: 'finch-cmonster', hpp: 'finch-cmonster', cs: 'finch-cmonster',
    java: 'finch-cup-of-java',
    sql: 'finch-database', pgsql: 'finch-database', psql: 'finch-database', plsql: 'finch-database', json: 'finch-database', jsonc: 'finch-database', jsonl: 'finch-database', csv: 'finch-database', tsv: 'finch-database', prisma: 'finch-database', sqlite: 'finch-database', db: 'finch-database',
    html: 'finch-webby', htm: 'finch-webby', css: 'finch-webby', scss: 'finch-webby', sass: 'finch-webby', less: 'finch-webby', svg: 'finch-webby',
    sh: 'finch-shell', bash: 'finch-shell', zsh: 'finch-shell', fish: 'finch-shell', ps1: 'finch-shell', psm1: 'finch-shell', psd1: 'finch-shell', bat: 'finch-shell', cmd: 'finch-shell',
    dockerfile: 'finch-docker', yaml: 'finch-docker', yml: 'finch-docker', conf: 'finch-docker', ini: 'finch-docker',
    php: 'finch-php', phtml: 'finch-php', php5: 'finch-php', php7: 'finch-php', phar: 'finch-php', inc: 'finch-php',
    rb: 'finch-etcetera', erb: 'finch-etcetera', gemspec: 'finch-etcetera', kt: 'finch-etcetera', kts: 'finch-etcetera', swift: 'finch-etcetera', lua: 'finch-etcetera', pl: 'finch-etcetera', r: 'finch-etcetera', jl: 'finch-etcetera', hs: 'finch-etcetera', ex: 'finch-etcetera', exs: 'finch-etcetera', erl: 'finch-etcetera', clj: 'finch-etcetera', dart: 'finch-etcetera', scala: 'finch-etcetera', nim: 'finch-etcetera', zig: 'finch-etcetera', m: 'finch-etcetera',
  };
  const NAME_TO_IDE = { 'dockerfile': 'finch-docker', 'containerfile': 'finch-docker', 'cargo.toml': 'finch-rustygo', 'go.mod': 'finch-rustygo', 'go.sum': 'finch-rustygo', 'composer.json': 'finch-php', 'gemfile': 'finch-etcetera', 'package.swift': 'finch-etcetera' };

  const state = {
    product: { slug: 'finch-code', name: 'Finch Code IDE', shortName: 'Finch Code', tagline: '', languages: ['All'], accent: '#f28a2e', accent2: '#ff5e3a', minRamGb: 1.5, bigApp: true, iconDataUrl: null },
    ram: null,
    system: { platform: 'linux', arch: 'x64', homedir: '' },
    version: '1.1.0',
    languageMap: { extensions: EXT_TO_IDE, names: NAME_TO_IDE },
    productsCatalog: [],
    workspace: null,
    openFiles: [], // { path, name, content, savedContent, language, editable, remote, sha }
    activePath: null,
    settings: loadSettings(),
    apiKeys: {}, // provider -> key in memory only (loaded from OS keychain / env)
    termMode: 'line', // 'line' | 'shell'
    shellId: null,
    activeProc: null,
    termCwd: null,
    gh: {
      authenticated: false,
      user: null,
      repos: [],
      repo: null, // { owner, name, full_name, default_branch, html_url }
      branch: null,
      branches: [],
      files: [],
      deviceTimer: null,
    },
    docker: { containers: [] },
    latestRelease: null,
    taskText: '',
    taskId: null,
  };

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem('finch.settings') || '{}');
      delete raw.apiKey;
      delete raw.apikey;
      return Object.assign({ provider: 'builtin', model: 'finch-lite', wrap: 'off', tabsize: '2', endpoint: '' }, raw);
    } catch { return { provider: 'builtin', model: 'finch-lite', wrap: 'off', tabsize: '2', endpoint: '' }; }
  }
  function saveSettings(s) {
    state.settings = s;
    const clean = Object.assign({}, s);
    delete clean.apiKey;
    localStorage.setItem('finch.settings', JSON.stringify(clean));
    applySettings();
  }
  function defaultModelFor(provider) {
    if (provider === 'ollama') return 'qwen2.5-coder:0.5b';
    if (provider === 'openai') return 'gpt-4o-mini';
    if (provider === 'anthropic') return 'claude-3-5-haiku-latest';
    if (provider === 'gemini') return 'gemini-2.0-flash';
    if (provider === 'openrouter') return 'qwen/qwen-2.5-coder-7b-instruct';
    return 'finch-lite';
  }
  function defaultEndpointFor(provider) {
    if (provider === 'ollama') return 'http://127.0.0.1:11434';
    if (provider === 'openai') return 'https://api.openai.com/v1';
    if (provider === 'anthropic') return 'https://api.anthropic.com';
    if (provider === 'gemini') return 'https://generativelanguage.googleapis.com';
    if (provider === 'openrouter') return 'https://openrouter.ai/api/v1';
    return '';
  }
  function applySettings() {
    const s = state.settings || {};
    let label = 'No model connected';
    if (s.provider === 'builtin') label = 'Finch Lite (built-in, free)';
    else if (s.provider && s.provider !== 'none') label = `${s.provider}: ${s.model || defaultModelFor(s.provider)}`;
    if ($('#ai-model-label')) $('#ai-model-label').textContent = label;
    if ($('#status-ai')) $('#status-ai').textContent = s.provider === 'builtin' ? 'Finch AI: Lite' : (s.provider && s.provider !== 'none' ? `Finch AI: ${s.model || s.provider}` : 'Finch AI: Off');
    const editor = $('#code-editor');
    editor.setAttribute('wrap', s.wrap === 'on' ? 'soft' : 'off');
    editor.style.tabSize = String(parseInt(s.tabsize || '2', 10));
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- Terminal ANSI / CR cleanup ----------
  function cleanAnsi(raw) {
    let s = String(raw || '');
    // Strip OSC sequences (window titles, hyperlinks), CSI sequences, and 2-byte escapes
    s = s.replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '');
    s = s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    s = s.replace(/\x1b[@-Z\\-_]/g, '');
    s = s.replace(/\r\n/g, '\n');
    // Handle in-place progress carriage returns: keep the final overwrite on each line
    s = s.split('\n').map(line => {
      if (line.indexOf('\r') === -1) return line;
      const parts = line.split('\r');
      for (let i = parts.length - 1; i >= 0; i--) { if (parts[i].length) return parts[i]; }
      return '';
    }).join('\n');
    return s;
  }

  // ---------- Panels ----------
  function switchPanel(panel) {
    $$('.ab-btn[data-panel]').forEach(b => b.classList.toggle('active', b.dataset.panel === panel));
    $$('.panel-view').forEach(v => v.classList.add('hidden'));
    const el = $(`#panel-${panel}`);
    if (el) el.classList.remove('hidden');
    if (panel === 'github') refreshGhStatus();
    if (panel === 'docker') refreshDocker();
    if (panel === 'ai') refreshAiStatus(false);
  }
  $$('.ab-btn[data-panel]').forEach(btn => btn.addEventListener('click', () => switchPanel(btn.dataset.panel)));

  // ---------- Product, RAM, branding ----------
  function suggestedIdeFor(name) {
    const lower = String(name || '').toLowerCase();
    const base = lower.split(/[\\/]/).pop();
    if (state.languageMap.names && state.languageMap.names[base]) return state.languageMap.names[base];
    if (lower.startsWith('dockerfile.') || base.startsWith('dockerfile.')) return 'finch-docker';
    const dot = base.lastIndexOf('.');
    const ext = dot >= 0 ? base.slice(dot + 1) : '';
    if (ext === 'md' || ext === 'txt' || ext === 'gitignore') return null; // plain text/docs handled gracefully
    const map = (state.languageMap && state.languageMap.extensions) || EXT_TO_IDE;
    return map[ext] || 'finch-code';
  }

  async function productDisplayName(slug) {
    const found = state.productsCatalog.find(p => p.slug === slug);
    return found ? found.name : slug;
  }

  function applyProductBranding() {
    const p = state.product || {};
    const root = document.documentElement;
    if (p.accent) root.style.setProperty('--accent', p.accent);
    if (p.accent2) root.style.setProperty('--accent-2', p.accent2);
    const title = p.name || 'Finch Code';
    document.title = title;
    if ($('#tabbar-brand')) $('#tabbar-brand').textContent = p.shortName || title;
    if ($('#welcome-logo') && p.iconDataUrl) $('#welcome-logo').src = p.iconDataUrl;
    if ($('#welcome-title')) {
      const short = p.shortName || (title.startsWith('Finch ') ? title.slice(6) : title);
      $('#welcome-title').innerHTML = `Finch <span class="accent">${esc(short)}</span>`;
    }
    if ($('#welcome-sub')) {
      $('#welcome-sub').textContent = `${p.tagline || 'A fast, AI-native IDE.'} — Languages: ${(p.languages || []).join(', ')}`;
    }
    if (p.slug === 'finch-code') {
      // Flagship clarity
      if ($('#welcome-title')) $('#welcome-title').innerHTML = 'Finch Code <span class="accent">IDE — ALL</span>';
    }
    const ram = state.ram;
    const ramBanner = $('#ram-banner');
    const welcomeRam = $('#welcome-ram');
    if (ram) {
      if ($('#status-ram')) {
        $('#status-ram').textContent = `RAM: ${ram.totalGb} GB (min ${ram.minGb} GB)`;
        $('#status-ram').style.color = ram.meetsMinimum ? '' : '#ff9f7a';
      }
      if (welcomeRam) {
        let msg = `System RAM: ${ram.totalGb} GB total (${ram.freeGb} GB free) · Minimum required for ${title}: ${ram.minGb} GB`;
        if (p.bigApp) msg += ' · Flagship all-language IDE — big app, not ideal for everyone (needs at least 1.5 GB RAM; dedicated IDEs are lighter).';
        welcomeRam.textContent = msg;
        welcomeRam.style.borderColor = ram.meetsMinimum ? '' : '#ff7a59';
      }
      if (ramBanner) {
        if (!ram.meetsMinimum) {
          ramBanner.classList.remove('hidden');
          ramBanner.innerHTML = `<strong>Low RAM warning:</strong> ${esc(title)} recommends at least <strong>${esc(String(ram.minGb))} GB</strong> total RAM; this machine has <strong>${esc(String(ram.totalGb))} GB</strong>. For best performance try a lighter dedicated Finch IDE from the family. <button class="btn-primary-small" id="ram-banner-family" style="margin-left:8px;">Lighter IDEs</button>`;
          $('#ram-banner-family')?.addEventListener('click', openFamilyModal);
        } else {
          ramBanner.classList.add('hidden');
        }
      }
    }
  }

  function renderWelcomeFamilyStrip() {
    const wrap = $('#welcome-family-strip');
    if (!wrap || !state.productsCatalog.length) return;
    wrap.innerHTML = '';
    state.productsCatalog.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'family-chip';
      btn.style.setProperty('--chip-accent', p.accent || '#f28a2e');
      btn.innerHTML = `<span class="chip-mono">${esc(p.monogram || p.shortName || p.slug.slice(6, 8))}</span><span>${esc(p.shortName || p.name)}</span>`;
      btn.title = `${p.name} — ${p.tagline} (min ${p.minRamGb} GB RAM). Click to view downloads.`;
      btn.addEventListener('click', () => openFamilyModal());
      wrap.appendChild(btn);
    });
  }

  // ---------- Workspace / Tree ----------
  async function openFolder() {
    if (!hasFinch()) return showToast('Desktop app required to open folders.');
    const dir = await window.finch.dialog.openFolder();
    if (dir) await loadWorkspace(dir);
  }

  async function loadWorkspace(dir) {
    state.workspace = dir;
    $('#workspace-name').textContent = dir.split(/[\\/]/).pop() || dir;
    $('#workspace-name').title = dir;
    $('#folder-sync-note').style.display = 'block';
    state.termCwd = dir;
    $('#status-sync').textContent = '⇄ Cross-IDE sync on';
    await refreshTree();
    setStatusBranch(dir);
  }

  function setStatusBranch(dir) {
    $('#status-branch-name').textContent = dir ? (dir.split(/[\\/]/).pop() || 'workspace') : 'no repo';
  }

  function renderEntries(entries, parent, depth) {
    entries.forEach(entry => {
      const row = document.createElement('div');
      const viewOnly = entry.type === 'file' && entry.editable === false;
      row.className = `tree-item ${entry.type === 'dir' ? 'dir' : 'file'}${viewOnly ? ' view-only' : ''}`;
      row.dataset.path = entry.path;
      row.dataset.type = entry.type;
      row.style.paddingLeft = (14 + depth * 14) + 'px';
      if (state.activePath === entry.path) row.classList.add('active');

      const caret = document.createElement('span');
      caret.className = 'tree-caret';
      caret.textContent = entry.type === 'dir' ? (entry.expanded ? '▾' : '▸') : '';
      row.appendChild(caret);

      const icon = document.createElement('span');
      icon.className = 'tree-icon';
      if (entry.type === 'dir') {
        icon.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d1a46a" stroke-width="1.6"><path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>';
      } else {
        const badge = document.createElement('span');
        badge.className = 'file-badge ' + extClass(entry.name);
        icon.appendChild(badge);
      }
      row.appendChild(icon);

      const name = document.createElement('span');
      name.className = 'tree-name';
      name.textContent = entry.name;
      row.appendChild(name);

      if (viewOnly) {
        const lock = document.createElement('span');
        lock.className = 'ro-badge';
        lock.textContent = 'view';
        lock.title = `View-only in ${state.product.name} — opens read-only. Click "Open in matching IDE" to edit.`;
        row.appendChild(lock);
      }

      row.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (entry.type === 'dir') await toggleDir(entry);
        else await openFile(entry.path);
      });
      parent.appendChild(row);

      if (entry.type === 'dir' && entry.expanded && entry.children) {
        renderEntries(entry.children, parent, depth + 1);
      }
    });
  }

  async function toggleDir(entry) {
    entry.expanded = !entry.expanded;
    if (entry.expanded && !entry.loaded) {
      entry.children = await readDirTree(entry.path, (entry.depth || 0) + 1);
      entry.loaded = true;
    }
    await rerenderTree();
  }

  let treeState = [];
  async function readDirTree(dir, depth) {
    if (!hasFinch()) return [];
    const res = await window.finch.fs.readDir(dir);
    if (!res || !res.ok) return [];
    return (res.entries || []).map(e => ({ ...e, depth, expanded: false, children: null, loaded: false }));
  }
  async function rerenderTree() {
    const tree = $('#file-tree');
    tree.innerHTML = '';
    const frag = document.createDocumentFragment();
    renderEntries(treeState, frag, 0);
    tree.appendChild(frag);
  }
  async function refreshTree() {
    const tree = $('#file-tree');
    if (!state.workspace) {
      tree.innerHTML = '<div class="empty-tree"><p>Open a folder to start working.</p><button class="btn-primary-small" id="btn-open-folder-2">Open Folder</button></div>';
      $('#btn-open-folder-2')?.addEventListener('click', openFolder);
      return;
    }
    const prevExpanded = collectExpanded(treeState);
    treeState = await readDirTree(state.workspace, 0);
    await restoreExpanded(treeState, prevExpanded);
    await rerenderTree();
  }
  function collectExpanded(entries, map = new Set()) {
    for (const e of entries || []) {
      if (e.type === 'dir' && e.expanded) { map.add(e.path); collectExpanded(e.children, map); }
    }
    return map;
  }
  async function restoreExpanded(entries, expandedSet) {
    for (const e of entries || []) {
      if (e.type === 'dir' && expandedSet.has(e.path)) {
        e.expanded = true;
        e.children = await readDirTree(e.path, (e.depth || 0) + 1);
        e.loaded = true;
        await restoreExpanded(e.children, expandedSet);
      }
    }
  }

  function extClass(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (['ts', 'tsx'].includes(ext)) return 'ts';
    if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'js';
    if (ext === 'json') return 'json';
    if (['md', 'mdx'].includes(ext)) return 'md';
    if (['css', 'scss', 'sass'].includes(ext)) return 'css';
    if (['html', 'htm'].includes(ext)) return 'html';
    if (ext === 'py') return 'py';
    if (ext === 'go') return 'go';
    if (ext === 'rs') return 'rs';
    return '';
  }
  function langFromName(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    const map = { js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', py: 'Python', rs: 'Rust', go: 'Go', java: 'Java', c: 'C', cpp: 'C++', cc: 'C++', h: 'C/C++ Header', hpp: 'C++ Header', cs: 'C#', html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'Sass', less: 'Less', json: 'JSON', jsonc: 'JSON', md: 'Markdown', yml: 'YAML', yaml: 'YAML', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', toml: 'TOML', xml: 'XML', sql: 'SQL', pgsql: 'PostgreSQL', rb: 'Ruby', php: 'PHP', swift: 'Swift', kt: 'Kotlin', kts: 'Kotlin', dockerfile: 'Dockerfile', ini: 'INI', conf: 'Config', lua: 'Lua', r: 'R', dart: 'Dart', zig: 'Zig', ex: 'Elixir', exs: 'Elixir', hs: 'Haskell', clj: 'Clojure', jl: 'Julia', pl: 'Perl' };
    if (String(name).toLowerCase() === 'dockerfile') return 'Dockerfile';
    return map[ext] || 'Plain Text';
  }

  // ---------- Files / Editor ----------
  async function openFile(filePath, opts = {}) {
    if (!filePath) return;
    const key = opts.key || filePath;
    const existing = state.openFiles.find(f => f.path === key);
    if (existing) { setActiveFile(key); return; }
    if (!hasFinch()) return;

    const res = await window.finch.fs.readFile(filePath);
    if (!res || !res.ok) { showToast((res && res.error) || 'Could not open file.'); return; }
    const name = filePath.split(/[\\/]/).pop();
    const file = {
      path: key,
      localPath: filePath,
      name,
      content: res.content,
      savedContent: res.content,
      language: langFromName(name),
      editable: res.editable !== false,
      remote: null,
      sha: null,
      ignoreUntil: 0,
    };
    state.openFiles.push(file);
    try { await window.finch.fs.watch(filePath); } catch (_) {}
    renderTabs();
    setActiveFile(key);
  }

  async function openRemoteFile(owner, repo, filePath, ref, htmlUrl) {
    const key = `gh://${owner}/${repo}/${ref || 'HEAD'}/${filePath}`;
    const existing = state.openFiles.find(f => f.path === key);
    if (existing) { setActiveFile(key); return; }
    if (!hasFinch()) return showToast('Desktop app required.');
    showToast(`Loading ${filePath} from GitHub…`);
    const r = await window.finch.gh.getFile(owner, repo, filePath, ref);
    if (!r || !r.ok) return showToast('GitHub error: ' + ((r && r.error) || 'failed to fetch file'));
    const d = r.data || r;
    const name = d.name || filePath.split('/').pop();
    const canEdit = await checkEditableName(name);
    const file = {
      path: key,
      name,
      content: d.content || '',
      savedContent: d.content || '',
      language: langFromName(name),
      editable: canEdit,
      sha: d.sha,
      remote: { owner, repo, branch: ref || state.gh.branch || 'main', path: d.path || filePath, sha: d.sha, htmlUrl: d.html_url || htmlUrl || `https://github.com/${owner}/${repo}/blob/${ref || 'main'}/${filePath}` },
      ignoreUntil: 0,
    };
    state.openFiles.push(file);
    renderTabs();
    setActiveFile(key);
    switchPanelBrowserFocusOnly();
  }
  function switchPanelBrowserFocusOnly() { /* keep GitHub panel open while editing remote files */ }

  async function checkEditableName(name) {
    if (state.product && state.product.slug === 'finch-code') return true;
    if (hasFinch() && window.finch.product && window.finch.product.canEdit) {
      try { const r = await window.finch.product.canEdit(name); if (r && typeof r.editable === 'boolean') return r.editable; } catch (_) {}
    }
    // Fallback client-side rule using product extensions/names
    const p = state.product || {};
    if (!p.extensions || p.extensions.includes('*')) return true;
    const lower = String(name).toLowerCase();
    const base = lower.split(/[\\/]/).pop();
    const dot = base.lastIndexOf('.');
    const ext = dot >= 0 ? base.slice(dot + 1) : '';
    if (ext && p.extensions.map(e => String(e).toLowerCase()).includes(ext)) return true;
    if ((p.extraNames || []).map(n => String(n).toLowerCase()).includes(base)) return true;
    if ((p.prefixNames || []).some(pre => base.startsWith(String(pre).toLowerCase()))) return true;
    return false;
  }

  async function openFileDialog() {
    if (!hasFinch()) return;
    const p = await window.finch.dialog.openFile();
    if (p) await openFile(p);
  }

  async function setActiveFile(key) {
    state.activePath = key;
    const file = state.openFiles.find(f => f.path === key);
    if (!file) return;
    $('#welcome').classList.add('hidden');
    $('#editor-surface').classList.remove('hidden');
    const editor = $('#code-editor');
    editor.value = file.content;
    editor.readOnly = !file.editable;
    editor.classList.toggle('editor-readonly', !file.editable);
    $('#breadcrumb').textContent = file.remote
      ? `github:${file.remote.owner}/${file.remote.repo} (${file.remote.branch}):${file.remote.path}`
      : file.path;
    $('#status-lang').textContent = file.language + (file.editable ? '' : ' · View-only');
    $('#ai-autofix').disabled = !file.editable;
    $('#ai-autofix').style.opacity = file.editable ? '1' : '0.5';
    renderReadonlyBanner(file);
    updateGutter();
    updateCursorPos();
    renderTabs();
    rerenderTreeActive();
  }

  async function renderReadonlyBanner(file) {
    const banner = $('#readonly-banner');
    if (!banner) return;
    if (!file || file.editable) { banner.classList.add('hidden'); banner.innerHTML = ''; return; }
    const suggestedSlug = suggestedIdeFor(file.name);
    const suggestedName = suggestedSlug ? await productDisplayName(suggestedSlug) : 'Finch Code IDE';
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <span><strong>View-only in ${esc(state.product.name)}:</strong> <code>${esc(file.name)}</code> uses a language not supported for editing here. You can read &amp; copy it; live folder changes from other Finch IDEs still appear automatically.</span>
      <span class="banner-actions">
        ${suggestedSlug ? `<button class="btn-accent-small" id="ro-open-in-ide">Open in ${esc(suggestedName)}</button>` : ''}
        ${file.remote ? `<button class="btn-primary-small" id="ro-clone-to-edit">Clone repo to edit</button>` : ''}
      </span>`;
    $('#ro-open-in-ide')?.addEventListener('click', async () => {
      if (!hasFinch()) return;
      const target = file.localPath || (state.workspace || undefined);
      const res = await window.finch.product.openInIde(suggestedSlug, target);
      if (!res || !res.ok) {
        showToast(`Opening download page for ${suggestedName}`);
        openExternal(`https://github.com/finch-devsoft/finch-code/releases/latest`);
      } else {
        showToast(`Launched ${suggestedName}`);
      }
    });
    $('#ro-clone-to-edit')?.addEventListener('click', () => cloneCurrentGhRepo());
  }

  function rerenderTreeActive() {
    $$('#file-tree .tree-item').forEach(el => el.classList.toggle('active', el.dataset.path === state.activePath));
  }

  function closeFile(key) {
    const idx = state.openFiles.findIndex(f => f.path === key);
    if (idx === -1) return;
    const file = state.openFiles[idx];
    if (!file.remote && file.content !== file.savedContent) {
      if (!confirm(`${file.name} has unsaved changes. Close anyway?`)) return;
    }
    if (hasFinch() && !file.remote && file.localPath && window.finch.fs.unwatch) {
      try { window.finch.fs.unwatch(file.localPath); } catch (_) {}
    }
    state.openFiles.splice(idx, 1);
    if (state.activePath === key) {
      const next = state.openFiles[idx] || state.openFiles[idx - 1] || null;
      state.activePath = null;
      if (next) setActiveFile(next.path); else showWelcome();
    }
    renderTabs();
  }

  function showWelcome() {
    $('#editor-surface').classList.add('hidden');
    $('#welcome').classList.remove('hidden');
    $('#breadcrumb').textContent = '';
    $('#status-lang').textContent = 'Plain Text';
    $('#status-pos').textContent = 'Ln 1, Col 1';
    $('#readonly-banner').classList.add('hidden');
    $('#ai-autofix').disabled = false;
    $('#ai-autofix').style.opacity = '1';
    state.activePath = null;
    rerenderTreeActive();
  }

  function renderTabs() {
    const tabs = $('#tabs');
    tabs.innerHTML = '';
    state.openFiles.forEach(file => {
      const tab = document.createElement('div');
      tab.className = 'tab' + (file.path === state.activePath ? ' active' : '') + (file.content !== file.savedContent ? ' dirty' : '') + (file.remote ? ' remote-tab' : '');
      tab.title = file.remote ? `${file.remote.owner}/${file.remote.repo}:${file.remote.path} (GitHub)` : file.path;
      const dot = document.createElement('span');
      dot.className = 'tab-dot';
      tab.appendChild(dot);
      const name = document.createElement('span');
      name.className = 'tab-name';
      name.textContent = (file.editable ? '' : '🔒 ') + (file.remote ? '☁ ' : '') + file.name;
      tab.appendChild(name);
      const close = document.createElement('button');
      close.className = 'tab-close';
      close.innerHTML = '&times;';
      close.title = 'Close';
      close.addEventListener('click', (e) => { e.stopPropagation(); closeFile(file.path); });
      tab.appendChild(close);
      tab.addEventListener('click', () => setActiveFile(file.path));
      tab.addEventListener('auxclick', (e) => { if (e.button === 1) closeFile(file.path); });
      tabs.appendChild(tab);
    });
  }

  function activeFile() {
    return state.openFiles.find(f => f.path === state.activePath) || null;
  }

  async function saveActiveFile() {
    const file = activeFile();
    if (!file) return;
    if (!file.editable) {
      showToast(`${file.name} is view-only in ${state.product.name} — use "Open in matching IDE" to edit it.`);
      renderReadonlyBanner(file);
      return;
    }
    if (file.remote) return saveRemoteFile(file);

    if (!hasFinch()) return;
    file.ignoreUntil = Date.now() + 900;
    const res = await window.finch.fs.writeFile(file.localPath || file.path, file.content);
    if (res && res.ok) {
      file.savedContent = file.content;
      renderTabs();
      flashStatus('Saved');
    } else {
      showToast((res && res.error) || 'Could not save file.');
    }
  }

  async function saveRemoteFile(file) {
    if (!hasFinch() || !file.remote) return;
    const rInfo = file.remote;
    if (!state.gh.authenticated) {
      showToast('Sign in to GitHub (OAuth or Token) in the GitHub panel to commit remote files.');
      switchPanel('github');
      return;
    }
    let msg = prompt('Commit message for ' + rInfo.path + ':', `Update ${file.name} via ${state.product.name}`);
    if (msg === null) return;
    if (!msg.trim()) msg = `Update ${file.name} via Finch`;
    flashStatus('Committing to GitHub…');
    const res = await window.finch.gh.putFile(rInfo.owner, rInfo.repo, rInfo.path, file.content, msg, file.sha || rInfo.sha, rInfo.branch);
    const d = res && (res.data !== undefined ? res.data : res);
    if (res && res.ok && d && d.ok !== false) {
      const newSha = d.sha || (d.content && d.content.sha) || file.sha;
      file.sha = newSha;
      rInfo.sha = newSha;
      file.savedContent = file.content;
      renderTabs();
      flashStatus('Committed to GitHub');
      showToast(`Committed to ${rInfo.owner}/${rInfo.repo}@${rInfo.branch}${d.commitSha ? ' (' + d.commitSha.slice(0, 7) + ')' : ''}`);
      ghLog(`Committed ${rInfo.path} -> ${d.commitSha || 'ok'} (${d.html_url || ''})`);
    } else {
      const err = (res && res.error) || (d && d.error) || 'Commit failed';
      showToast('GitHub commit failed: ' + err);
      ghLog('Commit failed: ' + err);
    }
  }

  // Cross-IDE live sync via main fs.watch
  function setupCrossIdeSync() {
    if (!hasFinch() || !window.finch.fs || !window.finch.fs.onFileChanged) return;
    window.finch.fs.onFileChanged(async ({ path: changedPath }) => {
      if (!changedPath) return;
      for (const f of state.openFiles) {
        if (f.remote || (f.localPath || f.path) !== changedPath) continue;
        if (Date.now() < (f.ignoreUntil || 0)) continue;
        try {
          const res = await window.finch.fs.readFile(changedPath);
          if (!res || !res.ok) continue;
          if (res.content === f.content) { f.savedContent = res.content; continue; }
          if (f.content !== f.savedContent) {
            f.externalChanged = true;
            flashStatus('External change on disk');
            showToast(`${f.name} changed on disk (maybe another Finch IDE). Save to overwrite or reopen to reload.`);
            continue;
          }
          f.content = res.content;
          f.savedContent = res.content;
          if (state.activePath === f.path) {
            $('#code-editor').value = res.content;
            updateGutter();
          }
          renderTabs();
          $('#status-sync').textContent = `⇄ Synced ${f.name}`;
          flashStatus(`Synced ${f.name}`);
        } catch (_) {}
      }
    });
  }

  function flashStatus(msg) {
    const el = $('#status-errors');
    el.textContent = '✓ ' + msg;
    el.className = 'status-item status-ok';
    clearTimeout(flashStatus._t);
    flashStatus._t = setTimeout(() => {
      const f = activeFile();
      const dirty = f && f.content !== f.savedContent;
      el.textContent = dirty ? '● Unsaved changes' : '✓ Ready';
      el.className = 'status-item ' + (dirty ? '' : 'status-ok');
    }, 2000);
  }

  function updateGutter() {
    const editor = $('#code-editor');
    const lines = editor.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= lines; i++) html += `<div class="gutter-line">${i}</div>`;
    const gutter = $('#gutter');
    gutter.innerHTML = html;
    gutter.scrollTop = editor.scrollTop;
  }

  function updateCursorPos() {
    const editor = $('#code-editor');
    const val = editor.value;
    const pos = editor.selectionStart;
    let line = 1, col = 1;
    for (let i = 0; i < pos; i++) { if (val[i] === '\n') { line++; col = 1; } else { col++; } }
    $('#status-pos').textContent = `Ln ${line}, Col ${col}`;
  }

  function markDirty() {
    const file = activeFile();
    if (!file) return;
    if (!file.editable) {
      const ed = $('#code-editor');
      if (ed.value !== file.content) ed.value = file.content;
      return;
    }
    file.content = $('#code-editor').value;
    const dirty = file.content !== file.savedContent;
    $('#status-errors').textContent = dirty ? '● Unsaved changes' : '✓ Ready';
    $('#status-errors').className = 'status-item ' + (dirty ? '' : 'status-ok');
    renderTabs();
  }

  const editor = $('#code-editor');
  editor.addEventListener('input', () => { markDirty(); updateGutter(); updateCursorPos(); });
  editor.addEventListener('scroll', () => { $('#gutter').scrollTop = editor.scrollTop; });
  editor.addEventListener('click', updateCursorPos);
  editor.addEventListener('keyup', updateCursorPos);
  editor.addEventListener('keydown', (e) => {
    const f = activeFile();
    if (f && !f.editable) return;
    const tabSize = parseInt((state.settings && state.settings.tabsize) || '2', 10);
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = editor.selectionStart, end = editor.selectionEnd;
      const spaces = ' '.repeat(tabSize);
      editor.value = editor.value.substring(0, start) + spaces + editor.value.substring(end);
      editor.selectionStart = editor.selectionEnd = start + spaces.length;
      markDirty(); updateGutter(); updateCursorPos();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveActiveFile(); }
  });

  // ---------- Terminal ----------
  const termOut = $('#terminal-output');
  const termInput = $('#terminal-input');
  let ansiCarry = '';

  function termPrint(raw, cls) {
    const text = cleanAnsi(ansiCarry + String(raw == null ? '' : raw));
    ansiCarry = '';
    if (!text) return;
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.textContent = text;
    termOut.appendChild(span);
    termOut.scrollTop = termOut.scrollHeight;
  }
  function termPrintln(text, cls) { termPrint((text || '') + '\n', cls); }

  function termSetInputEnabled(enabled, placeholder) {
    termInput.disabled = !enabled;
    if (placeholder) termInput.placeholder = placeholder;
  }

  async function runTerminalCommand(cmd) {
    const command = String(cmd || '').trim();
    if (!command) return;
    if (!hasFinch()) return termPrintln('Terminal is only available in the desktop app.', 'term-dim');
    if (state.termMode === 'shell' && state.shellId) {
      await window.finch.term.write(state.shellId, command + '\r');
      return;
    }
    termPrintln(`❯ ${command}`, 'term-cmd');
    if (command === 'clear') { termOut.innerHTML = ''; return; }
    if (command === 'help') {
      termPrintln('Finch terminal — runs your system shell commands.', 'term-dim');
      termPrintln('Built-ins: clear, help, about, cd. Click "+ Interactive Shell" for a persistent bash/zsh session.', 'term-dim');
      return;
    }
    if (command === 'about') {
      termPrintln(`${state.product.name} v${state.version} — Finch Developer Software (${SITE_URL})`, 'term-dim');
      return;
    }
    if (command === 'cd' || command.startsWith('cd ')) {
      const target = command.slice(2).trim() || (await window.finch.getHome());
      let next = target;
      const base = state.termCwd || state.workspace || (await window.finch.getHome());
      if (next === '~') next = await window.finch.getHome();
      if (next.startsWith('~')) next = (await window.finch.getHome()) + next.slice(1);
      if (!next.startsWith('/') && !/^[A-Za-z]:/.test(next)) next = base.replace(/[\\/]$/, '') + '/' + next;
      const sep = next.includes('\\') ? '\\' : '/';
      const prefix = next.startsWith('/') ? '/' : '';
      const stack = [];
      for (const part of next.split(/[\\/]+/).filter(Boolean)) {
        if (part === '.') continue;
        if (part === '..') stack.pop(); else stack.push(part);
      }
      next = (prefix + stack.join(sep)) || (prefix || '.');
      const st = await window.finch.fs.stat(next);
      if (st && st.ok && st.isDir) { state.termCwd = next; termPrintln(next, 'term-dim'); }
      else termPrintln(`cd: no such directory: ${target}`, 'term-err');
      return;
    }
    try {
      const cwd = state.termCwd || state.workspace || (await window.finch.getHome());
      const res = await window.finch.term.exec(command, cwd);
      if (res && res.id) {
        state.activeProc = res.id;
        termSetInputEnabled(false, 'Command running… (Ctrl+C or ■ to stop)');
      }
    } catch (err) {
      termPrintln(String((err && err.message) || err), 'term-err');
    }
  }

  async function startInteractiveShell() {
    if (!hasFinch() || !window.finch.term || !window.finch.term.openShell) return;
    if (state.shellId && state.termMode === 'shell') { termInput.focus(); return; }
    if (state.activeProc) { try { await window.finch.term.kill(state.activeProc); } catch (_) {} state.activeProc = null; }
    const cwd = state.termCwd || state.workspace || undefined;
    const res = await window.finch.term.openShell(cwd);
    if (res && res.id) {
      state.shellId = res.id;
      state.termMode = 'shell';
      $('#terminal-panel').classList.remove('collapsed');
      $('#terminal-mode-label').textContent = 'INTERACTIVE SHELL';
      termSetInputEnabled(true, 'Interactive shell — type command & press Enter (Tab completes, Ctrl+C interrupts)');
      termPrintln(`[Interactive ${state.system.platform === 'win32' ? 'PowerShell' : 'shell'} session #${res.id} started]`, 'term-dim');
      termInput.focus();
    }
  }

  if (hasFinch() && window.finch.term) {
    window.finch.term.onData(({ id, data }) => {
      if (state.termMode === 'shell' && state.shellId) {
        if (id !== state.shellId) return;
        termPrint(data);
        return;
      }
      if (state.activeProc && id !== state.activeProc) return;
      termPrint(data);
    });
    window.finch.term.onExit(({ id, data }) => {
      if (state.termMode === 'shell' && state.shellId === id) {
        termPrintln(`\n[shell exited with code ${data}]`, 'term-dim');
        state.shellId = null;
        state.termMode = 'line';
        $('#terminal-mode-label').textContent = 'TERMINAL';
        termSetInputEnabled(true, 'Run a command…');
        return;
      }
      if (state.activeProc && id !== state.activeProc) return;
      if (String(data) !== '0') termPrintln(`\n[exit ${data}]`, 'term-dim');
      else termPrint('\n');
      state.activeProc = null;
      termSetInputEnabled(true, 'Run a command…');
      termInput.focus();
    });
  }

  termInput.addEventListener('keydown', (e) => {
    if (state.termMode === 'shell' && state.shellId) {
      if (e.ctrlKey && e.key.toLowerCase() === 'c') { e.preventDefault(); window.finch.term.write(state.shellId, '\x03'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        const cmd = termInput.value;
        termInput.value = '';
        window.finch.term.write(state.shellId, cmd + '\r');
      } else if (e.key === 'Tab') {
        e.preventDefault();
        window.finch.term.write(state.shellId, '\t');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        window.finch.term.write(state.shellId, '\x1b[A');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        window.finch.term.write(state.shellId, '\x1b[B');
      }
      return;
    }
    if (e.key === 'Enter') {
      const cmd = termInput.value;
      termInput.value = '';
      runTerminalCommand(cmd);
    }
    if (e.key === 'c' && e.ctrlKey && state.activeProc && hasFinch()) window.finch.term.kill(state.activeProc);
  });

  $('#btn-term-clear').addEventListener('click', () => { termOut.innerHTML = ''; });
  $('#btn-term-kill')?.addEventListener('click', () => {
    if (!hasFinch()) return;
    if (state.termMode === 'shell' && state.shellId) window.finch.term.kill(state.shellId);
    else if (state.activeProc) window.finch.term.kill(state.activeProc);
  });
  $('#btn-term-new-shell')?.addEventListener('click', startInteractiveShell);
  $('#btn-term-toggle').addEventListener('click', () => $('#terminal-panel').classList.toggle('collapsed'));

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === '`') {
      e.preventDefault();
      $('#terminal-panel').classList.toggle('collapsed');
      if (!$('#terminal-panel').classList.contains('collapsed')) termInput.focus();
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'o') {
      if (!['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { e.preventDefault(); openFolder(); }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette(); }
    if (e.key === 'Escape') {
      $$('.modal-overlay:not(.hidden)').forEach(m => { if (m.id !== 'task-modal') m.classList.add('hidden'); });
    }
  });

  // ---------- Settings / API keys (OS keychain) ----------
  const settingsModal = $('#settings-modal');
  $('#btn-settings').addEventListener('click', () => openSettings());
  $('#settings-close').addEventListener('click', closeSettings);
  $('#settings-cancel').addEventListener('click', closeSettings);
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettings(); });

  async function loadAllKeys() {
    const keyMap = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY', openrouter: 'OPENROUTER_API_KEY' };
    if (!hasFinch() || !window.finch.keys) return;
    let envKeys = {};
    try { envKeys = (await window.finch.ai.envKeys()) || {}; } catch (_) {}
    for (const [prov, envName] of Object.entries(keyMap)) {
      let k = '';
      try { const r = await window.finch.keys.get(prov); if (r && r.ok && r.key) k = r.key; } catch (_) {}
      if (!k && envKeys[envName]) k = envKeys[envName];
      state.apiKeys[prov] = k;
    }
  }

  function openSettings() {
    const s = state.settings || {};
    $('#setting-provider').value = s.provider || 'builtin';
    $('#setting-endpoint').value = s.endpoint || '';
    $('#setting-apikey').value = state.apiKeys[$('#setting-provider').value] || '';
    $('#setting-model').value = s.model || defaultModelFor(s.provider);
    $('#setting-tabsize').value = s.tabsize || '2';
    $('#setting-wrap').value = s.wrap || 'off';
    settingsModal.classList.remove('hidden');
  }
  $('#setting-provider').addEventListener('change', () => {
    const p = $('#setting-provider').value;
    $('#setting-endpoint').value = defaultEndpointFor(p);
    $('#setting-model').value = defaultModelFor(p);
    $('#setting-apikey').value = state.apiKeys[p] || '';
  });
  $('#settings-quick-local').addEventListener('click', async () => {
    saveSettings({ ...state.settings, provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5-coder:0.5b' });
    $('#setting-provider').value = 'ollama';
    $('#setting-endpoint').value = 'http://127.0.0.1:11434';
    $('#setting-model').value = 'qwen2.5-coder:0.5b';
    closeSettings();
    flashStatus('Using free local Ollama');
    switchPanel('ai');
    if (hasFinch()) {
      const raw = await window.finch.ai.localStatus();
      const st = (raw && raw.status) ? raw.status : raw;
      if (!st || !st.running || !st.modelInstalled) setupLocalAi();
    }
  });
  $('#settings-setup-local').addEventListener('click', () => { closeSettings(); switchPanel('ai'); setupLocalAi(); });

  function closeSettings() { settingsModal.classList.add('hidden'); }
  $('#settings-save').addEventListener('click', async () => {
    const provider = $('#setting-provider').value;
    const keyInput = $('#setting-apikey').value.trim();
    if (keyInput && provider !== 'ollama' && provider !== 'builtin' && provider !== 'none') {
      state.apiKeys[provider] = keyInput;
      if (hasFinch() && window.finch.keys) {
        const r = await window.finch.keys.set(provider, keyInput);
        if (r && r.ok) showToast(r.encrypted ? 'API key saved in OS keychain (encrypted)' : 'API key saved locally');
      }
    } else if (!keyInput && provider !== 'ollama' && state.apiKeys[provider] && hasFinch() && window.finch.keys) {
      // Explicitly clearing key
      // Keep existing unless user typed nothing on purpose? Only clear if field was cleared after opening with a saved value.
    }
    saveSettings({
      ...state.settings,
      provider,
      endpoint: $('#setting-endpoint').value.trim(),
      model: $('#setting-model').value.trim() || defaultModelFor(provider),
      tabsize: $('#setting-tabsize').value,
      wrap: $('#setting-wrap').value,
    });
    closeSettings();
    flashStatus('Settings saved');
  });

  // ---------- AI ----------
  function appendAiMessage(role, text) {
    const wrap = $('#ai-messages');
    const msg = document.createElement('div');
    msg.className = `ai-msg ${role}`;
    const head = document.createElement('div');
    head.className = 'ai-msg-head';
    head.innerHTML = role === 'user' ? '<span style="color:#7fb0ff">●</span> You' : '<span class="spark">✦</span> Finch AI';
    const body = document.createElement('div');
    body.className = 'ai-msg-body';
    const p = document.createElement('p');
    p.textContent = text;
    body.appendChild(p);
    msg.appendChild(head);
    msg.appendChild(body);
    wrap.appendChild(msg);
    wrap.scrollTop = wrap.scrollHeight;
    return { msg, body, p };
  }

  function getActiveContext() {
    const f = activeFile();
    if (!f) return { name: null, content: '', language: 'Plain Text' };
    return { name: f.name, path: f.path, content: f.content || '', language: f.language || langFromName(f.name), editable: f.editable };
  }
  function sampleForLanguage(lang) {
    const l = (lang || '').toLowerCase();
    if (l.includes('python')) return "def greet(name: str) -> str:\n    return f\"Hello, {name}!\"\n\nprint(greet(\"Finch\"))";
    if (l.includes('typescript')) return "export function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Finch'));";
    if (l.includes('javascript')) return "export function greet(name) {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Finch'));";
    if (l.includes('go')) return "package main\n\nimport \"fmt\"\n\nfunc greet(name string) string { return \"Hello, \" + name }\nfunc main() { fmt.Println(greet(\"Finch\")) }";
    if (l.includes('rust')) return "fn greet(name: &str) -> String {\n    format!(\"Hello, {}!\", name)\n}\nfn main() { println!(\"{}\", greet(\"Finch\")); }";
    if (l.includes('html')) return "<main>\n  <h1>Hello Finch</h1>\n</main>";
    return "// Finch starter\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}";
  }
  function autoFixText(text, name) {
    let out = String(text || '').replace(/\r\n/g, '\n');
    out = out.split('\n').map(l => l.replace(/[ \t]+$/, '')).join('\n');
    if (out.length && !out.endsWith('\n')) out += '\n';
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (['js', 'ts', 'jsx', 'tsx', 'json', 'css', 'scss', 'c', 'cpp', 'java', 'cs', 'go', 'rs', 'php', 'kt', 'swift'].includes(ext)) {
      const ob = (out.match(/\{/g) || []).length - (out.match(/\}/g) || []).length;
      if (ob > 0) out += '}'.repeat(ob) + '\n';
      const obk = (out.match(/\[/g) || []).length - (out.match(/\]/g) || []).length;
      if (ext === 'json' && obk > 0) out += ']'.repeat(obk) + '\n';
    }
    if (ext === 'py') out = out.replace(/\t/g, '    ');
    return out;
  }

  function stripCodeFences(s) {
    let t = String(s || '').trim();
    const m = t.match(/^```[a-zA-Z0-9+#-]*\n([\s\S]*?)\n```$/);
    if (m) t = m[1];
    return t;
  }

  async function callConfiguredAi(messages, opts = {}) {
    const s = state.settings || {};
    const provider = s.provider;
    const apiKey = state.apiKeys[provider] || '';
    if (provider === 'builtin' || provider === 'none' || !provider) return { ok: false, builtin: true, error: 'Built-in provider selected' };
    if (provider !== 'ollama' && !apiKey) {
      return { ok: false, error: `No API key configured for ${provider}. Add one in Settings or export its env var.` };
    }
    if (!hasFinch() || !window.finch.ai || !window.finch.ai.chat) return { ok: false, error: 'AI bridge unavailable' };
    return await window.finch.ai.chat({
      provider,
      endpoint: s.endpoint || defaultEndpointFor(provider),
      apiKey,
      model: s.model || defaultModelFor(provider),
      messages,
      maxTokens: opts.maxTokens || 2048,
    });
  }

  async function applyAiFix() {
    const f = activeFile();
    if (!f) { showToast('Open a file to auto-fix.'); return; }
    if (!f.editable) { showToast(`${f.name} is view-only in ${state.product.name} — Auto Fix cannot modify it.`); return; }
    switchPanel('ai');
    const s = state.settings || {};
    if (s.provider && s.provider !== 'builtin' && s.provider !== 'none') {
      const pending = appendAiMessage('assistant', `Auto-fixing ${f.name} with ${s.model || s.provider}…`);
      const r = await callConfiguredAi([
        { role: 'system', content: 'You are a precise syntax auto-fixer inside a code editor. Fix syntax errors, broken brackets/quotes, and obvious formatting mistakes while preserving the logic and language. Return ONLY the complete corrected file content — no markdown code fences and no explanation.' },
        { role: 'user', content: `File: ${f.name} (${f.language})\n\n${f.content}` },
      ], { maxTokens: 4096 });
      if (r && r.ok && r.text && r.text.trim()) {
        const fixed = stripCodeFences(r.text);
        if (fixed && fixed !== f.content) {
          f.content = fixed.endsWith('\n') ? fixed : fixed + '\n';
          $('#code-editor').value = f.content;
          markDirty(); updateGutter(); updateCursorPos();
          pending.p.textContent = `Auto Fix applied to ${f.name} using ${s.model || s.provider}. Review and press Save (Ctrl+S).`;
          return;
        }
        pending.p.textContent = `AI reviewed ${f.name} — no changes suggested.`;
        return;
      }
      pending.p.textContent = `AI auto-fix fallback (${(r && r.error) || 'unavailable'}) — applying built-in syntax cleaner instead.`;
    }
    const fixed = autoFixText(f.content, f.name);
    if (fixed === f.content) { appendAiMessage('assistant', 'Auto Fix: no simple issues found in the current file.'); return; }
    f.content = fixed;
    $('#code-editor').value = fixed;
    markDirty(); updateGutter(); updateCursorPos();
    appendAiMessage('assistant', `Auto Fix applied basic syntax/format cleanup to ${f.name}. Review the changes, then save.`);
  }

  function localAiReply(promptText) {
    const p = promptText.toLowerCase();
    const ctx = getActiveContext();
    const code = ctx.content || '';
    const lines = code.split('\n');
    const defs = Array.from(code.matchAll(/\b(function|class|def|const|let|var|export|interface|type|fn|func)\s+([A-Za-z0-9_$-]+)/g)).slice(0, 8).map(m => m[2]);
    if (/fix|syntax|format|clean/.test(p)) {
      if (!ctx.editable && ctx.name) return `This file is view-only in ${state.product.name}, so I can't edit it directly. Open it in a matching Finch IDE to edit — viewing stays free and synced!`;
      return "Try the **Auto Fix** button for instant cleanup, or run free Ollama (`qwen2.5-coder:0.5b`) for deep AI fixes.";
    }
    if (/explain/.test(p)) {
      if (!code.trim()) return 'Open a file first and I\'ll explain its structure.';
      return `${ctx.name} (${ctx.language}, ${lines.length} lines).\nSymbols: ${defs.join(', ') || 'none obvious'}.\n\nFor real model explanations, click "Setup Free Local AI (qwen2.5-coder:0.5b)" above.`;
    }
    if (/hello|hi|hey/.test(p)) return "Hey! I'm Finch AI. Use free local AI (Ollama + qwen2.5-coder:0.5b) or connect any API key for full chat.";
    return `Finch Lite is an offline quick-helper. For real AI answers, click "Setup Free Local AI" (free, runs locally on your machine) or add an API key in Settings.\n\nCurrent file: ${ctx.name || 'none'}`;
  }

  async function sendAi() {
    const input = $('#ai-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    appendAiMessage('user', text);
    const s = state.settings || {};
    if (!s.provider || s.provider === 'none') return appendAiMessage('assistant', 'Finch AI is disabled. Choose Ollama (local, free) or Finch Lite in Settings.');
    if (s.provider === 'builtin') return appendAiMessage('assistant', localAiReply(text));

    const { p } = appendAiMessage('assistant', 'Thinking…');
    const ctx = getActiveContext();
    const context = ctx.name ? `\n\nActive file (${ctx.name}, ${ctx.language}${ctx.editable ? '' : ', view-only in this IDE'}):\n\`\`\`\n${ctx.content.slice(0, 8000)}\n\`\`\`` : '';
    const r = await callConfiguredAi([
      { role: 'system', content: `You are Finch AI, a helpful coding assistant inside ${state.product.name} (part of the Finch IDE family). Be concise, practical, and write clean code.` },
      { role: 'user', content: text + context },
    ], { maxTokens: 2048 });
    if (r && r.ok) {
      p.textContent = r.text || '(empty response)';
    } else {
      const errMsg = (r && r.error) || 'Unknown error';
      if (s.provider === 'ollama') {
        p.textContent = `Local Ollama error: ${errMsg}\n\nClick "Setup Free Local AI (qwen2.5-coder:0.5b)" above to install/start Ollama and pull the model automatically (free, one-time).`;
      } else {
        p.textContent = `AI error: ${errMsg}`;
      }
    }
  }

  function setAiProgress(percent, text, visible = true) {
    const wrap = $('#ai-progress-wrap');
    if (!wrap) return;
    wrap.classList.toggle('hidden', !visible);
    if (typeof percent === 'number') $('#ai-progress-bar').style.width = Math.max(0, Math.min(100, percent)) + '%';
    else $('#ai-progress-bar').style.width = '100%';
    $('#ai-progress-text').textContent = text || '';
  }

  async function refreshAiStatus(notify) {
    if (!hasFinch() || !window.finch.ai) return null;
    try {
      const raw = await window.finch.ai.localStatus();
      const st = (raw && raw.status) ? raw.status : raw;
      if (notify) {
        if (st.running && st.modelInstalled) appendAiMessage('assistant', `✅ Local AI is ready! Ollama is running with ${st.model} (free, local). Provider: ${st.source || 'ollama'}.\nInstalled models: ${(st.models || []).join(', ') || st.model}`);
        else appendAiMessage('assistant', `Ollama status: binary ${st.installed ? 'installed' : 'not installed yet'}, server ${st.running ? 'running' : 'stopped'}, ${st.model} ${st.modelInstalled ? 'installed' : 'not pulled yet'}.\nClick "Setup Free Local AI" to set everything up automatically (free).`);
      }
      return st;
    } catch (e) {
      if (notify) appendAiMessage('assistant', 'AI status check failed: ' + (e.message || e));
      return null;
    }
  }

  let aiSetupInFlight = false;
  async function setupLocalAi() {
    if (!hasFinch() || !window.finch.ai) return appendAiMessage('assistant', 'Local AI setup is available in the desktop app.');
    if (aiSetupInFlight) { showToast('Local AI setup already in progress…'); return; }
    aiSetupInFlight = true;
    switchPanel('ai');
    setAiProgress(2, 'Preparing free local AI (Ollama + qwen2.5-coder:0.5b)…');
    appendAiMessage('assistant', 'Setting up **free local AI**: Ollama + `qwen2.5-coder:0.5b`.\nThis runs entirely on your computer at zero API cost (free for you and your users). Everything is shared across all Finch IDEs in `~/.finch-ai` so it is only downloaded once. Watch progress below…');
    try {
      const res = await window.finch.ai.setupLocal('qwen2.5-coder:0.5b');
      if (res && res.ok) {
        saveSettings({ ...state.settings, provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5-coder:0.5b' });
        setAiProgress(100, `${'qwen2.5-coder:0.5b'} ready — Finch AI is now free & local!`);
        appendAiMessage('assistant', '✅ Free local AI is ready! Ollama is running and `qwen2.5-coder:0.5b` is loaded. Finch AI chat and AI Auto Fix now use your local model at zero cost.');
        showToast('Free local AI ready!');
      } else {
        setAiProgress(100, 'Setup did not complete — see message below.', true);
        appendAiMessage('assistant', `Setup did not finish: ${(res && res.error) || 'unknown error'}\n\nYou can retry with "Setup Free Local AI" above, or install Ollama from https://ollama.com and click "AI Status" to re-check.`);
      }
    } catch (e) {
      appendAiMessage('assistant', 'Setup error: ' + (e.message || e));
    } finally {
      aiSetupInFlight = false;
      setTimeout(() => { if (!aiSetupInFlight) setAiProgress(0, '', false); }, 4000);
    }
  }

  if (hasFinch() && window.finch.ai && window.finch.ai.onLocalEvent) {
    window.finch.ai.onLocalEvent((ev) => {
      if (!ev) return;
      const d = ev.data || {};
      if (ev.type === 'progress') {
        const pct = typeof d.percent === 'number' ? d.percent : null;
        const label = d.stage === 'pull-model' ? `Downloading qwen2.5-coder:0.5b: ${pct != null ? pct + '%' : ev.message}` : (ev.message || 'Downloading…');
        setAiProgress(pct != null ? pct : 40, label, true);
      } else if (ev.type === 'status') {
        $('#ai-progress-text') && setAiProgress(null, ev.message, true);
      }
    });
  }

  $('#ai-send').addEventListener('click', sendAi);
  $('#ai-autofix')?.addEventListener('click', applyAiFix);
  $('#ai-check-ollama')?.addEventListener('click', () => refreshAiStatus(true));
  $('#ai-setup-ollama')?.addEventListener('click', setupLocalAi);
  $('#ai-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi(); } });

  // ---------- GitHub OAuth + Repo browser/editor ----------
  function ghLog(text) {
    const el = $('#gh-panel-output');
    if (el) el.textContent = String(text || '');
  }

  async function refreshGhStatus() {
    if (!hasFinch() || !window.finch.gh) return;
    try {
      const r = await window.finch.gh.status();
      const d = (r && r.data) || {};
      state.gh.authenticated = !!(r && r.ok && d.authenticated);
      state.gh.user = d.user || null;
      renderGhAuthUi();
      if (state.gh.authenticated && !state.gh.repos.length) loadMyRepos(true);
    } catch (e) {
      $('#gh-auth-status').textContent = 'GitHub status unavailable.';
    }
  }

  function renderGhAuthUi() {
    const auth = state.gh.authenticated && state.gh.user;
    $('#gh-auth-status').textContent = auth ? `Signed in via GitHub OAuth / Token` : 'Not signed in (public repos still viewable)';
    $('#gh-user-row').classList.toggle('hidden', !auth);
    $('#gh-btn-logout').classList.toggle('hidden', !auth);
    $('#gh-btn-web').classList.toggle('hidden', !!auth);
    $('#gh-btn-device').classList.toggle('hidden', !!auth);
    $('#gh-btn-token').classList.toggle('hidden', !!auth);
    if (auth) {
      $('#gh-username').textContent = '@' + (state.gh.user.login || 'user');
      $('#gh-avatar').src = state.gh.user.avatar_url || '';
      $('#gh-login-log').textContent = 'Repository browsing, remote editing & commits enabled.';
    } else {
      $('#gh-avatar').removeAttribute('src');
      $('#gh-username').textContent = '';
      $('#gh-login-log').textContent = '';
    }
  }

  async function ghLoginWeb() {
    if (!hasFinch() || !window.finch.gh) return;
    $('#gh-btn-web').disabled = true;
    $('#gh-login-log').textContent = 'Opening GitHub OAuth in your browser (via GitHub CLI)… Complete sign-in there.';
    switchPanel('github');
    try {
      const r = await window.finch.gh.loginWeb();
      if (r && r.ok) {
        showToast('GitHub connected!');
        await refreshGhStatus();
      } else {
        $('#gh-login-log').textContent = 'Browser OAuth did not complete: ' + ((r && r.error) || 'cancelled') + ' — try "Device Code Login" below instead (no gh CLI required).';
      }
    } finally {
      $('#gh-btn-web').disabled = false;
    }
  }

  async function ghLoginDevice() {
    if (!hasFinch() || !window.finch.gh) return;
    clearInterval(state.gh.deviceTimer);
    $('#gh-device-box').classList.remove('hidden');
    $('#gh-user-code').textContent = '…';
    $('#gh-device-status').textContent = 'Requesting device code from GitHub…';
    const r = await window.finch.gh.startDeviceFlow(DEFAULT_GH_CLIENT_ID, 'repo read:org workflow');
    if (!r || !r.ok) {
      $('#gh-device-status').textContent = 'Could not start device flow: ' + ((r && r.error) || 'error');
      return;
    }
    $('#gh-user-code').textContent = r.userCode;
    $('#gh-device-status').textContent = 'Waiting for you to authorize on GitHub…';
    const link = $('#gh-device-link');
    link.textContent = (r.verificationUri || 'https://github.com/login/device').replace(/^https?:\/\//, '');
    link.onclick = (e) => { e.preventDefault(); openExternal(r.verificationUri || 'https://github.com/login/device'); };
    openExternal(r.verificationUriComplete || r.verificationUri || 'https://github.com/login/device');
    try { if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(r.userCode); } catch (_) {}

    let intervalMs = Math.max(5, Number(r.interval) || 5) * 1000;
    const deadline = Date.now() + (Number(r.expiresIn) || 900) * 1000;
    state.gh.deviceTimer = setInterval(async () => {
      if (Date.now() > deadline) {
        clearInterval(state.gh.deviceTimer);
        $('#gh-device-status').textContent = 'Device code expired. Click Device Code Login to try again.';
        return;
      }
      try {
        const pr = await window.finch.gh.pollDeviceFlow(DEFAULT_GH_CLIENT_ID, r.deviceCode);
        if (pr && pr.ok) {
          clearInterval(state.gh.deviceTimer);
          $('#gh-device-status').textContent = `Signed in as @${(pr.user && pr.user.login) || 'user'}!`;
          showToast('GitHub OAuth connected!');
          setTimeout(() => $('#gh-device-box').classList.add('hidden'), 1500);
          await refreshGhStatus();
        } else if (pr && pr.slowDown) {
          intervalMs += 5000;
        } else if (pr && !pr.pending && pr.error) {
          clearInterval(state.gh.deviceTimer);
          $('#gh-device-status').textContent = 'Error: ' + pr.error;
        }
      } catch (_) {}
    }, intervalMs);
  }

  async function ghLoginToken() {
    const token = ($('#gh-token-input').value || '').trim();
    if (!token) return showToast('Paste a GitHub Personal Access Token first.');
    const r = await window.finch.gh.loginToken(token);
    if (r && r.ok) {
      $('#gh-token-input').value = '';
      showToast('GitHub token verified & saved');
      await refreshGhStatus();
    } else {
      showToast('GitHub login failed: ' + ((r && r.error) || 'invalid token'));
    }
  }

  async function loadMyRepos(silent) {
    if (!hasFinch()) return;
    if (!state.gh.authenticated) {
      if (!silent) ghLog('Sign in first to list your repositories, or open any public owner/repo above.');
      return;
    }
    ghLog('Loading your repositories…');
    const r = await window.finch.gh.listRepos({ page: 1, perPage: 100 });
    if (r && r.ok) {
      state.gh.repos = r.data || [];
      ghLog(`${state.gh.repos.length} repositories loaded.`);
      renderGhRepoList(state.gh.repos);
    } else {
      ghLog('Failed to load repos: ' + ((r && r.error) || 'error'));
    }
  }

  async function loadOrgRepos() {
    const val = ($('#gh-repo-filter').value || '').trim().replace(/^@/, '');
    if (!val) return loadMyRepos(false);
    if (val.includes('/')) return openGhRepoByFullName(val);
    ghLog(`Loading repositories for ${val}…`);
    // Try org endpoint first, fallback to user repos endpoint
    let r = await window.finch.gh.listOrgRepos(val);
    if (!r || !r.ok) {
      // Public user repos via GitHub REST direct fetch (works unauthenticated)
      try {
        const res = await fetch(`https://api.github.com/users/${encodeURIComponent(val)}/repos?per_page=100&sort=updated`, { headers: { Accept: 'application/vnd.github+json' } });
        const data = res.ok ? await res.json() : [];
        r = { ok: true, data: (data || []).map(x => ({ full_name: x.full_name, name: x.name, owner: x.owner && x.owner.login, description: x.description, private: x.private, default_branch: x.default_branch, html_url: x.html_url, language: x.language })) };
      } catch (e) {
        r = { ok: false, error: e.message || String(e) };
      }
    }
    if (r && r.ok) {
      renderGhRepoList(r.data || []);
      ghLog(`${(r.data || []).length} repositories found for ${val}.`);
    } else {
      ghLog('Could not load repos for ' + val + ': ' + ((r && r.error) || ''));
    }
  }

  function renderGhRepoList(repos) {
    const q = ($('#gh-repo-filter').value || '').trim().toLowerCase();
    const filtered = (repos || []).filter(r => !q || !q.includes('/') && (r.full_name || '').toLowerCase().includes(q));
    const list = $('#gh-repo-list');
    list.innerHTML = '';
    if (!filtered.length) {
      list.innerHTML = '<div class="muted-note" style="padding:8px 0;">No repositories to show. Enter <code>owner/repo</code> above and click Open.</div>';
      return;
    }
    filtered.slice(0, 100).forEach(repo => {
      const row = document.createElement('button');
      row.className = 'gh-repo-item';
      row.innerHTML = `<span class="gh-repo-name">${esc(repo.full_name || (repo.owner + '/' + repo.name))}</span>${repo.private ? '<span class="gh-private-tag">private</span>' : ''}<span class="gh-repo-desc">${esc((repo.description || '').slice(0, 80))}</span>`;
      row.addEventListener('click', () => openGhRepo(repo.owner || (repo.full_name || '').split('/')[0], repo.name, repo.default_branch, repo.html_url, repo));
      list.appendChild(row);
    });
  }

  async function openGhRepoByFullName(fullName) {
    const clean = String(fullName || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').split('/').filter(Boolean);
    if (clean.length < 2) return ghLog('Enter repository as owner/repo (e.g. finch-devsoft/finch-code).');
    return openGhRepo(clean[0], clean[1]);
  }

  async function openGhRepo(owner, repo, defaultBranch, htmlUrl, repoObj) {
    if (!hasFinch()) return;
    ghLog(`Opening ${owner}/${repo}…`);
    let info = repoObj || null;
    if (!info) {
      const r = await window.finch.gh.getRepo(owner, repo);
      if (!r || !r.ok) { ghLog(`Could not open ${owner}/${repo}: ${(r && r.error) || 'not found or private (sign in?)'}`); return; }
      info = r.data;
    }
    state.gh.repo = { owner: info.owner || owner, name: info.name || repo, full_name: info.full_name || `${owner}/${repo}`, default_branch: info.default_branch || defaultBranch || 'main', html_url: info.html_url || htmlUrl || `https://github.com/${owner}/${repo}` };
    state.gh.branch = state.gh.repo.default_branch;

    $('#gh-repo-browser').classList.remove('hidden');
    $('#gh-repo-title').textContent = state.gh.repo.full_name;
    const brSel = $('#gh-branch-select');
    brSel.innerHTML = `<option value="${esc(state.gh.branch)}">${esc(state.gh.branch)}</option>`;
    const br = await window.finch.gh.listBranches(owner, repo);
    if (br && br.ok && Array.isArray(br.data)) {
      state.gh.branches = br.data;
      brSel.innerHTML = '';
      br.data.forEach(b => {
        const o = document.createElement('option');
        o.value = b.name; o.textContent = b.name + (b.protected ? ' 🔒' : '');
        if (b.name === state.gh.branch) o.selected = true;
        brSel.appendChild(o);
      });
    }
    await loadGhTree();
  }

  async function loadGhTree() {
    if (!state.gh.repo || !hasFinch()) return;
    const { owner, name } = state.gh.repo;
    const treeList = $('#gh-tree-list');
    treeList.innerHTML = '<div class="muted-note" style="padding:8px;">Loading file tree…</div>';
    const r = await window.finch.gh.getTree(owner, name, state.gh.branch);
    if (!r || !r.ok) {
      treeList.innerHTML = `<div class="muted-note" style="padding:8px;">Failed to load tree: ${esc((r && r.error) || '')}</div>`;
      return;
    }
    const d = r.data || {};
    state.gh.files = d.files || [];
    ghLog(`${state.gh.files.length} files on branch ${state.gh.branch}${d.truncated ? ' (truncated by GitHub)' : ''}. Click a file to open it in the editor; Ctrl+S commits directly to GitHub.`);
    renderGhTree();
  }

  function renderGhTree() {
    const container = $('#gh-tree-list');
    container.innerHTML = '';
    const q = ($('#gh-tree-filter').value || '').trim().toLowerCase();
    const files = state.gh.files.filter(f => !q || f.path.toLowerCase().includes(q));

    if (q) {
      files.slice(0, 400).forEach(f => container.appendChild(makeRemoteFileRow(f, 0)));
      if (!files.length) container.innerHTML = '<div class="muted-note" style="padding:8px;">No matching files.</div>';
      return;
    }

    // Build nested tree
    const root = { dirs: new Map(), files: [] };
    state.gh.files.forEach(f => {
      const parts = f.path.split('/');
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
        node = node.dirs.get(part);
      }
      node.files.push({ ...f, base: parts[parts.length - 1] });
    });

    // Recursion into specific parent element:
    const renderInto = (node, depth, prefix, parentEl) => {
      [...node.dirs.keys()].sort().forEach(dname => {
        const full = prefix ? `${prefix}/${dname}` : dname;
        const details = document.createElement('details');
        details.className = 'gh-dir-details';
        if (depth < 1) details.open = true;
        const summary = document.createElement('summary');
        summary.style.paddingLeft = (8 + depth * 12) + 'px';
        summary.textContent = dname + '/';
        details.appendChild(summary);
        const childWrap = document.createElement('div');
        renderInto(node.dirs.get(dname), depth + 1, full, childWrap);
        details.appendChild(childWrap);
        parentEl.appendChild(details);
      });
      node.files.sort((a, b) => a.base.localeCompare(b.base)).forEach(f => parentEl.appendChild(makeRemoteFileRow(f, depth + 1)));
    };
    renderInto(root, 0, '', container);
    if (!state.gh.files.length) container.innerHTML = '<div class="muted-note" style="padding:8px;">Repository has no files.</div>';
  }

  function makeRemoteFileRow(f, depth) {
    const row = document.createElement('div');
    row.className = 'gh-file-item';
    row.style.paddingLeft = (12 + depth * 12) + 'px';
    const label = f.base || f.path.split('/').pop();
    row.innerHTML = `<span class="gh-file-name">📄 ${esc(label)}</span><span class="gh-file-size">${f.size != null ? Math.round(f.size / 1024 * 10) / 10 + 'k' : ''}</span>`;
    row.title = f.path + ' — click to open (Ctrl+S to commit to GitHub)';
    row.addEventListener('click', () => {
      const r = state.gh.repo;
      if (r) openRemoteFile(r.owner, r.name, f.path, state.gh.branch, r.html_url);
    });
    return row;
  }

  $('#gh-tree-filter')?.addEventListener('input', renderGhTree);
  $('#gh-branch-select')?.addEventListener('change', async () => {
    state.gh.branch = $('#gh-branch-select').value;
    await loadGhTree();
  });
  $('#gh-new-branch')?.addEventListener('click', async () => {
    if (!state.gh.repo) return;
    if (!state.gh.authenticated) return showToast('Sign in to GitHub to create a branch.');
    const name = prompt('New branch name:', 'feature/finch-edit');
    if (!name || !name.trim()) return;
    const r = await window.finch.gh.createBranch(state.gh.repo.owner, state.gh.repo.name, name.trim(), state.gh.branch);
    if (r && r.ok) {
      showToast('Created branch ' + name.trim());
      const br = await window.finch.gh.listBranches(state.gh.repo.owner, state.gh.repo.name);
      if (br && br.ok) {
        const sel = $('#gh-branch-select');
        sel.innerHTML = '';
        br.data.forEach(b => { const o = document.createElement('option'); o.value = b.name; o.textContent = b.name; sel.appendChild(o); });
      }
      state.gh.branch = name.trim();
      selSetValue('#gh-branch-select', state.gh.branch);
      await loadGhTree();
    } else {
      showToast('Create branch failed: ' + ((r && r.error) || ''));
    }
  });
  function selSetValue(sel, v) { const el = $(sel); if (el) el.value = v; }

  async function cloneCurrentGhRepo() {
    if (!state.gh.repo) return;
    if (!hasFinch()) return;
    const r = state.gh.repo;
    const parent = await window.finch.dialog.chooseDir(state.workspace || undefined);
    if (!parent) return;
    openTaskModal(`Cloning ${r.full_name}`, taskIdNew('clone'));
    const res = await window.finch.gh.cloneRepo(r.owner, r.name, parent, state.gh.branch);
    taskAppend(res && res.ok ? `\nCloned to ${res.path}\n` : `\nClone failed: ${(res && res.error) || ''}\n`);
    taskDone(res && res.ok ? 'Clone complete — opening folder.' : 'Clone failed.');
    if (res && res.ok) await loadWorkspace(res.path);
  }
  if (hasFinch() && window.finch.gh) {
    window.finch.gh.onCloneProgress((text) => {
      if ($('#task-modal') && !$('#task-modal').classList.contains('hidden')) taskReplaceTail(String(text || ''));
    });
    window.finch.gh.onLoginEvent((ev) => {
      if (!ev) return;
      if (ev.type === 'output') $('#gh-login-log').textContent = cleanAnsi(ev.text || '').slice(-240);
      if (ev.type === 'code') {
        $('#gh-device-box').classList.remove('hidden');
        $('#gh-user-code').textContent = ev.userCode;
        $('#gh-device-status').textContent = 'Complete sign-in in the browser window that just opened…';
      }
    });
  }

  $('#gh-refresh-status')?.addEventListener('click', refreshGhStatus);
  $('#gh-btn-web')?.addEventListener('click', ghLoginWeb);
  $('#gh-btn-device')?.addEventListener('click', ghLoginDevice);
  $('#gh-btn-token')?.addEventListener('click', ghLoginToken);
  $('#gh-token-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') ghLoginToken(); });
  $('#gh-btn-logout')?.addEventListener('click', async () => {
    await window.finch.gh.logout();
    state.gh.repos = [];
    $('#gh-repo-list').innerHTML = '<div class="muted-note">Signed out.</div>';
    await refreshGhStatus();
    showToast('Signed out of GitHub');
  });
  $('#gh-load-repos')?.addEventListener('click', () => loadMyRepos(false));
  $('#gh-load-org')?.addEventListener('click', loadOrgRepos);
  $('#gh-repo-filter')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); loadOrgRepos(); } });
  $('#gh-repo-filter')?.addEventListener('input', () => { if (state.gh.repos.length) renderGhRepoList(state.gh.repos); });
  $('#gh-open-manual')?.addEventListener('click', () => openGhRepoByFullName($('#gh-manual-repo').value));
  $('#gh-manual-repo')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') openGhRepoByFullName($('#gh-manual-repo').value); });
  $('#gh-close-repo')?.addEventListener('click', () => { $('#gh-repo-browser').classList.add('hidden'); state.gh.repo = null; });
  $('#gh-clone-btn')?.addEventListener('click', cloneCurrentGhRepo);
  $('#gh-web-btn')?.addEventListener('click', () => { if (state.gh.repo) openExternal(state.gh.repo.html_url); });

  // ---------- Task output modal ----------
  function openTaskModal(title, taskId) {
    state.taskId = taskId;
    state.taskText = '';
    $('#task-modal-title').textContent = title || 'Task Output';
    $('#task-modal-status').textContent = 'Running…';
    $('#task-modal-output').textContent = '';
    $('#task-modal').classList.remove('hidden');
  }
  function taskAppend(text) {
    state.taskText += cleanAnsi(text);
    if (state.taskText.length > 400000) state.taskText = state.taskText.slice(-200000);
    $('#task-modal-output').textContent = state.taskText;
    $('#task-modal-output').scrollTop = $('#task-modal-output').scrollHeight;
  }
  function taskReplaceTail(text) {
    // Show recent live text chunk
    const clean = cleanAnsi(text);
    if (clean.trim()) { $('#task-modal-output').textContent = clean; $('#task-modal-output').scrollTop = $('#task-modal-output').scrollHeight; }
  }
  function taskDone(statusText) {
    $('#task-modal-status').textContent = statusText || 'Finished';
    flashStatus(statusText || 'Task finished');
  }
  function taskIdNew(prefix) { return `${prefix}-${Date.now()}`; }

  if (hasFinch() && window.finch.tasks && window.finch.tasks.onOutput) {
    window.finch.tasks.onOutput(({ taskId, data }) => {
      if (taskId && state.taskId && taskId !== state.taskId && !String(state.taskId).startsWith('clone')) return;
      taskAppend(data);
    });
  }
  const closeTaskModal = () => $('#task-modal').classList.add('hidden');
  $('#task-modal-close').addEventListener('click', closeTaskModal);
  $('#task-modal-done').addEventListener('click', closeTaskModal);

  // ---------- Docker ----------
  async function refreshDocker() {
    if (!hasFinch() || !window.finch.docker) return;
    $('#docker-status-text').textContent = 'Checking Docker…';
    try {
      const st = await window.finch.docker.status();
      state.docker.containers = st.containers || [];
      $('#docker-status-text').innerHTML = st.installed
        ? (st.running
          ? `<span style="color:#7fd9a8">● Docker running</span> · Client: ${esc(st.version || '')} · Server: ${esc(st.serverVersion || '')}`
          : `<span style="color:#ffbf7a">● Docker installed, daemon not running</span> · ${esc(st.version || '')}`)
        : '<span style="color:#ff9f7a">Docker is not installed</span> — click "Setup Docker (docker.sh)" below.';
      renderDockerContainers();
    } catch (e) {
      $('#docker-status-text').textContent = 'Docker check failed: ' + (e.message || e);
    }
  }

  function renderDockerContainers() {
    const wrap = $('#docker-containers');
    const sel = $('#docker-exec-container');
    wrap.innerHTML = '';
    sel.innerHTML = '';
    const list = state.docker.containers || [];
    if (!list.length) wrap.innerHTML = '<div class="muted-note">No running containers.</div>';
    list.forEach(c => {
      const row = document.createElement('div');
      row.className = 'docker-c-item';
      row.innerHTML = `
        <div class="docker-c-head"><strong>${esc(c.name)}</strong><span class="muted-note">${esc(c.image)}</span></div>
        <div class="muted-note" style="font-size:11px;">${esc(c.status || '')}</div>
        <div class="docker-c-btns">
          <button class="btn-primary-small" data-act="start">Start</button>
          <button class="btn-primary-small" data-act="stop">Stop</button>
          <button class="btn-primary-small" data-act="restart">Restart</button>
          <button class="btn-primary-small" data-act="logs">Logs</button>
          <button class="btn-primary-small" data-act="rm">Remove</button>
        </div>`;
      row.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
        const act = b.dataset.act;
        const id = taskIdNew('docker');
        openTaskModal(`Docker ${act}: ${c.name}`, id);
        const res = await window.finch.docker.action(act, c.name, id, state.workspace);
        taskDone(res && res.ok ? `docker ${act} succeeded` : `docker ${act} exited with code ${res ? res.code : 1}`);
        if (act !== 'logs') setTimeout(refreshDocker, 800);
      }));
      wrap.appendChild(row);
      const opt = document.createElement('option');
      opt.value = c.name; opt.textContent = c.name;
      sel.appendChild(opt);
    });
  }

  $('#docker-refresh')?.addEventListener('click', refreshDocker);
  $('#docker-open-task-log')?.addEventListener('click', () => $('#task-modal').classList.remove('hidden'));
  $('#docker-install-setup')?.addEventListener('click', async () => {
    if (!hasFinch() || !window.finch.docker) return;
    const id = taskIdNew('docker-setup');
    openTaskModal('Install Docker & dependencies (docker.sh)', id);
    const res = await window.finch.docker.installSetup(id);
    taskDone(res && res.ok ? 'Docker setup finished. You may need to log out/in for group permissions.' : 'Docker setup exited with code ' + (res ? res.code : 1));
    refreshDocker();
  });
  $('#docker-install-helper')?.addEventListener('click', async () => {
    const id = taskIdNew('helper');
    openTaskModal('Install finch-docker helper', id);
    const res = await window.finch.docker.action('setupHelper', '', id, state.workspace);
    taskDone(res && res.ok ? 'finch-docker helper installed in ~/.local/bin' : 'Helper install failed');
  });
  $('#docker-run-project')?.addEventListener('click', async () => {
    const id = taskIdNew('runproj');
    openTaskModal(`Run project in Docker (${state.product.slug})`, id);
    const cwd = state.workspace || undefined;
    await window.finch.docker.action('setupHelper', '', id + '-h', cwd);
    const res = await window.finch.docker.action('runProject', state.product.slug, id, cwd);
    taskDone(res && res.ok ? 'Project Docker run completed' : 'Project run exited ' + (res ? res.code : 1));
    refreshDocker();
  });
  $('#docker-compose-up')?.addEventListener('click', async () => {
    const id = taskIdNew('compose-up');
    openTaskModal('docker compose up -d', id);
    const res = await window.finch.docker.action('composeUp', '', id, state.workspace);
    taskDone(res && res.ok ? 'Compose up complete' : 'Compose up failed');
    refreshDocker();
  });
  $('#docker-compose-down')?.addEventListener('click', async () => {
    const id = taskIdNew('compose-down');
    openTaskModal('docker compose down', id);
    const res = await window.finch.docker.action('composeDown', '', id, state.workspace);
    taskDone(res && res.ok ? 'Compose down complete' : 'Compose down failed');
    refreshDocker();
  });
  $('#docker-exec-run')?.addEventListener('click', async () => {
    const container = $('#docker-exec-container').value;
    const cmd = ($('#docker-exec-cmd').value || '').trim() || 'ls -la /workspace';
    if (!container) return showToast('No container selected — start a container or Run Project in Docker first.');
    const id = taskIdNew('exec');
    openTaskModal(`docker exec ${container}: ${cmd}`, id);
    const res = await window.finch.docker.execCapture(container, cmd, state.workspace, id);
    taskDone(res && res.ok ? 'Command exited 0' : `Command exited ${res ? res.code : 1}`);
  });

  // ---------- Upgrades ----------
  function assetOsName() {
    const p = state.system.platform;
    if (p === 'darwin') return 'mac';
    if (p === 'win32') return 'win';
    return 'linux';
  }
  function assetArchName() {
    return state.system.arch === 'arm64' ? 'arm64' : 'x64';
  }
  function extForPlatform() {
    const os = assetOsName();
    if (os === 'mac') return 'dmg';
    if (os === 'win') return 'exe';
    return 'deb';
  }
  async function getLatestReleaseInfo() {
    if (state.latestRelease) return state.latestRelease;
    try {
      const res = await fetch(GH_API_LATEST, { headers: { Accept: 'application/vnd.github+json' } });
      if (res.ok) {
        const d = await res.json();
        state.latestRelease = { tag: d.tag_name, version: String(d.tag_name || '').replace(/^v/, ''), htmlUrl: d.html_url, body: d.body || '', assets: d.assets || [] };
        return state.latestRelease;
      }
    } catch (_) {}
    return null;
  }

  async function checkForUpdates(showMessage = false) {
    const local = state.version || '1.1.0';
    const rel = await getLatestReleaseInfo();
    openUpdateModal(rel, local);
    if (showMessage && rel) showToast(rel.version === local ? 'Up to date' : `Update available: v${rel.version}`);
  }

  async function openUpdateModal(rel, local) {
    const latest = rel ? rel.version : 'unknown';
    const p = state.product || {};
    $('#update-title').textContent = `Upgrade ${p.name || 'Finch Code'}`;
    const platform = state.system.platform;
    let howHtml = '';
    if (platform === 'linux') {
      howHtml = `<div class="setting-group"><h3>Linux upgrades</h3><p class="muted-note">With the Finch APT repository configured (run "Setup APT repo"), every upgrade works with standard <code>sudo apt upgrade</code>:</p><pre class="cmd-pre">sudo apt update &amp;&amp; sudo apt upgrade\n# Or just this package:\nsudo apt install --only-upgrade ${esc(p.aptPackage || p.slug || 'finch-code')}</pre></div>`;
    } else if (platform === 'darwin') {
      howHtml = `<div class="setting-group"><h3>macOS upgrades</h3><p class="muted-note">Via Homebrew (tap finch-devsoft/finch) or direct DMG download:</p><pre class="cmd-pre">brew tap finch-devsoft/finch\nbrew upgrade --cask ${esc(p.slug || 'finch-code')}</pre><p class="muted-note">macOS 12.0 Monterey or later is required.</p></div>`;
    } else {
      howHtml = `<div class="setting-group"><h3>Windows upgrades</h3><p class="muted-note">Upgrades run the latest signed installer silently (NSIS <code>/S</code>) in place — settings and projects are kept.</p><pre class="cmd-pre">irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/upgrade.ps1 | iex</pre></div>`;
    }
    $('#update-body').innerHTML = `
      <div>Current version: <strong>v${esc(local)}</strong> &middot; Latest release: <strong>v${esc(latest)}</strong></div>
      <div class="muted-note">${rel ? (latest === local ? 'You are on the latest release.' : 'A newer release is available — click "Upgrade Now" to install it.') : 'Could not query GitHub latest release right now — Upgrade Now will fetch the latest installer.'}</div>
      ${howHtml}
      <div class="muted-note">APT package: <code>${esc(p.aptPackage || p.slug)}</code> &middot; Product slug: <code>${esc(p.slug)}</code></div>
    `;
    $('#update-modal').classList.remove('hidden');
    $('#update-download-btn').onclick = async () => {
      const r = await getLatestReleaseInfo();
      const ver = r ? r.version : local;
      const tag = r ? r.tag : `v${ver}`;
      const file = `${p.slug}-${ver}-${assetOsName()}-${assetArchName()}.${extForPlatform()}`;
      const url = `https://github.com/finch-devsoft/finch-code/releases/download/${tag}/${file}`;
      openExternal(url);
    };
  }

  async function runUpgrade() {
    if (!hasFinch() || !window.finch.upgrade) return showToast('Upgrade is available in the desktop app.');
    $('#update-modal').classList.add('hidden');
    const id = taskIdNew('upgrade');
    openTaskModal(`Upgrading ${state.product.name}`, id);
    const res = await window.finch.upgrade.run(id);
    taskDone(res && res.ok ? 'Upgrade finished! Restart the IDE to use the new version.' : 'Upgrade exited with code ' + (res ? res.code : 1));
  }
  $('#btn-upgrade-top')?.addEventListener('click', () => checkForUpdates(false));
  $('#update-close')?.addEventListener('click', () => $('#update-modal').classList.add('hidden'));
  $('#update-run-btn')?.addEventListener('click', runUpgrade);
  $('#update-apt-btn')?.addEventListener('click', async () => {
    $('#update-modal').classList.add('hidden');
    const id = taskIdNew('apt');
    openTaskModal('Configure Finch APT repository', id);
    const res = await window.finch.upgrade.setupAptRepo(id);
    taskDone(res && res.ok ? 'APT repo configured! You can now run: sudo apt update && sudo apt upgrade' : 'APT setup failed (may need sudo password / Debian-based system).');
  });

  // ---------- IDE Family modal ----------
  async function openFamilyModal() {
    $('#family-modal').classList.remove('hidden');
    renderFamilyGrid();
  }
  function closeFamilyModal() { $('#family-modal').classList.add('hidden'); }
  $('#family-close').addEventListener('click', closeFamilyModal);
  $('#family-modal').addEventListener('click', (e) => { if (e.target === $('#family-modal')) closeFamilyModal(); });
  $('#btn-open-family').addEventListener('click', openFamilyModal);
  $('#welcome-family').addEventListener('click', openFamilyModal);

  async function renderFamilyGrid() {
    const grid = $('#family-grid');
    if (!state.productsCatalog.length && hasFinch()) {
      try {
        const res = await window.finch.product.list();
        state.productsCatalog = (res && res.products) || [];
      } catch (_) {}
    }
    if (!state.productsCatalog.length) {
      grid.innerHTML = `<div class="muted-note">See all IDEs and downloads at <a href="${SITE_URL}">${SITE_URL}</a></div>`;
      return;
    }
    renderWelcomeFamilyStrip();
    const rel = await getLatestReleaseInfo();
    const ver = rel ? rel.version : state.version;
    const tag = rel ? rel.tag : `v${ver}`;
    const baseDl = `https://github.com/finch-devsoft/finch-code/releases/download/${tag}`;

    grid.innerHTML = '';
    state.productsCatalog.forEach(p => {
      const isCurrent = p.slug === state.product.slug;
      const card = document.createElement('div');
      card.className = 'family-card' + (isCurrent ? ' family-current' : '');
      card.style.setProperty('--card-accent', p.accent || '#f28a2e');
      card.style.setProperty('--card-accent2', p.accent2 || p.accent || '#ff6a3d');
      const iconHtml = isCurrent && state.product.iconDataUrl
        ? `<img src="${state.product.iconDataUrl}" width="44" height="44" alt="" class="family-icon-img">`
        : `<div class="family-mono">${esc(p.monogram || 'F')}</div>`;
      card.innerHTML = `
        <div class="family-card-head">
          ${iconHtml}
          <div>
            <div class="family-card-title">${esc(p.name)} ${isCurrent ? '<span class="pill-current">Running</span>' : ''}</div>
            <div class="muted-note" style="font-size:11px;">${esc(p.tagline || '')}</div>
          </div>
        </div>
        <div class="family-langs">${(p.languages || []).map(l => `<span class="lang-chip">${esc(l)}</span>`).join('')}</div>
        ${p.bigApp ? `<div class="family-note-warn">Big app, not ideal for everyone · Requires ≥ ${esc(String(p.minRamGb))} GB RAM.</div>` : `<div class="muted-note" style="font-size:11px;">Min RAM: ${esc(String(p.minRamGb || 1))} GB</div>`}
        <div class="family-dl-grid">
          <div class="family-dl-col"><span class="dl-os">Linux</span>
            <a data-url="${baseDl}/${p.slug}-${ver}-linux-x64.deb" href="#">x64 .deb</a>
            <a data-url="${baseDl}/${p.slug}-${ver}-linux-arm64.deb" href="#">ARM64 .deb</a>
            <a data-url="${baseDl}/${p.slug}-${ver}-linux-x64.tar.gz" href="#">x64 tar.gz</a>
          </div>
          <div class="family-dl-col"><span class="dl-os">macOS 12+</span>
            <a data-url="${baseDl}/${p.slug}-${ver}-mac-arm64.dmg" href="#">Apple Silicon</a>
            <a data-url="${baseDl}/${p.slug}-${ver}-mac-x64.dmg" href="#">Intel</a>
          </div>
          <div class="family-dl-col"><span class="dl-os">Windows 10/11</span>
            <a data-url="${baseDl}/${p.slug}-${ver}-win-x64.exe" href="#">x64 .exe</a>
            <a data-url="${baseDl}/${p.slug}-${ver}-win-arm64.exe" href="#">ARM64 .exe</a>
          </div>
        </div>
        <div class="family-card-footer">
          <a data-url="${baseDl}/${p.slug}-brandkit.zip" href="#" class="family-kit-link">⬇ Brandkit (.zip)</a>
          ${isCurrent ? '' : `<button class="btn-primary-small family-switch-btn" data-slug="${esc(p.slug)}">Download ${esc(p.shortName || p.name)}</button>`}
        </div>
      `;
      card.querySelectorAll('a[data-url]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); openExternal(a.dataset.url); }));
      card.querySelector('.family-switch-btn')?.addEventListener('click', () => openExternal(`https://github.com/finch-devsoft/finch-code/releases/latest`));
      grid.appendChild(card);
    });
  }

  function openExternal(url) {
    if (!url) return;
    if (hasFinch() && window.finch.shell && window.finch.shell.openExternal) {
      window.finch.shell.openExternal(url);
    } else if (hasFinch() && window.finch.gh && window.finch.gh.openUrl) {
      window.finch.gh.openUrl(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }

  // ---------- Command Palette ----------
  const paletteModal = $('#palette-modal');
  const paletteInput = $('#palette-input');
  const paletteList = $('#palette-list');
  const commands = [
    { name: 'Open Folder', run: openFolder },
    { name: 'Open File', run: openFileDialog },
    { name: 'Save File (or Commit to GitHub for cloud files)', run: saveActiveFile },
    { name: 'Toggle Terminal', run: () => $('#terminal-panel').classList.toggle('collapsed') },
    { name: 'Terminal: New Interactive Shell', run: startInteractiveShell },
    { name: 'Open Settings', run: openSettings },
    { name: 'Focus AI Chat', run: () => { switchPanel('ai'); $('#ai-input').focus(); } },
    { name: 'AI: Auto Fix Current File (respects view-only)', run: applyAiFix },
    { name: 'AI: Setup Free Local AI (Ollama + qwen2.5-coder:0.5b)', run: setupLocalAi },
    { name: 'AI: Check Local AI Status', run: () => { switchPanel('ai'); refreshAiStatus(true); } },
    { name: 'GitHub: Sign in with OAuth (Browser)', run: () => { switchPanel('github'); ghLoginWeb(); } },
    { name: 'GitHub: Sign in with Device Code', run: () => { switchPanel('github'); ghLoginDevice(); } },
    { name: 'GitHub: Browse My Repositories', run: () => { switchPanel('github'); loadMyRepos(false); } },
    { name: 'Docker: Show Docker Panel', run: () => switchPanel('docker') },
    { name: 'Docker: Setup Docker (docker.sh)', run: () => $('#docker-install-setup').click() },
    { name: 'Docker: Run Project in Docker', run: () => $('#docker-run-project').click() },
    { name: 'IDE Family: All Finch IDEs & Brandkits', run: openFamilyModal },
    { name: 'Check for Updates', run: () => checkForUpdates(true) },
    { name: 'Upgrade This IDE', run: runUpgrade },
    { name: 'APT: Setup Finch APT repository (sudo apt upgrade)', run: () => $('#update-apt-btn').click() },
    { name: 'Git: Status', run: () => $('#git-status').click() },
    { name: 'Git: Pull', run: () => $('#git-pull').click() },
    { name: 'Git: Push', run: () => $('#git-push').click() },
    { name: 'Open Finch Website', run: () => openExternal(SITE_URL) },
  ];
  function openPalette() { paletteModal.classList.remove('hidden'); paletteInput.value = ''; renderPalette(''); paletteInput.focus(); }
  function closePalette() { paletteModal.classList.add('hidden'); }
  function renderPalette(filter) {
    const q = (filter || '').toLowerCase();
    paletteList.innerHTML = '';
    commands.filter(c => c.name.toLowerCase().includes(q)).forEach(c => {
      const b = document.createElement('button'); b.className = 'palette-item'; b.textContent = c.name;
      b.onclick = () => { closePalette(); c.run(); };
      paletteList.appendChild(b);
    });
  }
  paletteInput?.addEventListener('input', e => renderPalette(e.target.value));
  paletteInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const first = paletteList.querySelector('.palette-item'); if (first) first.click(); } });
  $('#palette-close')?.addEventListener('click', closePalette);
  paletteModal?.addEventListener('click', (e) => { if (e.target === paletteModal) closePalette(); });

  // ---------- Local git / search wiring ----------
  $('#btn-open-folder').addEventListener('click', openFolder);
  $('#btn-refresh-tree').addEventListener('click', refreshTree);
  $('#welcome-open-folder').addEventListener('click', openFolder);
  $('#welcome-open-file').addEventListener('click', openFileDialog);
  $('#btn-open-folder-2')?.addEventListener('click', openFolder);

  function gitOut(text) { const el = $('#git-output'); if (el) el.textContent = text; }
  async function runGit(cmd) {
    if (!hasFinch()) { gitOut('Git actions are available in the desktop app.'); return; }
    const cwd = state.workspace || (await window.finch.getHome());
    gitOut(`$ ${cmd}\n\nRunning...`);
    const res = await window.finch.term.execCapture(cmd, cwd);
    const output = (res && (res.output || ((res.out || '') + (res.err ? `\n${res.err}` : '')))) || '';
    gitOut(`$ ${cmd}\n${cleanAnsi(output)}\n[exit ${res ? res.code : 1}]`.trim());
    if (/status|pull|commit|clone|push/.test(cmd)) refreshTree();
  }
  $('#git-status')?.addEventListener('click', () => runGit('git status'));
  $('#git-pull')?.addEventListener('click', () => runGit('git pull'));
  $('#git-push')?.addEventListener('click', () => runGit('git push'));
  $('#search-run')?.addEventListener('click', async () => {
    const q = ($('#search-input').value || '').trim();
    const out = $('#search-results');
    if (!q) { out.textContent = 'Enter a search query.'; return; }
    if (!hasFinch()) { out.textContent = 'Search is available in the desktop app.'; return; }
    out.textContent = 'Searching...';
    const cwd = state.workspace || (await window.finch.getHome());
    const isWin = state.system.platform === 'win32';
    const cmd = isWin
      ? `Get-ChildItem -Recurse -File -Exclude node_modules | Select-String -SimpleMatch ${JSON.stringify(q)} | Select-Object -First 100 | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line)" }`
      : `grep -RIn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist ${JSON.stringify(q)} . | head -n 120`;
    const res = await window.finch.term.execCapture(cmd, cwd);
    out.textContent = cleanAnsi((res && (res.output || '')) || 'No matches.').slice(0, 10000);
  });
  $('#search-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#search-run').click(); } });
  $('#git-commit')?.addEventListener('click', async () => {
    const msg = ($('#git-commit-msg').value || 'Update with Finch').replace(/"/g, '\\"');
    await runGit(`git add -A && git commit -m "${msg}" || echo "No commit created"`);
  });
  $('#git-clone')?.addEventListener('click', async () => {
    const url = ($('#git-clone-url').value || '').trim();
    if (!url) { gitOut('Enter a repository URL to clone.'); return; }
    const cwd = state.workspace || (await window.finch.getHome());
    const m = url.match(/\/([^/]+?)(?:\.git)?$/);
    const folderName = m ? m[1] : 'repo';
    await runGit(`git clone ${JSON.stringify(url)} ${JSON.stringify(folderName)}`);
    const clonedPath = cwd.replace(/[\\/]$/, '') + '/' + folderName;
    if (hasFinch()) {
      const st = await window.finch.fs.stat(clonedPath);
      if (st && st.ok && st.isDir) { await loadWorkspace(clonedPath); switchPanel('explorer'); }
    }
  });
  $('#git-open-remote')?.addEventListener('click', () => runGit('git remote -v'));
  $('#git-auth')?.addEventListener('click', () => { switchPanel('github'); ghLoginWeb(); });

  // ---------- Native menu events ----------
  if (hasFinch() && window.finch.menu) {
    const m = window.finch.menu;
    m.onOpenFolder && m.onOpenFolder(() => openFolder());
    m.onOpenFile && m.onOpenFile(() => openFileDialog());
    m.onSave && m.onSave(() => saveActiveFile());
    m.onToggleTerminal && m.onToggleTerminal(() => $('#terminal-panel').classList.toggle('collapsed'));
    m.onNewShell && m.onNewShell(() => startInteractiveShell());
    m.onOpenFamily && m.onOpenFamily(() => openFamilyModal());
    m.onOpenDocker && m.onOpenDocker(() => switchPanel('docker'));
    m.onCheckUpdates && m.onCheckUpdates(() => checkForUpdates(true));
    m.onRunUpgrade && m.onRunUpgrade(() => runUpgrade());
  }
  if (hasFinch() && window.finch.app && window.finch.app.onOpenPath) {
    window.finch.app.onOpenPath(async (p) => {
      if (!p || !window.finch.fs) return;
      try {
        const st = await window.finch.fs.stat(p);
        if (st && st.ok && st.isDir) await loadWorkspace(p);
        else if (st && st.ok && st.isFile) { const dir = p.split(/[\\/]/).slice(0, -1).join('/'); if (dir) await loadWorkspace(dir); await openFile(p); }
      } catch (_) {}
    });
  }

  function showToast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.remove(), 4200);
  }

  // ---------- Init ----------
  async function init() {
    applySettings();
    setupCrossIdeSync();
    if (!hasFinch()) {
      termPrintln('Finch Code UI preview (desktop features disabled in browser).', 'term-dim');
      $('#workspace-name').textContent = 'Desktop app only';
      return;
    }

    // Load product identity + RAM
    try {
      const info = await window.finch.product.get();
      if (info && info.product) state.product = info.product;
      if (info && info.ram) state.ram = info.ram;
      if (info && info.system) state.system = info.system;
    } catch (e) { console.error('product.get failed', e); }

    try {
      const list = await window.finch.product.list();
      if (list && Array.isArray(list.products)) state.productsCatalog = list.products;
    } catch (_) {}

    try { state.version = (await window.finch.app.version()) || state.version; } catch (_) {}

    applyProductBranding();
    renderWelcomeFamilyStrip();
    applySettings();

    const home = await window.finch.getHome();
    termPrintln(`${state.product.name} v${state.version} — welcome.`, 'term-dim');
    termPrintln(`Finch IDE Family (JetBrains-style dedicated IDEs + flagship ALL). Regular updates, new IDEs regularly.`, 'term-dim');
    if (state.ram) termPrintln(`Total RAM detected: ${state.ram.totalGb} GB (minimum for this IDE: ${state.ram.minGb} GB).`, state.ram.meetsMinimum ? 'term-dim' : 'term-err');
    termPrintln(`Home: ${home}. Open a folder — shared folders sync live with other Finch IDEs (unsupported file types open view-only).`, 'term-dim');

    loadAllKeys().then(async () => {
      // If free local AI is already running with our model, default to it automatically for free AI out of the box
      try {
        const raw = await window.finch.ai.localStatus();
        const st = (raw && raw.status) ? raw.status : raw;
        if (st && st.running && st.modelInstalled && (!state.settings.provider || state.settings.provider === 'builtin')) {
          saveSettings({ ...state.settings, provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5-coder:0.5b' });
        }
      } catch (_) {}
    });

    refreshGhStatus();
  }

  init();
})();
