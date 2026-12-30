const test = require('node:test');
const assert = require('node:assert/strict');
const { validateConfig, execute } = require('../services.cjs');
test('service configuration rejects invalid destinations', () => {
  assert.throws(() => validateConfig('github', 'token', 'https://example.com'));
  assert.throws(() => validateConfig('figma', 'token', '../../x'));
});
test('GitHub issue uses fixed API host and returns URL', async () => {
  let request;
  const result = await execute('github', { token:'secret', target:'owner/repo' }, 'Title', 'Body', async (url, opts) => {
    request = { url, opts }; return { ok:true, json:async () => ({ html_url:'https://github.com/owner/repo/issues/1' }) };
  });
  assert.equal(request.url, 'https://api.github.com/repos/owner/repo/issues');
  assert.equal(JSON.parse(request.opts.body).body, 'Body'); assert.ok(result.url);
});
