const crypto = require('node:crypto');
function validateAuthConfig(url, key) {
  let u;
  try { u = new URL(url); } catch { throw new Error('Enter a Supabase project URL.'); }
  if (u.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/i.test(u.hostname) ||
      u.username || u.password || u.search || u.hash || u.pathname !== '/')
    throw new Error('Use the HTTPS URL of your Supabase project.');
  let anon = typeof key === 'string' && /^sb_publishable_[a-zA-Z0-9_-]+$/.test(key);
  if (!anon && typeof key === 'string') {
    try { anon = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; } catch {}
  }
  if (!anon) throw new Error('Use a publishable or anon key. Never use a service-role or secret key.');
  return { url: u.origin, publicKey: key };
}
function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge, nonce: crypto.randomBytes(24).toString('base64url') };
}
function authorizeUrl(config, provider, callback, challenge) {
  if (!['github','apple'].includes(provider)) throw new Error('Unsupported sign-in provider.');
  const u = new URL(config.url + '/auth/v1/authorize');
  u.searchParams.set('provider', provider);
  u.searchParams.set('redirect_to', callback);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 's256');
  return u.href;
}
async function authRequest(config, endpoint, body, token = '', fetcher = fetch) {
  const response = await fetcher(config.url + '/auth/v1/' + endpoint, {
    method: 'POST', headers: { 'Content-Type':'application/json', apikey:config.publicKey,
      ...(token ? { Authorization:'Bearer ' + token } : {}) }, body:JSON.stringify(body), redirect:'error',
    signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Too many attempts. Please try again later.');
    if (response.status === 400 || response.status === 401 || response.status === 422)
      throw new Error('Sign-in request was rejected. Check your details or email confirmation.');
    throw new Error('Account service returned HTTP ' + response.status + '.');
  }
  if (response.status === 204) return {};
  return response.json();
}
function sessionFrom(data) {
  const s = data.session || data;
  if (!s.access_token || !s.refresh_token || !s.user?.id) return null;
  return { accessToken:s.access_token, refreshToken:s.refresh_token,
    expiresAt:Number(s.expires_at) || Math.floor(Date.now()/1000) + (Number(s.expires_in) || 3600),
    user:{ id:s.user.id, email:s.user.email || '', name:s.user.user_metadata?.full_name || s.user.user_metadata?.name || '' } };
}
module.exports = { validateAuthConfig, pkce, authorizeUrl, authRequest, sessionFrom };
