const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { newer, httpsUrl, publicKey, verifyManifest, downloadPackage, fetchHttps, hashFile } = require('../update-core.cjs');
const keys = crypto.generateKeyPairSync('ed25519');
const pem = keys.publicKey.export({ type:'spki', format:'pem' });
const manifest = { version:'2.2.0', platform:'win32', arch:'x64', url:'https://example.com/app.zip',
  size:3, sha256:crypto.createHash('sha256').update('abc').digest('hex') };
function signed(m) {
  const bytes = Buffer.from(JSON.stringify(m));
  return { payload:bytes.toString('base64'), signature:crypto.sign(null, bytes, keys.privateKey).toString('base64') };
}
test('stable versions compare numerically and reject invalid versions', () => {
  assert.equal(newer('2.10.0','2.9.9'), true);
  assert.equal(newer('2.1.0','2.1.0'), false);
  assert.throws(() => newer('2.1.0-beta','2.0.0'));
});
test('manifest must be signed by the pinned key for this target', () => {
  assert.throws(() => publicKey(keys.privateKey.export({ type:'pkcs8', format:'pem' })), /private key/);
  const envelope = signed(manifest);
  assert.equal(verifyManifest(envelope, pem, 'win32', 'x64').version, '2.2.0');
  assert.throws(() => verifyManifest(envelope, pem, 'win32', 'arm64'));
  const altered = { ...envelope, payload:Buffer.from(JSON.stringify({ ...manifest, version:'9.0.0' })).toString('base64') };
  assert.throws(() => verifyManifest(altered, pem, 'win32', 'x64'), /signature/);
  assert.throws(() => verifyManifest(signed({ ...manifest, url:'http://example.com/app.zip' }), pem, 'win32', 'x64'));
  assert.throws(() => verifyManifest(signed({ ...manifest, size:-1 }), pem, 'win32', 'x64'));
});
test('HTTPS redirects cannot downgrade', async () => {
  assert.throws(() => httpsUrl('https://user:pass@example.com'));
  await assert.rejects(fetchHttps('https://example.com', undefined, async () =>
    new Response(null, { status:302, headers:{ location:'http://example.com/file' } })), /HTTPS/);
});
test('download verifies hash and never overwrites an existing file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-update-test-'));
  const file = path.join(dir, 'package.zip');
  const fetcher = async () => new Response('abc');
  try {
    await downloadPackage(manifest, file, undefined, () => {}, fetcher);
    assert.equal(await hashFile(file), manifest.sha256);
    await assert.rejects(downloadPackage(manifest, file, undefined, () => {}, fetcher));
    assert.equal(fs.readFileSync(file, 'utf8'), 'abc');
    await assert.rejects(downloadPackage({ ...manifest, sha256:'0'.repeat(64) }, path.join(dir, 'bad.zip'), undefined, () => {}, fetcher), /verification/);
    assert.equal(fs.existsSync(path.join(dir, 'bad.zip')), false);
  } finally {
    if (path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('relay-update-test-'))
      fs.rmSync(dir, { recursive:true, force:true });
  }
});
