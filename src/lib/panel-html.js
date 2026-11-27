'use strict';

// Builds the sidebar HTML. Pure, so it can be unit tested without VS Code.

const crypto = require('crypto');
const { AGENTS, normalizeAgent } = require('./agents');

const ACTIONS = [
  ['openAgent', 'Open agent'],
  ['startRepl', 'Start REPL'],
  ['verify', 'Run bb verify'],
  ['initProject', 'Initialize project'],
  ['newSpec', 'New feature spec'],
  ['addMcpServer', 'Add MCP server'],
  ['removeMcpServer', 'Remove MCP server'],
  ['doctor', 'Check toolchain'],
];

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function render(status, cspSource) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const agent = normalizeAgent(status.agent);

  const options = Object.values(AGENTS)
    .map(
      (a) =>
        `<label class="opt"><input type="radio" name="agent" value="${a.id}"${
          a.id === agent ? ' checked' : ''
        }> ${escapeHtml(a.label)}</label>`
    )
    .join('');

  const rows = status.checks
    .map(
      (c) =>
        `<li class="${c.ok ? 'ok' : 'bad'}"><span class="mark">${c.ok ? 'ready' : 'missing'}</span> ${escapeHtml(
          c.label
        )}${c.hint ? `<div class="hint">${escapeHtml(c.hint)}</div>` : ''}</li>`
    )
    .join('');

  // Outside the container the next step is to reopen in it, so that button
  // leads. Inside, the agent leads and rebuild sits at the end.
  const containerAction = status.inContainer
    ? ['rebuildContainer', 'Rebuild container']
    : ['reopenInContainer', 'Reopen in container'];
  const actions = status.inContainer
    ? [...ACTIONS, containerAction]
    : [containerAction, ...ACTIONS];
  const primary = status.inContainer ? 'openAgent' : 'reopenInContainer';
  const buttons = actions
    .map(
      ([id, label]) =>
        `<button data-cmd="${id}"${id === primary ? ' class="primary"' : ''}>${escapeHtml(label)}</button>`
    )
    .join('');

  const agentButtons =
    agent === 'gemini'
      ? `<button data-cmd="setGeminiKey">${status.geminiKeySet ? 'Replace' : 'Set'} Gemini API key</button>` +
        (status.geminiKeySet ? '<button data-cmd="clearGeminiKey">Remove Gemini API key</button>' : '')
      : status.claudeInstalled
        ? ''
        : '<button data-cmd="installAgent">Install Claude Code extension</button>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); padding: 8px 12px; }
  h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; opacity: .7; margin: 16px 0 6px; }
  .opt { display: block; padding: 3px 0; cursor: pointer; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { padding: 3px 0; }
  .mark { display: inline-block; min-width: 52px; font-size: 11px; opacity: .8; }
  .ok .mark { color: var(--vscode-testing-iconPassed); }
  .bad .mark { color: var(--vscode-testing-iconFailed); }
  .hint { font-size: 11px; opacity: .7; margin-left: 56px; }
  button { display: block; width: 100%; margin: 4px 0; padding: 5px; border: none; cursor: pointer;
           color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button:hover { opacity: .9; }
</style>
</head>
<body>
  <h3>Agent</h3>
  ${options}
  ${agentButtons}
  <h3>Status</h3>
  <ul>${rows}</ul>
  <h3>Actions</h3>
  ${buttons}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.querySelectorAll('input[name=agent]').forEach((el) =>
    el.addEventListener('change', () => vscode.postMessage({ type: 'selectAgent', agent: el.value })));
  document.querySelectorAll('button[data-cmd]').forEach((el) =>
    el.addEventListener('click', () => vscode.postMessage({ type: 'run', command: el.dataset.cmd })));
</script>
</body>
</html>`;
}

module.exports = { ACTIONS, render, escapeHtml };
