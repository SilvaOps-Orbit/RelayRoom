const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// Keep the workspace API in memory while persisting conversations one turn at a time.
class WorkspaceStore {
  constructor(directory) {
    fs.mkdirSync(directory, { recursive:true });
    this.directory = directory;
    this.db = new DatabaseSync(path.join(directory, 'workspace.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS project_memory (id TEXT PRIMARY KEY, memory TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS job_payloads (id TEXT PRIMARY KEY, request TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS turns (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(session_id, position)
      );
    `);
    this.getSettings = this.db.prepare('SELECT data FROM settings WHERE id=1');
    this.putSettings = this.db.prepare('INSERT INTO settings VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data WHERE data<>excluded.data');
    this.putMemory = this.db.prepare('INSERT INTO project_memory VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET memory=excluded.memory WHERE memory<>excluded.memory');
    this.getMemory = this.db.prepare('SELECT memory FROM project_memory WHERE id=?');
    this.getPayloads = this.db.prepare('SELECT id, request FROM job_payloads');
    this.putPayload = this.db.prepare('INSERT INTO job_payloads VALUES(?, ?)');
    this.deletePayload = this.db.prepare('DELETE FROM job_payloads WHERE id=?');
    this.payloadIds = new Set(this.db.prepare('SELECT id FROM job_payloads').all().map(row => row.id));
    this.putSession = this.db.prepare('INSERT INTO sessions VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET position=excluded.position, data=excluded.data WHERE position<>excluded.position OR data<>excluded.data');
    this.putTurn = this.db.prepare('INSERT INTO turns VALUES(?, ?, ?) ON CONFLICT(session_id,position) DO UPDATE SET data=excluded.data WHERE data<>excluded.data');
    this.getSessions = this.db.prepare('SELECT id, data FROM sessions ORDER BY position');
    this.getTurns = this.db.prepare('SELECT data FROM turns WHERE session_id=? ORDER BY position');
    this.deleteSession = this.db.prepare('DELETE FROM sessions WHERE id=?');
  }
  load() {
    const row = this.getSettings.get();
    if (!row) return null;
    const state = JSON.parse(row.data);
    if (state.jobs) {
      const payloads = new Map(this.getPayloads.all().map(row => [row.id, row.request]));
      for (const j of state.jobs) if (payloads.has(j.id)) j.request = payloads.get(j.id);
    }
    if (state.workspace2?.projects) for (const p of state.workspace2.projects)
      p.memory = this.getMemory.get(p.id)?.memory || '';
    state.sessions = this.getSessions.all().map(s => ({
      ...JSON.parse(s.data), turns:this.getTurns.all(s.id).map(t => JSON.parse(t.data))
    }));
    return state;
  }
  save(state, { sessions = [], deleted = [], allSessions = false } = {}) {
    const { sessions: chats, workspace2, jobs, ...settings } = state;
    if (jobs) settings.jobs = jobs.map(({ request, ...job }) => job);
    const nextPayloads = new Set(this.payloadIds);
    let workspace = workspace2;
    if (workspace2?.projects) workspace = { ...workspace2, projects:workspace2.projects.map(({ memory, ...p }) => p) };
    if (workspace !== undefined) settings.workspace2 = workspace;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.putSettings.run(JSON.stringify(settings));
      if (jobs) {
        const needed = new Set(jobs.filter(j => typeof j.request === 'string').map(j => j.id));
        for (const id of nextPayloads) if (!needed.has(id)) { this.deletePayload.run(id); nextPayloads.delete(id); }
        for (const j of jobs) if (typeof j.request === 'string' && !nextPayloads.has(j.id)) {
          this.putPayload.run(j.id, j.request); nextPayloads.add(j.id);
        }
      }
      for (const p of workspace2?.projects || []) this.putMemory.run(p.id, String(p.memory || ''));
      for (const id of deleted) this.deleteSession.run(id);
      // Positions change on insertion/deletion; update only the small session headers.
      const positionsChanged = allSessions || deleted.length || sessions.some(s => s.newSession);
      const selected = new Map(sessions.map(s => [s.id, s]));
      for (let i = 0; i < chats.length; i++) {
        const chat = chats[i], change = selected.get(chat.id);
        if (!allSessions && !change && !positionsChanged) continue;
        const { turns, ...header } = chat;
        this.putSession.run(chat.id, i, JSON.stringify(header));
        if (!allSessions && !change) continue;
        const start = allSessions || change?.fromTurn === undefined ? 0 : change.fromTurn;
        if (start === null) continue;
        for (let j = Math.max(0, start); j < turns.length; j++) this.putTurn.run(chat.id, j, JSON.stringify(turns[j]));
      }
      this.db.exec('COMMIT'); this.payloadIds = nextPayloads;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    this.dailyBackup();
  }
  dailyBackup() {
    const folder = path.join(this.directory, 'backups');
    const target = path.join(folder, 'workspace-' + new Date().toISOString().slice(0, 10) + '.sqlite');
    if (fs.existsSync(target)) return;
    try {
      fs.mkdirSync(folder, { recursive:true });
      const temp = target + '.tmp';
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
      this.db.exec("VACUUM INTO '" + temp.replace(/'/g, "''") + "'");
      fs.renameSync(temp, target);
    } catch (e) { console.warn('Workspace backup failed:', e.message); }
  }
  close() { this.db.close(); }
}
module.exports = { WorkspaceStore };
