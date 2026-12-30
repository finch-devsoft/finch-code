'use strict';

const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const API_BASE = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const USER_AGENT = 'Finch-Code-IDE';
const AUTH_FILE = 'github-auth.json';

function safeJsonParse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function trimSlash(s) {
  return String(s || '').replace(/^\/+|\/+$/g, '');
}

function encodeRepoPath(p) {
  // Encode each segment but preserve slashes.
  return trimSlash(p).split('/').map(encodeURIComponent).join('/');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function execFilePromise(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { ...options }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function simplifyRepo(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    id: r.id,
    name: r.name,
    full_name: r.full_name,
    owner: r.owner && r.owner.login ? r.owner.login : null,
    private: !!r.private,
    description: r.description || '',
    default_branch: r.default_branch || 'main',
    html_url: r.html_url || '',
    language: r.language || null,
    stargazers_count: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
    updated_at: r.updated_at || null,
    permissions: r.permissions || null,
  };
}

function createGitHubClient({ userDataDir }) {
  if (!userDataDir || typeof userDataDir !== 'string') {
    throw new Error('createGitHubClient: userDataDir is required');
  }

  const authFile = path.join(userDataDir, AUTH_FILE);
  let cachedUser = null;
  let cachedToken = undefined; // undefined = not loaded, null = none

  function getSafeStorage() {
    try {
      // eslint-disable-next-line global-require
      const electron = require('electron');
      if (electron && electron.safeStorage) return electron.safeStorage;
    } catch (_) {
      // not running under electron or safeStorage unavailable
    }
    return null;
  }

  function ensureDir() {
    try { fs.mkdirSync(userDataDir, { recursive: true }); } catch (_) { /* ignore */ }
  }

  function readAuthFile() {
    try {
      if (!fs.existsSync(authFile)) return null;
      const raw = fs.readFileSync(authFile, 'utf8');
      return safeJsonParse(raw);
    } catch (_) {
      return null;
    }
  }

  function writeAuthFile(obj) {
    ensureDir();
    const tmp = authFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    try { fs.chmodSync(tmp, 0o600); } catch (_) { /* best effort */ }
    fs.renameSync(tmp, authFile);
    try { fs.chmodSync(authFile, 0o600); } catch (_) { /* best effort */ }
  }

  function deleteAuthFile() {
    try { if (fs.existsSync(authFile)) fs.unlinkSync(authFile); } catch (_) { /* ignore */ }
  }

  function loadToken() {
    if (cachedToken !== undefined) return cachedToken;
    const data = readAuthFile();
    if (!data || typeof data !== 'object') {
      cachedToken = null;
      return cachedToken;
    }

    if (typeof data.tokenPlain === 'string' && data.tokenPlain.trim()) {
      cachedToken = data.tokenPlain.trim();
      return cachedToken;
    }

    if (typeof data.tokenEncrypted === 'string' && data.tokenEncrypted) {
      const ss = getSafeStorage();
      if (ss) {
        try {
          if (typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable()) {
            const buf = Buffer.from(data.tokenEncrypted, 'base64');
            const decrypted = ss.decryptString(buf);
            if (typeof decrypted === 'string' && decrypted.trim()) {
              cachedToken = decrypted.trim();
              return cachedToken;
            }
          }
        } catch (_) {
          // fall through
        }
      }
      // Could not decrypt (no keyring / different machine). Treat as missing.
      cachedToken = null;
      return cachedToken;
    }

    cachedToken = null;
    return cachedToken;
  }

  function saveToken(token) {
    const clean = String(token || '').trim();
    if (!clean) throw new Error('Token is empty');
    ensureDir();

    const ss = getSafeStorage();
    if (ss) {
      try {
        if (typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable()) {
          const encrypted = ss.encryptString(clean);
          const b64 = Buffer.isBuffer(encrypted) ? encrypted.toString('base64') : Buffer.from(encrypted).toString('base64');
          writeAuthFile({ tokenEncrypted: b64, v: 1 });
          cachedToken = clean;
          return;
        }
      } catch (_) {
        // fallback to plain storage
      }
    }

    writeAuthFile({ tokenPlain: clean, v: 1 });
    cachedToken = clean;
  }

  function clearToken() {
    cachedToken = null;
    cachedUser = null;
    deleteAuthFile();
  }

  async function api(method, apiPath, body, extraHeaders) {
    const token = loadToken();
    const url = apiPath.startsWith('http') ? apiPath : (API_BASE + (apiPath.startsWith('/') ? '' : '/') + apiPath);
    const headers = {
      'Accept': 'application/vnd.github+json',
      'User-Agent': USER_AGENT,
      'X-GitHub-Api-Version': API_VERSION,
      ...(extraHeaders && typeof extraHeaders === 'object' ? extraHeaders : {}),
    };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await fetch(url, {
        method: method || 'GET',
        headers,
        body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      throw new Error('GitHub API request failed: ' + msg);
    }

    if (res.status === 204) return null;

    const text = await res.text();
    const data = text ? safeJsonParse(text) : null;

    if (!res.ok) {
      const ghMessage = data && (data.message || data.error_description || data.error) ? (data.message || data.error_description || data.error) : text;
      const detail = ghMessage ? String(ghMessage).slice(0, 500) : 'Request failed';
      const err = new Error('GitHub API ' + res.status + ' ' + (res.statusText || '') + ': ' + detail);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data !== null ? data : text;
  }

  async function validateTokenAndGetUser(token) {
    const clean = String(token || '').trim();
    if (!clean) throw new Error('Token is empty');
    let res;
    try {
      res = await fetch(API_BASE + '/user', {
        method: 'GET',
        headers: {
          'Accept': 'application/vnd.github+json',
          'Authorization': 'Bearer ' + clean,
          'User-Agent': USER_AGENT,
          'X-GitHub-Api-Version': API_VERSION,
        },
      });
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      throw new Error('GitHub request failed: ' + msg);
    }
    const text = await res.text();
    const data = text ? safeJsonParse(text) : null;
    if (!res.ok) {
      const ghMessage = data && data.message ? data.message : (text || 'Invalid token');
      const err = new Error('GitHub authentication failed (' + res.status + '): ' + String(ghMessage).slice(0, 300));
      err.status = res.status;
      throw err;
    }
    if (!data || !data.login) throw new Error('GitHub authentication failed: unexpected response from /user');
    return {
      login: data.login,
      name: data.name || data.login,
      avatar_url: data.avatar_url || '',
      html_url: data.html_url || '',
      id: data.id || null,
    };
  }

  async function getStatus() {
    const token = loadToken();
    if (!token) {
      cachedUser = null;
      return { authenticated: false, user: null };
    }
    if (cachedUser) {
      return { authenticated: true, user: cachedUser };
    }
    try {
      const user = await validateTokenAndGetUser(token);
      cachedUser = user;
      // If token was loaded from file but maybe not normalized, keep as-is.
      return { authenticated: true, user };
    } catch (err) {
      // Invalid/expired token: clear it.
      clearToken();
      return { authenticated: false, user: null };
    }
  }

  function getAuthToken() {
    return loadToken();
  }

  async function loginWithToken(token) {
    try {
      const clean = String(token || '').trim();
      if (!clean) return { ok: false, error: 'Token is empty' };
      const user = await validateTokenAndGetUser(clean);
      saveToken(clean);
      cachedUser = user;
      return { ok: true, user };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  async function logout() {
    clearToken();
    return { ok: true };
  }

  async function commandExists(cmd) {
    const isWin = process.platform === 'win32';
    const checker = isWin ? 'where' : 'sh';
    const args = isWin ? [cmd] : ['-lc', 'command -v ' + cmd];
    try {
      await execFilePromise(checker, args, { timeout: 5000 });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function getGhToken() {
    const { stdout } = await execFilePromise('gh', ['auth', 'token'], { timeout: 15000, env: process.env });
    const token = String(stdout || '').trim();
    if (!token) throw new Error('gh auth token returned an empty token');
    return token;
  }
  async function loginWithGh(onOutput) {
    try {
      const hasGh = await commandExists('gh');
      if (!hasGh) {
        return { ok: false, error: 'GitHub CLI (gh) not found. Install from https://cli.github.com or paste an access token / use Device Flow.' };
      }

      // If already logged in, reuse token.
      try {
        await execFilePromise('gh', ['auth', 'status', '--hostname', 'github.com'], { timeout: 15000, env: process.env });
        const token = await getGhToken();
        return await loginWithToken(token);
      } catch (_) {
        // Not logged in yet; continue to web flow.
      }

      const args = ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'];
      let output = '';
      const append = (chunk) => {
        const text = String(chunk || '');
        if (!text) return;
        output += text;
        if (output.length > 8000) output = output.slice(-8000);
        if (typeof onOutput === 'function') {
          try { onOutput(text); } catch (_) { /* ignore callback errors */ }
        }
      };

      const result = await new Promise((resolve) => {
        let settled = false;
        let child;
        try {
          child = spawn('gh', args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (err) {
          resolve({ ok: false, error: 'Failed to start gh: ' + (err && err.message ? err.message : String(err)), output });
          return;
        }

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { child.kill('SIGTERM'); } catch (_) { /* ignore */ }
          const hint = output.trim() ? (' Output: ' + output.trim().slice(-1000)) : '';
          resolve({ ok: false, error: 'GitHub login timed out after 180s. Complete the browser flow and try again.' + hint, output, timeout: true });
        }, 180000);

        child.stdout.on('data', append);
        child.stderr.on('data', append);
        child.on('error', (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ ok: false, error: 'Failed to run gh: ' + (err && err.message ? err.message : String(err)), output });
        });
        child.on('close', (code) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ ok: code === 0, code, output });
        });
      });

      if (!result.ok) {
        if (result.error) return { ok: false, error: result.error };
        const tail = (result.output || '').trim();
        return { ok: false, error: 'gh auth login failed' + (typeof result.code === 'number' ? ` (exit ${result.code})` : '') + (tail ? ': ' + tail.slice(-500) : '') };
      }

      const token = await getGhToken();
      return await loginWithToken(token);
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  async function startDeviceFlow(clientId, scope = 'repo read:org') {
    try {
      const cleanId = String(clientId || '').trim();
      if (!cleanId) return { ok: false, error: 'clientId is required for device flow' };
      const body = new URLSearchParams();
      body.set('client_id', cleanId);
      body.set('scope', String(scope || 'repo read:org'));

      const res = await fetch('https://github.com/login/device/code', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: body.toString(),
      });
      const text = await res.text();
      const data = text ? safeJsonParse(text) : null;
      if (!res.ok || !data) {
        const msg = (data && (data.error_description || data.error || data.message)) || text || 'Failed to start device flow';
        return { ok: false, error: 'GitHub device flow start failed (' + res.status + '): ' + String(msg).slice(0, 400) };
      }
      if (data.error) {
        return { ok: false, error: String(data.error_description || data.error) };
      }
      return {
        ok: true,
        deviceCode: data.device_code,
        userCode: data.user_code,
        verificationUri: data.verification_uri || data.verification_url,
        verificationUriComplete: data.verification_uri_complete || null,
        interval: typeof data.interval === 'number' ? data.interval : 5,
        expiresIn: typeof data.expires_in === 'number' ? data.expires_in : null,
      };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  async function pollDeviceFlow(clientId, deviceCode) {
    try {
      const cleanId = String(clientId || '').trim();
      const cleanCode = String(deviceCode || '').trim();
      if (!cleanId) return { ok: false, error: 'clientId is required' };
      if (!cleanCode) return { ok: false, error: 'deviceCode is required' };

      const body = new URLSearchParams();
      body.set('client_id', cleanId);
      body.set('device_code', cleanCode);
      body.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');

      const res = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: body.toString(),
      });
      const text = await res.text();
      const data = text ? safeJsonParse(text) : null;
      if (!data || typeof data !== 'object') {
        return { ok: false, error: 'GitHub device flow poll failed (' + res.status + '): unexpected response' };
      }

      if (data.error === 'authorization_pending') {
        return { ok: false, pending: true };
      }
      if (data.error === 'slow_down') {
        return { ok: false, pending: true, slowDown: true, interval: typeof data.interval === 'number' ? data.interval : undefined };
      }
      if (data.error) {
        return { ok: false, error: String(data.error_description || data.error), errorCode: data.error };
      }
      if (data.access_token) {
        const loginResult = await loginWithToken(data.access_token);
        if (!loginResult.ok) return loginResult;
        return { ok: true, user: loginResult.user, scope: data.scope || null, tokenType: data.token_type || null };
      }
      return { ok: false, error: 'Unexpected device flow response' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }
  async function listRepos({ page = 1, perPage = 60, affiliation = 'owner,collaborator,organization_member' } = {}) {
    const p = Math.max(1, Number(page) || 1);
    const pp = Math.min(100, Math.max(1, Number(perPage) || 60));
    const aff = encodeURIComponent(String(affiliation || 'owner,collaborator,organization_member'));
    const data = await api('GET', `/user/repos?per_page=${pp}&page=${p}&sort=updated&affiliation=${aff}`);
    if (!Array.isArray(data)) return [];
    return data.map(simplifyRepo).filter(Boolean);
  }

  async function listOrgRepos(org) {
    const name = String(org || '').trim();
    if (!name) throw new Error('org is required');
    const data = await api('GET', `/orgs/${encodeURIComponent(name)}/repos?per_page=100&sort=updated`);
    if (!Array.isArray(data)) return [];
    return data.map(simplifyRepo).filter(Boolean);
  }

  async function getRepo(owner, repo) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    if (!o || !r) throw new Error('owner and repo are required');
    const data = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}`);
    return simplifyRepo(data);
  }

  async function listBranches(owner, repo) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    if (!o || !r) throw new Error('owner and repo are required');
    const data = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/branches?per_page=100`);
    if (!Array.isArray(data)) return [];
    return data.map((b) => ({
      name: b && b.name ? b.name : '',
      sha: b && b.commit && b.commit.sha ? b.commit.sha : null,
      protected: !!(b && b.protected),
    })).filter((b) => b.name);
  }

  async function getTree(owner, repo, ref) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    if (!o || !r) throw new Error('owner and repo are required');

    let branch = String(ref || '').trim();
    if (!branch) {
      const repoInfo = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}`);
      branch = repoInfo && repoInfo.default_branch ? repoInfo.default_branch : 'main';
    }

    const data = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
    const tree = data && Array.isArray(data.tree) ? data.tree : [];
    const files = tree
      .filter((n) => n && n.type === 'blob' && typeof n.path === 'string')
      .map((n) => ({
        path: n.path,
        size: typeof n.size === 'number' ? n.size : null,
        sha: n.sha || null,
      }));

    return {
      branch,
      truncated: !!(data && data.truncated),
      files,
    };
  }

  async function getFile(owner, repo, pathInRepo, ref) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    const p = trimSlash(pathInRepo);
    if (!o || !r) throw new Error('owner and repo are required');
    if (!p) throw new Error('pathInRepo is required');

    const q = ref ? ('?ref=' + encodeURIComponent(String(ref))) : '';
    const data = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/contents/${encodeRepoPath(p)}${q}`);
    if (!data || typeof data !== 'object') throw new Error('Unexpected response for file contents');
    if (Array.isArray(data)) throw new Error('Path is a directory, not a file: ' + p);
    if (data.type && data.type !== 'file') throw new Error('Unsupported content type: ' + data.type);

    let content = '';
    if (data.encoding === 'base64' && typeof data.content === 'string') {
      const b64 = data.content.replace(/\n/g, '');
      content = Buffer.from(b64, 'base64').toString('utf8');
    } else if (typeof data.content === 'string') {
      content = data.content;
    } else if (data.download_url) {
      // Fallback for large files where content may be omitted.
      const res = await fetch(data.download_url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error('Failed to download file content (' + res.status + ')');
      content = await res.text();
    } else {
      throw new Error('File content is not available from GitHub API response');
    }

    return {
      path: data.path || p,
      name: data.name || path.posix.basename(p),
      sha: data.sha || null,
      content,
      encoding: 'utf-8',
      size: typeof data.size === 'number' ? data.size : null,
      branch: ref ? String(ref) : null,
      download_url: data.download_url || null,
      html_url: data.html_url || null,
    };
  }

  async function putFile(owner, repo, pathInRepo, content, message, sha, branch) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    const p = trimSlash(pathInRepo);
    if (!o || !r) throw new Error('owner and repo are required');
    if (!p) throw new Error('pathInRepo is required');

    const body = {
      message: (message && String(message).trim()) || 'Update via Finch Code',
      content: Buffer.from(String(content ?? ''), 'utf8').toString('base64'),
    };
    if (branch) body.branch = String(branch);
    if (sha) body.sha = String(sha);

    const res = await api('PUT', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/contents/${encodeRepoPath(p)}`, body);
    return {
      ok: true,
      commitSha: res && res.commit && res.commit.sha ? res.commit.sha : null,
      path: res && res.content && res.content.path ? res.content.path : p,
      sha: res && res.content && res.content.sha ? res.content.sha : null,
      html_url: res && res.content && res.content.html_url ? res.content.html_url : null,
    };
  }

  async function createBranch(owner, repo, branchName, fromBranch) {
    const o = String(owner || '').trim();
    const r = String(repo || '').trim();
    const newBranch = String(branchName || '').trim();
    const from = String(fromBranch || '').trim();
    if (!o || !r) throw new Error('owner and repo are required');
    if (!newBranch) throw new Error('branchName is required');
    if (!from) throw new Error('fromBranch is required');

    const refData = await api('GET', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/git/ref/heads/${encodeURIComponent(from)}`);
    const sha = refData && refData.object && refData.object.sha ? refData.object.sha : null;
    if (!sha) throw new Error('Could not resolve SHA for branch: ' + from);

    await api('POST', `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/git/refs`, {
      ref: 'refs/heads/' + newBranch,
      sha,
    });

    return { ok: true, branch: newBranch, sha };
  }

  return {
    getStatus,
    getAuthToken,
    loginWithToken,
    logout,
    loginWithGh,
    startDeviceFlow,
    pollDeviceFlow,
    listRepos,
    listOrgRepos,
    getRepo,
    listBranches,
    getTree,
    getFile,
    putFile,
    createBranch,
    // exposed for internal/testing use if needed
    _api: api,
    _authFile: authFile,
  };
}

module.exports = { createGitHubClient };
