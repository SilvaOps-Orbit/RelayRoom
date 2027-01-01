const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { newer, httpsUrl, publicKey, verifyManifest, hashFile, readManifest, downloadPackage } = require('./update-core.cjs');

function registerUpdater({ app, handle, getWin, isBusy, dialog }) {
  const dir = path.join(app.getPath('userData'), 'updates');
  const configFile = path.join(dir, 'channel.json');
  const bundled = path.join(__dirname, 'update-channel.json');
  let config = { feedUrl: '', publicKey: '', auto: true, installOnExit: true };
  for (const file of [bundled, configFile]) {
    try { if (fs.existsSync(file)) config = { ...config, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  }
  let status = { state: config.feedUrl && config.publicKey ? 'idle' : 'unconfigured', version: app.getVersion() };
  let ready = null, checking = null, stopped = false, installing = false;
  const report = (state, extra = {}) => {
    status = { state, version: app.getVersion(), ...extra };
    const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('update-status', status);
  };
  const validate = c => {
    if (!c.feedUrl || !c.publicKey) throw new Error('Set both the HTTPS feed URL and Ed25519 public key.');
    httpsUrl(c.feedUrl); publicKey(c.publicKey);
  };
  const cacheFile = m => path.join(dir, m.version + '-' + m.sha256 + '.zip');
  async function check() {
    if (checking) return checking;
    if (stopped || installing) return status;
    checking = (async () => {
      try {
        validate(config);
        report('checking');
        const manifest = verifyManifest(await readManifest(config.feedUrl, AbortSignal.timeout(30000)), config.publicKey);
        if (!newer(manifest.version, app.getVersion())) { ready = null; report('current'); return status; }
        fs.mkdirSync(dir, { recursive: true });
        const file = cacheFile(manifest);
        const cached = fs.existsSync(file) && fs.statSync(file).size === manifest.size && await hashFile(file) === manifest.sha256;
        if (!cached) {
          if (fs.existsSync(file)) fs.renameSync(file, file + '.invalid-' + randomUUID());
          const temp = path.join(dir, randomUUID() + '.part');
          report('downloading', { available: manifest.version, progress: 0 });
          await downloadPackage(manifest, temp, AbortSignal.timeout(30 * 60 * 1000), progress => {
            if (!status.progress || progress - status.progress >= 0.01 || progress === 1)
              report('downloading', { available: manifest.version, progress });
          });
          // A corrupt cache is retained for diagnosis; never overwrite an existing file.
          if (fs.existsSync(file)) {
            if (await hashFile(file) !== manifest.sha256) throw new Error('Cached update is invalid. Remove the update cache and check again.');
            fs.unlinkSync(temp);
          } else fs.renameSync(temp, file);
        }
        ready = { manifest, file };
        report('ready', { available: manifest.version });
      } catch (e) {
        if (ready) report('ready', { available: ready.manifest.version, message: 'Latest check failed: ' + e.message });
        else report(config.feedUrl ? 'error' : 'unconfigured', { message: e.message });
      }
      return status;
    })();
    try { return await checking; } finally { checking = null; }
  }
  handle('update-status', () => ({ ...status, config: { feedUrl: config.feedUrl || '', publicKey: config.publicKey || '', auto: !!config.auto, installOnExit: !!config.installOnExit }, canInstall: app.isPackaged }));
  handle('update-configure', c => {
    if (checking || installing) throw new Error('Wait for the current update operation to finish.');
    const next = { feedUrl: String(c.feedUrl || '').trim().slice(0, 2000), publicKey: String(c.publicKey || '').trim().slice(0, 4000), auto: !!c.auto, installOnExit: !!c.installOnExit };
    if (next.feedUrl || next.publicKey) validate(next);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(configFile + '.tmp', JSON.stringify(next, null, 2));
    fs.renameSync(configFile + '.tmp', configFile);
    config = next; ready = null;
    report(config.feedUrl ? 'idle' : 'unconfigured');
    return true;
  });
  handle('update-check', check);
  async function prepareInstall(relaunch) {
    if (!ready || checking) throw new Error('No verified update is ready.');
    if (!app.isPackaged || path.basename(process.execPath).toLowerCase() !== 'relayroom.exe')
      throw new Error('Install is available in the portable Windows app.');
    const { manifest, file } = ready;
    if (!newer(manifest.version, app.getVersion()) || await hashFile(file) !== manifest.sha256)
      throw new Error('Update verification failed. Check again.');
    if (isBusy()) throw new Error('Stop the current AI run first.');
    const installDir = path.dirname(process.execPath);
    fs.accessSync(path.dirname(installDir), fs.constants.W_OK);
      const id = randomUUID(), helper = path.join(dir, 'installer-' + id + '.ps1'), plan = path.join(dir, 'plan-' + id + '.json');
      fs.copyFileSync(path.join(__dirname, 'install-update.ps1'), helper);
      fs.writeFileSync(plan, JSON.stringify({ parentId: process.pid, installDir, packageFile: file, sha256: manifest.sha256,
        version: manifest.version, relaunch, logFile: path.join(dir, 'install-' + id + '.log') }), { flag: 'wx', mode: 0o600 });
      // PowerShell started with detached:true can exit without running the script.
      // A short-lived launcher starts the installer in its own process instead.
      const launch = "$ErrorActionPreference = 'Stop'; Start-Process powershell.exe -WindowStyle Hidden -ArgumentList " +
        "('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"{0}\" -Plan \"{1}\"' -f $env:RELAY_HELPER, $env:RELAY_PLAN)";
      await new Promise((resolve, reject) => {
        const child = spawn('powershell.exe', ['-NoProfile','-NonInteractive','-Command', launch],
          { windowsHide: true, stdio: 'ignore', cwd: dir, env: { ...process.env, RELAY_HELPER: helper, RELAY_PLAN: plan } });
        child.once('error', reject);
        child.once('exit', code => code === 0 ? resolve() : reject(new Error('Could not start the update installer.')));
      });
  }
  handle('update-install', async () => {
    if (!ready || checking || installing) throw new Error('No verified update is ready.');
    if (isBusy()) throw new Error('Finish or stop the current AI run first.');
    const answer = await dialog.showMessageBox(getWin(), { type: 'question', buttons: ['Later', 'Restart and install'], defaultId: 0, cancelId: 0,
      message: 'Install Relay Room ' + ready.manifest.version + '?',
      detail: 'Relay Room will close and replace its portable application folder. Your workspace remains in your user data folder. The previous app folder will be kept as a backup.' });
    if (answer.response !== 1) return false;
    if (isBusy() || installing) throw new Error('Stop the current AI run first.');
    installing = true;
    try {
      await prepareInstall(true);
      report('installing'); app.quit(); return true;
    } catch (e) { installing = false; throw e; }
  });
  const tick = () => { if (config.auto && config.feedUrl && config.publicKey) void check(); };
  const startup = setTimeout(tick, 3000), timer = setInterval(tick, 6 * 60 * 60 * 1000);
  startup.unref(); timer.unref();
  app.on('before-quit', event => {
    if (ready && config.auto && config.installOnExit && !installing && !checking && !isBusy() &&
        app.isPackaged && path.basename(process.execPath).toLowerCase() === 'relayroom.exe') {
      event.preventDefault(); installing = true;
      prepareInstall(false).then(() => app.quit()).catch(e => { console.error('Automatic update:', e.message); app.quit(); });
      return;
    }
    stopped = true; clearTimeout(startup); clearInterval(timer);
  });
  return { check };
}
module.exports = { registerUpdater };
