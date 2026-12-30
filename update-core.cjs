const crypto = require('node:crypto');
const fs = require('node:fs');
const { Transform, Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const MAX_PACKAGE = 1024 * 1024 * 1024;
function versionParts(v) {
  if (typeof v !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)) throw new Error('Expected a stable version such as 2.1.0.');
  const parts = v.split('.').map(Number);
  if (parts.some(n => !Number.isSafeInteger(n))) throw new Error('Invalid version.');
  return parts;
}
function newer(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
function httpsUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new Error('Enter a valid HTTPS URL.'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.hash) throw new Error('Use an HTTPS URL without credentials or fragments.');
  return u;
}
function publicKey(pem) {
  if (typeof pem !== 'string' || !pem.includes('-----BEGIN PUBLIC KEY-----') || pem.includes('PRIVATE KEY'))
    throw new Error('Enter a PEM public key, never a private key.');
  let key;
  try { key = crypto.createPublicKey(pem); } catch { throw new Error('Enter a valid PEM public key.'); }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The update key must be Ed25519.');
  return key;
}
function verifyManifest(envelope, pem, platform = process.platform, arch = process.arch) {
  const key = publicKey(pem);
  if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string' ||
      envelope.payload.length > 16000 || envelope.signature.length > 256) throw new Error('Invalid update manifest.');
  const bytes = Buffer.from(envelope.payload, 'base64'), signature = Buffer.from(envelope.signature, 'base64');
  if (signature.length !== 64 || !crypto.verify(null, bytes, key, signature)) throw new Error('Update signature did not verify.');
  const m = JSON.parse(bytes.toString('utf8'));
  versionParts(m.version); httpsUrl(m.url);
  if (m.platform !== platform || m.arch !== arch) throw new Error('Update is for a different platform or architecture.');
  if (!/^[a-f0-9]{64}$/.test(m.sha256) || !Number.isSafeInteger(m.size) || m.size < 1 || m.size > MAX_PACKAGE)
    throw new Error('Invalid package hash or size.');
  return m;
}
async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function fetchHttps(url, signal, fetcher = fetch) {
  for (let i = 0; i < 6; i++) {
    const u = httpsUrl(url);
    const response = await fetcher(u.href, { signal, redirect: 'manual', cache: 'no-store' });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Invalid update redirect.');
      url = new URL(location, u).href; continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error('Update server returned HTTP ' + response.status + '.'); }
    return response;
  }
  throw new Error('Too many update redirects.');
}
async function readManifest(url, signal, fetcher = fetch) {
  const response = await fetchHttps(url, signal, fetcher);
  let size = 0, chunks = [];
  for await (const chunk of Readable.fromWeb(response.body)) {
    size += chunk.length;
    if (size > 65536) throw new Error('Update manifest is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function downloadPackage(manifest, file, signal, progress = () => {}, fetcher = fetch) {
  const response = await fetchHttps(manifest.url, signal, fetcher);
  const hash = crypto.createHash('sha256'); let size = 0, created = false;
  const meter = new Transform({ transform(chunk, enc, cb) {
    size += chunk.length;
    if (size > manifest.size) return cb(new Error('Package exceeds its signed size.'));
    hash.update(chunk); progress(size / manifest.size); cb(null, chunk);
  } });
  try {
    const handle = await fs.promises.open(file, 'wx', 0o600); created = true;
    await pipeline(Readable.fromWeb(response.body), meter, handle.createWriteStream(), { signal });
    if (size !== manifest.size || hash.digest('hex') !== manifest.sha256) throw new Error('Package verification failed.');
  } catch (e) { try { await response.body?.cancel(); } catch {} if (created) { try { fs.unlinkSync(file); } catch {} } throw e; }
}
module.exports = { versionParts, newer, httpsUrl, publicKey, verifyManifest, hashFile, fetchHttps, readManifest, downloadPackage };
