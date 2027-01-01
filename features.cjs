const { app, dialog, shell, clipboard, Notification, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { PRESETS, ROLES, project, ensureWorkspace, activeProject, boundedText, scopedFile, lineDiff, codeBlock } = require('./workspace.cjs');
const { SERVICES, validateConfig, execute } = require('./services.cjs');
const LINKS = { github: 'https://github.com', drive: 'https://drive.google.com', teams: 'https://teams.microsoft.com',
  discord: 'https://discord.com/app', figma: 'https://www.figma.com', notion: 'https://www.notion.so', linear: 'https://linear.app' };
function registerFeatures(handle, getState, save, getWin) {
  let terminal = null;
  const state = () => { const s = getState(); ensureWorkspace(s); return s; };
  const current = () => activeProject(state());
  const emit = (channel, data) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(channel, data); };
  const publicWorkspace = () => {
    const w = ensureWorkspace(state());
    return { ...w, integrations: Object.fromEntries(Object.keys(w.integrations || {}).map(k => [k, true])),
      projects: w.projects.map(p => ({ ...p, changes: p.changes.map(({ before, after, ...c }) => ({ ...c, diff: lineDiff(before, after) })) })) };
  };
  handle('workspace-feature', async ({ action, data = {} }) => {
    const s = state(), w = s.workspace2, p = current();
    if (action === 'pin') {
      const chat = s.sessions.find(x => x.id === data.id);
      if (!chat) throw new Error('Conversation not found.');
      chat.pinned = !chat.pinned;
    } else if (action === 'create') {
      const name = boundedText(data.name, 80).trim();
      if (!name) throw new Error('Enter a project name.');
      const next = project(name, Object.hasOwn(PRESETS, data.preset) ? data.preset : 'Software project');
      w.projects.push(next); w.activeId = next.id;
    } else if (action === 'switch') {
      if (!w.projects.some(x => x.id === data.id)) throw new Error('Project not found.');
      w.activeId = data.id;
    } else if (action === 'root') {
      const r = await dialog.showOpenDialog(getWin(), { properties: ['openDirectory'], title: 'Choose project root' });
      if (!r.canceled) p.root = r.filePaths[0];
    } else if (action === 'configure') {
      p.name = boundedText(data.name, 80).trim() || p.name;
      p.memory = boundedText(data.memory, 16000);
      p.delegation = !!data.delegation; p.reviewRounds = Math.max(1, Math.min(3, Number(data.reviewRounds) || 1));
      p.autoRoute = !!data.autoRoute;
      p.budget = Math.max(0, Math.min(100000, Number(data.budget) || 0));
      p.accent = /^#[0-9a-f]{6}$/i.test(data.accent) ? data.accent : p.accent;
      p.roleNotes ||= {};
      for (const id of ['openai','anthropic','gemini','custom','local']) {
        if (ROLES.includes(data.roles?.[id])) p.roles[id] = data.roles[id];
        p.roleNotes[id] = boundedText(data.roleNotes?.[id], 2000);
        const a = Number(data.prices?.[id]?.input), b = Number(data.prices?.[id]?.output);
        p.prices[id] = { input: Number.isFinite(a) ? Math.max(0, a) : 0, output: Number.isFinite(b) ? Math.max(0, b) : 0 };
      }
      w.notifications = !!data.notifications;
    } else if (action === 'preset-save') {
      const name = boundedText(data.name, 60).trim();
      if (!name) throw new Error('Enter a preset name.');
      p.teamPresets ||= [];
      p.teamPresets.push({ id: randomUUID(), name, roles: { ...p.roles }, roleNotes: { ...p.roleNotes },
        delegation: p.delegation, reviewRounds: p.reviewRounds, autoRoute: p.autoRoute });
    } else if (action === 'preset-load' || action === 'preset-delete') {
      const preset = (p.teamPresets || []).find(x => x.id === data.id);
      if (!preset) throw new Error('Preset not found.');
      if (action === 'preset-load') Object.assign(p, { roles: preset.roles, roleNotes: preset.roleNotes,
        delegation: preset.delegation, reviewRounds: preset.reviewRounds, autoRoute: preset.autoRoute });
      else p.teamPresets = p.teamPresets.filter(x => x.id !== data.id);
    } else if (action === 'task-add') {
      const text = boundedText(data.text, 200).trim();
      if (!text) throw new Error('Enter a task.');
      p.tasks.push({ id: randomUUID(), text, status: 'Todo', assignee: '' });
    } else if (action === 'task-update') {
      const t = p.tasks.find(t => t.id === data.id);
      if (!t) throw new Error('Task not found.');
      t.text = boundedText(data.text, 200).trim() || t.text;
      if (['Todo','In progress','Done'].includes(data.status)) t.status = data.status;
      if (['','openai','anthropic','gemini','custom','local'].includes(data.assignee)) t.assignee = data.assignee;
    } else if (action === 'task-delete') p.tasks = p.tasks.filter(t => t.id !== data.id);
    else if (action === 'propose-text') {
      const file = scopedFile(p.root, data.file);
      const before = fs.readFileSync(file, 'utf8');
      if (before !== data.before) throw new Error('File changed since it was opened. Reopen it first.');
      const after = boundedText(data.after, 1000001);
      if (Buffer.byteLength(after) > 1000000 || before.includes('\0')) throw new Error('Choose a text file under 1 MB.');
      p.changes.unshift({ id: randomUUID(), target: 'file', file, before, after, status: 'Pending', created: new Date().toISOString() });
    } else if (action === 'propose-file') {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Choose the project file to replace', defaultPath: p.root || undefined, properties: ['openFile'] });
      if (r.canceled) return publicWorkspace();
      const file = scopedFile(p.root, r.filePaths[0]), before = fs.readFileSync(file, 'utf8');
      if (before.includes('\0')) throw new Error('Choose a text file.');
      const after = codeBlock(data.text, Number(data.blockIndex) || 0);
      if (Buffer.byteLength(after) > 1000000) throw new Error('Proposed file is too large.');
      p.changes.unshift({ id: randomUUID(), target: 'file', file, before, after, status: 'Pending', created: new Date().toISOString() });
    } else if (action === 'propose-studio') {
      const session = s.sessions.find(x => x.id === data.sessionId);
      const turn = session?.turns?.[data.turnIndex];
      const target = turn?.targets?.[data.targetIndex];
      if (!target || target.kind !== 'studio' || !turn.final) throw new Error('Studio context not found.');
      p.changes.unshift({ id: randomUUID(), target: 'studio', file: target.path, before: target.text,
        after: codeBlock(turn.final.text, Number(data.blockIndex) || 0), status: 'Pending', created: new Date().toISOString() });
    } else if (action === 'reject') {
      const c = p.changes.find(c => c.id === data.id);
      if (!c || c.status !== 'Pending') throw new Error('Pending change not found.');
      c.status = 'Rejected';
    } else if (action === 'approve' || action === 'undo') {
      const c = p.changes.find(c => c.id === data.id);
      if (!c || (action === 'approve' ? c.status !== 'Pending' : !['Applied','Approved'].includes(c.status))) throw new Error('Change is not in the required state.');
      if (c.target === 'studio') {
        if (action === 'undo' && c.status === 'Applied') {
          p.changes.unshift({ ...c, id: randomUUID(), before: c.after, after: c.before, status: 'Approved', created: new Date().toISOString() });
          c.status = 'Undo queued';
        } else c.status = action === 'approve' ? 'Approved' : 'Rejected';
      } else {
        const file = scopedFile(p.root, c.file);
        const expected = action === 'approve' ? c.before : c.after;
        if (fs.readFileSync(file, 'utf8') !== expected) throw new Error('File changed since the proposal. Create a new proposal.');
        fs.writeFileSync(file, action === 'approve' ? c.after : c.before, 'utf8');
        c.status = action === 'approve' ? 'Applied' : 'Undone';
      }
    } else if (action === 'accent-reset') p.accent = '#176e5d';
    else throw new Error('Unknown workspace action.');
    save(action === 'pin' ? { sessions:[{ id:data.id, fromTurn:null }] } : {}); return publicWorkspace();
  });
  handle('workspace-public', publicWorkspace);
  handle('explore', async ({ file } = {}) => {
    const p = current();
    if (!p.root) throw new Error('Choose a project folder first.');
    if (file) {
      const resolved = scopedFile(p.root, path.resolve(p.root, file));
      if (!/\.(lua|luau|js|ts|tsx|jsx|json|md|txt|cs|py|html|css|rbxmx)$/i.test(resolved)) throw new Error('Unsupported file type.');
      const text = fs.readFileSync(resolved, 'utf8');
      if (text.includes('\0')) throw new Error('Binary files cannot be previewed.');
      const dependencies = [...text.matchAll(/(?:require\s*\(\s*([^\n)]{1,150})\s*\)|(?:from|import)\s*['"]([^'"]+)['"])/g)].map(m => m[1] || m[2]).slice(0, 100);
      return { text: text.slice(0, 30000), dependencies };
    }
    const files = [];
    const walk = (dir, depth) => {
      if (depth > 5 || files.length >= 500) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (files.length >= 500) break;
        if (entry.isSymbolicLink() || ['.git','node_modules','.next','dist','build','.env'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, depth + 1);
        else if (/\.(lua|luau|js|ts|tsx|jsx|json|md|txt|cs|py|html|css|rbxmx)$/i.test(entry.name))
          files.push(path.relative(p.root, full));
      }
    };
    walk(p.root, 0); return { files };
  });
  handle('pick-edit-file', async () => {
    const p = current();
    if (!p.root) throw new Error('Choose a project folder in Project studio → Tools first.');
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open project file', defaultPath: p.root, properties: ['openFile'] });
    if (r.canceled) return null;
    const file = scopedFile(p.root, r.filePaths[0]);
    if (!/\.(lua|luau|js|ts|tsx|jsx|json|md|txt|cs|py|html|css|rbxmx|sql|yaml|yml|cpp|h)$/i.test(file))
      throw new Error('Choose a supported source file.');
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('\0')) throw new Error('Choose a text file.');
    return { file, text };
  });
  handle('terminal', async ({ action, command } = {}) => {
    if (action === 'stop') { terminal?.kill(); terminal = null; return; }
    if (action !== 'run' || terminal) throw new Error('Stop the current command first.');
    const p = current();
    if (!p.root || !fs.existsSync(p.root)) throw new Error('Choose a project folder first.');
    command = boundedText(command, 2000).trim();
    if (!command) throw new Error('Enter a command.');
    const r = await dialog.showMessageBox(getWin(), { type: 'warning', buttons: ['Cancel','Run command'], defaultId: 0, cancelId: 0,
      message: 'Run this command in the project folder?', detail: p.root + '\n\n' + command });
    if (r.response !== 1) return;
    const child = spawn('powershell.exe', ['-NoProfile','-NonInteractive','-Command', command], { cwd: p.root, windowsHide: true });
    terminal = child;
    const output = x => emit('terminal-output', x);
    child.stdout.on('data', b => output(b.toString())); child.stderr.on('data', b => output(b.toString()));
    child.on('error', e => output(e.message));
    child.on('close', code => { if (terminal === child) terminal = null; output('\n[Exit ' + code + ']\n'); });
    return true;
  });
  handle('handoff', async ({ service, text, send, webhook } = {}) => {
    const w = state().workspace2;
    if (!Object.hasOwn(LINKS, service)) throw new Error('Unknown service.');
    text = boundedText(text, 20000);
    if (webhook !== undefined) {
      if (!['teams','discord'].includes(service)) throw new Error('Webhooks are available for Teams and Discord.');
      if (webhook) {
        validateWebhook(service, webhook);
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage unavailable.');
        w.integrations[service] = safeStorage.encryptString(webhook).toString('base64');
      } else delete w.integrations[service];
      save(); return publicWorkspace();
    }
    if (send) {
      if (!w.integrations[service]) throw new Error('Configure a webhook first.');
      const url = safeStorage.decryptString(Buffer.from(w.integrations[service], 'base64'));
      validateWebhook(service, url);
      text = text.slice(0, service === 'discord' ? 2000 : 4000);
      const r = await dialog.showMessageBox(getWin(), { type: 'question', buttons: ['Cancel','Send'], defaultId: 0, cancelId: 0,
        message: 'Send this message to ' + service + '?', detail: text.slice(0, 4000) });
      if (r.response !== 1) return false;
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(service === 'discord' ? { content: text } : { text }), redirect: 'error' });
      if (!response.ok) throw new Error('Webhook returned HTTP ' + response.status);
      return true;
    }
    await clipboard.writeText(text);
    await shell.openExternal(LINKS[service]); return true;
  });
  handle('service-api', async ({ service, token, target, action, text, title } = {}) => {
    if (!SERVICES.includes(service)) throw new Error('Unknown service.');
    const w = state().workspace2;
    if (action === 'configure') {
      validateConfig(service, token, target || '');
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage unavailable.');
      w.integrations[service + 'Api'] = safeStorage.encryptString(JSON.stringify({ token, target: target || '' })).toString('base64');
      save(); return true;
    }
    if (action === 'remove') { delete w.integrations[service + 'Api']; save(); return true; }
    if (action !== 'execute' || !w.integrations[service + 'Api']) throw new Error('Configure this service first.');
    const config = JSON.parse(safeStorage.decryptString(Buffer.from(w.integrations[service + 'Api'], 'base64')));
    text = boundedText(text, 4000); title = boundedText(title, 100);
    const r = await dialog.showMessageBox(getWin(), { type: 'question', buttons: ['Cancel','Continue'], defaultId: 0, cancelId: 0,
      message: service === 'figma' ? 'Read this Figma file?' : 'Create a ' + service + ' item?',
      detail: 'Target: ' + (config.target || 'My Drive') + (service === 'figma' ? '' : '\n\n' + title + '\n' + text) });
    if (r.response !== 1) return null;
    return execute(service, config, title, text);
  });
  handle('backup', async () => {
    const r = await dialog.showSaveDialog(getWin(), { title: 'Export project backup', defaultPath: 'relay-project-backup.json' });
    if (r.canceled) return false;
    fs.writeFileSync(r.filePath, JSON.stringify({ version: 2, projects: state().workspace2.projects, sessions: state().sessions }, null, 2));
    return true;
  });
  handle('restore-project', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Import project backup', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return false;
    if (fs.statSync(r.filePaths[0]).size > 20000000) throw new Error('Backup is too large.');
    const backup = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (backup.version !== 2 || !Array.isArray(backup.projects)) throw new Error('Choose a Relay Room 2 project backup.');
    const w = state().workspace2;
    for (const old of backup.projects.slice(0, 100)) {
      const next = project(boundedText(old.name, 80) || 'Imported project', 'Software project');
      next.memory = boundedText(old.memory, 16000);
      next.tasks = (Array.isArray(old.tasks) ? old.tasks : []).slice(0, 500).map(t => ({
        id: randomUUID(), text: boundedText(t.text, 200), status: ['Todo','In progress','Done'].includes(t.status) ? t.status : 'Todo', assignee: ''
      }));
      w.projects.push(next); w.activeId = next.id;
      // Import chat text only. Paths, credentials and executable changes stay local.
      for (const chat of (Array.isArray(backup.sessions) ? backup.sessions : []).filter(c => c.projectId === old.id).slice(0, 500)) {
        const turns = (Array.isArray(chat.turns) ? chat.turns : []).slice(0, 500).map(t => ({
          id: randomUUID(), prompt: boundedText(t.prompt, 30000), demo: !!t.demo, drafts: [], reviews: [],
          final: t.final && ['openai','anthropic','gemini','custom','local'].includes(t.final.providerId)
            ? { providerId: t.final.providerId, text: boundedText(t.final.text, 30000) } : null
        }));
        state().sessions.push({ id: randomUUID(), projectId: next.id, title: boundedText(chat.title, 80), turns, created: new Date().toISOString() });
      }
    }
    save({ allSessions:true }); return true;
  });
  app.on('before-quit', () => { terminal?.kill(); });
  return { publicWorkspace, notify: () => {
    if (state().workspace2.notifications && !getWin()?.isFocused() && Notification.isSupported())
      new Notification({ title: 'Relay Room', body: 'Your AI team has finished its run.' }).show();
  } };
}
function validateWebhook(service, value) {
  const u = new URL(value);
  const host = u.hostname.toLowerCase();
  const allowed = service === 'discord' ? host === 'discord.com' && u.pathname.startsWith('/api/webhooks/') :
    host.endsWith('.webhook.office.com') || host.endsWith('.logic.azure.com') || host.endsWith('.environment.api.powerplatform.com');
  if (u.protocol !== 'https:' || u.username || u.password || !allowed) throw new Error('Use a supported HTTPS webhook URL.');
}
module.exports = { registerFeatures, validateWebhook };
