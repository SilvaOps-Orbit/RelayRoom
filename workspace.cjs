const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isLocal } = require('./providers.cjs');
const PRESETS = {
  'Software project': ['Plan architecture', 'Implement feature', 'Review and test'],
  'Roblox game': ['Design game systems', 'Implement Luau scripts', 'Playtest and review'],
  'Research': ['Define questions', 'Gather evidence', 'Review findings'],
  'UI design': ['Define user flow', 'Design screens', 'Review accessibility']
};
const ROLES = ['Generalist', 'Planner', 'Coder', 'Reviewer', 'Tester', 'Researcher', 'Designer'];
function project(name = 'Main project', preset = 'Software project') {
  return { id: randomUUID(), name, preset, memory: '', root: '', tasks: (PRESETS[preset] || []).map(text => ({ id: randomUUID(), text, status: 'Todo', assignee: '' })),
    roles: { openai: 'Planner', anthropic: 'Coder', gemini: 'Reviewer', custom: 'Tester', local: 'Generalist' },
    delegation: false, reviewRounds: 1, budget: 0, prices: {}, usage: [], changes: [], accent: '#176e5d' };
}
function ensureWorkspace(state) {
  if (!state.workspace2) {
    const p = project();
    state.workspace2 = { projects: [p], activeId: p.id, notifications: true, integrations: {} };
    state.sessions.forEach(s => { s.projectId ||= p.id; });
  }
  return state.workspace2;
}
function activeProject(state) {
  const w = ensureWorkspace(state);
  return w.projects.find(p => p.id === w.activeId) || w.projects[0];
}
function boundedText(value, max) { return String(value ?? '').slice(0, max); }
function scopedFile(root, file) {
  if (!root) throw new Error('Choose a project folder first.');
  const base = fs.realpathSync(root), resolved = fs.realpathSync(file);
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) throw new Error('File must be inside the project folder.');
  if (!fs.statSync(resolved).isFile() || fs.statSync(resolved).size > 1000000) throw new Error('Choose a text file under 1 MB.');
  return resolved;
}
function lineDiff(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  // Bound the quadratic comparison for large files.
  if (a.length * b.length > 250000) return [{ type: 'remove', text: before }, { type: 'add', text: after }];
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    table[i][j] = a[i] === b[j] ? table[i+1][j+1] + 1 : Math.max(table[i+1][j], table[i][j+1]);
  const out = []; let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ type: 'same', text: a[i++] }); j++; }
    else if (j < b.length && (i === a.length || table[i][j+1] > table[i+1][j])) out.push({ type: 'add', text: b[j++] });
    else out.push({ type: 'remove', text: a[i++] });
  }
  return out;
}
function codeBlock(text, index) {
  const block = String(text).split(String.fromCharCode(96).repeat(3))[index * 2 + 1];
  if (block === undefined) throw new Error('Code block not found.');
  const n = block.indexOf('\n');
  return n < 0 ? block : block.slice(n + 1);
}
function usageLedger(project) {
  let reserved = 0;
  return {
    reserve(provider, input) {
      const price = project.prices[provider.id] || {};
      const free = isLocal(provider.id); // runs on this device, so no cost
      const known = free || Number.isFinite(price.input) && price.input > 0 && Number.isFinite(price.output) && price.output > 0;
      if (!known && project.budget > 0) throw new Error('Set input and output prices for ' + provider.name + ' before using a budget.');
      const estimate = known && !free ? (Buffer.byteLength(input, 'utf8') * price.input + (provider.maxOutputTokens || 3000) * price.output) / 1000000 : 0;
      const spent = project.usage.reduce((sum, u) => sum + (u.cost || 0), 0);
      if (!free && project.budget > 0 && spent + reserved + estimate > project.budget) throw new Error('Project budget guard reached.');
      reserved += estimate;
      let finished = false;
      return (usage, failed = false) => {
        if (finished) return; finished = true; reserved -= estimate;
        const actual = usage && Number.isFinite(usage.input) && Number.isFinite(usage.output);
        const cost = known && !free ? (actual ? (usage.input * price.input + usage.output * price.output) / 1000000 : estimate) : 0;
        project.usage.push({ time: new Date().toISOString(), providerId: provider.id, model: provider.model,
          input: actual ? usage.input : null, output: actual ? usage.output : null, cost, priced: known, estimated: !actual || !known, failed });
      };
    }
  };
}
function routeProviders(providers, prompt, p) {
  if (!p.autoRoute || providers.length < 2) return providers;
  const desired = /\b(code|script|implement|luau|bug|fix)\b/i.test(prompt) ? 'Coder' :
    /\b(test|error|review|debug)\b/i.test(prompt) ? 'Reviewer' :
    /\b(research|source|evidence)\b/i.test(prompt) ? 'Researcher' : 'Generalist';
  const score = a => {
    const price = p.prices[a.id] || {};
    const cost = isLocal(a.id) ? 0 : price.input > 0 && price.output > 0 ? price.input + price.output : Infinity;
    return { fit: p.roles[a.id] === desired ? 0 : p.roles[a.id] === 'Generalist' ? 1 : 2, cost };
  };
  const ranked = [...providers].sort((a,b) => score(a).fit - score(b).fit || score(a).cost - score(b).cost || 0);
  return ranked.slice(0, prompt.length < 160 ? 1 : Math.min(2, ranked.length));
}
module.exports = { PRESETS, ROLES, project, ensureWorkspace, activeProject, boundedText, scopedFile, lineDiff, codeBlock, usageLedger, routeProviders };
