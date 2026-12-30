let projectTab = 'dashboard', terminalText = '', serviceResult = '';
const roleOptions = ['Generalist','Planner','Coder','Reviewer','Tester','Researcher','Designer'];
const templates = ['Software project','Roblox game','Research','UI design'];
const project = () => state.workspace2.projects.find(p => p.id === state.workspace2.activeId);
async function feature(action, data = {}) {
  await window.relay.feature(action, data);
  state = await window.relay.state();
  const accent = project().accent;
  document.documentElement.style.setProperty('--user-accent', accent === '#176e5d' ? '' : accent);
}
function configure(overrides) {
  const p = project();
  return feature('configure', { name: p.name, memory: p.memory, roles: p.roles, roleNotes: p.roleNotes,
    delegation: p.delegation, autoRoute: p.autoRoute, reviewRounds: p.reviewRounds, budget: p.budget, prices: p.prices,
    accent: p.accent, notifications: state.workspace2.notifications, ...overrides });
}
async function perform(fn, message) {
  try { await fn(); render(); if (message) toast(message); } catch (e) { toast(e.message); }
}
function selectOptions(values, selectedValue) {
  return values.map(v => '<option value="' + esc(v) + '" ' + (v === selectedValue ? 'selected' : '') + '>' + esc(v) + '</option>').join('');
}
function providerOptions(value) {
  return '<option value="">Unassigned</option>' + state.providers.map(p => '<option value="' + p.id + '" ' + (value === p.id ? 'selected' : '') + '>' + esc(p.name) + '</option>').join('');
}
function renderProject() {
  const p = project();
  const tabs = [['dashboard','Dashboard'],['agents','Agents'],['changes','Changes'],['usage','Usage'],['tools','Tools']];
  $('content').innerHTML = '<div class="intro"><div class="eyebrow">PROJECT STUDIO</div><h1>Project workspace</h1><p>Manage your team, project knowledge, approvals and tools.</p></div>' +
    '<div class="project-switch"><label>Active project<select id="project-select">' + state.workspace2.projects.map(x =>
      '<option value="' + x.id + '" ' + (x.id === p.id ? 'selected' : '') + '>' + esc(x.name) + '</option>').join('') +
      '</select></label><button class="outline" id="create-project">＋ New project</button></div>' +
    '<div id="create-form" hidden class="panel"><label>Project name<input id="project-name" maxlength="80"></label><label>Template<select id="project-template">' + selectOptions(templates, templates[0]) +
      '</select></label><button class="send" id="create-confirm">Create project</button></div>' +
    '<div class="project-tabs">' + tabs.map(([id, label]) => '<button class="' + (projectTab === id ? 'active' : '') + '" data-tab="' + id + '">' + label +
      (id === 'changes' && p.changes.some(c => c.status === 'Pending') ? ' •' : '') + '</button>').join('') + '</div><div id="project-body"></div>';
  $('project-select').onchange = e => perform(async () => { await feature('switch', { id: e.target.value }); current = null; });
  $('create-project').onclick = () => { $('create-form').hidden = !$('create-form').hidden; };
  $('create-confirm').onclick = () => perform(async () => {
    await feature('create', { name: $('project-name').value, preset: $('project-template').value }); current = null;
  }, 'Project created.');
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { projectTab = b.dataset.tab; render(); });
  if (projectTab === 'dashboard') dashboard(p);
  if (projectTab === 'agents') agents(p);
  if (projectTab === 'changes') changes(p);
  if (projectTab === 'usage') usage(p);
  if (projectTab === 'tools') tools(p);
}
function dashboard(p) {
  const done = p.tasks.filter(t => t.status === 'Done').length;
  $('project-body').innerHTML = '<div class="metrics"><div><small>Tasks complete</small><strong>' + done + ' / ' + p.tasks.length + '</strong></div>' +
    '<div><small>Conversations</small><strong>' + state.sessions.filter(s => s.projectId === p.id).length + '</strong></div>' +
    '<div><small>Pending changes</small><strong>' + p.changes.filter(c => c.status === 'Pending').length + '</strong></div></div>' +
    '<div class="section-head"><h2>Shared project memory</h2></div><div class="panel"><p class="muted">Included in every team run for this project. Save decisions, architecture and preferences here.</p>' +
    '<textarea id="project-memory" maxlength="16000" rows="6" placeholder="Project goals, decisions and conventions…">' + esc(p.memory) + '</textarea><button class="send" id="save-memory">Save memory</button></div>' +
    '<div class="section-head"><h2>Task board</h2></div><div class="task-board">' + ['Todo','In progress','Done'].map(status =>
      '<div class="task-column"><h3>' + status + '</h3>' + p.tasks.filter(t => t.status === status).map(t =>
        '<div class="task-card"><input class="task-text" data-id="' + t.id + '" value="' + esc(t.text) + '"><label>Status<select class="task-status" data-id="' + t.id + '">' +
        selectOptions(['Todo','In progress','Done'], t.status) + '</select></label><label>Assign to<select class="task-assignee" data-id="' + t.id + '">' + providerOptions(t.assignee) +
        '</select></label><div class="tool-actions"><button class="text-link task-queue" data-id="' + t.id + '">Queue task</button><button class="text-link task-chat" data-id="' + t.id + '">Delegate in chat ↗</button><button class="text-link task-delete" data-id="' + t.id + '">Remove</button></div></div>'
      ).join('') + '</div>').join('') + '</div><div class="step"><input id="task-new" placeholder="Add a task"><button class="outline" id="task-add">Add task</button></div>';
  $('save-memory').onclick = () => perform(() => configure({ memory: $('project-memory').value }), 'Memory saved.');
  const update = id => {
    const t = [...document.querySelectorAll('.task-text')].find(el => el.dataset.id === id);
    const s = [...document.querySelectorAll('.task-status')].find(el => el.dataset.id === id);
    const a = [...document.querySelectorAll('.task-assignee')].find(el => el.dataset.id === id);
    perform(() => feature('task-update', { id, text: t.value, status: s.value, assignee: a.value }));
  };
  document.querySelectorAll('.task-text,.task-status,.task-assignee').forEach(el => el.onchange = () => update(el.dataset.id));
  $('task-add').onclick = () => perform(() => feature('task-add', { text: $('task-new').value }));
  document.querySelectorAll('.task-delete').forEach(b => b.onclick = () => perform(() => feature('task-delete', { id: b.dataset.id })));
  document.querySelectorAll('.task-queue').forEach(b => b.onclick = async () => {
    try {
      state = await window.relay.queueTask(b.dataset.id); page = 'queue'; render(); toast('Task added to queue.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('.task-chat').forEach(b => b.onclick = () => perform(async () => {
    const t = p.tasks.find(t => t.id === b.dataset.id);
    await feature('task-update', { ...t, status: 'In progress' });
    page = 'chat'; current = null;
    $('prompt').value = 'Complete this task' + (t.assignee ? ' with ' + provider(t.assignee).name + ' as lead contributor' : '') + ': ' + t.text;
  }));
}
function agents(p) {
  $('project-body').innerHTML = '<div class="panel"><h2>Team configuration</h2><p class="muted">Assign roles and instructions to each cloud provider.</p>' +
    state.providers.map(a => '<div class="agent-config"><strong>' + esc(a.name) + '</strong><label>Role<select data-role="' + a.id + '">' +
      selectOptions(roleOptions, p.roles[a.id]) + '</select></label><label>Role instructions<textarea data-note="' + a.id + '" rows="2" maxlength="2000">' +
      esc(p.roleNotes?.[a.id] || '') + '</textarea></label></div>').join('') +
    '<label class="check"><input type="checkbox" id="delegate" ' + (p.delegation ? 'checked' : '') + '> AI plans and delegates subtasks</label>' +
    '<label class="check"><input type="checkbox" id="auto-route" ' + (p.autoRoute ? 'checked' : '') + '> Automatically route simple tasks to a suitable lower-cost model</label>' +
    '<label>Peer-review rounds<select id="rounds">' + selectOptions(['1','2','3'], String(p.reviewRounds)) + '</select></label>' +
    '<button class="send" id="save-agents">Save team</button></div>' +
    '<div class="section-head"><h2>Team presets</h2></div><div class="panel">' +
    (p.teamPresets || []).map(t => '<div class="usage-line"><span>' + esc(t.name) + '</span><span><button class="text-link preset-load" data-id="' + t.id +
      '">Load</button> <button class="text-link preset-delete" data-id="' + t.id + '">Remove</button></span></div>').join('') +
    '<div class="step"><input id="preset-name" placeholder="Name this saved team"><button class="outline" id="preset-save">Save current team</button></div></div>';
  $('save-agents').onclick = () => perform(async () => {
    const roles = {}, roleNotes = {};
    document.querySelectorAll('[data-role]').forEach(el => roles[el.dataset.role] = el.value);
    document.querySelectorAll('[data-note]').forEach(el => roleNotes[el.dataset.note] = el.value);
    await configure({ roles, roleNotes, delegation: $('delegate').checked, autoRoute: $('auto-route').checked, reviewRounds: Number($('rounds').value) });
  }, 'Team saved.');
  $('preset-save').onclick = () => perform(() => feature('preset-save', { name: $('preset-name').value }), 'Preset saved.');
  document.querySelectorAll('.preset-load,.preset-delete').forEach(b => b.onclick = () =>
    perform(() => feature(b.classList.contains('preset-load') ? 'preset-load' : 'preset-delete', { id: b.dataset.id })));
}
function changes(p) {
  $('project-body').innerHTML = '<p class="muted">Proposals require approval. Studio changes are applied from the Studio widget after approval. File changes check the original content before writing.</p>' +
    (p.changes.length ? p.changes.map(c => '<div class="panel change"><div class="section-head"><h3>' + esc(c.file) + '</h3><span class="pill">' + esc(c.status) + '</span></div>' +
      '<div class="diff">' + c.diff.map(l => '<div class="' + l.type + '">' + (l.type === 'add' ? '+ ' : l.type === 'remove' ? '− ' : '  ') + esc(l.text) + '</div>').join('') + '</div>' +
      '<div class="tool-actions">' + (c.status === 'Pending' ? '<button class="send" data-change="approve" data-id="' + c.id + '">Approve</button><button class="outline" data-change="reject" data-id="' + c.id + '">Reject</button>' :
      ['Applied','Approved'].includes(c.status) ? '<button class="outline" data-change="undo" data-id="' + c.id + '">Undo / cancel</button>' : '') + '</div></div>').join('') :
      '<div class="panel"><h3>No proposals yet</h3><p class="muted">Ask for a fenced code block in chat, then choose Propose file edit or Propose Studio edit.</p></div>');
  document.querySelectorAll('[data-change]').forEach(b => b.onclick = () => perform(() => feature(b.dataset.change, { id: b.dataset.id })));
}
function usage(p) {
  const total = p.usage.reduce((s,u) => s + u.cost, 0);
  const unpriced = p.usage.filter(u => u.priced === false).length;
  $('project-body').innerHTML = (unpriced ? '<p class="notice">' + unpriced + ' calls have no configured price and are excluded from the cost total.</p>' : '') +
    '<div class="metrics"><div><small>Estimated cost</small><strong>$' + total.toFixed(4) + '</strong></div><div><small>API calls</small><strong>' + p.usage.length +
    '</strong></div><div><small>Budget guard</small><strong>' + (p.budget ? '$' + p.budget.toFixed(2) : 'Off') + '</strong></div></div>' +
    '<div class="panel"><h2>Pricing & budget</h2><p class="muted">Enter your provider’s USD prices per million tokens. The guard reserves a conservative estimate before each call. Actual billing may differ.</p>' +
    state.providers.map(a => '<div class="price-row"><strong>' + esc(a.name) + '</strong><label>Input $<input type="number" min="0" step="any" data-price="' + a.id + '" data-kind="input" value="' + (p.prices[a.id]?.input || 0) +
      '"></label><label>Output $<input type="number" min="0" step="any" data-price="' + a.id + '" data-kind="output" value="' + (p.prices[a.id]?.output || 0) + '"></label></div>').join('') +
    '<label>Project budget in USD · 0 disables guard<input id="budget" type="number" min="0" step="any" value="' + p.budget + '"></label><button class="send" id="save-prices">Save pricing</button></div>' +
    '<div class="section-head"><h2>Recent usage</h2></div><div class="panel">' + p.usage.slice(-30).reverse().map(u =>
      '<div class="usage-line"><span>' + esc(u.time.slice(0,16).replace('T',' ')) + ' · ' + esc(provider(u.providerId).name) + '</span><span>' + (u.priced === false ? 'Unpriced' : '$' + u.cost.toFixed(4)) +
      (u.estimated ? ' est.' : '') + (u.failed ? ' · failed' : '') + '</span></div>').join('') + (p.usage.length ? '' : '<p class="muted">No usage recorded yet.</p>') + '</div>';
  $('save-prices').onclick = () => perform(async () => {
    const prices = {};
    document.querySelectorAll('[data-price]').forEach(el => { (prices[el.dataset.price] ||= {})[el.dataset.kind] = Number(el.value); });
    await configure({ prices, budget: Number($('budget').value) });
  }, 'Pricing saved.');
}
function tools(p) {
  const services = ['github','drive','teams','discord','figma','notion','linear'];
  const labels = { github:'GitHub', drive:'Google Drive', teams:'Microsoft Teams', discord:'Discord', figma:'Figma', notion:'Notion', linear:'Linear' };
  $('project-body').innerHTML = '<div class="panel"><h2>Project folder</h2><p class="path-label">' + esc(p.root || 'No project root selected') +
    '</p><button class="outline" id="choose-root">Choose folder</button></div>' +
    '<div class="section-head"><h2>Terminal & Git</h2></div><div class="panel"><p class="muted">Commands run only after you confirm them. Use this for Git, tests, or Rojo.</p>' +
    '<div class="tool-actions"><button class="outline command-preset" data-command="git status --short --branch">Git status</button>' +
    '<button class="outline command-preset" data-command="git diff">Git diff</button><button class="outline command-preset" data-command="git switch -c ">New branch</button>' +
    '<button class="outline command-preset" data-command="git commit -m &quot;&quot;">Commit</button><button class="outline command-preset" data-command="rojo serve">Rojo serve</button></div>' +
    '<label>Command<input id="terminal-command" placeholder="Enter a command"></label><div class="tool-actions"><button class="send" id="terminal-run">Run with approval</button>' +
    '<button class="outline" id="terminal-stop">Stop</button></div><pre class="terminal-output" id="terminal-output">' + esc(terminalText || 'Terminal output appears here.') + '</pre></div>' +
    '<div class="section-head"><h2>Project explorer</h2></div><div class="panel"><button class="outline" id="scan-files">Scan project files</button><div id="file-list" class="file-list"></div><div id="file-preview"></div></div>' +
    '<div class="section-head"><h2>Roblox tools</h2></div><div class="panel"><div class="tool-actions">' +
    ['Analyze Luau errors','Review script dependencies','Design a Roblox UI','Organize game assets','Document RemoteEvents and RemoteFunctions','Analyze playtest logs'].map(t =>
      '<button class="outline roblox-prompt" data-prompt="' + esc(t) + '">' + esc(t) + '</button>').join('') +
    '</div><p class="muted">Attach scripts or playtest logs in chat for analysis. Use the Studio bridge to send selected scripts.</p></div>' +
    '<div class="section-head"><h2>Connections & handoffs</h2></div><div class="panel"><p class="muted">Open a service with the latest synthesis copied to the clipboard. Drive can also use a locally synced project folder.</p>' +
    '<div class="tool-actions">' + services.map(s => '<button class="outline handoff" data-service="' + s + '">' + labels[s] + ' ↗</button>').join('') + '</div>' +
    ['teams','discord'].map(s => '<div class="price-row webhook-row"><label>' + labels[s] + ' webhook ' + (state.workspace2.integrations[s] ? '· saved' : '') +
      '<input type="password" data-webhook="' + s + '" placeholder="HTTPS webhook URL"></label><button class="outline webhook-save" data-service="' + s + '">Save</button>' +
      '<button class="outline webhook-send" data-service="' + s + '" ' + (!state.workspace2.integrations[s] ? 'disabled' : '') + '>Send draft</button></div>').join('') +
    ['github','drive','figma','notion','linear'].map(s => '<details class="service-config"><summary>' + labels[s] + ' API ' + (state.workspace2.integrations[s + 'Api'] ? '· connected' : '') +
      '</summary><label>Access token<input type="password" data-token="' + s + '" autocomplete="off"></label><label>' +
      ({ github:'Owner/repository', drive:'Folder ID (optional)', figma:'File key', notion:'Parent page ID', linear:'Team ID' })[s] +
      '<input data-target-id="' + s + '"></label><div class="tool-actions"><button class="outline api-save" data-service="' + s + '">Connect</button>' +
      '<button class="outline api-run" data-service="' + s + '" ' + (!state.workspace2.integrations[s + 'Api'] ? 'disabled' : '') + '>' +
      (s === 'figma' ? 'Inspect file' : s === 'drive' ? 'Upload draft' : s === 'notion' ? 'Create page' : 'Create issue') +
      '</button><button class="text-link api-remove" data-service="' + s + '">Disconnect</button></div></details>').join('') +
    (serviceResult ? '<pre class="terminal-output">' + esc(serviceResult) + '</pre><button class="outline" id="result-chat">Use result in chat</button>' : '') + '</div>' +
    '<div class="section-head"><h2>Workspace preferences</h2></div><div class="panel"><label>Accent color<input id="accent" type="color" value="' + esc(p.accent) + '"></label>' +
    '<label class="check"><input type="checkbox" id="notifications" ' + (state.workspace2.notifications ? 'checked' : '') + '> Notify when a run finishes in the background</label>' +
    '<div class="tool-actions"><button class="send" id="save-prefs">Save preferences</button><button class="outline" id="backup">Export backup</button><button class="outline" id="restore">Import backup</button></div></div>';
  $('choose-root').onclick = () => perform(() => feature('root'));
  document.querySelectorAll('.command-preset').forEach(b => b.onclick = () => { $('terminal-command').value = b.dataset.command; $('terminal-command').focus(); });
  $('terminal-run').onclick = async () => {
    try { await window.relay.terminal({ action:'run', command: $('terminal-command').value }); } catch (e) { toast(e.message); }
  };
  $('terminal-stop').onclick = () => window.relay.terminal({ action:'stop' });
  $('scan-files').onclick = async () => {
    try {
      const { files } = await window.relay.explore({});
      $('file-list').innerHTML = files.map((f, i) => '<button class="text-link" data-file-index="' + i + '">' + esc(f) + '</button>').join('') || 'No supported files found.';
      document.querySelectorAll('[data-file-index]').forEach(b => b.onclick = async () => {
        try {
          const result = await window.relay.explore({ file: files[Number(b.dataset.fileIndex)] });
          $('file-preview').innerHTML = '<h3>File preview</h3><pre class="terminal-output">' + esc(result.text) + '</pre><h3>Dependencies</h3><pre class="terminal-output">' +
            esc(result.dependencies.join('\n') || 'No static imports found.') + '</pre>';
        } catch (e) { toast(e.message); }
      });
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('.roblox-prompt').forEach(b => b.onclick = () => {
    page = 'chat'; current = null; $('prompt').value = b.dataset.prompt + ' for this Roblox project. '; render(); $('prompt').focus();
  });
  const recent = state.sessions.find(s => s.projectId === p.id && s.turns.some(t => t.final));
  const latest = recent?.turns.filter(t => t.final).at(-1)?.final?.text || '';
  document.querySelectorAll('.handoff,.webhook-send').forEach(b => b.onclick = async () => {
    try {
      if (!latest) { toast('Complete a project chat first.'); return; }
      await window.relay.handoff({ service: b.dataset.service, text: latest, send: b.classList.contains('webhook-send') });
      toast(b.classList.contains('webhook-send') ? 'Webhook action completed.' : 'Synthesis copied; service opened.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('.webhook-save').forEach(b => b.onclick = () => perform(async () => {
    const service = b.dataset.service, webhook = document.querySelector('[data-webhook="' + service + '"]').value.trim();
    await window.relay.handoff({ service, webhook }); state = await window.relay.state();
  }, 'Webhook settings saved.'));
  document.querySelectorAll('.api-save,.api-remove,.api-run').forEach(b => b.onclick = async () => {
    const service = b.dataset.service;
    try {
      if (b.classList.contains('api-save')) {
        await window.relay.service({ action:'configure', service, token: document.querySelector('[data-token="' + service + '"]').value.trim(),
          target: document.querySelector('[data-target-id="' + service + '"]').value.trim() });
        state = await window.relay.state(); render(); toast('Service connected.');
      } else if (b.classList.contains('api-remove')) {
        await window.relay.service({ action:'remove', service }); state = await window.relay.state(); render(); toast('Service disconnected.');
      } else {
        if (service !== 'figma' && !latest) { toast('Complete a project chat first.'); return; }
        const result = await window.relay.service({ action:'execute', service, text: latest, title: recent?.title || 'Relay Room draft' });
        if (result) { serviceResult = result.summary || result.url || 'Operation completed.'; render(); toast('Service action completed.'); }
      }
    } catch (e) { toast(e.message); }
  });
  if ($('result-chat')) $('result-chat').onclick = () => {
    page = 'chat'; current = null; $('prompt').value = 'Review this service result:\n' + serviceResult; render(); $('prompt').focus();
  };
  $('save-prefs').onclick = () => perform(() => configure({ accent: $('accent').value, notifications: $('notifications').checked }), 'Preferences saved.');
  $('backup').onclick = async () => { try { if (await window.relay.backup()) toast('Backup exported.'); } catch (e) { toast(e.message); } };
  $('restore').onclick = async () => { try { if (await window.relay.restore()) { state = await window.relay.state(); current = null; render(); toast('Projects imported.'); } } catch (e) { toast(e.message); } };
}
$('project-nav').onclick = () => { if (!running) { page = 'project'; render(); $('viewport').scrollTop = 0; } };
window.relay.onEvent('terminal-output', chunk => {
  terminalText = (terminalText + chunk).slice(-64000);
  if ($('terminal-output')) { $('terminal-output').textContent = terminalText; $('terminal-output').scrollTop = $('terminal-output').scrollHeight; }
});
window.relay.onEvent('workspace-changed', async () => { state = await window.relay.state(); render(); });
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
  if (e.key.toLowerCase() === 'k') { e.preventDefault(); $('chat-search').focus(); }
  if (e.key.toLowerCase() === 'n' && !running) { e.preventDefault(); $('new').click(); }
});
window.relay.state().then(s => {
  if (s.workspace2) {
    const accent = s.workspace2.projects.find(p => p.id === s.workspace2.activeId)?.accent;
    document.documentElement.style.setProperty('--user-accent', accent === '#176e5d' ? '' : accent || '');
  }
});
let editorOpen = false, editorFile = null, editorOriginal = '';
function updateEditorVisibility() {
  $('editor-drawer').hidden = !editorOpen || page !== 'chat';
  $('editor-toggle').classList.toggle('selected', editorOpen && page === 'chat');
}
$('editor-toggle').onclick = () => {
  if (page !== 'chat') { page = 'chat'; current = null; }
  editorOpen = !editorOpen; render();
};
$('editor-close').onclick = () => { editorOpen = false; updateEditorVisibility(); };
$('editor-open').onclick = async () => {
  if (editorFile && $('editor-text').value !== editorOriginal) {
    const discard = await new Promise(resolve => {
      const dialog = $('discard-dialog');
      $('discard-yes').onclick = () => { dialog.close(); resolve(true); };
      $('discard-no').onclick = () => { dialog.close(); resolve(false); };
      dialog.oncancel = () => resolve(false); dialog.showModal();
    });
    if (!discard) return;
  }
  try {
    const file = await window.relay.pickEditFile();
    if (!file) return;
    editorFile = file.file; editorOriginal = file.text;
    $('editor-path').textContent = file.file; $('editor-text').value = file.text; $('editor-propose').disabled = false; $('editor-attach').disabled = false;
  } catch (e) { toast(e.message); }
};
$('editor-attach').onclick = async () => {
  if (attached.length >= 8) { toast('Attachment limit reached.'); return; }
  try {
    attached.push(await window.relay.editorContext({ file: editorFile, text: $('editor-text').value }));
    render(); toast('Editor buffer attached to the next message.');
  } catch (e) { toast(e.message); }
};
$('editor-propose').onclick = () => perform(async () => {
  if (!editorFile) return;
  await feature('propose-text', { file: editorFile, before: editorOriginal, after: $('editor-text').value });
  page = 'project'; projectTab = 'changes';
}, 'Edit proposed for review.');
$('editor-text').onkeydown = e => {
  if (e.key === 'Tab') {
    e.preventDefault(); const el = e.target;
    el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
  }
};
