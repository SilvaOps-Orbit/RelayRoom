const test = require('node:test');
const assert = require('node:assert/strict');
const { project, ensureWorkspace, activeProject, lineDiff, codeBlock, usageLedger, routeProviders } = require('../workspace.cjs');
const { collaborate } = require('../providers.cjs');
test('migration and project memory stay separate', () => {
  const state = { sessions: [{ id:'chat' }] };
  const w = ensureWorkspace(state);
  assert.equal(state.sessions[0].projectId, activeProject(state).id);
  const other = project('Game', 'Roblox game'); w.projects.push(other); w.activeId = other.id;
  assert.equal(activeProject(state).tasks.length, 3);
});
test('diff and code extraction preserve changes', () => {
  assert.deepEqual(lineDiff('a\nb', 'a\nc').map(x => x.type), ['same','remove','add']);
  const fence = String.fromCharCode(96).repeat(3);
  assert.equal(codeBlock(fence + 'lua\nprint(1)\n' + fence, 0), 'print(1)\n');
});
test('budget reserves concurrent calls and records usage', () => {
  const p = project(); p.budget = 1; p.prices.openai = { input: 10, output: 20 };
  const ledger = usageLedger(p), provider = { id:'openai', name:'OpenAI', model:'test' };
  const done = ledger.reserve(provider, 'hello');
  assert.throws(() => ledger.reserve({ ...provider, id:'unknown' }, 'hello'), /prices/);
  done({ input: 100, output: 100 });
  assert.equal(p.usage.length, 1); assert.equal(p.usage[0].cost, 0.003);
  p.budget = 0.003;
  assert.throws(() => ledger.reserve(provider, 'hello'), /budget/);
});
test('routing prefers matching roles', () => {
  const p = project(); p.autoRoute = true;
  assert.equal(routeProviders([{ id:'openai' }, { id:'anthropic' }], 'Fix this code', p)[0].id, 'anthropic');
});
test('delegation and multiple review rounds run', async () => {
  const providers = [{ id:'openai' }, { id:'anthropic' }], events = [];
  const result = await collaborate({ providers, leadId:'openai', prompt:'Q', history:[], review:true, delegation:true, reviewRounds:2,
    roles:{ openai:'Planner', anthropic:'Coder' }, signal:new AbortController().signal, emit:e => events.push(e),
    call:async (_, task) => task.includes('Return only a JSON') ? '{"openai":"plan","anthropic":"code"}' : 'answer' });
  assert.equal(result.reviews.length, 4); assert.ok(result.final);
  assert.ok(events.some(e => e.phase === 'Planning'));
});
