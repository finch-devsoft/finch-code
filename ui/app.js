(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  // State
  const state = {
    workspace: null,
    tree: [],
    openFiles: [], // { path, name, content, savedContent, language }
    activePath: null,
    termId: null,
    termCwd: null,
    settings: loadSettings(),
  };

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem('finch.settings') || '{}');
      return Object.assign({ provider: 'builtin', model: 'finch-lite', wrap: 'off', tabsize: '2', endpoint: '', apikey: '' }, s);
    } catch { return { provider: 'builtin', model: 'finch-lite', wrap: 'off', tabsize: '2', endpoint: '', apikey: '' }; }
  }
  function saveSettings(s) {
    state.settings = s;
    localStorage.setItem('finch.settings', JSON.stringify(s));
    applySettings();
  }
  function applySettings() {
    const s = state.settings || {};
    let label = 'No model connected';
    if (s.provider === 'builtin') label = 'Finch Lite (built-in, free)';
    else if (s.provider && s.provider !== 'none' && s.model) label = `${s.provider}: ${s.model}`;
    $('#ai-model-label').textContent = label;
    $('#status-ai').textContent = s.provider === 'builtin' ? 'Finch AI: Lite' : (s.provider && s.provider !== 'none' && s.model ? `Finch AI: ${s.model}` : 'Finch AI: Off');
    const wrap = s.wrap === 'on' ? 'soft' : 'off';
    $('#code-editor').setAttribute('wrap', wrap);
    const tab = parseInt(s.tabsize || '2', 10);
    $('#code-editor').style.tabSize = String(tab);
  }

  // ---------- Panels ----------
  $$('.ab-btn[data-panel]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.ab-btn[data-panel]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const panel = btn.dataset.panel;
      $$('.panel-view').forEach(v => v.classList.add('hidden'));
      const el = $(`#panel-${panel}`);
      if (el) el.classList.remove('hidden');
    });
  });

  // ---------- Workspace / Tree ----------
  async function openFolder() {
    if (!window.finch) return;
    const dir = await window.finch.dialog.openFolder();
    if (!dir) return;
    await loadWorkspace(dir);
  }

  async function loadWorkspace(dir) {
    state.workspace = dir;
    $('#workspace-name').textContent = dir.split(/[\\/]/).pop() || dir;
    $('#workspace-name').title = dir;
    state.termCwd = dir;
    await refreshTree();
    setStatusBranch(dir);
  }

  function setStatusBranch(dir) {
    // best-effort: show folder name as branch placeholder
    $('#status-branch-name').textContent = dir ? (dir.split(/[\\/]/).pop() || 'workspace') : 'no repo';
  }


  function renderEntries(entries, parent, depth) {
    entries.forEach(entry => {
      const row = document.createElement('div');
      row.className = `tree-item ${entry.type === 'dir' ? 'dir' : 'file'}`;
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

      row.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (entry.type === 'dir') {
          await toggleDir(entry, row);
        } else {
          await openFile(entry.path);
        }
      });

      parent.appendChild(row);

      if (entry.type === 'dir' && entry.expanded && entry.children) {
        renderEntries(entry.children, parent, depth + 1);
      }
    });
  }

  async function toggleDir(entry, row) {
    entry.expanded = !entry.expanded;
    if (entry.expanded && !entry.loaded) {
      entry.children = await readDirTree(entry.path, entry.depth + 1);
      entry.loaded = true;
    }
    // re-render whole tree for simplicity
    await rerenderTree();
  }

  // flatten tree state holder
  let treeState = [];
  async function readDirTree(dir, depth) {
    const res = await window.finch.fs.readDir(dir);
    if (!res || !res.ok) return [];
    return (res.entries || []).map(e => ({ ...e, depth, expanded: false, children: null, loaded: false }));
  }
  async function rerenderTree() {
    // We use a simple re-read of top level plus expanded map
    // For simplicity, rebuild from stored treeState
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
      const b = $('#btn-open-folder-2');
      if (b) b.addEventListener('click', openFolder);
      return;
    }
    tree.innerHTML = '<div class="empty-tree"><p class="muted-note">Loading...</p></div>';
    const prevExpanded = collectExpanded(treeState);
    treeState = await readDirTree(state.workspace, 0);
    await restoreExpanded(treeState, prevExpanded);
    await rerenderTree();
  }

  function collectExpanded(entries, map = new Set()) {
    for (const e of entries || []) {
      if (e.type === 'dir' && e.expanded) {
        map.add(e.path);
        collectExpanded(e.children, map);
      }
    }
    return map;
  }
  async function restoreExpanded(entries, expandedSet) {
    for (const e of entries || []) {
      if (e.type === 'dir' && expandedSet.has(e.path)) {
        e.expanded = true;
        e.children = await readDirTree(e.path, e.depth + 1);
        e.loaded = true;
        await restoreExpanded(e.children, expandedSet);
      }
    }
  }

  function extClass(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (['ts','tsx'].includes(ext)) return 'ts';
    if (['js','jsx','mjs','cjs'].includes(ext)) return 'js';
    if (['json'].includes(ext)) return 'json';
    if (['md','mdx'].includes(ext)) return 'md';
    if (['css','scss','sass'].includes(ext)) return 'css';
    if (['html','htm'].includes(ext)) return 'html';
    if (['py'].includes(ext)) return 'py';
    if (['go'].includes(ext)) return 'go';
    if (['rs'].includes(ext)) return 'rs';
    return '';
  }

  function langFromName(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    const map = { js:'JavaScript', jsx:'JavaScript', ts:'TypeScript', tsx:'TypeScript', py:'Python', rs:'Rust', go:'Go', java:'Java', c:'C', cpp:'C++', h:'C/C++ Header', cs:'C#', html:'HTML', css:'CSS', scss:'SCSS', json:'JSON', md:'Markdown', yml:'YAML', yaml:'YAML', sh:'Shell', bash:'Shell', toml:'TOML', xml:'XML', sql:'SQL', rb:'Ruby', php:'PHP', swift:'Swift', kt:'Kotlin' };
    map['tsx']='TypeScript'; map['jsx']='JavaScript'; map['vue']='Vue'; map['svelte']='Svelte'; map['lua']='Lua'; map['dart']='Dart'; map['scala']='Scala'; map['r']='R'; map['m']='Objective-C'; map['mm']='Objective-C++'; map['pl']='Perl'; map['pm']='Perl'; map['ex']='Elixir'; map['exs']='Elixir'; map['erl']='Erlang'; map['hs']='Haskell'; map['clj']='Clojure'; map['zig']='Zig'; map['nim']='Nim'; map['tf']='Terraform'; map['dockerfile']='Dockerfile'; return map[ext] || (name.toLowerCase()==='dockerfile' ? 'Dockerfile' : 'Plain Text');
  }
  // ---------- Files / Editor ----------
  async function openFile(filePath) {
    if (!filePath) return;
    const existing = state.openFiles.find(f => f.path === filePath);
    if (existing) {
      setActiveFile(filePath);
      return;
    }
    const res = await window.finch.fs.readFile(filePath);
    if (!res || !res.ok) {
      showToast(res && res.error ? res.error : 'Could not open file.');
      return;
    }
    const name = filePath.split(/[\\/]/).pop();
    const file = {
      path: filePath,
      name,
      content: res.content,
      savedContent: res.content,
      language: langFromName(name),
    };
    state.openFiles.push(file);
    renderTabs();
    setActiveFile(filePath);
  }

  async function openFileDialog() {
    if (!window.finch) return;
    const p = await window.finch.dialog.openFile();
    if (p) await openFile(p);
  }

  function setActiveFile(path) {
    state.activePath = path;
    const file = state.openFiles.find(f => f.path === path);
    if (!file) return;
    $('#welcome').classList.add('hidden');
    $('#editor-surface').classList.remove('hidden');
    const editor = $('#code-editor');
    editor.value = file.content;
    $('#breadcrumb').textContent = file.path;
    $('#status-lang').textContent = file.language;
    updateGutter();
    updateCursorPos();
    renderTabs();
    rerenderTreeActive();
  }

  function rerenderTreeActive() {
    // lightweight: just toggle active classes
    $$('#file-tree .tree-item').forEach(el => {
      el.classList.toggle('active', el.dataset.path === state.activePath);
    });
  }

  function closeFile(path) {
    const idx = state.openFiles.findIndex(f => f.path === path);
    if (idx === -1) return;
    const file = state.openFiles[idx];
    if (file.content !== file.savedContent) {
      const ok = confirm(`${file.name} has unsaved changes. Close anyway?`);
      if (!ok) return;
    }
    state.openFiles.splice(idx, 1);
    if (state.activePath === path) {
      const next = state.openFiles[idx] || state.openFiles[idx - 1] || null;
      state.activePath = null;
      if (next) {
        setActiveFile(next.path);
      } else {
        showWelcome();
      }
    }
    renderTabs();
  }

  function showWelcome() {
    $('#editor-surface').classList.add('hidden');
    $('#welcome').classList.remove('hidden');
    $('#breadcrumb').textContent = '';
    $('#status-lang').textContent = 'Plain Text';
    $('#status-pos').textContent = 'Ln 1, Col 1';
    state.activePath = null;
    rerenderTreeActive();
  }

  function renderTabs() {
    const tabs = $('#tabs');
    tabs.innerHTML = '';
    state.openFiles.forEach(file => {
      const tab = document.createElement('div');
      tab.className = 'tab' + (file.path === state.activePath ? ' active' : '') + (file.content !== file.savedContent ? ' dirty' : '');
      tab.title = file.path;

      const dot = document.createElement('span');
      dot.className = 'tab-dot';
      tab.appendChild(dot);

      const name = document.createElement('span');
      name.className = 'tab-name';
      name.textContent = file.name;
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
    if (!file || !window.finch) return;
    const res = await window.finch.fs.writeFile(file.path, file.content);
    if (res && res.ok) {
      file.savedContent = file.content;
      renderTabs();
      flashStatus('Saved');
    } else {
      showToast((res && res.error) || 'Could not save file.');
    }
  }

  function flashStatus(msg) {
    const el = $('#status-errors');
    const prev = el.textContent;
    el.textContent = '✓ ' + msg;
    setTimeout(() => { el.textContent = prev === '✓ ' + msg ? '✓ Ready' : (activeFile() && activeFile().content !== activeFile().savedContent ? '● Unsaved changes' : '✓ Ready'); }, 1200);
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
    for (let i = 0; i < pos; i++) {
      if (val[i] === '\n') { line++; col = 1; } else { col++; }
    }
    $('#status-pos').textContent = `Ln ${line}, Col ${col}`;
  }

  function markDirty() {
    const file = activeFile();
    if (!file) return;
    file.content = $('#code-editor').value;
    const dirty = file.content !== file.savedContent;
    $('#status-errors').textContent = dirty ? '● Unsaved changes' : '✓ Ready';
    $('#status-errors').className = 'status-item ' + (dirty ? '' : 'status-ok');
    renderTabs();
  }

  // Editor events
  const editor = $('#code-editor');
  editor.addEventListener('input', () => { markDirty(); updateGutter(); updateCursorPos(); });
  editor.addEventListener('scroll', () => { $('#gutter').scrollTop = editor.scrollTop; });
  editor.addEventListener('click', updateCursorPos);
  editor.addEventListener('keyup', updateCursorPos);
  editor.addEventListener('keydown', (e) => {
    const tabSize = parseInt((state.settings && state.settings.tabsize) || '2', 10);
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      const spaces = ' '.repeat(tabSize);
      editor.value = editor.value.substring(0, start) + spaces + editor.value.substring(end);
      editor.selectionStart = editor.selectionEnd = start + spaces.length;
      markDirty(); updateGutter(); updateCursorPos();
    }
    // Ctrl/Cmd+S
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveActiveFile();
    }
  });

  // ---------- Terminal ----------
  const termOut = $('#terminal-output');
  const termInput = $('#terminal-input');
  let activeProc = null;

  function termPrint(text, cls) {
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.textContent = text;
    termOut.appendChild(span);
    termOut.scrollTop = termOut.scrollHeight;
  }
  function termPrintln(text, cls) { termPrint(text + '\n', cls); }

  async function runTerminalCommand(cmd) {
    const command = cmd.trim();
    if (!command) return;
    termPrintln(`❯ ${command}`, 'term-cmd');
    if (!window.finch) {
      termPrintln('Terminal is only available in the Finch Code desktop app.', 'term-dim');
      return;
    }
    if (command === 'clear') { termOut.innerHTML = ''; return; }
    if (command === 'help') {
      termPrintln('Finch Code terminal — runs your system shell commands.', 'term-dim');
      termPrintln('Built-ins: clear, help, about, cd', 'term-dim');
      return;
    }
    if (command === 'about') {
      termPrintln('Finch Code v1.0.0 — by Finch Developer Software (https://finchcode.surge.sh)', 'term-dim');
      return;
    }
    if (command === 'cd' || command.startsWith('cd ')) {
      const target = command.slice(2).trim() || (await window.finch.getHome());
      // resolve relative to termCwd
      try {
        const base = state.termCwd || state.workspace || (await window.finch.getHome());
        // use the shell to resolve path cleanly
        const probe = await window.finch.term.exec(`cd ${JSON.stringify(target)} && pwd`, base);
        // we'll handle via normal exec result; set termCwd optimistically
        // but easier: just run it as command and also update after. Simpler approach:
      } catch (_) {}
      // simple client-side resolve for common cases
      let next = target;
      const base = state.termCwd || state.workspace || (await window.finch.getHome());
      if (next === '~') next = await window.finch.getHome();
      if (!next.startsWith('/')) next = base.replace(/\/$/, '') + '/' + next;
      // normalize .. and .
      const parts = next.split('/').filter(Boolean);
      const stack = [];
      for (const part of parts) { if (part === '.') continue; if (part === '..') stack.pop(); else stack.push(part); }
      next = '/' + stack.join('/');
      const st = await window.finch.fs.stat(next);
      if (st && st.ok && st.isDir) { state.termCwd = next; termPrintln(next, 'term-dim'); }
      else { termPrintln(`cd: no such directory: ${target}`, 'term-err'); }
      return;
    }

    try {
      const cwd = state.termCwd || state.workspace || (await window.finch.getHome());
      const res = await window.finch.term.exec(command, cwd);
      if (res && res.id) {
        activeProc = res.id;
        termInput.disabled = true;
        termInput.placeholder = 'Running...';
      }
    } catch (err) {
      termPrintln(String(err && err.message ? err.message : err), 'term-err');
    }
  }

  if (window.finch && window.finch.term) {
    window.finch.term.onData(({ id, data }) => {
      if (activeProc && id !== activeProc) return;
      termPrint(data);
    });
    window.finch.term.onExit(({ id, data }) => {
      if (activeProc && id !== activeProc) return;
      if (String(data) !== '0') termPrintln(`[exit ${data}]`, 'term-dim');
      activeProc = null;
      termInput.disabled = false;
      termInput.placeholder = 'Run a command...';
      termInput.focus();
    });
  }

  termInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const cmd = termInput.value;
      termInput.value = '';
      runTerminalCommand(cmd);
    }
    if (e.key === 'c' && e.ctrlKey && activeProc && window.finch) {
      window.finch.term.kill(activeProc);
    }
  });

  $('#btn-term-clear').addEventListener('click', () => { termOut.innerHTML = ''; });
  $('#btn-term-kill')?.addEventListener('click', () => { if (activeProc && window.finch) window.finch.term.kill(activeProc); });
  $('#btn-term-toggle').addEventListener('click', () => {
    $('#terminal-panel').classList.toggle('collapsed');
  });

  // Global shortcuts
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === '`') {
      e.preventDefault();
      $('#terminal-panel').classList.toggle('collapsed');
      if (!$('#terminal-panel').classList.contains('collapsed')) termInput.focus();
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'o') {
      if (!window.finch) { e.preventDefault(); openFolder(); }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
      e.preventDefault(); openPalette();
    }
  });
  // ---------- Settings / AI ----------
  const settingsModal = $('#settings-modal');
  $('#btn-settings').addEventListener('click', () => openSettings());
  $('#settings-close').addEventListener('click', closeSettings);
  $('#settings-cancel').addEventListener('click', closeSettings);
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettings(); });

  function openSettings() {
    const s = state.settings || {};
    $('#setting-provider').value = s.provider || 'builtin';
    $('#setting-endpoint').value = s.endpoint || '';
    $('#setting-apikey').value = s.apiKey || '';
    $('#setting-model').value = s.model || 'finch-lite';
    $('#setting-tabsize').value = s.tabsize || '2';
    $('#setting-wrap').value = s.wrap || 'off';
    settingsModal.classList.remove('hidden');
  }
  function closeSettings() { settingsModal.classList.add('hidden'); }
  $('#settings-save').addEventListener('click', () => {
    saveSettings({
      provider: $('#setting-provider').value,
      endpoint: $('#setting-endpoint').value.trim(),
      apiKey: $('#setting-apikey').value.trim(),
      model: $('#setting-model').value.trim() || ($('#setting-provider').value === 'builtin' ? 'finch-lite' : ''),
      tabsize: $('#setting-tabsize').value,
      wrap: $('#setting-wrap').value,
    });
    closeSettings();
    flashStatus('Settings saved');
  });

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
    return { name: f.name, path: f.path, content: f.content || '', language: f.language || langFromName(f.name) };
  }
  function sampleForLanguage(lang) {
    const l = (lang||'').toLowerCase();
    if (l.includes('python')) return "def greet(name: str) -> str:\n    return f\"Hello, {name}!\"\n\nprint(greet(\"Finch\"))";
    if (l.includes('typescript')) return "export function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Finch'));";
    if (l.includes('javascript')) return "export function greet(name) {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Finch'));";
    if (l.includes('go')) return "package main\n\nimport \"fmt\"\n\nfunc greet(name string) string { return \"Hello, \" + name }\nfunc main() { fmt.Println(greet(\"Finch\")) }";
    if (l.includes('rust')) return "fn greet(name: &str) -> String {\n    format!(\"Hello, {}!\", name)\n}\nfn main() { println!(\"{}\", greet(\"Finch\")); }";
    if (l.includes('html')) return "<main>\n  <h1>Hello Finch</h1>\n  <p>Built with Finch Code.</p>\n</main>";
    if (l.includes('css')) return ":root { --accent: #f28a2e; }\nbody { font-family: system-ui; background: #0b0f14; color: #eef2f7; }";
    return "// Finch Code starter\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}";
  }
  function autoFixText(text, name) {
    let out = text.replace(/\r\n/g, '\n');
    out = out.split('\n').map(l => l.replace(/[ \t]+$/,'')).join('\n');
    if (out.length && !out.endsWith('\n')) out += '\n';
    const ext = (name.split('.').pop()||'').toLowerCase();
    if (["js","ts","jsx","tsx","json","css","scss","c","cpp","java","cs","go","rs","php","kt","swift"].includes(ext)) {
      const openBrace = (out.match(/\{/g)||[]).length;
      const closeBrace = (out.match(/\}/g)||[]).length;
      if (openBrace > closeBrace) out += '}'.repeat(openBrace-closeBrace) + '\n';
      const openBrack = (out.match(/\[/g)||[]).length;
      const closeBrack = (out.match(/\]/g)||[]).length;
      if (ext === 'json' && openBrack > closeBrack) out += ']'.repeat(openBrack-closeBrack) + '\n';
    }
    if (ext === 'py') {
      out = out.replace(/\t/g, '    ');
    }
    return out;
  }
  function applyAiFix() {
    const f = activeFile();
    if (!f) { showToast('Open a file to auto-fix.'); return; }
    const fixed = autoFixText(f.content, f.name);
    if (fixed === f.content) { showToast('No simple fixes found.'); appendAiMessage('assistant','Auto Fix: no simple issues found in the current file.'); return; }
    f.content = fixed;
    $('#code-editor').value = fixed;
    markDirty(); updateGutter(); updateCursorPos();
    appendAiMessage('assistant', `Auto Fix applied to ${f.name}. Review the changes, then save.`);
  }
  function localAiReply(prompt) {
    const p = prompt.toLowerCase();
    const ctx = getActiveContext();
    const code = ctx.content || '';
    const lines = code.split('\n');
    const defs = Array.from(code.matchAll(/\b(function|class|def|const|let|var|export|interface|type|fn|func)\s+([A-Za-z0-9_$-]+)/g)).slice(0,8).map(m=>m[2]);
    if (/fix|syntax|format|clean/.test(p)) {
      const fixed = autoFixText(code, ctx.name || '');
      if (fixed !== code) { state._lastFix = fixed; return "I found simple formatting/syntax balance issues. I can apply an auto-fix now (use the Auto Fix button in AI panel or I can apply it if you click Auto Fix)."; }
      return "I didn't find a simple auto-fix. Paste the exact error and I'll suggest a targeted patch.";
    }
    if (/explain/.test(p)) {
      if (!code.trim()) return "Open a file first and I'll explain it.";
      return `Finch Lite (built-in free): ${ctx.name} (${ctx.language}, ${lines.length} lines).\nDetected symbols: ${defs.join(', ') || 'none obvious'}.\n\nTip: ask “explain the function X”, “find bugs”, or “rewrite this to be cleaner”.`;
    }
    if (/bug|error|issue/.test(p)) {
      const issues = [];
      const braces = (code.match(/\{/g)||[]).length - (code.match(/\}/g)||[]).length;
      const parens = (code.match(/\(/g)||[]).length - (code.match(/\)/g)||[]).length;
      const brackets = (code.match(/\[/g)||[]).length - (code.match(/\]/g)||[]).length;
      if (braces !== 0) issues.push(`Unbalanced braces (${braces > 0 ? '+'+braces : braces})`);
      if (parens !== 0) issues.push(`Unbalanced parentheses (${parens > 0 ? '+'+parens : parens})`);
      if (brackets !== 0) issues.push(`Unbalanced brackets (${brackets > 0 ? '+'+brackets : brackets})`);
      if (/\bvar\b/.test(code) && /javascript|typescript/i.test(ctx.language)) issues.push('Uses `var` in JS/TS; consider `let`/`const`.');
      if (/==[^=]/.test(code)) issues.push('Uses loose equality `==` (consider `===` where appropriate).');
      if (!issues.length) return "No obvious quick static issues found by Finch Lite. Paste the runtime/compiler error for a precise fix.";
      return `Finch Lite quick scan:\n- ${issues.join('\n- ')}\n\nYou can press Auto Fix for simple balance/format fixes.`;
    }
    if (/hello|hi|hey/.test(p)) return "Hey! I'm Finch Lite — a lightweight AI assistant built into Finch Code. I work offline for quick help, and you can switch to Ollama/OpenAI/Anthropic in Settings for stronger models.";
    if (/write|make|create|snippet|function/.test(p)) return `Here's a quick starter for ${ctx.language}:\n\n${sampleForLanguage(ctx.language)}\n\nTell me what you want it to do and I'll adapt it.`;
    return `Finch Lite (built-in, free) here. I can help with code in this workspace.\n\nTry:\n- "fix syntax"\n- "find bugs"\n- "explain this file"\n- "write a function that ..."\n\nCurrent file: ${ctx.name || 'none open'}`;
  }

  async function sendAi() {
    const input = $('#ai-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    appendAiMessage('user', text);
    const s = state.settings || {};

    if (!s.provider || s.provider === 'none') {
      appendAiMessage('assistant', 'Finch AI is disabled. Choose "Finch Lite (built-in, free)" in Settings for the included local assistant.');
      return;
    }
    if (s.provider === 'builtin') {
      const reply = localAiReply(text);
      appendAiMessage('assistant', reply);
      return;
    }

    const { p } = appendAiMessage('assistant', 'Thinking...');
    try {
      const file = activeFile();
      const context = file ? `\n\nCurrent file (${file.name}, ${file.language}):\n\`\`\`\n${file.content.slice(0, 8000)}\n\`\`\`` : '';
      let reply = '';
      if (s.provider === 'ollama') {
        const url = (s.endpoint || 'http://localhost:11434').replace(/\/$/, '') + '/api/chat';
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: s.model || 'llama3.2', messages: [{ role: 'user', content: text + context }], stream: false }) });
        const data = await res.json();
        reply = (data.message && data.message.content) || data.response || JSON.stringify(data);
      } else if (s.provider === 'anthropic') {
        const url = (s.endpoint || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': s.apiKey || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: s.model || 'claude-3-5-haiku-latest', max_tokens: 1024, messages: [{ role: 'user', content: text + context }] }) });
        const data = await res.json();
        reply = (data.content && data.content[0] && data.content[0].text) || data.error?.message || JSON.stringify(data);
      } else {
        const url = (s.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions';
        const headers = { 'Content-Type': 'application/json' };
        if (s.apiKey) headers['Authorization'] = `Bearer ${s.apiKey}`;
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ model: s.model || 'gpt-4o-mini', messages: [{ role: 'user', content: text + context }], temperature: 0.2 }) });
        const data = await res.json();
        reply = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || data.error?.message || JSON.stringify(data);
      }
      p.textContent = reply;
    } catch (err) {
      p.textContent = 'Error: ' + (err.message || String(err)) + '. Check provider settings. You can also switch back to Finch Lite (built-in, free).';
    }
  }

  $('#ai-send').addEventListener('click', sendAi);
  $('#ai-autofix')?.addEventListener('click', applyAiFix);
  $('#ai-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi(); }
  });

  // ---------- Command Palette ----------
  const paletteModal = $('#palette-modal');
  const paletteInput = $('#palette-input');
  const paletteList = $('#palette-list');
  const commands = [
    {name:'Open Folder', run: openFolder},
    {name:'Open File', run: openFileDialog},
    {name:'Save File', run: saveActiveFile},
    {name:'Toggle Terminal', run: ()=>$('#terminal-panel').classList.toggle('collapsed')},
    {name:'Open Settings', run: openSettings},
    {name:'Focus AI Chat', run: ()=>{ $$('.ab-btn[data-panel]').forEach(b=>b.classList.toggle('active', b.dataset.panel==='ai')); $$('.panel-view').forEach(v=>v.classList.add('hidden')); $('#panel-ai').classList.remove('hidden'); $('#ai-input').focus(); }},
    {name:'Auto Fix Current File (Finch Lite)', run: applyAiFix},
    {name:'Git: Status', run: ()=>$('#git-status').click()},
    {name:'Git: Pull', run: ()=>$('#git-pull').click()},
    {name:'Git: Push', run: ()=>$('#git-push').click()},
  ];
  function openPalette(){ paletteModal.classList.remove('hidden'); paletteInput.value=''; renderPalette(''); paletteInput.focus(); }
  function closePalette(){ paletteModal.classList.add('hidden'); }
  function renderPalette(filter){
    const q=(filter||'').toLowerCase();
    paletteList.innerHTML='';
    commands.filter(c=>c.name.toLowerCase().includes(q)).forEach(c=>{
      const b=document.createElement('button'); b.className='palette-item'; b.textContent=c.name;
      b.onclick=()=>{ closePalette(); c.run(); };
      paletteList.appendChild(b);
    });
  }
  paletteInput?.addEventListener('input', e=>renderPalette(e.target.value));
  $('#palette-close')?.addEventListener('click', closePalette);
  paletteModal?.addEventListener('click', (e)=>{ if(e.target===paletteModal) closePalette(); });

  // ---------- Menus / wiring ----------
  $('#btn-open-folder').addEventListener('click', openFolder);
  $('#btn-refresh-tree').addEventListener('click', refreshTree);
  $('#welcome-open-folder').addEventListener('click', openFolder);
  $('#welcome-open-file').addEventListener('click', openFileDialog);

  // Git panel actions (local git/gh CLI)
  function gitOut(text) { const el = $('#git-output'); if (el) { el.textContent = text; } }
  async function runGit(cmd) {
    if (!window.finch) { gitOut('Git actions are available in the Finch Code desktop app.'); return; }
    const cwd = state.workspace || (await window.finch.getHome());
    gitOut(`$ ${cmd}

Running...`);
    const res = await window.finch.term.exec(cmd, cwd);
    // capture output by temporarily listening once
    let out = '';
    const offD = window.finch.term.onData(({id,data})=>{ if(res && id===res.id) out += data; });
    const offE = window.finch.term.onExit(({id,data})=>{ if(res && id===res.id){ offD(); offE(); gitOut(`$ ${cmd}
${out}
[exit ${data}]`.trim()); if (/status|pull|commit|clone/.test(cmd)) refreshTree(); }});
  }
  $('#git-status')?.addEventListener('click', ()=>runGit('git status'));
  $('#git-pull')?.addEventListener('click', ()=>runGit('git pull'));
  $('#git-push')?.addEventListener('click', ()=>runGit('git push'));
  $('#git-commit')?.addEventListener('click', async ()=>{
    const msg = ($('#git-commit-msg').value || 'Update with Finch Code').replace(/"/g,'\"');
    await runGit(`git add -A && git commit -m "${msg}" || echo "No commit created"`);
  });
  $('#git-clone')?.addEventListener('click', async ()=>{
    const url = ($('#git-clone-url').value||'').trim();
    if (!url) { gitOut('Enter a repository URL to clone.'); return; }
    const cwd = state.workspace || (await window.finch.getHome());
    await runGit(`git clone ${url}`);
    gitOut(`Clone started in ${cwd}. Open the cloned folder from Explorer when done.`);
  });
  $('#git-open-remote')?.addEventListener('click', async ()=>{
    await runGit('git remote -v');
  });
  $('#git-auth')?.addEventListener('click', async ()=>{ 
    appendAiMessage('assistant','Starting GitHub sign-in via GitHub CLI OAuth (`gh auth login --web`). Complete the browser flow, then you can clone/pull/push from Finch Code.');
    $('#panel-ai').classList.remove('hidden'); $('#panel-explorer').classList.add('hidden'); $('#panel-search').classList.add('hidden'); $('#panel-git').classList.add('hidden');
    $$('.ab-btn[data-panel]').forEach(b=>b.classList.toggle('active', b.dataset.panel==='ai'));
    await runGit('gh auth login --web --git-protocol https || gh auth login');
  });

  if (window.finch && window.finch.menu) {
    window.finch.menu.onOpenFolder(() => openFolder());
    window.finch.menu.onOpenFile(() => openFileDialog());
    window.finch.menu.onSave(() => saveActiveFile());
    if (window.finch.menu.onToggleTerminal) window.finch.menu.onToggleTerminal(() => $('#terminal-panel').classList.toggle('collapsed'));
  }
  if (window.finch && window.finch.app && window.finch.app.onOpenPath) {
    window.finch.app.onOpenPath(async (p) => {
      if (!p) return;
      try {
        const st = await window.finch.fs.stat(p);
        if (st && st.ok && st.isDir) { await loadWorkspace(p); }
        else if (st && st.ok && st.isFile) { await openFile(p); const dir = p.split(/[\\/]/).slice(0,-1).join('/'); if (dir) await loadWorkspace(dir); }
      } catch (_) {}
    });
  }

  // ---------- Toast ----------
  function showToast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:40px;right:20px;background:#1e2a38;color:#eef3f9;padding:10px 14px;border-radius:8px;border:1px solid #34475e;font-size:12px;z-index:999;box-shadow:0 8px 24px rgba(0,0,0,.35);';
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.remove(), 2600);
  }

  // ---------- Init ----------
  async function init() {
    applySettings();
    // prefill settings UI defaults
    if (window.finch) {
      const home = await window.finch.getHome();
      if (home) {
        termPrintln(`Finch Code v1.0.0 — welcome.`, 'term-dim');
        termPrintln(`Workspace shell ready. Home: ${home}`, 'term-dim');
        termPrintln(`Tip: open a folder, then use the terminal below.`, 'term-dim');
        termPrintln('');
        ensureTerm(); // warm up shell
      }
    } else {
      // browser preview
      termPrintln('Finch Code UI preview (desktop features disabled in browser).', 'term-dim');
      $('#workspace-name').textContent = 'Desktop app only';
    }
    // listen for clicks on the static "Open Folder" in empty state
    const b = $('#btn-open-folder-2');
    if (b) b.addEventListener('click', openFolder);
  }

  init();
})();
