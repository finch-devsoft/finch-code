'use strict';
/**
 * Finch Local AI Runtime — manages Ollama + qwen2.5-coder:0.5b for all Finch IDEs.
 *
 * Design (verified against real Ollama release assets):
 * - Shared across all Finch IDEs under ~/.finch-ai (one binary + one model cache).
 * - Resolution order:
 *     1. Already-provisioned shared binary (~/.finch-ai/ollama/bin/ollama[.exe])
 *     2. Binary bundled inside the Finch app installer (resources/bundled-ollama) -> copied to shared dir
 *     3. System-installed `ollama` on PATH (used in place; models stored in shared OLLAMA_MODELS dir
 *        when WE start the server, or default store if server was already running externally)
 *     4. Fast on-demand download into shared dir (no sudo required):
 *          - Linux: HTTP Range first 32MB of v0.11.0 ollama-linux-{arch}.tgz (bin/ollama is the FIRST
 *            entry, ~19MB compressed; standalone monolithic binary — skips multi-GB GPU libs).
 *          - macOS: full ollama-darwin.tgz (~22MB, tiny; binary + Metal CPU dylibs flat at root).
 *          - Windows: HTTP Range ZIP central-directory parse -> downloads ONLY ollama.exe +
 *            ggml-base / ggml-cpu-*.dll (~14MB total instead of 1.2GB).
 * - Pinned OLLAMA_TAG v0.11.0 uses the monolithic binary (in-process CPU inference for
 *   qwen2.5-coder:0.5b — no external llama-server runner needed, verified end-to-end).
 * - Also reuses an already-running Ollama server on 127.0.0.1:11434 if one exists.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn, execFile } = require('child_process');

const OLLAMA_TAG = 'v0.11.0';
const DEFAULT_MODEL = 'qwen2.5-coder:0.5b';
const ENDPOINT = 'http://127.0.0.1:11434';

function whichCmd(cmd) {
  return new Promise((resolve) => {
    const tool = process.platform === 'win32' ? 'where' : 'which';
    execFile(tool, [cmd], { timeout: 6000 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const first = String(stdout).trim().split(/\r?\n/)[0];
      resolve(first && fs.existsSync(first) ? first : null);
    });
  });
}

function execFileP(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    let p;
    try {
      p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ ok: false, code: 1, out: String(e.message || e) });
    }
    let out = '';
    let settled = false;
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (_) {} }, opts.timeout || 60000);
    p.stdout.on('data', d => { out += d.toString('utf8'); });
    p.stderr.on('data', d => { out += d.toString('utf8'); });
    p.on('error', (e) => { if (settled) return; settled = true; clearTimeout(t); resolve({ ok: false, code: 1, out: out + String(e.message || e) }); });
    p.on('close', (code) => { if (settled) return; settled = true; clearTimeout(t); resolve({ ok: code === 0, code: code ?? 1, out }); });
  });
}

function copyDirContents(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(destDir, entry.name);
    if (entry.isDirectory()) copyDirContents(s, d);
    else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      try { fs.chmodSync(d, entry.name === 'ollama' || entry.name.endsWith('.exe') ? 0o755 : 0o644); } catch (_) {}
    }
  }
}

function createAiRuntime(options = {}) {
  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  const exeName = isWin ? 'ollama.exe' : 'ollama';

  const baseDir = options.userDataDir || path.join(os.homedir(), '.finch-ai');
  const sharedRoot = options.sharedRoot || path.join(baseDir, 'ollama');
  const modelsDir = options.modelsDir || path.join(baseDir, 'models');
  const workDir = path.join(sharedRoot, '.setup-tmp');
  const bundledDir = options.bundledDir || null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};

  const targetBin = path.join(sharedRoot, 'bin', exeName);
  let serverProc = null;
  let ensurePromise = null;
  let startPromise = null;
  let lastError = null;

  function emit(type, message, data) {
    try { onEvent(JSON.parse(JSON.stringify({ type, message: String(message || ''), data: data || undefined }))); } catch (_) {}
  }

  function serverEnv(binPath) {
    const env = {
      ...process.env,
      OLLAMA_HOST: '127.0.0.1:11434',
      OLLAMA_MODELS: modelsDir,
    };
    const binDir = path.dirname(binPath);
    const libDirs = [binDir, sharedRoot, path.join(sharedRoot, 'lib', 'ollama'), path.join(sharedRoot, 'lib')];
    const key = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
    const curPath = (env[key] || '').split(path.delimiter).filter(Boolean);
    for (const p of ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin']) if (!curPath.includes(p)) curPath.push(p);
    env[key] = curPath.join(path.delimiter);

    const mergeLd = (existing) => [...libDirs, ...(existing ? String(existing).split(path.delimiter) : [])].filter(Boolean).join(path.delimiter);
    if (isMac) env.DYLD_LIBRARY_PATH = mergeLd(env.DYLD_LIBRARY_PATH);
    else if (!isWin) env.LD_LIBRARY_PATH = mergeLd(env.LD_LIBRARY_PATH);
    return env;
  }

  async function pingServer(timeoutMs = 2000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${ENDPOINT}/api/tags`, { signal: ctrl.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch (_) { return null; }
    finally { clearTimeout(t); }
  }

  async function findSystemOllama() {
    const fromPath = await whichCmd('ollama');
    if (fromPath) return fromPath;
    const candidates = isWin
      ? [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'), 'C:\\Program Files\\Ollama\\ollama.exe']
      : ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/usr/bin/ollama'];
    for (const c of candidates) { if (c && fs.existsSync(c)) return c; }
    return null;
  }

  async function resolveBinary() {
    if (fs.existsSync(targetBin)) return { path: targetBin, source: 'bundled' };
    const sys = await findSystemOllama();
    if (sys) return { path: sys, source: 'system' };
    return null;
  }

  async function downloadToFile(url, destFile, label, headers = {}) {
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    const res = await fetch(url, { headers, redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`${label}: download failed (HTTP ${res.status})`);
    const total = Number(res.headers.get('content-length') || 0);
    let received = 0;
    let lastPct = -1;
    const { Readable } = require('stream');
    const { pipeline } = require('stream/promises');
    const nodeStream = Readable.fromWeb(res.body);
    nodeStream.on('data', (chunk) => {
      received += chunk.length;
      const pct = total > 0 ? Math.floor((received / total) * 100) : null;
      if (pct !== lastPct) {
        lastPct = pct;
        emit('progress', `${label} (${Math.round(received / 1048576)} MB${total ? ' / ' + Math.round(total / 1048576) + ' MB' : ''})`, { stage: 'download-ollama', percent: pct, received, total, label });
      }
    });
    const ws = fs.createWriteStream(destFile);
    await pipeline(nodeStream, ws);
    return destFile;
  }

  async function installFromBundledDir() {
    if (!bundledDir || !fs.existsSync(bundledDir)) return false;
    const binSrc = path.join(bundledDir, 'bin', exeName);
    const flatSrc = path.join(bundledDir, exeName);
    const srcBinDir = fs.existsSync(binSrc) ? path.dirname(binSrc) : (fs.existsSync(flatSrc) ? bundledDir : null);
    if (!srcBinDir) return false;
    emit('status', 'Unpacking bundled Ollama runtime...');
    fs.mkdirSync(path.dirname(targetBin), { recursive: true });
    // Copy binary
    fs.copyFileSync(path.join(srcBinDir, exeName), targetBin);
    fs.chmodSync(targetBin, 0o755);
    // Copy any adjacent shared libraries/dylibs next to binary
    for (const f of fs.readdirSync(srcBinDir)) {
      if (/\.(so|dylib|dll)(\.|$)/i.test(f)) {
        try { fs.copyFileSync(path.join(srcBinDir, f), path.join(path.dirname(targetBin), f)); } catch (_) {}
      }
    }
    // Also copy lib/ollama if present in bundled payload
    const libSrc = path.join(bundledDir, 'lib');
    if (fs.existsSync(libSrc)) copyDirContents(libSrc, path.join(sharedRoot, 'lib'));
    // Ensure executable runs (clear quarantine on macOS if ever set)
    if (isMac) await execFileP('xattr', ['-dr', 'com.apple.quarantine', path.dirname(targetBin)], { timeout: 10000 });
    const v = await execFileP(targetBin, ['--version'], { timeout: 10000, env: serverEnv(targetBin) });
    return v.ok;
  }

  async function installMac() {
    emit('status', 'Downloading Ollama for macOS (~22 MB)...');
    fs.mkdirSync(workDir, { recursive: true });
    const archive = path.join(workDir, 'ollama-darwin.tgz');
    const url = `https://github.com/ollama/ollama/releases/download/${OLLAMA_TAG}/ollama-darwin.tgz`;
    await downloadToFile(url, archive, 'Downloading Ollama (macOS)');
    const dest = path.join(sharedRoot, 'bin');
    fs.mkdirSync(dest, { recursive: true });
    const ex = await execFileP('tar', ['-xzf', archive, '-C', dest], { timeout: 120000 });
    if (!ex.ok) throw new Error('Failed to extract Ollama macOS archive: ' + ex.out.slice(-300));
    try { fs.chmodSync(targetBin, 0o755); } catch (_) {}
    await execFileP('xattr', ['-dr', 'com.apple.quarantine', dest], { timeout: 10000 });
    try { fs.rmSync(archive, { force: true }); } catch (_) {}
  }

  async function installLinux() {
    const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
    const url = `https://github.com/ollama/ollama/releases/download/${OLLAMA_TAG}/ollama-linux-${arch}.tgz`;
    fs.mkdirSync(workDir, { recursive: true });
    const partFile = path.join(workDir, `ollama-linux-${arch}-head.tgz`);
    // bin/ollama (30.7MB) is the first tar entry -> ~19MB gzipped; 32MB range is safely enough.
    emit('status', `Downloading standalone Ollama binary for Linux ${arch} (~21 MB, CPU-only)...`);
    await downloadToFile(url, partFile, 'Downloading Ollama (Linux)', { Range: 'bytes=0-33554431' });
    const extractDir = path.join(workDir, 'extract');
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    // GNU tar exits non-zero on trailing partial stream; that is expected and fine once bin/ollama is complete.
    await execFileP('tar', ['-xzf', partFile, '-C', extractDir, 'bin/ollama'], { timeout: 60000 });
    const extractedBin = path.join(extractDir, 'bin', 'ollama');
    if (!fs.existsSync(extractedBin)) {
      // Fallback: full download
      emit('status', 'Partial range incomplete — downloading full Ollama package...');
      const fullFile = path.join(workDir, `ollama-linux-${arch}-full.tgz`);
      await downloadToFile(url, fullFile, 'Downloading full Ollama package');
      fs.rmSync(extractDir, { recursive: true, force: true });
      fs.mkdirSync(extractDir, { recursive: true });
      const ex = await execFileP('tar', ['-xzf', fullFile, '-C', extractDir, 'bin/ollama'], { timeout: 180000 });
      if (!ex.ok || !fs.existsSync(extractedBin)) throw new Error('Ollama Linux extraction failed: ' + ex.out.slice(-300));
      try { fs.rmSync(fullFile, { force: true }); } catch (_) {}
    }
    fs.mkdirSync(path.dirname(targetBin), { recursive: true });
    fs.copyFileSync(extractedBin, targetBin);
    fs.chmodSync(targetBin, 0o755);
    const v = await execFileP(targetBin, ['--version'], { timeout: 15000 });
    if (!v.ok) throw new Error('Downloaded Ollama binary failed --version: ' + v.out);
    try { fs.rmSync(partFile, { force: true }); } catch (_) {}
  }

  function httpRangeFetch(finalUrl) {
    return async (start, end) => {
      const res = await fetch(finalUrl, { headers: { Range: `bytes=${start}-${end}` }, redirect: 'follow' });
      if (res.status !== 206 && res.status !== 200) throw new Error(`Range request failed (HTTP ${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    };
  }

  async function installWindows() {
    const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
    const url = `https://github.com/ollama/ollama/releases/download/${OLLAMA_TAG}/ollama-windows-${arch}.zip`;
    emit('status', 'Fetching Ollama for Windows (CPU runtime only, ~14 MB via HTTP Range)...');
    // Resolve final CDN URL + size via HEAD (fetch follows redirect)
    const headRes = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    if (!headRes.ok) throw new Error(`Windows Ollama HEAD failed (HTTP ${headRes.status})`);
    const finalUrl = headRes.url || url;
    const totalSize = Number(headRes.headers.get('content-length') || 0);
    if (!totalSize) throw new Error('Could not determine Windows Ollama zip size');
    const getRange = httpRangeFetch(finalUrl);

    const tailLen = Math.min(totalSize, 131072);
    const tail = await getRange(totalSize - tailLen, totalSize - 1);
    const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error('ZIP end-of-central-directory not found');
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOff = tail.readUInt32LE(eocd + 16);
    const cd = await getRange(cdOff, cdOff + cdSize - 1);

    const entries = [];
    let pos = 0;
    while (pos + 46 <= cd.length && cd.readUInt32LE(pos) === 0x02014b50) {
      const method = cd.readUInt16LE(pos + 10);
      const csize = cd.readUInt32LE(pos + 20);
      const usize = cd.readUInt32LE(pos + 24);
      const nlen = cd.readUInt16LE(pos + 28);
      const elen = cd.readUInt16LE(pos + 30);
      const clen = cd.readUInt16LE(pos + 32);
      const loff = cd.readUInt32LE(pos + 42);
      const name = cd.subarray(pos + 46, pos + 46 + nlen).toString('utf8');
      entries.push({ name, method, csize, usize, loff });
      pos += 46 + nlen + elen + clen;
    }

    const wanted = entries.filter((e) => {
      const n = e.name.replace(/\\/g, '/').toLowerCase();
      if (n === 'ollama.exe' || n.endsWith('/ollama.exe')) return true;
      const base = n.split('/').pop();
      if (n.startsWith('lib/ollama/') && n.split('/').length === 3 && base.endsWith('.dll')) {
        return base.startsWith('ggml-base') || base.startsWith('ggml-cpu') || base.startsWith('libggml-base') || base.startsWith('libggml-cpu');
      }
      return false;
    });
    if (!wanted.some(e => e.name.toLowerCase().endsWith('ollama.exe'))) {
      throw new Error('ollama.exe not found in Windows archive central directory');
    }

    const totalBytes = wanted.reduce((a, e) => a + e.csize, 0) || 1;
    let doneBytes = 0;
    const destBinDir = path.join(sharedRoot, 'bin');
    const destLibDir = path.join(sharedRoot, 'lib', 'ollama');
    fs.mkdirSync(destBinDir, { recursive: true });
    fs.mkdirSync(destLibDir, { recursive: true });

    for (const e of wanted) {
      const lh = await getRange(e.loff, e.loff + 29);
      const ln = lh.readUInt16LE(26);
      const le = lh.readUInt16LE(28);
      const dataOff = e.loff + 30 + ln + le;
      const raw = await getRange(dataOff, dataOff + e.csize - 1);
      const data = e.method === 8 ? zlib.inflateRawSync(raw) : (e.method === 0 ? raw : null);
      if (!data || data.length !== e.usize) throw new Error(`Corrupt ZIP entry: ${e.name}`);

      const base = e.name.replace(/\\/g, '/').split('/').pop();
      if (base.toLowerCase() === 'ollama.exe') {
        fs.writeFileSync(targetBin, data);
      } else {
        // Put CPU DLLs both alongside ollama.exe (guaranteed DLL search path) and in lib/ollama
        fs.writeFileSync(path.join(destBinDir, base), data);
        fs.writeFileSync(path.join(destLibDir, base), data);
      }
      doneBytes += e.csize;
      emit('progress', `Unpacking ${base}...`, { stage: 'download-ollama', percent: Math.min(99, Math.round(doneBytes / totalBytes * 100)), received: doneBytes, total: totalBytes });
    }
  }

  async function ensureInstalled() {
    const existing = await resolveBinary();
    if (existing) { lastError = null; return existing.path; }
    if (ensurePromise) return ensurePromise;
    ensurePromise = (async () => {
      try {
        // 1) Bundled in installer resources
        try { if (await installFromBundledDir()) return targetBin; } catch (e) { emit('log', 'Bundled Ollama unpack fallback: ' + e.message); }
        // 2) System ollama may have appeared or recheck
        const sys = await findSystemOllama();
        if (sys) return sys;
        // 3) Download managed binary into shared dir
        fs.mkdirSync(modelsDir, { recursive: true });
        if (isMac) await installMac();
        else if (isWin) await installWindows();
        else await installLinux();
        lastError = null;
        emit('status', 'Ollama runtime ready', { path: targetBin });
        return targetBin;
      } catch (err) {
        lastError = err && err.message ? err.message : String(err);
        emit('status', 'Ollama runtime install failed: ' + lastError, { error: lastError });
        throw new Error(lastError);
      } finally {
        ensurePromise = null;
      }
    })();
    return ensurePromise;
  }

  async function startServer() {
    const alive = await pingServer(2000);
    if (alive) return { running: true, external: !(serverProc && !serverProc.killed) };
    if (startPromise) return startPromise;
    startPromise = (async () => {
      try {
        const binPath = await ensureInstalled();
        fs.mkdirSync(modelsDir, { recursive: true });
        emit('status', 'Starting local Ollama server on 127.0.0.1:11434...');
        try {
          serverProc = spawn(binPath, ['serve'], {
            cwd: path.dirname(binPath),
            env: serverEnv(binPath),
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          });
        } catch (e) {
          throw new Error('Could not start ollama serve: ' + (e.message || e));
        }
        let exited = false;
        let tailLog = '';
        const onLog = (d) => {
          const s = d.toString('utf8');
          tailLog = (tailLog + s).slice(-4000);
        };
        serverProc.stdout.on('data', onLog);
        serverProc.stderr.on('data', onLog);
        serverProc.on('error', (err) => { exited = true; lastError = err.message || String(err); });
        serverProc.on('close', (code) => { exited = true; emit('log', `Ollama server exited (code ${code})`, { code }); });

        const deadline = Date.now() + 45000;
        while (Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 600));
          const tags = await pingServer(1500);
          if (tags) { emit('status', 'Local Ollama server is running'); return { running: true, external: false }; }
          if (exited) throw new Error('Ollama server exited during startup. ' + tailLog.slice(-600));
        }
        throw new Error('Timed out waiting for Ollama server on 127.0.0.1:11434');
      } finally {
        startPromise = null;
      }
    })();
    return startPromise;
  }

  async function status() {
    const tags = await pingServer(2000);
    const models = tags && Array.isArray(tags.models) ? tags.models : [];
    const modelNames = models.map(m => String(m.name || m.model || '')).filter(Boolean);
    const hasModel = modelNames.some(n => n === DEFAULT_MODEL || n.startsWith(DEFAULT_MODEL + ':') || (n.startsWith('qwen2.5-coder:') && n.includes('0.5b')));
    const bin = await resolveBinary();
    let installed = !!bin || fs.existsSync(targetBin);
    if (!installed && bundledDir && fs.existsSync(bundledDir)) installed = true;
    return {
      installed,
      running: !!tags,
      source: tags && !serverProc ? (bin ? bin.source : 'external') : (bin ? bin.source : null),
      binaryPath: bin ? bin.path : null,
      model: DEFAULT_MODEL,
      modelInstalled: hasModel,
      endpoint: ENDPOINT,
      models: modelNames,
      lastError,
    };
  }

  async function pullModel(model = DEFAULT_MODEL) {
    try {
      const st = await status();
      if (model === DEFAULT_MODEL && st.running && st.modelInstalled) {
        emit('progress', `${DEFAULT_MODEL} is already installed`, { percent: 100, model });
        return { ok: true, alreadyInstalled: true };
      }
      await startServer();
      emit('status', `Pulling ${model} (one-time ~400 MB download, shared by all Finch IDEs)...`);
      const res = await fetch(`${ENDPOINT}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: model, stream: true }),
      });
      if (!res.ok || !res.body) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Model pull failed (HTTP ${res.status}) ${txt.slice(0, 300)}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let lastStatus = 'Pulling model...';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.error) throw new Error(String(obj.error));
            if (obj.status) lastStatus = String(obj.status);
            const percent = obj.total ? Math.round((obj.completed || 0) / obj.total * 100) : null;
            emit('progress', lastStatus, { stage: 'pull-model', percent, completed: obj.completed || 0, total: obj.total || 0, model });
          } catch (parseErr) {
            if (parseErr && /Model pull failed|^\w+/.test(String(parseErr.message)) && String(parseErr.message).length < 300 && parseErr instanceof SyntaxError === false && /error/i.test(String(parseErr.message)) === false) {
              // ignore non-fatal partial line
            } else if (parseErr && parseErr.name !== 'SyntaxError') {
              throw parseErr;
            }
          }
        }
      }
      // Final flush
      if (buf.trim()) { try { const o = JSON.parse(buf); if (o.error) throw new Error(String(o.error)); } catch (e) { if (e instanceof SyntaxError === false) throw e; } }
      emit('status', `${model} is installed and ready!`, { percent: 100, model });
      return { ok: true };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      lastError = msg;
      emit('status', `Model download failed: ${msg}`, { error: msg });
      return { ok: false, error: msg };
    }
  }

  const self = {
    status,
    ensureInstalled,
    startServer,
    pullModel,
    async setupDefaultModel(model = DEFAULT_MODEL) {
      try {
        await ensureInstalled();
        await startServer();
        const pr = await pullModel(model);
        if (!pr.ok) return { ok: false, error: pr.error || 'Model pull failed', status: await status() };
        return { ok: true, status: await status() };
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        lastError = msg;
        return { ok: false, error: msg, status: await status() };
      }
    },
    stop() {
      if (serverProc && !serverProc.killed) {
        try { serverProc.kill('SIGTERM'); } catch (_) {}
        serverProc = null;
      }
    },
  };
  return self;
}

module.exports = { createAiRuntime, OLLAMA_TAG, DEFAULT_MODEL };
