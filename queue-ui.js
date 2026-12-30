function queuedJob(turn) { return state?.jobs?.find(j => j.id === turn.jobId); }
function queueTurnMessage(turn) {
  const job = queuedJob(turn);
  if (!job) return turn.error || 'No synthesis available.';
  return ({ queued:'Queued', running:'Team is working…', waiting:'Waiting for provider quota', cancelled:'Cancelled', failed:job.message || 'Task failed.' })[job.status] || turn.error || 'No synthesis available.';
}
function queueButton(action, id, label) {
  return '<button class="outline" data-queue-action="' + action + '" data-id="' + esc(id) + '">' + label + '</button>';
}
async function queueAction(action, id) {
  try { state = await window.relay.queueAction({ action, id }); if (page === 'queue') renderQueueJobs(); else render(); }
  catch (e) { toast(e.message); }
}
function renderQueue() {
  const c = state.queueSettings || {};
  $('content').innerHTML = '<div class="intro"><div class="eyebrow">TEAM SCHEDULER</div><h1>Task queue</h1><p>Run conversations across projects and manage provider limits.</p></div>' +
    '<form id="queue-form" class="panel queue-form"><h2>Scheduling and token usage</h2>' +
    '<label>Execution mode<select id="queue-mode"><option value="serial">One task at a time</option><option value="parallel">Multiple tasks at once</option></select></label>' +
    '<div class="queue-fields"><label>Maximum concurrent tasks<input id="queue-max" type="number" min="1" max="4" required></label>' +
    '<label>Tasks per project<input id="queue-project-max" type="number" min="1" max="4" required></label></div>' +
    '<label>Token efficiency<select id="queue-economy"><option value="economy">Economy</option><option value="balanced">Balanced</option><option value="thorough">Thorough</option></select></label>' +
    '<label>When a provider reaches its limit<select id="queue-policy"><option value="ask">Ask me</option><option value="fallback">Use other connected providers</option><option value="hold">Hold until available</option></select></label>' +
    '<p class="muted">Economy reduces context and output, routes to fewer providers, and skips peer review. Balanced uses moderate limits. Thorough retains more context and review rounds. Each provider handles one request at a time.</p>' +
    '<button class="send" type="submit">Save scheduling settings</button></form>' +
    '<div id="queue-jobs"></div>';
  $('queue-mode').value = c.mode || 'serial'; $('queue-max').value = c.maxJobs || 3;
  $('queue-project-max').value = c.perProject || 1; $('queue-economy').value = c.economy || 'balanced';
  $('queue-policy').value = c.quotaPolicy || 'ask';
  $('queue-form').onsubmit = async e => {
    e.preventDefault();
    try {
      state = await window.relay.queueSettings({ mode:$('queue-mode').value, maxJobs:Number($('queue-max').value),
        perProject:Number($('queue-project-max').value), economy:$('queue-economy').value, quotaPolicy:$('queue-policy').value });
      toast('Scheduling settings saved.'); renderQueueJobs();
    } catch (err) { toast(err.message); }
  };
  renderQueueJobs();
}
function renderQueueJobs() {
  const el = $('queue-jobs'); if (!el) return;
  const projects = state.workspace2.projects, jobs = state.jobs || [];
  const projectName = id => projects.find(p => p.id === id)?.name || 'Project';
  const activeJobs = jobs.filter(j => !['completed','cancelled'].includes(j.status));
  const recent = jobs.filter(j => ['completed','cancelled'].includes(j.status)).slice(-20).reverse();
  el.innerHTML = '<div class="section-head"><h2>Projects</h2></div><div class="tool-actions">' +
    queueButton('hold-all', '', 'Hold all projects') + queueButton('resume-all', '', 'Resume held projects') + '</div><div class="panel queue-list">' +
    projects.map(p => '<div class="queue-row"><strong>' + esc(p.name) + '</strong>' +
      ((state.heldProjects || []).includes(p.id) ? '<span class="pill">On hold</span>' + queueButton('resume-project', p.id, 'Resume project') : queueButton('hold-project', p.id, 'Hold project')) + '</div>').join('') + '</div>' +
    '<div class="section-head"><h2>Provider limits</h2></div><div class="panel queue-list">' +
    (Object.entries(state.providerLimits || {}).map(([id, limit]) => '<div class="queue-row"><span>' + esc(provider(id).name) +
      ' · ' + esc(limit.message) + (limit.until ? ' · Retry after ' + esc(new Date(limit.until).toLocaleTimeString()) : '') + '</span>' +
      queueButton('tokens-refreshed', id, 'Tokens refreshed') + '</div>').join('') || '<p class="muted">No known provider limits.</p>') + '</div>' +
    '<div class="section-head"><h2>Tasks</h2></div><div class="panel queue-list">' +
    ([...activeJobs, ...recent].map(j => {
      const chat = state.sessions.find(s => s.id === j.sessionId);
      const busyIds = new Set(jobs.filter(x => x.status === 'running').flatMap(x => x.providerIds || []));
      const options = state.providers.filter(p => p.enabled && p.hasKey && p.model && !state.providerLimits?.[p.id])
        .map(p => '<option value="' + p.id + '">' + esc(p.name) + (busyIds.has(p.id) ? ' · busy' : ' · available') + '</option>').join('');
      const immediate = ['queued','waiting'].includes(j.status) ?
        '<div class="tool-actions"><select data-start-provider="' + j.id + '"><option value="">Original team</option>' + options +
        '</select><button class="send" data-start-now="' + j.id + '">Start now</button></div>' : '';
      const controls = (['waiting','failed'].includes(j.status) ? queueButton('retry', j.id, 'Retry') + queueButton('use-others', j.id, 'Use other providers') : '') +
        (!['completed','cancelled','failed'].includes(j.status) ? queueButton('cancel', j.id, 'Cancel') : '');
      return '<div class="queue-task"><div><strong>' + esc(chat?.title || 'Conversation') + '</strong><span class="pill">' + esc(j.status) + '</span></div>' +
        '<p class="muted">' + esc(projectName(j.projectId)) + (j.message ? ' · ' + esc(j.message) : '') + '</p><div class="tool-actions">' + controls + '</div>' + immediate + '</div>';
    }).join('') || '<p class="muted">Send a chat message to queue a task.</p>') + '</div>';
  el.querySelectorAll('[data-start-now]').forEach(b => b.onclick = async () => {
    const id = b.dataset.startNow, providerId = el.querySelector('[data-start-provider="' + id + '"]').value;
    try { state = await window.relay.queueStartNow({ id, providerId }); renderQueueJobs(); toast('Task prioritized.'); }
    catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-queue-action]').forEach(b => b.onclick = () => queueAction(b.dataset.queueAction, b.dataset.id));
}
$('queue-nav').onclick = () => { page = 'queue'; render(); $('viewport').scrollTop = 0; };
let queueRefreshTimer;
window.relay.onEvent('queue-changed', () => {
  clearTimeout(queueRefreshTimer);
  queueRefreshTimer = setTimeout(async () => {
    try {
      state = await window.relay.state();
      if (page === 'queue') renderQueueJobs();
      else if (page === 'chat' && !running) render();
    } catch (e) { toast(e.message); }
  }, 200);
});
