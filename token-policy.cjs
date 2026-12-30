const PROFILES = {
  economy:{ output:900, historyTurns:2, historyChars:3000, memoryChars:3000, reviewRounds:1 },
  balanced:{ output:1800, historyTurns:4, historyChars:8000, memoryChars:6000, reviewRounds:1 },
  thorough:{ output:3000, historyTurns:6, historyChars:30000, memoryChars:16000, reviewRounds:3 }
};
function profile(name) { return PROFILES[name] || PROFILES.balanced; }
class ProviderGate {
  constructor() { this.lanes = new Map(); }
  async run(id, signal, fn) {
    let lane = this.lanes.get(id);
    if (!lane) { lane = { busy:false, waiting:[] }; this.lanes.set(id, lane); }
    await new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new Error('Run stopped.')); return; }
      const entry = { start:() => {
        signal.removeEventListener('abort', entry.abort); lane.busy = true; resolve();
      }, abort:() => {
        const i = lane.waiting.indexOf(entry); if (i >= 0) lane.waiting.splice(i,1);
        reject(new Error('Run stopped.'));
      } };
      if (!lane.busy) entry.start();
      else { lane.waiting.push(entry); signal.addEventListener('abort', entry.abort, { once:true }); }
    });
    try { if (signal.aborted) throw new Error('Run stopped.'); return await fn(); }
    finally {
      const next = lane.waiting.shift();
      if (next) next.start();
      else { lane.busy = false; this.lanes.delete(id); }
    }
  }
}
function trimHistory(turns, demo, policy) {
  const result = []; let remaining = policy.historyChars;
  for (const t of turns.filter(t => !!t.demo === !!demo).slice(-policy.historyTurns).reverse()) {
    if (remaining <= 0) break;
    const answer = t.final?.text || (t.drafts || []).filter(d => d.text).map(d => d.text).join('\n');
    const user = String(t.prompt || '').slice(0, Math.min(remaining, 3000));
    const assistant = answer.slice(0, Math.max(0, remaining - user.length));
    result.unshift({ user, assistant }); remaining -= user.length + assistant.length;
  }
  return result;
}
function selectMemory(memory, query, max) {
  memory = String(memory || '');
  if (memory.length <= max) return memory;
  const words = s => new Set((s.toLowerCase().match(/[a-z0-9_]{4,}/g) || []));
  const terms = words(String(query || ''));
  const chunks = memory.split(/\n\s*\n/).flatMap(p => p.match(/[\s\S]{1,1200}/g) || []);
  const ranked = chunks.map((text, i) => ({ text, i, score:[...words(text)].filter(w => terms.has(w)).length }));
  ranked.sort((a,b) => b.score - a.score || a.i - b.i);
  const chosen = []; let remaining = max;
  for (const c of ranked) if (c.text.length <= remaining) { chosen.push(c); remaining -= c.text.length + 2; }
  return chosen.sort((a,b) => a.i - b.i).map(c => c.text).join('\n\n').slice(0, max);
}
module.exports = { profile, trimHistory, selectMemory, ProviderGate };
