const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('relay', {
  state: () => ipcRenderer.invoke('state'),
  queueTask: id => ipcRenderer.invoke('queue-task', id),
  queueStartNow: args => ipcRenderer.invoke('queue-start-now', args),
  queueAction: args => ipcRenderer.invoke('queue-action', args),
  queueSettings: args => ipcRenderer.invoke('queue-settings', args),
  settings: s => ipcRenderer.invoke('settings', s),
  newSession: () => ipcRenderer.invoke('new-session'),
  deleteSession: id => ipcRenderer.invoke('delete-session', id),
  run: args => ipcRenderer.invoke('run', args),
  cancel: () => ipcRenderer.invoke('cancel'),
  export: id => ipcRenderer.invoke('export', id),
  localModels: url => ipcRenderer.invoke('local-models', url),
  helper: args => ipcRenderer.invoke('helper', args),
  helperStatus: () => ipcRenderer.invoke('helper-status'),
  helperInstall: () => ipcRenderer.invoke('helper-install'),
  ollamaPage: () => ipcRenderer.invoke('ollama-page'),
  docs: id => ipcRenderer.invoke('docs', id),
  pickContext: () => ipcRenderer.invoke('pick-context'),
  releaseContext: ids => ipcRenderer.invoke('release-context', ids),
  workflow: args => ipcRenderer.invoke('workflow', args),
  launch: tool => ipcRenderer.invoke('launch-tool', tool),
  outlook: (id, index) => ipcRenderer.invoke('outlook-draft', id, index),
  saveCode: args => ipcRenderer.invoke('save-code', args),
  bridge: action => ipcRenderer.invoke('bridge', action),
  feature: (action, data) => ipcRenderer.invoke('workspace-feature', { action, data }),
  terminal: args => ipcRenderer.invoke('terminal', args),
  handoff: args => ipcRenderer.invoke('handoff', args),
  service: args => ipcRenderer.invoke('service-api', args),
  backup: () => ipcRenderer.invoke('backup'),
  restore: () => ipcRenderer.invoke('restore-project'),
  explore: args => ipcRenderer.invoke('explore', args),
  pickEditFile: () => ipcRenderer.invoke('pick-edit-file'),
  editorContext: args => ipcRenderer.invoke('editor-context', args),
  updates: {
    status: () => ipcRenderer.invoke('update-status'),
    configure: config => ipcRenderer.invoke('update-configure', config),
    check: () => ipcRenderer.invoke('update-check'),
    install: () => ipcRenderer.invoke('update-install'),
    onStatus: fn => {
      const listener = (_, data) => fn(data);
      ipcRenderer.on('update-status', listener);
      return () => ipcRenderer.removeListener('update-status', listener);
    }
  },
  account: {
    status: () => ipcRenderer.invoke('account-status'),
    welcomed: () => ipcRenderer.invoke('account-welcomed'),
    configure: data => ipcRenderer.invoke('account-configure', data),
    branding: data => ipcRenderer.invoke('account-branding', data),
    link: field => ipcRenderer.invoke('account-link', field),
    password: data => ipcRenderer.invoke('account-password', data),
    oauth: provider => ipcRenderer.invoke('account-oauth', provider),
    cancel: () => ipcRenderer.invoke('account-cancel'),
    signout: () => ipcRenderer.invoke('account-signout'),
    onStatus: fn => {
      const listener = (_, data) => fn(data);
      ipcRenderer.on('account-status', listener);
      return () => ipcRenderer.removeListener('account-status', listener);
    }
  },
  onEvent: (channel, fn) => {
    if (!['terminal-output','workspace-changed','queue-changed'].includes(channel)) throw new Error('Invalid event');
    const listener = (_, data) => fn(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onBridgeContext: fn => {
    const listener = (_, file) => fn(file);
    ipcRenderer.on('bridge-context', listener);
    return () => ipcRenderer.removeListener('bridge-context', listener);
  },
  progress: fn => {
    const listener = (_, event) => fn(event);
    ipcRenderer.on('progress', listener);
    return () => ipcRenderer.removeListener('progress', listener);
  }
});
