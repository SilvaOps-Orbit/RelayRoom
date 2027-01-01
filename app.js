const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let state, current = null, selected = new Set(), demo = false, running = false, pending = null, deleteId = null, toastTimer;
let page = 'chat', attached = [], bridgeOn = false;
const glyph = { openai: '✳', anthropic: '✺', gemini: '✦', custom: '◇', local: '⌂' };
function applyTheme(theme) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('theme-toggle').innerHTML = light ? '☾ <span>Dark mode</span>' : '☀ <span>Light mode</span>';
  $('theme-toggle').setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
}
let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('relay-theme') || 'dark'; } catch {}
applyTheme(savedTheme);
$('theme-toggle').onclick = () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
  try { localStorage.setItem('relay-theme', theme); } catch { toast('Theme changed for this session.'); }
};
function toast(message) {
  $('toast').textContent = message; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}
const isLocal = id => /^local(-\d+)?$/.test(id);
function provider(id) { return state.providers.find(p => p.id === id) || { name: id, color: '#61756b' }; }
function available(p) { return p.enabled && (demo || p.ready); }
function chooseDefaults() { selected = new Set(state.providers.filter(available).map(p => p.id)); }
function setState(s) { state = s; render(); }
function session() { return state.sessions.find(s => s.id === current); }
function avatar(p) { return '<span class="avatar" style="--accent:' + p.color + '">' + glyph[isLocal(p.id) ? 'local' : p.id] + '</span>'; }
function diagram() {
  return '<svg class="diagram" viewBox="0 0 440 200" aria-hidden="true">' +
    '<defs><linearGradient id="line" x1="0" x2="1"><stop stop-color="#7bc4a1" stop-opacity=".5"/><stop offset="1" stop-color="#b7f1c5"/></linearGradient></defs>' +
    '<g fill="none" stroke="url(#line)" stroke-width="1.5"><path d="M117 40 C205 40 202 100 280 100"/><path d="M117 100 H280"/><path d="M117 160 C205 160 202 100 280 100"/></g>' +
    '<g fill="#294b3e" stroke="#5b8d70"><rect x="8" y="20" width="115" height="40" rx="11"/><rect x="8" y="80" width="115" height="40" rx="11"/><rect x="8" y="140" width="115" height="40" rx="11"/></g>' +
    '<g><circle cx="27" cy="40" r="8" fill="#70cbb0"/><circle cx="27" cy="100" r="8" fill="#e49b76"/><circle cx="27" cy="160" r="8" fill="#a6a9fb"/><text x="42" y="44">OpenAI</text><text x="42" y="104">Claude</text><text x="42" y="164">Gemini</text></g>' +
    '<circle cx="280" cy="100" r="5" fill="#b7f1c5"/><path d="M285 100 H301" stroke="#b7f1c5" stroke-width="2"/>' +
    '<rect x="301" y="68" width="131" height="64" rx="15" fill="#b9edc9"/><path d="M315 94 l5 5 9 -11" fill="none" stroke="#235a40" stroke-width="2.5" stroke-linecap="round"/><text x="335" y="99" style="fill:#183e2d;font-size:13px">Synthesis</text><text x="315" y="117" style="fill:#3c654c;font-size:10px">One shared answer</text></svg>';
}
function home() {
  return '<div class="intro"><div class="eyebrow">COLLABORATION STUDIO</div><h1>Bring your AI team together.</h1><p>Ask multiple models the same question, let them review each other’s work, and combine their best ideas.</p></div>' +
    '<div class="hero"><div class="hero-copy"><div class="eyebrow">HOW IT WORKS</div><h2>Different perspectives.<br>One shared answer.</h2><p>Cloud models collaborate through a structured workflow.</p><button class="mint" id="hero-demo">' + (demo ? 'Exit demo' : 'Try the demo') + '</button></div>' + diagram() + '</div>';
}
function team() {
  const cards = state.providers.filter(p => p.id !== 'custom' || p.enabled).map(p => {
    const ready = available(p), chosen = ready && selected.has(p.id);
    return '<button class="agent ' + (chosen ? 'selected' : '') + '" data-agent="' + p.id + '" aria-pressed="' + chosen + '">' +
      '<div class="agent-top">' + avatar(p) + '<span class="tick">' + (chosen ? '✓' : '') + '</span></div>' +
      '<div class="agent-name">' + esc(p.name) + '</div><div class="model">' + esc(p.model || 'Custom model') + '</div>' +
      '<div class="agent-status"><span class="status-dot ' + (ready ? 'on' : '') + '"></span>' + (demo && ready ? 'Simulated' : ready ? (chosen ? 'Selected' : 'Available') : isLocal(p.id) ? 'Click to set up' : p.enabled ? 'Connect API key' : 'Disabled') + '</div></button>';
  }).join('');
  return '<div class="section-head"><h2>Your team</h2><button class="link-btn" id="manage">Manage providers ↗</button></div><div class="team">' + cards + '</div>';
}
function format(text) {
  // Escape model output before applying a small subset of Markdown formatting.
  return esc(text).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}
