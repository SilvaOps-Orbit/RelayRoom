let accountState = null, accountMode = 'signin';
const accountDialog = $('account-dialog');
function renderAccount(a) {
  accountState = a;
  $('welcome-name').textContent = a.branding.name;
  $('welcome-story').textContent = 'I built Relay Room to increase productivity and bring AI tools together in one workspace. My goal is to make it easier to plan, create and review work with different AI assistants.';
  document.querySelectorAll('[data-link]').forEach(b => {
    const available = !!a.branding[b.dataset.link];
    b.disabled = !available; b.title = available ? 'Open link' : 'Link coming soon';
  });
  $('signed-out').hidden = !!a.user; $('signed-in').hidden = !a.user;
  $('account-user').textContent = a.user ? (a.user.name || a.user.email || a.user.id) : '';
  $('account-hint').textContent = a.configured ? 'Use your email or a connected provider.' : 'Account service is not configured yet. You can continue locally or set it up below.';
  $('oauth-cancel').hidden = !a.signingIn;
  $('auth-url').value = a.config.url; $('auth-key').value = a.config.publicKey;
  $('brand-name').value = a.branding.name || '';
  for (const k of ['portfolio','github','kofi']) $('brand-' + k).value = a.branding[k] || '';
  if (a.message) $('account-message').textContent = a.message;
  setAccountMode(accountMode);
}
function setAccountMode(mode) {
  accountMode = mode;
  $('signin-tab').classList.toggle('active', mode === 'signin');
  $('signup-tab').classList.toggle('active', mode === 'signup');
  $('password-submit').textContent = mode === 'signin' ? 'Sign in' : 'Create account';
  $('account-password').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
}
async function accountAction(fn, message) {
  try {
    const result = await fn();
    if (result && result.branding) renderAccount(result);
    if (message || result?.message) $('account-message').textContent = result?.message || message;
  } catch (e) { $('account-message').textContent = e.message; }
}
async function showAccount() {
  try {
    renderAccount(await window.relay.account.status());
    $('account-message').textContent = '';
    if (!accountDialog.open) accountDialog.showModal();
  } catch (e) { toast(e.message); }
}
function closeAccount() {
  if (accountDialog.open) accountDialog.close();
  void window.relay.account.welcomed().then(a => { accountState = a; }).catch(e => toast(e.message));
}
$('account-open').onclick = showAccount;
$('account-close').onclick = closeAccount;
$('continue-local').onclick = closeAccount;
accountDialog.addEventListener('cancel', e => { e.preventDefault(); closeAccount(); });
$('signin-tab').onclick = () => setAccountMode('signin');
$('signup-tab').onclick = () => setAccountMode('signup');
$('account-form').onsubmit = e => {
  e.preventDefault();
  const password = $('account-password').value;
  $('account-password').value = '';
  void accountAction(() => window.relay.account.password({ mode:accountMode, email:$('account-email').value, password }), 'Account request completed.');
};
document.querySelectorAll('[data-oauth]').forEach(b => b.onclick = () => accountAction(() => window.relay.account.oauth(b.dataset.oauth), 'Complete sign-in in your browser.'));
document.querySelectorAll('[data-link]').forEach(b => b.onclick = () => accountAction(() => window.relay.account.link(b.dataset.link)));
$('oauth-cancel').onclick = () => accountAction(() => window.relay.account.cancel(), 'Sign-in cancelled.');
$('signout').onclick = () => accountAction(() => window.relay.account.signout(), 'Signed out.');
$('auth-save').onclick = () => accountAction(() => window.relay.account.configure({ url:$('auth-url').value, publicKey:$('auth-key').value }), 'Account service saved.');
$('brand-save').onclick = () => accountAction(() => window.relay.account.branding({
  name:$('brand-name').value, portfolio:$('brand-portfolio').value, github:$('brand-github').value, kofi:$('brand-kofi').value
}), 'Creator links saved.');
window.relay.account.onStatus(a => { renderAccount(a); if (a.message) $('account-message').textContent = a.message; });
initApp();
window.relay.account.status().then(a => { renderAccount(a); if (!a.welcomed) void showAccount(); }).catch(e => toast(e.message));
