'use strict';

// Builds the sidebar HTML. Pure, so it can be unit tested without VS Code.

const crypto = require('crypto');
const { AGENTS, normalizeAgent } = require('./agents');

const ACTIONS = [
  ['openAgent', 'Open agent'],
  ['startRepl', 'Start REPL'],
  ['debug', 'Debug (REPL + app + connect)'],
  ['verify', 'Run bb verify'],
  ['initProject', 'Initialize project'],
  ['newSpec', 'New feature spec'],
  ['addReplTarget', 'Add REPL target'],
  ['removeReplTarget', 'Remove REPL target'],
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
        `<li class="${c.ok ? 'ok' : c.idle ? 'idle' : 'bad'}"><span class="mark">${
          c.ok ? 'ready' : c.idle ? 'off' : 'missing'
        }</span> ${escapeHtml(
          c.label
        )}${c.hint ? `<div class="hint">${escapeHtml(c.hint)}</div>` : ''}</li>`
    )
    .join('');

  // The buttons follow the project's state, and the next step leads:
  //   not initialized       -> Initialize project only
  //   initialized, local    -> Reopen in container
  //   inside the container  -> Open agent, with Rebuild container last
  // Initialize stays in the Command Palette, where it can restore deleted files.
  let actions;
  let primary;
  if (!status.initialized) {
    // Prerequisites first when something is missing; the toolchain itself is
    // checked inside the container.
    actions = status.prereqsOk === false
      ? [['checkPrerequisites', 'Check prerequisites'], ['initProject', 'Initialize project']]
      : [['initProject', 'Initialize project'], ['checkPrerequisites', 'Check prerequisites']];
    primary = actions[0][0];
  } else if (status.outdated) {
    // An older template: updating comes before anything else.
    const rest = ACTIONS.filter(([id]) => id !== 'initProject');
    actions = status.inContainer
      ? [['updateProject', 'Update project files'], ...rest, ['rebuildContainer', 'Rebuild container']]
      : [['updateProject', 'Update project files'], ['reopenInContainer', 'Reopen in container'], ...rest];
    primary = 'updateProject';
  } else if (status.inContainer) {
    actions = [...ACTIONS.filter(([id]) => id !== 'initProject'), ['rebuildContainer', 'Rebuild container']];
    primary = 'openAgent';
  } else {
    actions = [
      ['reopenInContainer', 'Reopen in container'],
      ['checkPrerequisites', 'Check prerequisites'],
      ...ACTIONS.filter(([id]) => id !== 'initProject'),
    ];
    primary = status.prereqsOk === false ? 'checkPrerequisites' : 'reopenInContainer';
  }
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
  .idle .mark { color: var(--vscode-descriptionForeground); }
  .hint { font-size: 11px; opacity: .7; margin-left: 56px; }
  .version { font-size: 11px; opacity: .55; margin-top: 18px; }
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
  ${status.version ? `<div class="version">${escapeHtml(status.version)}</div>` : ''}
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
