const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WorkspaceStore } = require('../workspace-store.cjs');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-storage-'));
  const store = new WorkspaceStore(dir);
  t.after(() => { store.close(); fs.rmSync(dir, { recursive:true, force:true }); });
  return { store, dir };
}
function state() {
  return { providers:[{ id:'openai', encryptedKey:'encrypted' }], workspace2:{ activeId:'p', projects:[
    { id:'p', name:'Project', memory:'Remember this' }
  ] }, sessions:[
    { id:'a', projectId:'p', title:'A', turns:[{ prompt:'First', final:{ text:'Answer' } }] },
    { id:'b', projectId:'p', title:'B', turns:[{ prompt:'Other' }] }
  ] };
}
test('migrates all data, isolates memory and writes a consistent daily backup', t => {
  const { store, dir } = fixture(t), s = state();
  assert.equal(store.load(), null);
  store.save(s, { allSessions:true });
  assert.deepEqual(store.load(), s);
  const settings = JSON.parse(store.getSettings.get().data);
  assert.equal(settings.workspace2.projects[0].memory, undefined);
  assert.equal(settings.sessions, undefined);
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).some(f => f.endsWith('.sqlite')));
});
test('updates only the changed turn, handles pins, ordering and deletion', t => {
  const { store } = fixture(t), s = state();
  store.save(s, { allSessions:true });
  s.sessions[0].turns.push({ prompt:'Next' });
  store.save(s, { sessions:[{ id:'a', fromTurn:1 }] });
  s.sessions[1].pinned = true;
  store.save(s, { sessions:[{ id:'b', fromTurn:null }] });
  s.sessions.unshift({ id:'c', title:'C', turns:[] });
  store.save(s, { sessions:[{ id:'c', newSession:true }] });
  s.sessions = s.sessions.filter(x => x.id !== 'a');
  store.save(s, { deleted:['a'] });
  assert.deepEqual(store.load(), s);
  assert.equal(store.getTurns.all('a').length, 0);
});
test('a failed transaction leaves the previous workspace intact', t => {
  const { store } = fixture(t), s = state();
  store.save(s, { allSessions:true });
  const bad = state(); bad.workspace2.projects[0].memory = 'changed';
  bad.sessions[0].turns.push(1n);
  assert.throws(() => store.save(bad, { sessions:[{ id:'a', fromTurn:1 }] }));
  assert.deepEqual(store.load(), s);
});
test('queue payloads are stored separately and removed after completion', t => {
  const { store } = fixture(t), s = state();
  s.jobs = [{ id:'job', status:'queued', request:'Large attachment' }];
  store.save(s, { allSessions:true });
  assert.equal(JSON.parse(store.getSettings.get().data).jobs[0].request, undefined);
  assert.equal(store.load().jobs[0].request, 'Large attachment');
  delete s.jobs[0].request; s.jobs[0].status = 'completed';
  store.save(s);
  assert.equal(store.getPayloads.all().length, 0);
});
