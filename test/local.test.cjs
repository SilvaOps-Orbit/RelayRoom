const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRequest, listLocalModels, isReady } = require('../providers.cjs');
test('local model needs no key and stays on this computer', async () => {
  const p = { id:'local', model:'llama3.2', key:'' };
  assert.equal(isReady(p), true);
  assert.equal(buildRequest(p, 'a', 'b').url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.throws(() => buildRequest({ ...p, baseUrl:'http://example.com/v1' }, 'a', 'b'), /this computer/);
  assert.deepEqual(await listLocalModels('', async () => new Response('{"data":[{"id":"llama3.2"}]}')), ['llama3.2']);
});
test('extra local models work like the first', () => {
  const p = { id:'local-2', model:'qwen3', key:'' };
  assert.equal(isReady(p), true);
  assert.match(buildRequest(p, 'a', 'b').url, /127\.0\.0\.1/);
});
