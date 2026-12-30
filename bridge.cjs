const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const PORT = 32147;
function createBridge(onContext, { changes = () => [], acknowledge = () => false } = {}) {
  const token = randomBytes(32).toString('hex');
  const server = http.createServer((req, res) => {
    const reply = (status, message) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message })); };
    const supplied = Buffer.from(String(req.headers['x-relay-token'] || ''));
    const expected = Buffer.from(token);
    if (req.headers.origin || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply(403, 'Forbidden');
    if (req.method !== 'POST' || !['/context','/changes','/ack'].includes(req.url)) return reply(404, 'Not found');
    let size = 0, chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 500000) { chunks = []; req.destroy(); } else chunks.push(chunk);
    });
    req.on('error', () => {});
    req.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (req.url === '/changes' || req.url === '/ack') {
          const result = req.url === '/changes' ? changes(data) : acknowledge(data);
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(result)); return;
        }
        if (typeof data.name !== 'string' || typeof data.text !== 'string' || !data.text.length || Buffer.byteLength(data.text) > 80000)
          return reply(400, 'Invalid context or file exceeds 80 KB');
        const target = data.target?.kind === 'studio' && typeof data.target.path === 'string' && data.target.path.length <= 500
          ? { kind: 'studio', path: data.target.path } : undefined;
        onContext({ name: data.name.slice(0, 150).replace(/[\\/]/g, '_'), text: data.text, ...(target ? { target } : {}) });
        reply(200, 'Context added to Relay Room');
      } catch { reply(400, 'Invalid request'); }
    });
  });
  return { token, server, port: PORT };
}
module.exports = { createBridge, PORT };
