const { randomUUID } = require('node:crypto');
const SERVICES = ['github','drive','figma','notion','linear'];
function validateConfig(service, token, target) {
  if (!SERVICES.includes(service) || !token || token.length > 4000) throw new Error('Enter a valid access token.');
  if (service === 'github' && !/^[\w.-]+\/[\w.-]+$/.test(target)) throw new Error('Enter owner/repository.');
  if (service === 'figma' && !/^[a-zA-Z0-9_-]+$/.test(target)) throw new Error('Enter a Figma file key.');
  if (['notion','linear'].includes(service) && !/^[a-f0-9-]{32,36}$/i.test(target)) throw new Error('Enter a valid page or team ID.');
  if (service === 'drive' && target && !/^[a-zA-Z0-9_-]+$/.test(target)) throw new Error('Enter a Drive folder ID.');
}
async function execute(service, config, title, text, fetcher = fetch) {
  const { token, target } = config;
  validateConfig(service, token, target || '');
  let url, method = 'POST', headers = { 'Content-Type': 'application/json' }, body;
  title = String(title || 'Relay Room draft').slice(0, 100); text = String(text || '').slice(0, 20000);
  if (service === 'github') {
    url = 'https://api.github.com/repos/' + target + '/issues';
    headers.Authorization = 'Bearer ' + token; headers.Accept = 'application/vnd.github+json'; headers['User-Agent'] = 'Relay-Room';
    body = JSON.stringify({ title, body: text });
  } else if (service === 'linear') {
    url = 'https://api.linear.app/graphql'; headers.Authorization = token;
    body = JSON.stringify({ query: 'mutation CreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { url } } }',
      variables: { input: { teamId: target, title, description: text } } });
  } else if (service === 'notion') {
    url = 'https://api.notion.com/v1/pages'; headers.Authorization = 'Bearer ' + token; headers['Notion-Version'] = '2022-06-28';
    const chunks = text.match(/[\s\S]{1,1800}/g) || [];
    body = JSON.stringify({ parent: { page_id: target }, properties: { title: { type: 'title', title: [{ type: 'text', text: { content: title } }] } },
      children: chunks.map(content => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content } }] } })) });
  } else if (service === 'figma') {
    url = 'https://api.figma.com/v1/files/' + target + '?depth=3'; method = 'GET'; headers['X-Figma-Token'] = token;
  } else if (service === 'drive') {
    url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink';
    headers.Authorization = 'Bearer ' + token;
    const boundary = 'relay_' + randomUUID();
    headers['Content-Type'] = 'multipart/related; boundary=' + boundary;
    const meta = { name: title + '.txt', mimeType: 'text/plain', ...(target ? { parents: [target] } : {}) };
    body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
      '\r\n--' + boundary + '\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + text + '\r\n--' + boundary + '--';
  }
  const response = await fetcher(url, { method, headers, body, redirect: 'error' });
  if (!response.ok) throw new Error('Service returned HTTP ' + response.status + '. Check the token, target and permissions.');
  const result = await response.json();
  if (result.errors || result.data?.issueCreate?.success === false) throw new Error('The service rejected the operation. Check the target and permissions.');
  if (service === 'figma') {
    const lines = [];
    const walk = (node, depth) => {
      if (!node || lines.length >= 250) return;
      lines.push('  '.repeat(depth) + node.type + ' · ' + node.name);
      (node.children || []).forEach(child => walk(child, depth + 1));
    };
    walk(result.document, 0);
    return { summary: result.name + '\n' + lines.join('\n') };
  }
  return { url: result.html_url || result.url || result.webViewLink || result.data?.issueCreate?.issue?.url || '' };
}
module.exports = { SERVICES, validateConfig, execute };
