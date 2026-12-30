const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, buildRequest, extractText, ask, collaborate } = require('../providers.cjs');
const providers = DEFAULTS.slice(0, 3).map(p => ({ ...p, key: 'test-key' }));

test('provider requests use the correct endpoints and authentication', () => {
  for (const p of providers) {
    const r = buildRequest(p, 'instruction', 'hello');
    assert.ok(r.url.startsWith('https://'));
    assert.ok(JSON.stringify(r.body).includes('hello'));
    assert.ok(!r.url.includes('test-key'));
  }
  assert.equal(buildRequest(providers[0], 'i', 'c').headers.Authorization, 'Bearer test-key');
  assert.equal(buildRequest(providers[1], 'i', 'c').headers['anthropic-version'], '2023-06-01');
  assert.equal(buildRequest(providers[2], 'i', 'c').headers['x-goog-api-key'], 'test-key');
});
test('custom provider requires a clean HTTPS URL', () => {
  const p = { id: 'custom', model: 'example', key: 'test' };
  assert.equal(buildRequest({ ...p, baseUrl: 'https://example.com/v1/' }, 'i', 'c').url, 'https://example.com/v1/chat/completions');
  for (const baseUrl of ['http://example.com', 'https://user:pass@example.com', 'https://example.com?q=1'])
    assert.throws(() => buildRequest({ ...p, baseUrl }, 'i', 'c'));
});
test('extracts text from each response shape', () => {
  assert.equal(extractText('openai', { output: [{ content: [{ type: 'output_text', text: 'A' }] }] }), 'A');
  assert.equal(extractText('anthropic', { content: [{ type: 'text', text: 'B' }] }), 'B');
  assert.equal(extractText('gemini', { candidates: [{ content: { parts: [{ thought: true, text: 'hidden' }, { text: 'C' }] } }] }), 'C');
  assert.equal(extractText('custom', { choices: [{ message: { content: 'D' } }] }), 'D');
});
test('API errors do not expose response bodies', async () => {
  await assert.rejects(ask(providers[0], 'i', 'c', undefined, async () => ({ ok: false, status: 401 })), /HTTP 401/);
});
test('team drafts, reviews and synthesizes', async () => {
  const events = [], calls = [];
  const call = async (p, instruction, content) => { calls.push({ p, instruction, content }); return p.name + ' answer'; };
  const result = await collaborate({ providers, leadId: 'anthropic', prompt: 'Question', history: [], review: true, signal: new AbortController().signal, emit: e => events.push(e), call });
  assert.equal(calls.length, 7);
  assert.equal(result.drafts.length, 3); assert.equal(result.reviews.length, 3);
  assert.equal(result.final.providerId, 'anthropic');
  assert.ok(calls.at(-1).content.includes('other') === false);
  assert.equal(events.filter(e => e.state === 'done').length, 7);
});
test('failed lead falls back to a successful provider', async () => {
  const call = async p => { if (p.id === 'openai') throw new Error('Unavailable'); return 'OK'; };
  const result = await collaborate({ providers, leadId: 'openai', prompt: 'Q', history: [], review: true, signal: new AbortController().signal, emit: () => {}, call });
  assert.equal(result.final.providerId, 'anthropic');
  assert.equal(result.drafts[0].error, 'Unavailable');
});
test('all failures remain visible and cancellation propagates', async () => {
  const call = async () => { throw new Error('Unavailable'); };
  const args = { providers, leadId: 'openai', prompt: 'Q', history: [], review: false, emit: () => {}, call };
  const result = await collaborate({ ...args, signal: new AbortController().signal });
  assert.equal(result.final, null); assert.equal(result.drafts.length, 3);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(collaborate({ ...args, signal: controller.signal }), /stopped/);
});
