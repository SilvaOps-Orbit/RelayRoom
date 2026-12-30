let updateInfo = null;
function showUpdate(info) {
  updateInfo = { config: updateInfo?.config, canInstall: updateInfo?.canInstall, ...info };
  const s = updateInfo;
  const labels = {
    unconfigured: 'No release channel configured yet.', idle: 'Ready to check for updates.',
    checking: 'Checking the release channel…', current: 'You are on the latest available version.',
    downloading: 'Downloading verified release · ' + Math.round((s.progress || 0) * 100) + '%',
    ready: 'Version ' + s.available + ' is verified and ready to install.',
    installing: 'Installing update…', error: 'Update check failed.'
  };
  $('update-version').textContent = 'Installed version · ' + (s.version || 'Unknown');
  $('update-message').textContent = (labels[s.state] || s.state || '') + (s.message ? ' ' + s.message : '');
  $('update-progress').hidden = s.state !== 'downloading';
  $('update-progress').value = s.progress || 0;
  $('update-install').hidden = s.state !== 'ready' || !s.canInstall;
  const busy = ['checking','downloading','installing'].includes(s.state);
  $('update-check').disabled = busy || s.state === 'unconfigured';
  $('update-save').disabled = busy;
  $('updates-open').classList.toggle('update-ready', s.state === 'ready');
}
async function loadUpdateSettings() {
  const info = await window.relay.updates.status();
  showUpdate(info);
  $('update-feed').value = info.config.feedUrl;
  $('update-key').value = info.config.publicKey;
  $('update-auto').checked = info.config.auto;
  $('update-exit').checked = info.config.installOnExit;
}
$('updates-open').onclick = async () => {
  try { await loadUpdateSettings(); $('updates-dialog').showModal(); } catch (e) { toast(e.message); }
};
$('updates-close').onclick = () => $('updates-dialog').close();
$('update-save').onclick = async () => {
  try {
    const config = { feedUrl: $('update-feed').value, publicKey: $('update-key').value,
      auto: $('update-auto').checked, installOnExit: $('update-exit').checked };
    await window.relay.updates.configure(config);
    await loadUpdateSettings(); toast('Update channel saved.');
    if (config.auto && config.feedUrl) await window.relay.updates.check();
  } catch (e) { $('update-message').textContent = e.message; }
};
$('update-check').onclick = async () => {
  try { showUpdate(await window.relay.updates.check()); } catch (e) { $('update-message').textContent = e.message; }
};
$('update-install').onclick = async () => {
  try { await window.relay.updates.install(); } catch (e) { $('update-message').textContent = e.message; }
};
window.relay.updates.onStatus(showUpdate);
window.relay.updates.status().then(showUpdate).catch(() => {});