function entries(label, list) {
  if (!list?.length) return '';
  return '<details><summary>' + label + ' · ' + list.length + '</summary>' + list.map(e =>
    '<div class="result-entry"><div class="result-label">' + esc(provider(e.providerId).name) + '</div><div class="result-text ' + (e.error ? 'error' : '') + '">' + format(e.text || e.error) + '</div></div>'
  ).join('') + '</details>';
}
function bubble(id, label, text, error) {
  const p = provider(id);
  return '<div class="msg">' + avatar(p) + '<div class="bubble"><div class="result-label">' + esc(p.name) + ' · ' + esc(label) + '</div><div class="result-text' + (error ? ' error' : '') + '">' + format(text) + '</div></div></div>';
}
function turnHtml(t, index) {
  const blocks = t.final ? t.final.text.split(String.fromCharCode(96).repeat(3)).filter((_, i) => i % 2 === 1) : [];
  // Finished turns store drafts and reviews; running turns store live messages.
  const done = [...(t.drafts || []).map(m => ({ ...m, phase: 'Draft' })), ...(t.reviews || []).map(m => ({ ...m, phase: 'Review' }))];
  const messages = t.live?.length ? t.live : done;
  const log = index === (session()?.turns.length || 0) - 1 ? ' open' : '';
  return '<article class="turn"><div class="msg mine"><div class="bubble"><div class="result-label">You' + (t.demo ? ' · Demo' : '') + '</div><div class="user-text">' + esc(t.prompt) + '</div>' +
    (t.files?.length ? '<div class="file-note">Attached · ' + esc(t.files.join(', ')) + '</div>' : '') + '</div></div>' +
    messages.map(m => bubble(m.providerId, m.phase.startsWith('Review') ? 'replying to the team' : 'first answer', m.text || m.error, m.error)).join('') +
    (t.final ? '<details class="result final"' + log + '><summary>◆ Synthesis log · ' + esc(provider(t.final.providerId).name) + '</summary><div class="result-text">' + format(t.final.text) + '</div></details>' :
      '<div class="file-note">' + esc(queueTurnMessage(t)) + '</div>') +
    blocks.map((_, i) => '<div class="code-actions"><button class="text-link save-code" data-turn="' + index + '" data-block="' + i + '">Save code ' + (i + 1) + ' ↓</button>' +
      '<button class="text-link propose-code" data-target="file" data-turn="' + index + '" data-block="' + i + '">Propose file edit</button>' +
      (t.targets || []).map((target, ti) => '<button class="text-link propose-code" data-target="studio" data-turn="' + index + '" data-block="' + i + '" data-target-index="' + ti + '">Propose Studio edit · ' + esc(target.path) + '</button>').join('') + '</div>').join('') +
    '<button class="text-link remember" data-turn="' + index + '">Add to project memory</button>' +
    (t.timeline?.length ? '<details><summary>Activity timeline</summary><div class="timeline">' + t.timeline.map(e => '<div>' + esc(e.time?.slice(11,19)) + ' · ' + esc(e.phase) + ' · ' + esc(provider(e.providerId).name) + ' · ' + esc(e.state) + '</div>').join('') + '</div></details>' : '') +
    (t.drafts?.filter(d => d.text).length > 1 ? '<details><summary>Compare model drafts</summary><div class="comparison">' + t.drafts.filter(d => d.text).map(d => '<div><strong>' + esc(provider(d.providerId).name) + '</strong><div class="result-text">' + format(d.text) + '</div></div>').join('') + '</div></details>' : '') +
    (t.final ? '<button class="text-link mail-draft" data-turn="' + index + '">Draft in mail app ↗</button>' : '') + '</div></article>';
}
function render() {
  if (!state) return;
  const s = session();
  $('page-name').textContent = page === 'queue' ? 'Task queue' : page === 'workflow' ? 'Workflow' : page === 'project' ? 'Project studio' : 'Collaboration';
  $('queue-nav').classList.toggle('active', page === 'queue');
  $('workflow-nav').classList.toggle('active', page === 'workflow');
  $('project-nav').classList.toggle('active', page === 'project');
  document.querySelector('.composer-wrap').hidden = page !== 'chat';
  updateEditorVisibility();
  const projectId = state.workspace2?.activeId, query = $('chat-search').value.trim().toLowerCase();
  const chats = state.sessions.filter(x => query ? (x.title + ' ' + x.turns.map(t => t.prompt).join(' ')).toLowerCase().includes(query) : x.projectId === projectId);
  $('sessions').innerHTML = chats.sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned)).map(x =>
    '<div class="session-row"><button class="session ' + (x.id === current && page === 'chat' ? 'active' : '') + '" data-session="' + x.id + '"><span>▤</span><span>' + esc(x.title) + '</span></button><button class="pin-chat" data-pin="' + x.id + '" title="Pin conversation">' + (x.pinned ? '★' : '☆') + '</button></div>').join('');
  const n = state.providers.filter(p => p.enabled && p.ready).length;
  $('connection').textContent = demo ? 'Demo mode' : n ? n + ' provider' + (n === 1 ? '' : 's') + ' connected' : 'No providers connected';
  $('connection').classList.toggle('ready', demo || n > 0);
  $('mode-label').textContent = state.review ? 'Parallel drafts · Peer review · Synthesis' : 'Parallel drafts · Synthesis';
  $('settings').disabled = running; $('new').disabled = running;
  $('workflow-nav').disabled = running;
  $('project-nav').disabled = running;
  $('attach').disabled = running;
  $('attached').innerHTML = attached.map(f => '<button type="button" class="file-chip" data-remove-file="' + f.id + '">' + esc(f.name) + ' ×</button>').join('');
  $('attached').querySelectorAll('button').forEach(b => b.onclick = () => {
    window.relay.releaseContext([b.dataset.removeFile]); attached = attached.filter(f => f.id !== b.dataset.removeFile); render();
  });
  $('send').innerHTML = running ? 'Queuing…' : 'Queue task <span>↑</span>';
  $('send').disabled = running;
  const banner = demo ? '<div class="demo-banner"><span>Demo mode · Responses are simulated. No API calls are made.</span><button class="link-btn" id="exit-demo">Exit demo</button></div>' : '';
  if (page === 'queue') { renderQueue(); return; }
  if (page === 'workflow') { renderWorkflow(); return; }
  if (page === 'project') { renderProject(); return; }
  if (!s || !s.turns.length) {
    $('content').innerHTML = banner + home() + team();
  } else {
    $('content').innerHTML = banner + '<div class="conversation-title"><h1>' + esc(s.title) + '</h1><div class="mini-actions"><button class="outline" id="export">Export</button><button class="outline" id="remove">Delete</button></div></div>' +
      team() + s.turns.map(turnHtml).join('');
  }
  if (pending) $('content').insertAdjacentHTML('beforeend', '<div class="run-progress" id="progress">Starting team run…</div>');
  bindContent();
}
function bindContent() {
  document.querySelectorAll('.propose-code').forEach(b => b.onclick = async () => {
    const turn = session()?.turns[Number(b.dataset.turn)];
    try {
      const target = b.dataset.target;
      await feature(target === 'studio' ? 'propose-studio' : 'propose-file', {
        text: turn.final.text, blockIndex: Number(b.dataset.block), sessionId: current,
        turnIndex: Number(b.dataset.turn), targetIndex: Number(b.dataset.targetIndex)
      });
      page = 'project'; projectTab = 'changes'; render(); toast('Proposal added for review.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('.remember').forEach(b => b.onclick = async () => {
    const t = session()?.turns[Number(b.dataset.turn)];
    if (t?.final) { page = 'project'; projectTab = 'dashboard'; render(); $('project-memory').value += '\n' + t.final.text; toast('Review and save the memory.'); }
  });
  if ($('hero-demo')) $('hero-demo').onclick = toggleDemo;
  if ($('exit-demo')) $('exit-demo').onclick = toggleDemo;
  if ($('manage')) $('manage').onclick = openSettings;
  document.querySelectorAll('[data-agent]').forEach(b => b.onclick = () => {
    if (running) return;
    const p = provider(b.dataset.agent);
    if (!available(p)) { openSettings(); return; }
    if (selected.has(p.id)) selected.delete(p.id); else selected.add(p.id);
    render();
  });
  if ($('export')) $('export').onclick = async () => { try { if (await window.relay.export(current)) toast('Conversation exported.'); } catch (e) { toast(e.message); } };
  if ($('remove')) $('remove').onclick = () => { if (!running) { deleteId = current; $('confirm-dialog').showModal(); } };
  document.querySelectorAll('.save-code').forEach(b => b.onclick = async () => {
    try { if (await window.relay.saveCode({ sessionId: current, turnIndex: Number(b.dataset.turn), blockIndex: Number(b.dataset.block) })) toast('Code saved.'); } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('.mail-draft').forEach(b => b.onclick = async () => {
    try { await window.relay.outlook(current, Number(b.dataset.turn)); toast('Opened the synthesis in your mail app.'); } catch (e) { toast(e.message); }
  });
}
function renderWorkflow() {
  const w = state.workflow || { folder: '', studioFile: '', steps: [] };
  const latest = state.sessions.find(s => s.turns.some(t => t.final));
  $('content').innerHTML =
    '<div class="intro"><div class="eyebrow">PROJECT WORKSPACE</div><h1>Workflow & integrations</h1><p>Move ideas from your AI team into the tools you already use.</p></div>' +
    '<div class="section-head"><h2>Project tools</h2></div><div class="integration-grid">' +
    '<div class="integration"><div class="tool-icon code-icon">⌘</div><h3>Visual Studio Code</h3><p>Open a project folder in your editor.</p><div class="path-label">' + esc(w.folder || 'No folder selected') + '</div><div class="tool-actions"><button class="outline" data-action="folder">Choose folder</button><button class="send" data-launch="vscode" ' + (!w.folder ? 'disabled' : '') + '>Open ↗</button></div></div>' +
    '<div class="integration"><div class="tool-icon roblox-icon">◇</div><h3>Roblox Studio</h3><p>Open a local place or model project.</p><div class="path-label">' + esc(w.studioFile || 'No project selected') + '</div><div class="tool-actions"><button class="outline" data-action="studio">Choose project</button><button class="send" data-launch="studio" ' + (!w.studioFile ? 'disabled' : '') + '>Open ↗</button></div></div>' +
    '<div class="integration"><div class="tool-icon mail-icon">✉</div><h3>Outlook / email</h3><p>Open the latest synthesis as an email draft in your default mail app.</p><div class="path-label">' + esc(latest?.title || 'No synthesis yet') + '</div><div class="tool-actions"><button class="send" id="workflow-mail" ' + (!latest ? 'disabled' : '') + '>Create draft ↗</button></div></div></div>' +
    '<div class="section-head"><h2>Editor bridge</h2></div><div class="checklist bridge-box"><div><strong>Local code sharing · ' + (bridgeOn ? 'Enabled' : 'Off') + '</strong><p class="muted">Install the included editor add-ons, then pair them using the temporary token. Selected code arrives as an attachment for your next chat message.</p></div><div class="tool-actions"><button class="send" id="bridge-toggle">' + (bridgeOn ? 'Disable bridge' : 'Enable bridge') + '</button><button class="outline" id="bridge-copy" ' + (!bridgeOn ? 'disabled' : '') + '>Copy pairing token</button></div></div>' +
    '<div class="section-head"><h2>Workflow checklist</h2></div><div class="checklist">' +
    w.steps.map((s, i) => '<div class="step"><input type="checkbox" class="step-done" aria-label="Complete step" ' + (s.done ? 'checked' : '') + '><input class="step-text" aria-label="Step name" value="' + esc(s.text) + '"><button class="close step-remove" data-index="' + i + '" aria-label="Remove step">×</button></div>').join('') +
    '<div class="step"><input id="new-step" placeholder="Add a workflow step" maxlength="100"><button class="outline" id="add-step">Add</button></div></div>' +
    '<p class="muted">Attach source files in chat to share them with selected providers. Save fenced code blocks from a synthesis to your project when ready.</p>';
  const update = async args => {
    try { state = await window.relay.workflow(args); render(); } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('[data-action]').forEach(b => b.onclick = () => update({ action: b.dataset.action }));
  document.querySelectorAll('[data-launch]').forEach(b => b.onclick = async () => {
    try { await window.relay.launch(b.dataset.launch); toast('Application opened.'); } catch (e) { toast(e.message); }
  });
  $('workflow-mail').onclick = async () => {
    try { await window.relay.outlook(latest.id); toast('Opened email draft.'); } catch (e) { toast(e.message); }
  };
  $('bridge-toggle').onclick = async () => {
    try { bridgeOn = await window.relay.bridge(bridgeOn ? 'stop' : 'start'); render(); toast(bridgeOn ? 'Local bridge enabled.' : 'Local bridge disabled.'); } catch (e) { toast(e.message); }
  };
  $('bridge-copy').onclick = async () => {
    try { await window.relay.bridge('copy'); toast('Temporary pairing token copied.'); } catch (e) { toast(e.message); }
  };
  const steps = () => [...document.querySelectorAll('.step-done')].map((el, i) => ({ done: el.checked, text: document.querySelectorAll('.step-text')[i].value }));
  document.querySelectorAll('.step-done,.step-text').forEach(el => el.onchange = () => update({ action: 'steps', steps: steps() }));
  document.querySelectorAll('.step-remove').forEach(b => b.onclick = () => update({ action: 'steps', steps: steps().filter((_, i) => i !== Number(b.dataset.index)) }));
  $('add-step').onclick = () => { const text = $('new-step').value.trim(); if (text) update({ action: 'steps', steps: [...steps(), { text, done: false }] }); };
}
$('attach').onclick = async () => {
  try {
    const files = await window.relay.pickContext();
    if (attached.length + files.length > 8) {
      await window.relay.releaseContext(files.map(f => f.id)); toast('Attach at most 8 files.'); return;
    }
    attached.push(...files); render();
    if (files.length) toast('Files attached. They will be sent with your next message.');
  } catch (e) { toast(e.message); }
};
function toggleDemo() {
  if (running) return;
  demo = !demo; chooseDefaults(); render();
}
function providerRow(p) {
  return     '<div class="provider-setting" data-provider="' + p.id + '"><div class="setting-heading"><span>' + esc(p.name) + '</span><label class="check"><input type="checkbox" class="enabled" ' + (p.enabled ? 'checked' : '') + '> Enabled</label></div>' +
    (isLocal(p.id) ?
      '<p class="muted">Runs a model on this computer with Ollama or LM Studio. No API key or fees. Install one, download a model, then choose Find models.</p>' +
      '<div class="fields"><label>Model<input class="model-input" list="list-' + p.id + '" value="' + esc(p.model) + '" placeholder="Choose or type a model name"></label><datalist id="list-' + p.id + '"></datalist>' +
      '<label>Server address<input class="base-input" value="' + esc(p.baseUrl || 'http://127.0.0.1:11434/v1') + '"></label></div>' +
      '<button type="button" class="outline find-local">Find models</button> <span role="status" class="muted local-status"></span>' :
    '<div class="fields"><label>Model ID<input class="model-input" value="' + esc(p.model) + '" placeholder="Model ID"></label><label>API key<input class="key-input" type="password" autocomplete="off" placeholder="' + (p.hasKey ? 'Saved · leave blank to keep' : 'Enter API key') + '"></label></div>') +
    (p.id === 'custom' ? '<label style="margin-top:9px">HTTPS API base URL<input class="base-input" value="' + esc(p.baseUrl) + '" placeholder="https://example.com/v1"></label>' : '') +
    '<div class="setting-tools">' + (p.id !== 'custom' && !isLocal(p.id) ? '<button type="button" class="text-link" data-doc="' + p.id + '">Get API key ↗</button>' : '') +
    (p.hasKey ? '<label class="check"><input type="checkbox" class="clear-key"> Remove saved key</label>' : '') +
    (isLocal(p.id) && p.id !== 'local' ? '<button type="button" class="text-link remove-local">Remove this model</button>' : '') + '</div></div>';
}
function openSettings() {
  if (running) return;
  $('settings-error').textContent = '';
  $('provider-settings').innerHTML = state.providers.map(providerRow).join('') +
    '<button type="button" class="outline" id="add-local">＋ Add another local model</button>';
  $('lead').innerHTML = state.providers.map(p => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('');
  $('lead').value = state.leadId; $('review').checked = state.review;
  $('instructions').value = state.instructions || '';
  document.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => window.relay.docs(b.dataset.doc));
  $('provider-settings').onclick = async e => {
    const box = e.target.closest('[data-provider]');
    if (e.target.closest('#add-local')) {
      const ids = [...document.querySelectorAll('[data-provider]')].map(el => el.dataset.provider);
      if (ids.filter(isLocal).length >= 6) { toast('You can add up to 6 local models.'); return; }
      let n = 2; while (ids.includes('local-' + n)) n++;
      $('add-local').insertAdjacentHTML('beforebegin', providerRow({ id: 'local-' + n, name: 'Local model ' + n, model: '', baseUrl: '', enabled: true }));
    } else if (e.target.closest('.remove-local')) box.remove();
    else if (e.target.closest('.find-local')) {
      const status = box.querySelector('.local-status');
      status.textContent = 'Looking…';
      try {
        const models = await window.relay.localModels(box.querySelector('.base-input').value);
        box.querySelector('datalist').innerHTML = models.map(m => '<option value="' + esc(m) + '"></option>').join('');
        const input = box.querySelector('.model-input');
        if (models.length && !input.value) { input.value = models[0]; box.querySelector('.enabled').checked = true; }
        status.textContent = models.length ? 'Found: ' + models.join(', ') + '. Clear the Model box to see them all, then save.' : 'Server is running but has no models. Download one first.';
      } catch (err) { status.textContent = err.message.replace(/^Error invoking remote method [^:]+: (Error: )?/, ''); }
    }
  };
  $('settings-dialog').showModal();
}
$('settings').onclick = openSettings;
$('close-settings').onclick = () => $('settings-dialog').close();
$('settings-form').onsubmit = async e => {
  e.preventDefault();
  const providers = [...document.querySelectorAll('[data-provider]')].map(el => ({
    id: el.dataset.provider, enabled: el.querySelector('.enabled').checked,
    model: el.querySelector('.model-input').value, key: el.querySelector('.key-input')?.value || '',
    clearKey: !!el.querySelector('.clear-key')?.checked, baseUrl: el.querySelector('.base-input')?.value || ''
  }));
  try {
    state = await window.relay.settings({ providers, leadId: $('lead').value, review: $('review').checked, instructions: $('instructions').value });
    $('settings-dialog').close(); chooseDefaults(); render(); toast('Settings saved.');
  } catch (e) { $('settings-error').textContent = e.message; }
};
$('new').onclick = () => { if (!running) { page = 'chat'; current = null; render(); $('prompt').focus(); } };
$('workflow-nav').onclick = () => { if (!running) { page = 'workflow'; render(); $('viewport').scrollTop = 0; } };
$('sessions').onclick = async e => {
  const pin = e.target.closest('[data-pin]');
  if (pin && !running) {
    try { await feature('pin', { id: pin.dataset.pin }); render(); } catch (err) { toast(err.message); }
    return;
  }
  const b = e.target.closest('[data-session]'); if (!b || running) return;
  const chat = state.sessions.find(s => s.id === b.dataset.session);
  if (chat && chat.projectId !== state.workspace2.activeId) {
    try { await feature('switch', { id: chat.projectId }); } catch (err) { toast(err.message); return; }
  }
  page = 'chat'; current = b.dataset.session; render(); $('viewport').scrollTop = 0;
};
$('chat-search').oninput = render;
$('keep').onclick = () => $('confirm-dialog').close();
$('delete').onclick = async () => {
  try { state = await window.relay.deleteSession(deleteId); current = null; $('confirm-dialog').close(); render(); toast('Conversation deleted.'); } catch (e) { toast(e.message); }
};
$('prompt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('compose').requestSubmit(); } };
$('compose').onsubmit = async e => {
  e.preventDefault();
  if (running) return;
  const prompt = $('prompt').value.trim();
  if (!prompt) return;
  if (!selected.size) { toast('Connect or select a provider first.'); openSettings(); return; }
  running = true;
  try {
    const busy = state.jobs?.some(j => j.sessionId === current && ['queued','running','waiting'].includes(j.status));
    if (!current || busy) { state = await window.relay.newSession(); current = state.sessions[0].id; }
    const submittedSession = current;
    const fileIds = attached.map(f => f.id);
    state = await window.relay.run({ sessionId:current, prompt, ids:[...selected], demo, attachmentIds:fileIds });
    $('prompt').value = '';
    await window.relay.releaseContext(fileIds); attached = attached.filter(f => !fileIds.includes(f.id));
    toast(busy ? 'New prompt added as a separate queued conversation.' : 'Task added to queue.');
  } catch (e) { toast(e.message); state = await window.relay.state(); }
  finally { running = false; pending = null; render(); $('viewport').scrollTop = $('viewport').scrollHeight; }
};
window.relay.progress(async e => {
  if (e.setup) { $('setup-status').textContent = e.setup; return; }
  if (e.refresh && page === 'chat') {
    const view = $('viewport'), atEnd = view.scrollHeight - view.scrollTop - view.clientHeight < 120;
    state = await window.relay.state(); render();
    if (atEnd) view.scrollTop = view.scrollHeight;
  }
  if ($('progress')) $('progress').textContent = e.phase + ' · ' + provider(e.providerId).name + ' · ' + e.state + (e.message ? ' — ' + e.message : '');
});
window.relay.onBridgeContext(file => {
  if (attached.length >= 8) { window.relay.releaseContext([file.id]); toast('Attachment limit reached.'); return; }
  attached.push(file); render(); toast('Editor context added: ' + file.name);
});
function initApp() { window.relay.state().then(s => { state = s; chooseDefaults(); render(); }).catch(e => toast(e.message)); }

const clean = e => e.message.replace(/^Error invoking remote method [^:]+: (Error: )?/, '');
async function showSetup() {
  const h = await window.relay.helperStatus();
  const ready = state.providers.some(p => p.enabled && p.ready);
  $('setup-steps').innerHTML = '<li>' + (h.running ? '✓ Ollama is running' : '○ Install and open Ollama, then check again') + '</li>' +
    '<li>' + (h.installed ? '✓ Helper is installed' : '○ Install the Helper (' + esc(h.model) + ', about 1.2 GB)') + '</li>' +
    '<li>' + (ready ? '✓ Your team has an AI connected' : '○ Connect an AI in Settings') + '</li>';
  $('setup-ollama').hidden = h.running;
  $('setup-install').hidden = !h.running || h.installed;
  $('setup-ask').disabled = !h.installed;
  if (!$('setup-dialog').open) $('setup-dialog').showModal();
}
$('setup-open').onclick = $('setup-check').onclick = () => showSetup().catch(e => toast(clean(e)));
$('setup-close').onclick = () => $('setup-dialog').close();
$('setup-ollama').onclick = () => window.relay.ollamaPage();
$('setup-settings').onclick = () => { $('setup-dialog').close(); openSettings(); };
$('setup-install').onclick = async () => {
  $('setup-install').disabled = true;
  try { await window.relay.helperInstall(); $('setup-status').textContent = 'Helper installed.'; await showSetup(); }
  catch (e) { $('setup-status').textContent = clean(e); }
  finally { $('setup-install').disabled = false; }
};
$('setup-ask').onclick = async () => {
  const text = $('setup-question').value.trim();
  if (!text) return;
  $('setup-answer').textContent = 'Thinking…';
  try { $('setup-answer').textContent = await window.relay.helper({ mode: 'ask', text }); }
  catch (e) { $('setup-answer').textContent = clean(e); }
};
$('improve').onclick = async () => {
  const text = $('prompt').value.trim();
  if (!text) { toast('Type a message first.'); return; }
  $('improve').disabled = true; toast('Helper is rewriting…');
  try {
    const better = await window.relay.helper({ mode: 'improve', text });
    if (better && confirm('Use this instead?\n\n' + better)) $('prompt').value = better;
  } catch (e) { toast(clean(e)); }
  finally { $('improve').disabled = false; }
};
// Show the guide once, after the welcome screen closes.
$('account-dialog').addEventListener('close', () => {
  try { if (localStorage.getItem('relay-setup')) return; localStorage.setItem('relay-setup', '1'); } catch { return; }
  void showSetup();
});
