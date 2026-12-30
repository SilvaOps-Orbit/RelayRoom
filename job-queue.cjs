const { randomUUID } = require('node:crypto');
const TERMINAL = new Set(['completed','failed','cancelled']);
function queueSettings(value = {}) {
  return {
    mode:value.mode === 'parallel' ? 'parallel' : 'serial',
    maxJobs:Math.max(1, Math.min(4, Number(value.maxJobs) || 3)),
    perProject:Math.max(1, Math.min(4, Number(value.perProject) || 1)),
    quotaPolicy:['ask','fallback','hold'].includes(value.quotaPolicy) ? value.quotaPolicy : 'ask',
    economy:['economy','balanced','thorough'].includes(value.economy) ? value.economy : 'balanced'
  };
}
class JobQueue {
  constructor(state, { execute, save, changed, now = Date.now }) {
    this.state = state; this.execute = execute; this.save = save; this.changed = changed; this.now = now;
    state.jobs ||= []; state.heldProjects ||= []; state.providerLimits ||= {};
    state.queueSettings = queueSettings(state.queueSettings);
    this.running = new Map(); this.closing = false; this.scheduled = false;
    for (const j of state.jobs) if (j.status === 'running') j.status = 'queued';
    this.timer = setInterval(() => this.pump(), 30000); this.timer.unref?.();
  }
  enqueue(data) {
    const job = { ...data, id:randomUUID(), status:'queued', created:new Date(this.now()).toISOString() };
    this.state.jobs.push(job); return job;
  }
  update() {
    const old = this.state.jobs.filter(j => ['completed','cancelled'].includes(j.status));
    if (old.length > 200) {
      const remove = new Set(old.slice(0, old.length - 200).map(j => j.id));
      this.state.jobs = this.state.jobs.filter(j => !remove.has(j.id));
    }
    this.save(); this.changed();
  }
  schedule() {
    if (this.scheduled || this.closing) return;
    this.scheduled = true;
    setImmediate(() => { this.scheduled = false; this.pump(); });
  }
  pump() {
    if (this.closing) return;
    let changed = false;
    for (const [id, limit] of Object.entries(this.state.providerLimits))
      if (limit.until && limit.until <= this.now() &&
          !this.state.jobs.some(j => j.status === 'waiting' && j.limitedProvider === id && !j.autoResumeAt)) {
        delete this.state.providerLimits[id]; changed = true;
      }
    for (const j of this.state.jobs) if (j.status === 'waiting' && j.autoResumeAt && j.autoResumeAt <= this.now()) {
      j.status = 'queued'; delete j.autoResumeAt; changed = true;
    }
    const cfg = queueSettings(this.state.queueSettings);
    const max = cfg.mode === 'parallel' ? cfg.maxJobs : 1;
    for (const job of [...this.state.jobs].sort((a,b) => Number(!!b.priority) - Number(!!a.priority))) {
      if (this.running.size >= (job.priority ? 4 : max)) continue;
      if (job.status !== 'queued' || this.running.has(job.id) || this.state.heldProjects.includes(job.projectId)) continue;
      const count = [...this.running.values()].filter(r => r.job.projectId === job.projectId).length;
      if (!job.priority && count >= cfg.perProject) continue;
      const controller = new AbortController();
      job.status = 'running'; delete job.message;
      this.running.set(job.id, { job, controller }); changed = true;
      Promise.resolve().then(() => this.execute(job, controller.signal)).then(() => {
        if (job.status === 'running') job.status = 'completed';
      }).catch(e => {
        if (this.closing) job.status = 'queued';
        else if (job.status !== 'running') { /* Hold or cancel was requested. */ }
        else if (e.code === 'PROVIDER_QUOTA' || e.code === 'QUOTA_WAIT') {
          job.status = 'waiting'; job.message = e.message;
          if (e.retryAt && this.state.queueSettings.quotaPolicy !== 'hold') job.autoResumeAt = e.retryAt;
        } else { job.status = 'failed'; job.message = e.message || 'Task failed.'; }
      }).finally(() => {
        this.running.delete(job.id);
        if (['completed','cancelled'].includes(job.status)) { delete job.request; delete job.autoResumeAt; }
        if (!this.closing) { this.update(); this.schedule(); }
      });
    }
    if (changed) this.update();
  }
  limit(id, error) {
    this.state.providerLimits[id] = { message:error.message, until:error.retryAt || null };
    this.update();
  }
  available(id) {
    const limit = this.state.providerLimits[id];
    return !limit || (limit.until && limit.until <= this.now());
  }
  startNow(id, providerId) {
    const job = this.state.jobs.find(j => j.id === id);
    if (!job || !['queued','waiting'].includes(job.status)) throw new Error('Task cannot be started now.');
    if (this.state.heldProjects.includes(job.projectId)) throw new Error('Resume the project first.');
    if (providerId) { job.providerIds = [providerId]; job.allowFallback = false; }
    job.priority = true; job.status = 'queued'; delete job.autoResumeAt; delete job.message;
    this.update(); this.schedule();
  }
  action(action, id) {
    if (action === 'hold-project' || action === 'hold-all') {
      const ids = action === 'hold-all' ? this.state.workspace2.projects.map(p => p.id) : [id];
      for (const projectId of ids) if (!this.state.heldProjects.includes(projectId)) this.state.heldProjects.push(projectId);
      for (const r of this.running.values()) if (ids.includes(r.job.projectId)) {
        r.job.status = 'queued'; r.controller.abort();
      }
    } else if (action === 'resume-project' || action === 'resume-all') {
      const ids = action === 'resume-all' ? [...this.state.heldProjects] : [id];
      this.state.heldProjects = this.state.heldProjects.filter(x => !ids.includes(x));
      for (const j of this.state.jobs) if (ids.includes(j.projectId) && j.status === 'waiting') {
        j.status = 'queued'; delete j.autoResumeAt;
      }
    } else if (action === 'tokens-refreshed') {
      delete this.state.providerLimits[id];
      for (const j of this.state.jobs) if (j.status === 'waiting' && j.limitedProvider === id) {
        j.status = 'queued'; delete j.autoResumeAt;
      }
    } else {
      const job = this.state.jobs.find(j => j.id === id);
      if (!job) throw new Error('Task not found.');
      if (action === 'cancel' && !TERMINAL.has(job.status)) {
        job.status = 'cancelled'; this.running.get(id)?.controller.abort();
        if (!this.running.has(id)) delete job.request;
      } else if (['retry','use-others'].includes(action) && ['waiting','failed'].includes(job.status)) {
        if (!job.request) throw new Error('This task has no saved request.');
        if (action === 'use-others') job.allowFallback = true;
        job.status = 'queued'; delete job.autoResumeAt; delete job.message;
      } else throw new Error('Action is unavailable for this task.');
    }
    this.update(); this.schedule();
  }
  hasSession(id) { return this.state.jobs.some(j => j.sessionId === id && !TERMINAL.has(j.status)); }
  stop() { this.closing = true; clearInterval(this.timer); for (const r of this.running.values()) r.controller.abort(); }
}
module.exports = { JobQueue, queueSettings, TERMINAL };
