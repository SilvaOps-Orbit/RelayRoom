const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { validateAuthConfig, pkce, authorizeUrl, authRequest, sessionFrom } = require('./auth-core.cjs');
function registerAccount({ app, handle, getWin, safeStorage, shell }) {
  const dir = path.join(app.getPath('userData'), 'account');
  const sessionFile = path.join(dir, 'session.enc'), configFile = path.join(dir, 'config.json');
  const welcomeFile = path.join(dir, 'welcome.json');
  const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (file, data) => {
    fs.mkdirSync(dir, { recursive:true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode:0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  const brandDefault = read(path.join(__dirname, 'branding.json'));
  let branding = { ...brandDefault, ...read(welcomeFile).branding };
  let config = { ...read(path.join(__dirname, 'auth-config.json')), ...read(configFile) };
  let session = null, oauth = null, refreshing = null, busy = false, generation = 0;
  try {
    if (fs.existsSync(sessionFile) && safeStorage.isEncryptionAvailable())
      session = JSON.parse(safeStorage.decryptString(fs.readFileSync(sessionFile)));
  } catch {}
  const configured = () => { try { validateAuthConfig(config.url, config.publicKey); return true; } catch { return false; } };
  const status = () => ({ configured:configured(), config:{ url:config.url || '', publicKey:config.publicKey || '' },
    user:session?.user || null, welcomed:!!read(welcomeFile).seen, branding, signingIn:!!oauth, busy });
  const notify = (message = '') => {
    const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('account-status', { ...status(), message });
  };
  function storeSession(s) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure session storage is unavailable.');
    fs.mkdirSync(dir, { recursive:true });
    const encrypted = safeStorage.encryptString(JSON.stringify(s));
    fs.writeFileSync(sessionFile + '.tmp', encrypted, { mode:0o600 });
    fs.renameSync(sessionFile + '.tmp', sessionFile); session = s;
  }
  function clearSession() { generation++; session = null; if (fs.existsSync(sessionFile)) fs.unlinkSync(sessionFile); }
  function requireConfig() {
    if (!configured()) throw new Error('Configure the Supabase account service first.');
    return validateAuthConfig(config.url, config.publicKey);
  }
  async function refresh() {
    if (!session || !configured() || session.expiresAt > Date.now()/1000 + 60) return;
    if (refreshing) return refreshing;
    const currentGeneration = generation;
    refreshing = (async () => {
      try {
        const data = await authRequest(requireConfig(), 'token?grant_type=refresh_token', { refresh_token:session.refreshToken });
        const next = sessionFrom(data); if (!next) throw new Error('Session expired.');
        if (generation === currentGeneration) { storeSession(next); notify(); }
      } catch { if (generation === currentGeneration) { clearSession(); notify('Your session expired. Please sign in again.'); } }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  function stopOAuth() {
    if (!oauth) return;
    clearTimeout(oauth.timer); oauth.server.close(); oauth = null; notify();
  }
  handle('account-status', () => status());
  handle('account-welcomed', () => { write(welcomeFile, { ...read(welcomeFile), seen:true }); return status(); });
  handle('account-branding', data => {
    const next = { name:String(data.name || '').trim().slice(0, 80) || brandDefault.name };
    for (const field of ['portfolio','github','kofi']) {
      const value = String(data[field] || '').trim().slice(0, 1000);
      if (value) {
        let u; try { u = new URL(value); } catch { throw new Error('Enter valid HTTPS links.'); }
        if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Use HTTPS links without credentials.');
      }
      next[field] = value;
    }
    branding = next; write(welcomeFile, { ...read(welcomeFile), branding }); notify(); return status();
  });
  handle('account-link', async field => {
    if (!['portfolio','github','kofi'].includes(field) || !branding[field]) throw new Error('Link unavailable.');
    const u = new URL(branding[field]);
    if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Invalid link.');
    await shell.openExternal(u.href);
  });
  handle('account-configure', data => {
    if (busy || oauth) throw new Error('Finish signing in first.');
    const next = validateAuthConfig(String(data.url || '').trim(), String(data.publicKey || '').trim());
    if (config.url !== next.url || config.publicKey !== next.publicKey) clearSession();
    config = next; write(configFile, config); notify(); return status();
  });
  handle('account-password', async ({ mode, email, password }) => {
    if (busy || oauth) throw new Error('An account request is already running.');
    const cfg = requireConfig();
    email = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' ||
        password.length < 8 || password.length > 128) throw new Error('Enter an email and a password of 8–128 characters.');
    if (!['signup','signin'].includes(mode)) throw new Error('Invalid account action.');
    busy = true; notify();
    try {
      const data = await authRequest(cfg, mode === 'signup' ? 'signup' : 'token?grant_type=password', { email, password });
      const next = sessionFrom(data);
      if (next) { storeSession(next); notify('Signed in.'); return { signedIn:true }; }
      return { signedIn:false, message:'If confirmation is required, check your email, then sign in.' };
    } finally { busy = false; notify(); }
  });
  handle('account-oauth', async provider => {
    if (busy || oauth) throw new Error('An account request is already running.');
    const cfg = requireConfig(), proof = pkce();
    const callback = 'http://127.0.0.1:32148/auth/callback?nonce=' + proof.nonce;
    const server = http.createServer(async (req, res) => {
      let url;
      try { url = new URL(req.url || '/', 'http://127.0.0.1:32148'); }
      catch { res.writeHead(400); res.end('Invalid request'); return; }
      if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:32148' || url.pathname !== '/auth/callback' ||
          url.searchParams.get('nonce') !== proof.nonce) { res.writeHead(403); res.end('Forbidden'); return; }
      const code = url.searchParams.get('code');
      try {
        if (!code) throw new Error('Sign-in was cancelled or rejected.');
        const data = await authRequest(cfg, 'token?grant_type=pkce', { auth_code:code, code_verifier:proof.verifier });
        const next = sessionFrom(data); if (!next) throw new Error('No account session returned.');
        if (!oauth || oauth.nonce !== proof.nonce) throw new Error('Sign-in was cancelled.');
        storeSession(next);
        res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer' });
        res.end('<!doctype html><title>Relay Room</title><p>Signed in. You can close this tab and return to Relay Room.</p>');
        stopOAuth(); notify('Signed in.');
      } catch (e) {
        res.writeHead(400, { 'Content-Type':'text/plain', 'Cache-Control':'no-store' }); res.end('Sign-in failed. Return to Relay Room.');
        stopOAuth(); notify(e.message);
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', () => reject(new Error('Sign-in callback port 32148 is unavailable.')));
      server.listen(32148, '127.0.0.1', resolve);
    });
    oauth = { server, nonce:proof.nonce, timer:setTimeout(() => { stopOAuth(); notify('Sign-in timed out.'); }, 5 * 60 * 1000) };
    oauth.timer.unref();
    try { await shell.openExternal(authorizeUrl(cfg, provider, callback, proof.challenge)); }
    catch (e) { stopOAuth(); throw e; }
    notify('Complete sign-in in your browser.'); return true;
  });
  handle('account-cancel', () => { stopOAuth(); return status(); });
  handle('account-signout', () => {
    const old = session; clearSession(); stopOAuth();
    if (old && configured()) void authRequest(requireConfig(), 'logout?scope=local', {}, old.accessToken).catch(() => {});
    notify('Signed out.'); return status();
  });
  app.on('before-quit', () => { if (oauth) { clearTimeout(oauth.timer); oauth.server.close(); oauth = null; } });
  void refresh();
}
module.exports = { registerAccount };
