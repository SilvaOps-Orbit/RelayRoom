const test = require('node:test');
const assert = require('node:assert/strict');
const { JobQueue } = require('../job-queue.cjs');
const tick = () => new Promise(r => setImmediate(r));
test('start now prioritizes a selected provider beyond serial scheduling', async t => {
  const state = { jobs:[], heldProjects:[], queueSettings:{ mode:'serial' } };
  const started = [], finish = [];
  const q = new JobQueue(state, { save:()=>{}, changed:()=>{}, execute:async j => {
    started.push(j.id); await new Promise(r => finish.push(r));
  } });
  t.after(() => q.stop());
  const a = q.enqueue({ projectId:'a' }), b = q.enqueue({ projectId:'a' });
  q.pump(); await tick();
  q.startNow(b.id, 'anthropic'); await tick(); await tick();
  assert.deepEqual(started, [a.id,b.id]);
  assert.deepEqual(b.providerIds, ['anthropic']);
  for (const f of finish) f(); await tick();
});
