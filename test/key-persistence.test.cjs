const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WorkspaceStore } = require('../workspace-store.cjs');
test('encrypted provider credentials survive workspace close and reopen', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-keys-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  const encryptedKey = Buffer.from('opaque-encrypted-test-blob').toString('base64');
  const store = new WorkspaceStore(dir);
  store.save({ providers:[{ id:'openai', encryptedKey }], sessions:[], workspace2:{ projects:[] } });
  store.close();
  const reopened = new WorkspaceStore(dir);
  try { assert.equal(reopened.load().providers[0].encryptedKey, encryptedKey); }
  finally { reopened.close(); }
});
