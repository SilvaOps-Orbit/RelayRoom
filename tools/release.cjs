const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { versionParts, httpsUrl, publicKey, hashFile } = require('../update-core.cjs');
async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'keys') {
    const [prefix] = args;
    if (!prefix) throw new Error('Usage: keys <private-key-path-prefix>');
    const pair = crypto.generateKeyPairSync('ed25519');
    const privatePem = pair.privateKey.export({ type:'pkcs8', format:'pem' });
    const publicPem = pair.publicKey.export({ type:'spki', format:'pem' });
    if (fs.existsSync(prefix + '.private.pem') || fs.existsSync(prefix + '.public.pem')) throw new Error('Key files already exist.');
    fs.writeFileSync(prefix + '.private.pem', privatePem, { flag:'wx', mode:0o600 });
    fs.writeFileSync(prefix + '.public.pem', publicPem, { flag:'wx' });
    console.log('Key pair created. Keep the private key outside the project and private.');
  } else if (action === 'channel') {
    const [url, keyFile] = args;
    httpsUrl(url); const pem = fs.readFileSync(keyFile, 'utf8'); publicKey(pem);
    fs.writeFileSync(path.join(__dirname, '..', 'update-channel.json'), JSON.stringify({
      feedUrl: url, publicKey: pem.trim(), auto: true, installOnExit: true
    }, null, 2));
    console.log('Bundled update channel configured. Rebuild the app to distribute it.');
  } else if (action === 'sign') {
    const [zip, version, url, keyFile, output, arch = 'x64'] = args;
    versionParts(version); httpsUrl(url);
    if (!['x64','arm64'].includes(arch)) throw new Error('Unsupported architecture.');
    const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('An Ed25519 private key is required.');
    const stat = fs.statSync(zip);
    if (stat.size < 1 || stat.size > 1024 * 1024 * 1024) throw new Error('Invalid package size.');
    const manifest = { version, platform:'win32', arch, url, size:stat.size, sha256:await hashFile(zip) };
    const bytes = Buffer.from(JSON.stringify(manifest));
    const envelope = { payload:bytes.toString('base64'), signature:crypto.sign(null, bytes, key).toString('base64') };
    fs.writeFileSync(output, JSON.stringify(envelope, null, 2), { flag:'wx' });
    console.log('Signed manifest created.');
  } else throw new Error('Use keys, channel, or sign.');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
