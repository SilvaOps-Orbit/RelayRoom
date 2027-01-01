const { createHash } = require('node:crypto');
const { collaborate, ask, isLocal, isReady } = require('./providers.cjs');
const { usageLedger } = require('./workspace.cjs');
const { profile, trimHistory, selectMemory, ProviderGate } = require('./token-policy.cjs');
function createRunner({ state, getQueue, save, emit }) {
  const ledgers = new Map(), gate = new ProviderGate();
  return async function execute(job, signal) {
    const q = getQueue(), session = state.sessions.find(s => s.id === job.sessionId);
    const p = state.workspace2.projects.find(x => x.id === job.projectId);
    const index = session?.turns.findIndex(t => t.id === job.turnId);
    if (!p || index === undefined || index < 0) throw new Error('The project or conversation was removed.');
    const turn = session.turns[index], policy = profile(state.queueSettings.economy);
    const persist = () => { if (!q.closing) save({ sessions:[{ id:session.id, fromTurn:index }] }); };
    const connected = state.providers.filter(v => v.enabled && (job.demo || isReady(v)));
    const fallback = job.allowFallback || state.queueSettings.quotaPolicy === 'fallback';
    let selected = job.providerIds.map(id => connected.find(v => v.id === id)).filter(Boolean);
    if (!selected.length && fallback) selected = connected.filter(v => q.available(v.id)).slice(0, 1);
    if (!selected.length) throw new Error('No selected providers are connected.');
    const scoped = v => ({ ...v, maxOutputTokens:policy.output });
    function alternative(tried) {
      const candidates = connected.filter(v => !tried.has(v.id) && q.available(v.id));
      return candidates.find(v => !job.providerIds.includes(v.id)) || candidates[0];
    }
    function waitFor(id, error) {
      job.limitedProvider = id;
      const e = new Error(error.message || 'Provider quota exhausted.');
      e.code = 'QUOTA_WAIT'; e.retryAt = error.retryAt || null; return e;
    }
    const ready = [];
    for (const v of selected) {
      if (job.demo || q.available(v.id)) ready.push(scoped(v));
      else {
        const limit = state.providerLimits[v.id];
        const other = fallback && alternative(new Set([v.id]));
        if (other) ready.push(scoped(other));
        else throw waitFor(v.id, { message:limit.message, retryAt:limit.until });
      }
    }
    const providers = [...new Map(ready.map(v => [v.id, v])).values()];
    if (!ledgers.has(p.id)) ledgers.set(p.id, usageLedger(p));
    const ledger = ledgers.get(p.id);
    const history = trimHistory(session.turns.slice(0, index), job.demo, policy);
    const memory = selectMemory(p.memory, job.prompt, policy.memoryChars);
    const instructions = [state.instructions, memory && 'Project memory:\n' + memory].filter(Boolean).join('\n');
    turn._checkpoint ||= {};
    turn.live = []; // messages shown while the team is still working
    const call = async (provider, instruction, content) => {
      if (signal.aborted) throw new Error('Run stopped.');
      const key = createHash('sha256').update(JSON.stringify([provider.id, provider.model, instruction, content])).digest('hex');
      if (Object.hasOwn(turn._checkpoint, key)) return turn._checkpoint[key];
      let answer;
      if (job.demo) {
        await new Promise(r => setTimeout(r, 250));
        if (signal.aborted) throw new Error('Run stopped.');
        answer = instruction.includes('Synthesize') ? 'Demo synthesis — connect API keys for real responses.' : provider.name + ' demo response.';
      } else answer = await gate.run(isLocal(provider.id) ? 'local' : provider.id, signal, async () => {
        if (!q.available(provider.id)) {
          const limit = state.providerLimits[provider.id], e = new Error(limit.message);
          e.code = 'PROVIDER_QUOTA'; e.retryAt = limit.until; throw e;
        }
        const finish = ledger.reserve(provider, instruction + content);
        let usage, rejected = false;
        try { return await ask(provider, instruction, content, signal, fetch, u => { usage = u; }); }
        catch (e) { rejected = e.code === 'PROVIDER_QUOTA'; throw e; }
        finally { finish(rejected ? { input:0, output:0 } : usage, !usage); }
      });
      turn._checkpoint[key] = answer; persist(); return answer;
    };
    try {
      const result = await collaborate({ providers, leadId:state.leadId, prompt:job.request, history,
        review:state.review && state.queueSettings.economy !== 'economy', instructions, roles:p.roles, roleNotes:p.roleNotes,
        delegation:p.delegation && state.queueSettings.economy !== 'economy', skipSingleSynthesis:state.queueSettings.economy !== 'thorough',
        reviewRounds:Math.min(p.reviewRounds || 1, policy.reviewRounds), signal, call,
        emit:({ text, ...event }) => {
          if (text && event.phase !== 'Planning' && event.phase !== 'Synthesis') { turn.live.push({ phase:event.phase, providerId:event.providerId, text }); persist(); }
          turn.timeline ||= []; turn.timeline.push({ ...event, time:new Date().toISOString() });
          if (turn.timeline.length > 200) turn.timeline.shift();
          emit({ ...event, refresh:!!text });
        },
        onQuota:async (provider, error, tried) => {
          q.limit(provider.id, error);
          const next = fallback && alternative(tried);
          if (next) return scoped(next);
          throw waitFor(provider.id, error);
        }
      });
      Object.assign(turn, result);
      if (!result.final) throw new Error(result.error || 'No synthesis was produced.');
      delete turn._checkpoint; delete turn.error; delete turn.live;
    } catch (e) {
      if (job.status === 'cancelled') delete turn._checkpoint;
      turn.error = signal.aborted ? 'Task paused or cancelled.' : e.message;
      throw e;
    } finally { persist(); }
  };
}
module.exports = { createRunner };
