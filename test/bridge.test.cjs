const test = require('node:test');
const assert = require('node:assert/strict');
const { createBridge } = require('../bridge.cjs');
test('local bridge authenticates requests and validates context', async () => {
  const received = [];
  const { server, token } = createBridge(file => received.push(file));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/context';
  const send = (headers, body = { name: 'test.lua', text: 'print(1)' }) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
  try {
    assert.equal((await send({})).status, 403);
    assert.equal((await send({ 'X-Relay-Token': token, Origin: 'https://example.com' })).status, 403);
    assert.equal((await send({ 'X-Relay-Token': token }, { name: 'a', text: '' })).status, 400);
    assert.equal((await send({ 'X-Relay-Token': token })).status, 200);
    assert.deepEqual(received, [{ name: 'test.lua', text: 'print(1)' }]);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
