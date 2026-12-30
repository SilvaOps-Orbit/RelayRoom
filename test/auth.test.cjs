const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { validateAuthConfig, pkce, authorizeUrl, authRequest, sessionFrom } = require('../auth-core.cjs');
test('accepts public Supabase keys and rejects secret keys and unsafe URLs', () => {
  const url = 'https://example.supabase.co';
  assert.equal(validateAuthConfig(url, 'sb_publishable_abc').url, url);
  const jwt = role => 'x.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.x';
  assert.equal(validateAuthConfig(url, jwt('anon')).publicKey, jwt('anon'));
  for (const key of ['sb_secret_abc', jwt('service_role'), '']) assert.throws(() => validateAuthConfig(url, key));
  for (const bad of ['http://example.supabase.co', 'https://evil.example', 'https://example.supabase.co/path'])
    assert.throws(() => validateAuthConfig(bad, 'sb_publishable_abc'));
});
test('PKCE challenge and provider URLs', () => {
  const proof = pkce();
  assert.equal(proof.challenge, crypto.createHash('sha256').update(proof.verifier).digest('base64url'));
  const url = new URL(authorizeUrl({ url:'https://example.supabase.co' }, 'github', 'http://127.0.0.1/callback', proof.challenge));
  assert.equal(url.searchParams.get('provider'), 'github');
  assert.equal(url.searchParams.get('code_challenge'), proof.challenge);
  assert.throws(() => authorizeUrl({ url:'https://example.supabase.co' }, 'other', '', ''));
});
test('sessions and rejected requests', async () => {
  assert.equal(sessionFrom({ user:{ id:'x' } }), null);
  assert.equal(sessionFrom({ access_token:'a', refresh_token:'r', user:{ id:'x' } }).user.id, 'x');
  await assert.rejects(authRequest({ url:'https://example.supabase.co', publicKey:'public' }, 'signup', {}, '',
    async () => ({ ok:false, status:429 })), /Too many attempts/);
});
