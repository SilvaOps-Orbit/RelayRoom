const test = require('node:test');
const assert = require('node:assert/strict');
const { JobQueue, queueSettings } = require('../job-queue.cjs');
const { profile, trimHistory, selectMemory, ProviderGate } = require('../token-policy.cjs');
const { DEFAULTS, ask, collaborate, buildRequest } = require('../providers.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(t, settings, execute) {
  const state = { jobs:[], queueSettings:settings };
  const q = new JobQueue(state, { execute, save:()=>{}, changed:()=>{} });
  t.after(() => q.stop()); return { q, state };
}
test('parallel scheduling respects global and project limits', async t => {
  const started = [], finish = [];
  const { q } = setup(t, { mode:'parallel', maxJobs:2, perProject:1 }, async j => {
    started.push(j.projectId); await new Promise(r => finish.push(r));
  });
  q.enqueue({ projectId:'a' }); q.enqueue({ projectId:'a' }); q.enqueue({ projectId:'b' });
  q.pump(); await tick(); assert.deepEqual(started, ['a','b']);
  finish.shift()(); await tick(); await tick();
  assert.deepEqual(started, ['a','b','a']);
  for (const f of finish) f(); await tick();
});
test('serial mode, project hold and quota retry survive scheduling', async t => {
  let calls = 0;
  const { q, state } = setup(t, { mode:'serial' }, async () => {
    calls++; if (calls === 1) { const e = new Error('Quota exhausted'); e.code = 'QUOTA_WAIT'; throw e; }
  });
  const j = q.enqueue({ projectId:'a', request:'work' });
  q.action('hold-project','a'); q.pump(); await tick(); assert.equal(calls, 0);
  q.action('resume-project','a'); await tick(); await tick(); assert.equal(j.status, 'waiting');
  q.action('use-others',j.id); await tick(); await tick();
  assert.equal(j.status, 'completed'); assert.equal(j.allowFallback, true); assert.equal(j.request, undefined);
  assert.equal(state.jobs.length, 1);
});
test('interrupted jobs are requeued at startup', t => {
  const state = { jobs:[{ id:'x', status:'running' }] };
  const q = new JobQueue(state, { execute:async()=>{}, save:()=>{}, changed:()=>{} });
  t.after(() => q.stop()); assert.equal(state.jobs[0].status, 'queued');
});
test('provider quota is classified without exposing response bodies', async () => {
  const p = { ...DEFAULTS[0], key:'test' };
  await assert.rejects(ask(p, 'i', 'c', undefined, async () => ({
    ok:false, status:429, headers:{ get:()=>null }, json:async()=>({ error:{ code:'insufficient_quota', message:'secret' } })
  })), e => e.code === 'PROVIDER_QUOTA' && !e.retryAt && !e.message.includes('secret'));
  assert.equal(buildRequest({ ...p, maxOutputTokens:900 }, 'i', 'c').body.max_output_tokens, 900);
});
test('quota can reroute a stage and retains the actual provider attribution', async () => {
  const providers = DEFAULTS.slice(0,2);
  const result = await collaborate({ providers:[providers[0]], leadId:'openai', prompt:'Q', history:[], review:false,
    signal:new AbortController().signal, emit:()=>{}, onQuota:async()=>providers[1],
    call:async p => { if (p.id === 'openai') { const e = new Error('Quota'); e.code = 'PROVIDER_QUOTA'; throw e; } return 'Answer'; } });
  assert.equal(result.drafts[0].providerId, 'anthropic'); assert.equal(result.final.providerId, 'anthropic');
});
test('token profiles bound context and preserve relevant memory', () => {
  const p = profile('economy');
  assert.equal(p.output, 900);
  assert.ok(trimHistory([{ prompt:'a'.repeat(5000), final:{ text:'b'.repeat(5000) } }], false, p)
    .reduce((n,x) => n + x.user.length + x.assistant.length, 0) <= p.historyChars);
  const memory = 'unrelated '.repeat(500) + '\n\nRoblox inventory uses slots.';
  assert.ok(selectMemory(memory, 'Roblox inventory', 1500).includes('Roblox inventory'));
  assert.equal(queueSettings({ mode:'parallel', maxJobs:99 }).maxJobs, 4);
});
test('provider gate serializes calls and removes cancelled waiters', async () => {
  const gate = new ProviderGate(), events = [];
  let release;
  const first = gate.run('openai', new AbortController().signal, async () => {
    events.push('first'); await new Promise(r => { release = r; });
  });
  await tick();
  const controller = new AbortController();
  const second = gate.run('openai', controller.signal, async () => events.push('cancelled'));
  const third = gate.run('openai', new AbortController().signal, async () => events.push('third'));
  controller.abort(); await assert.rejects(second, /stopped/);
  await gate.run('gemini', new AbortController().signal, async () => events.push('other'));
  release(); await first; await third;
  assert.deepEqual(events, ['first','other','third']);
});
test('a quota pause can resume through another connected provider', async t => {
  const { createRunner } = require('../queue-runner.cjs');
  const { project } = require('../workspace.cjs');
  const p = project('Test'), turn = { id:'turn', prompt:'Question', timeline:[] };
  const state = { providers:DEFAULTS.slice(0,2).map(v => ({ ...v, key:'test', enabled:true })),
    sessions:[{ id:'chat', turns:[turn] }], workspace2:{ projects:[p] }, instructions:'', review:false,
    queueSettings:queueSettings({ economy:'balanced' }), providerLimits:{} };
  const q = { available:id => !state.providerLimits[id], limit:(id,e) => { state.providerLimits[id] = { message:e.message, until:e.retryAt }; } };
  const original = global.fetch, calls = [];
  global.fetch = async url => {
    calls.push(url);
    if (url.includes('openai.com')) return { ok:false, status:429, headers:{ get:()=>null }, json:async()=>({ error:{ code:'insufficient_quota' } }) };
    return { ok:true, json:async()=>({ content:[{ type:'text', text:'Alternative answer' }], usage:{ input_tokens:5, output_tokens:3 } }) };
  };
  t.after(() => { global.fetch = original; });
  const run = createRunner({ state, getQueue:()=>q, save:()=>{}, emit:()=>{} });
  const job = { sessionId:'chat', projectId:p.id, turnId:'turn', prompt:'Question', request:'Question', providerIds:['openai'] };
  await assert.rejects(run(job, new AbortController().signal), e => e.code === 'QUOTA_WAIT');
  job.allowFallback = true;
  await run(job, new AbortController().signal);
  assert.equal(turn.final.providerId, 'anthropic');
  assert.equal(turn.final.text, 'Alternative answer');
  assert.equal(calls.length, 2);
});
