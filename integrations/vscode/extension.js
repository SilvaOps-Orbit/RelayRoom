const vscode = require('vscode');
const http = require('node:http');
const path = require('node:path');
function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand('relayRoom.pair', async () => {
    const token = await vscode.window.showInputBox({ prompt: 'Paste the temporary token copied from Relay Room', password: true, ignoreFocusOut: true });
    if (!token) return;
    if (!/^[a-f0-9]{64}$/.test(token.trim())) return vscode.window.showErrorMessage('Invalid Relay Room token.');
    await context.secrets.store('relayRoom.token', token.trim());
    vscode.window.showInformationMessage('Relay Room paired. Enable the bridge in Relay Room before sending.');
  }));
  context.subscriptions.push(vscode.commands.registerCommand('relayRoom.send', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) return vscode.window.showWarningMessage('Select code to send first.');
    const token = await context.secrets.get('relayRoom.token');
    if (!token) return vscode.window.showWarningMessage('Run Relay Room: Pair Local Bridge first.');
    const text = editor.document.getText(editor.selection);
    if (Buffer.byteLength(text) > 80000) return vscode.window.showWarningMessage('Select at most 80 KB of code.');
    const body = JSON.stringify({ name: path.basename(editor.document.fileName), text });
    try {
      await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: 32147, path: '/context', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Relay-Token': token, 'Content-Length': Buffer.byteLength(body) }, timeout: 5000 }, res => {
          res.resume(); res.on('end', () => res.statusCode === 200 ? resolve() : reject(new Error('Bridge rejected the request. Pair again if Relay Room restarted.')));
        });
        req.on('timeout', () => req.destroy(new Error('Bridge timed out.')));
        req.on('error', reject); req.end(body);
      });
      vscode.window.showInformationMessage('Selection added to Relay Room.');
    } catch (e) { vscode.window.showErrorMessage('Relay Room: ' + e.message); }
  }));
}
module.exports = { activate };
