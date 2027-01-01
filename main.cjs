const { app, BrowserWindow, ipcMain, safeStorage, dialog, shell, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createBridge } = require('./bridge.cjs');
const { DEFAULTS, collaborate, buildRequest, ask, isLocal, isReady, listLocalModels, helper, installHelper, HELPER_MODEL } = require('./providers.cjs');
const { ensureWorkspace, activeProject, usageLedger, routeProviders, scopedFile } = require('./workspace.cjs');
const { registerFeatures } = require('./features.cjs');
const { registerUpdater } = require('./updater.cjs');
const { registerAccount } = require('./account.cjs');
const { WorkspaceStore } = require('./workspace-store.cjs');
const { JobQueue, queueSettings } = require('./job-queue.cjs');
const { createRunner } = require('./queue-runner.cjs');
let store;
const encryptedKeys = new Map();
const lockedKeys = new Map();

app.setName('Relay Room');
let win, state, features, queue, runner;
function queueChanged() { if (win && !win.isDestroyed()) win.webContents.send('queue-changed'); }
const instanceLock = app.requestSingleInstanceLock();
if (!instanceLock) app.quit();
app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
let bridge = null;
const attachments = new Map();
const defaultWorkflow = () => ({ folder: '', studioFile: '', steps: [
  { text: 'Define the task', done: false }, { text: 'Collaborate with the team', done: false },
  { text: 'Review in your editor', done: false }, { text: 'Share the result', done: false }
] });
const initial = () => ({
  providers: DEFAULTS.map(p => ({ ...p, enabled: !['custom','local'].includes(p.id), key: '', baseUrl: '' })),
  leadId: 'openai', review: true, instructions: '', sessions: [], workflow: defaultWorkflow()
});
function save(changes = {}) {
  const disk = { ...state, providers: state.providers.map(({ key, ...p }) => {
    let encryptedKey = lockedKeys.get(p.id) || '';
    if (key) {
      if (!encryptedKeys.has(key)) encryptedKeys.set(key, safeStorage.encryptString(key).toString('base64'));
      encryptedKey = encryptedKeys.get(key);
    }
    return { ...p, encryptedKey };
  }) };
  store.save(disk, changes);
}
function load() {
  state = initial();
  const directory = app.getPath('userData');
  try {
    store = new WorkspaceStore(directory);
    let disk = store.load();
    const legacy = path.join(directory, 'workspace.json');
    if (!disk && fs.existsSync(legacy)) {
      disk = JSON.parse(fs.readFileSync(legacy, 'utf8'));
      if (!Array.isArray(disk.providers) || !Array.isArray(disk.sessions)) throw new Error('Invalid legacy workspace.');
      // Commit the complete migration before using it. The original JSON stays untouched.
      ensureWorkspace(disk);
      store.save(disk, { allSessions:true });
    }
    if (disk) state = { ...state, ...disk, providers:disk.providers.map(({ encryptedKey, ...p }) => {
      let key = '';
      try { if (encryptedKey) { key = safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')); encryptedKeys.set(key, encryptedKey); } } catch { lockedKeys.set(p.id, encryptedKey); }
      return { ...p, key };
    }) };
    // Workspaces saved by older versions do not list newer providers.
    state.providers.push(...initial().providers.filter(d => !state.providers.some(p => p.id === d.id)));
    return true;
  } catch (e) {
    dialog.showErrorBox('Workspace could not be opened', 'Your existing data has been left in place. ' + e.message);
    return false;
  }
}
function publicState() {
  ensureWorkspace(state);
  return { ...state,
    jobs:(state.jobs || []).map(({ request, ...j }) => j),
    sessions:state.sessions.map(s => ({ ...s, turns:s.turns.map(({ _checkpoint, ...t }) => t) })),
    workspace2: features.publicWorkspace(), providers: state.providers.map(({ key, ...p }) => ({ ...p, hasKey: !!key, ready: isReady({ ...p, key }) })) };
}
function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 850, minHeight: 600, backgroundColor: '#f5f5f0',
    title: 'Relay Room', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}
function handle(name, fn) {
  ipcMain.handle(name, (event, ...args) => {
    if (!win || event.sender !== win.webContents) throw new Error('Invalid sender.');
    return fn(...args);
  });
}
if (instanceLock) app.whenReady().then(() => {
  if (!load()) { app.quit(); return; }
  ensureWorkspace(state);
  features = registerFeatures(handle, () => state, save, () => win);
  queue = new JobQueue(state, { execute:(...args) => runner(...args), save:() => save(), changed:queueChanged });
  runner = createRunner({ state, getQueue:() => queue, save, emit:event => {
    if (win && !win.isDestroyed()) win.webContents.send('progress', event);
  } });
  registerUpdater({ app, handle, getWin: () => win, isBusy: () => !!queue.running.size, dialog });
  registerAccount({ app, handle, getWin: () => win, safeStorage, shell });
  handle('state', publicState);
  handle('settings', settings => {
    if (queue.running.size) throw new Error('Hold running projects before changing provider settings.');
    // Extra local models are added and removed in Settings.
    const wanted = (settings.providers || []).filter(s => isLocal(s.id)).slice(0, 6);
    const kept = state.providers.filter(p => !isLocal(p.id) || p.id === 'local' || wanted.some(s => s.id === p.id));
    for (const s of wanted) if (!kept.some(p => p.id === s.id))
      kept.push({ ...DEFAULTS.find(d => d.id === 'local'), id: s.id, name: 'Local model ' + s.id.split('-')[1], key: '', baseUrl: '', enabled: false });
    const next = kept.map(p => {
      const s = settings.providers?.find(x => x.id === p.id);
      if (!s) return p;
      if (s.clearKey || (typeof s.key === 'string' && s.key.trim())) lockedKeys.delete(p.id);
      const key = s.clearKey ? '' : (typeof s.key === 'string' && s.key.trim() ? s.key.trim() : p.key);
      if (key && (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')))
        throw new Error('Secure key storage is unavailable on this device.');
      const model = String(s.model || '').trim().slice(0, 150);
      const baseUrl = String(s.baseUrl || '').trim().slice(0, 500);
      if ((p.id === 'custom' && s.enabled && key) || (isLocal(p.id) && s.enabled && model)) buildRequest({ ...p, key, model, baseUrl }, '', '');
      return { ...p, model, baseUrl, key, enabled: !!s.enabled };
    });
    state.providers = next;
    state.leadId = next.some(p => p.id === settings.leadId) ? settings.leadId : 'openai';
    state.review = !!settings.review;
    state.instructions = String(settings.instructions || '').slice(0, 4000);
    save();
    return publicState();
  });
  handle('new-session', () => {
    const session = { id: randomUUID(), projectId: activeProject(state).id, title: 'New conversation', created: new Date().toISOString(), turns: [] };
    state.sessions.unshift(session); save({ sessions:[{ id:session.id, newSession:true }] }); return publicState();
  });
  handle('delete-session', id => {
    if (queue.hasSession(id)) throw new Error('Cancel the pending task before deleting this conversation.');
    state.jobs = state.jobs.filter(j => j.sessionId !== id);
    state.sessions = state.sessions.filter(s => s.id !== id); save({ deleted:[id] }); return publicState();
  });
  handle('queue-action', ({ action, id }) => {
    const projectAction = ['hold-project','resume-project'].includes(action);
    if (projectAction && !state.workspace2.projects.some(p => p.id === id)) throw new Error('Project not found.');
    if (action === 'tokens-refreshed' && !state.providers.some(p => p.id === id)) throw new Error('Provider not found.');
    if (!['hold-project','resume-project','hold-all','resume-all','tokens-refreshed','cancel','retry','use-others'].includes(action)) throw new Error('Unknown queue action.');
    const job = action === 'cancel' ? state.jobs.find(j => j.id === id) : null;
    queue.action(action, id);
    if (job?.status === 'cancelled') {
      const session = state.sessions.find(v => v.id === job.sessionId);
      const index = session?.turns.findIndex(t => t.id === job.turnId);
      if (index >= 0) { delete session.turns[index]._checkpoint; save({ sessions:[{ id:session.id, fromTurn:index }] }); }
    }
    return publicState();
  });
  handle('queue-start-now', ({ id, providerId }) => {
    if (providerId && !state.providers.some(p => p.id === providerId && p.enabled && isReady(p)))
      throw new Error('Choose a connected provider.');
    queue.startNow(id, providerId); return publicState();
  });
  handle('queue-settings', value => {
    state.queueSettings = queueSettings(value); save(); queue.schedule(); queueChanged(); return publicState();
  });
  function enqueueTask({ sessionId, prompt, ids, demo, attachmentIds = [], taskId }) {
    const session = state.sessions.find(s => s.id === sessionId);
    if (!session || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 30000) throw new Error('Invalid conversation or prompt.');
    if (queue.hasSession(sessionId)) throw new Error('This conversation already has a pending task.');
    const p = state.workspace2.projects.find(x => x.id === session.projectId);
    if (!p) throw new Error('Project not found.');
    let providers = routeProviders(state.providers.filter(v => Array.isArray(ids) && ids.includes(v.id) && v.enabled && (demo || isReady(v))), prompt, p);
    if (state.queueSettings.economy === 'economy') providers = routeProviders(providers, prompt, { ...p, autoRoute:true });
    if (!providers.length) throw new Error('Select at least one configured provider.');
    if (state.jobs.filter(j => !['completed','failed','cancelled'].includes(j.status)).length >= 1000) throw new Error('The task queue is full.');
    const files = (Array.isArray(attachmentIds) ? attachmentIds : []).slice(0, 8).map(id => attachments.get(id)).filter(Boolean);
    const request = files.length ? JSON.stringify({ request:prompt.trim(), attachedFiles:files.map(({ name, text }) => ({ name, text })) }) : prompt.trim();
    const turn = { id:randomUUID(), prompt:prompt.trim(), files:files.map(f => f.name), routedTo:providers.map(v => v.id),
      targets:files.filter(f => f.target?.kind === 'studio').map(f => ({ ...f.target, text:f.text })), timeline:[],
      created:new Date().toISOString(), demo:!!demo, drafts:[], reviews:[], final:null };
    session.turns.push(turn);
    if (session.title === 'New conversation') session.title = prompt.trim().slice(0, 48);
    const job = queue.enqueue({ sessionId, projectId:p.id, turnId:turn.id, prompt:prompt.trim(), request,
      providerIds:providers.map(v => v.id), demo:!!demo, taskId });
    turn.jobId = job.id;
    save({ sessions:[{ id:sessionId, fromTurn:session.turns.length - 1 }] });
    queue.update(); queue.schedule();
    return publicState();
  }
  handle('run', enqueueTask);
  handle('queue-task', id => {
    const p = activeProject(state), task = p.tasks.find(t => t.id === id);
    if (!task) throw new Error('Task not found.');
    if (state.jobs.some(j => j.taskId === id && ['queued','running','waiting'].includes(j.status)))
      throw new Error('This task is already in the queue.');
    const connected = state.providers.filter(v => v.enabled && isReady(v));
    if (!connected.length) throw new Error('Connect a provider before queuing a task.');
    if (state.jobs.filter(j => !['completed','failed','cancelled'].includes(j.status)).length >= 1000) throw new Error('The task queue is full.');
    const session = { id:randomUUID(), projectId:p.id, title:'New conversation', created:new Date().toISOString(), turns:[] };
    state.sessions.unshift(session);
    save({ sessions:[{ id:session.id, newSession:true }] });
    const ids = connected.some(v => v.id === task.assignee) ? [task.assignee] : connected.map(v => v.id);
    enqueueTask({ sessionId:session.id, prompt:'Complete this project task: ' + task.text, ids, demo:false, taskId:id });
    task.status = 'In progress'; save(); return publicState();
  });
  handle('export', async id => {
    const s = state.sessions.find(x => x.id === id);
    if (!s) throw new Error('Conversation not found.');
    const result = await dialog.showSaveDialog(win, { title: 'Export conversation', defaultPath: 'relay-conversation.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (result.canceled) return false;
    const lines = ['# ' + s.title];
    for (const t of s.turns) {
      lines.push('## User', t.prompt);
      for (const [label, entries] of [['Drafts', t.drafts], ['Reviews', t.reviews]]) {
        if (entries?.length) lines.push('## ' + label, ...entries.map(e => '### ' + (state.providers.find(p => p.id === e.providerId)?.name || e.providerId) + '\n' + (e.text || e.error)));
      }
      if (t.final) lines.push('## Synthesis', t.final.text);
      if (t.error) lines.push('Run note: ' + t.error);
      if (t.demo) lines.push('Simulated demo run.');
    }
    fs.writeFileSync(result.filePath, lines.join('\n\n'), 'utf8'); return true;
  });
  handle('local-models', baseUrl => listLocalModels(String(baseUrl || '').trim()));
  handle('helper', ({ mode, text }) => helper(mode, text));
  handle('helper-status', async () => {
    try { return { running: true, installed: (await listLocalModels('')).includes(HELPER_MODEL), model: HELPER_MODEL }; }
    catch { return { running: false, installed: false, model: HELPER_MODEL }; }
  });
  handle('helper-install', () => installHelper(message => win?.webContents.send('progress', { setup: message })));
  handle('ollama-page', () => shell.openExternal('https://ollama.com/download'));
  handle('docs', id => {
    const urls = { openai: 'https://platform.openai.com/api-keys', anthropic: 'https://console.anthropic.com/settings/keys', gemini: 'https://aistudio.google.com/apikey' };
    if (urls[id]) return shell.openExternal(urls[id]);
  });
  handle('pick-context', async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Attach project files to the next message', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Text and source files', extensions: ['txt','md','js','ts','jsx','tsx','json','lua','luau','py','cs','html','css','xml','rbxmx','yaml','yml','toml','sql','cpp','h'] }] });
    if (result.canceled) return [];
    const selected = [];
    let total = 0;
    for (const file of result.filePaths.slice(0, 8)) {
      const ext = path.extname(file).toLowerCase();
      if (!['.txt','.md','.js','.ts','.jsx','.tsx','.json','.lua','.luau','.py','.cs','.html','.css','.xml','.rbxmx','.yaml','.yml','.toml','.sql','.cpp','.h'].includes(ext))
        throw new Error('Choose a supported text or source file.');
      const stat = fs.statSync(file);
      total += stat.size;
      if (!stat.isFile() || total > 80000) throw new Error('Choose text files totaling 80 KB or less.');
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('\0')) throw new Error('Binary files cannot be attached.');
      const id = randomUUID(), name = path.basename(file);
      attachments.set(id, { name, text: content }); selected.push({ id, name });
    }
    return selected;
  });
  handle('release-context', ids => { if (Array.isArray(ids)) ids.forEach(id => attachments.delete(id)); });
  handle('editor-context', ({ file, text }) => {
    const resolved = scopedFile(activeProject(state).root, file);
    if (typeof text !== 'string' || Buffer.byteLength(text) > 80000) throw new Error('Buffer exceeds 80 KB.');
    const id = randomUUID(), name = path.basename(resolved);
    attachments.set(id, { name, text }); return { id, name };
  });
  handle('bridge', async action => {
    if (action === 'status') return !!bridge;
    if (action === 'stop') {
      bridge?.server.close(); bridge = null; return false;
    }
    if (action === 'copy') {
      if (!bridge) throw new Error('Enable the bridge first.');
      await clipboard.writeText(bridge.token); return true;
    }
    if (action !== 'start') throw new Error('Unknown bridge action.');
    if (bridge) return true;
    const b = createBridge(file => {
      if (attachments.size >= 32) throw new Error('Too many pending attachments');
      const id = randomUUID(); attachments.set(id, file);
      if (win && !win.isDestroyed()) win.webContents.send('bridge-context', { id, name: file.name });
    }, {
      changes: ({ path: target }) => activeProject(state).changes.filter(c => c.target === 'studio' && c.status === 'Approved' && c.file === target)
        .map(({ id, before, after }) => ({ id, before, after })),
      acknowledge: ({ id }) => {
        const c = activeProject(state).changes.find(c => c.id === id && c.target === 'studio' && c.status === 'Approved');
        if (!c) return false;
        c.status = 'Applied'; save(); win?.webContents.send('workspace-changed'); return true;
      }
    });
    await new Promise((resolve, reject) => {
      b.server.once('error', () => reject(new Error('Could not open the local bridge port 32147.')));
      b.server.listen(32147, '127.0.0.1', resolve);
    });
    bridge = b; return true;
  });
  handle('workflow', async ({ action, steps } = {}) => {
    state.workflow ||= defaultWorkflow();
    const w = state.workflow;
    if (action === 'folder') {
      const r = await dialog.showOpenDialog(win, { title: 'Choose a project folder', properties: ['openDirectory'] });
      if (!r.canceled) w.folder = r.filePaths[0];
    } else if (action === 'studio') {
      const r = await dialog.showOpenDialog(win, { title: 'Choose a Roblox Studio project', properties: ['openFile'], filters: [{ name: 'Roblox projects', extensions: ['rbxl','rbxlx','rbxm','rbxmx'] }] });
      if (!r.canceled) w.studioFile = r.filePaths[0];
    } else if (action === 'steps' && Array.isArray(steps)) {
      w.steps = steps.slice(0, 20).filter(s => typeof s.text === 'string' && s.text.trim()).map(s => ({ text: s.text.trim().slice(0, 100), done: !!s.done }));
    } else throw new Error('Unknown workflow action.');
    save(); return publicState();
  });
  handle('launch-tool', async tool => {
    const w = state.workflow || defaultWorkflow();
    let exe, args;
    if (tool === 'vscode') {
      if (!w.folder || !fs.existsSync(w.folder)) throw new Error('Choose an existing project folder first.');
      const candidates = [
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
        path.join(process.env.ProgramFiles || '', 'Microsoft VS Code', 'Code.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code Insiders', 'Code - Insiders.exe')
      ];
      exe = candidates.find(f => fs.existsSync(f)); args = [w.folder];
      if (!exe) throw new Error('VS Code was not found in the standard install locations.');
    } else if (tool === 'studio') {
      if (!w.studioFile || !fs.existsSync(w.studioFile)) throw new Error('Choose an existing Roblox project first.');
      const root = path.join(process.env.LOCALAPPDATA || '', 'Roblox', 'Versions');
      if (fs.existsSync(root)) {
        const candidates = fs.readdirSync(root).map(d => path.join(root, d, 'RobloxStudioBeta.exe')).filter(f => fs.existsSync(f));
        candidates.sort((a,b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
        exe = candidates[0];
      }
      if (!exe) {
        const error = await shell.openPath(w.studioFile);
        if (error) throw new Error('Roblox Studio was not found. Install it or associate the project file with Studio.');
        return;
      }
      args = [w.studioFile];
    } else throw new Error('Unknown tool.');
    await new Promise((resolve, reject) => {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.once('error', () => reject(new Error('Could not launch the application.')));
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  });
  handle('outlook-draft', async (id, index) => {
    const s = state.sessions.find(x => x.id === id);
    const answer = (Number.isInteger(index) ? s?.turns?.[index] : s?.turns?.findLast(t => t.final))?.final?.text;
    if (!answer) throw new Error('Select a conversation with a synthesis first.');
    if (answer.length > 5000) throw new Error('This answer is too long for an email link. Export the chat and attach it manually.');
    await shell.openExternal('mailto:?subject=' + encodeURIComponent(s.title) + '&body=' + encodeURIComponent(answer));
  });
  handle('save-code', async ({ sessionId, turnIndex, blockIndex }) => {
    const answer = state.sessions.find(s => s.id === sessionId)?.turns[turnIndex]?.final?.text;
    if (!answer) throw new Error('No synthesis found.');
    const blocks = answer.split(String.fromCharCode(96).repeat(3));
    const block = blocks[blockIndex * 2 + 1];
    if (block === undefined) throw new Error('Code block not found.');
    const newline = block.indexOf('\n');
    const lang = newline < 0 ? '' : block.slice(0, newline).trim().toLowerCase();
    const code = newline < 0 ? block : block.slice(newline + 1);
    const ext = ({ lua:'lua', luau:'luau', javascript:'js', typescript:'ts', python:'py', csharp:'cs', json:'json', html:'html', css:'css' })[lang] || 'txt';
    const r = await dialog.showSaveDialog(win, { title: 'Save code block', defaultPath: 'team-code.' + ext });
    if (r.canceled) return false;
    fs.writeFileSync(r.filePath, code, 'utf8'); return true;
  });
  createWindow();
  queue.schedule();
});
app.on('will-quit', () => { store?.close(); });
app.on('before-quit', () => { queue?.stop(); });
app.on('window-all-closed', () => { queue?.stop(); bridge?.server.close(); app.quit(); });
