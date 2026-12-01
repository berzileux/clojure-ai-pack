'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { pickClaudeCommand, geminiCommand, normalizeAgent } = require('../src/lib/agents');
const { render, escapeHtml } = require('../src/lib/panel-html');

test('pickClaudeCommand prefers known ids', () => {
  const cmds = ['editor.action.format', 'claude-vscode.editor.open', 'claude-vscode.sidebar.open'];
  assert.strictEqual(pickClaudeCommand(cmds), 'claude-vscode.sidebar.open');
});

test('pickClaudeCommand falls back to any claude open/focus command', () => {
  assert.strictEqual(
    pickClaudeCommand(['claude-code.newChat', 'claude-code.openPanel']),
    'claude-code.openPanel'
  );
  assert.strictEqual(pickClaudeCommand(['calva.jackIn']), null);
});

test('geminiCommand', () => {
  assert.strictEqual(geminiCommand(''), 'gemini');
  assert.strictEqual(geminiCommand(undefined), 'gemini');
  assert.strictEqual(geminiCommand('gemini-2.5-pro'), 'gemini -m gemini-2.5-pro');
});

test('geminiCommand rejects anything that could inject shell syntax', () => {
  for (const bad of ['x; rm -rf ~', '$(id)', 'a b', '`whoami`', 'm&&ls']) {
    assert.throws(() => geminiCommand(bad), /invalid model name/);
  }
});

test('normalizeAgent', () => {
  assert.strictEqual(normalizeAgent('gemini'), 'gemini');
  assert.strictEqual(normalizeAgent('openai'), 'claude');
  assert.strictEqual(normalizeAgent('__proto__'), 'claude');
});

const baseStatus = {
  initialized: true,
  agent: 'gemini',
  geminiKeySet: false,
  claudeInstalled: true,
  checks: [{ ok: false, label: '<b>Gemini CLI</b>', hint: 'npm i' }],
};

test('render escapes labels and sets a nonce CSP', () => {
  const html = render(baseStatus, 'vscode-resource:');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
  assert.ok(!html.includes('<b>Gemini CLI</b>'));
  assert.ok(html.includes('&lt;b&gt;Gemini CLI&lt;/b&gt;'));
});

test('render shows the right agent controls', () => {
  const gemini = render(baseStatus, 'x');
  assert.match(gemini, /value="gemini" checked/);
  assert.match(gemini, /data-cmd="setGeminiKey">Set Gemini API key/);
  assert.ok(!gemini.includes('clearGeminiKey'));

  const claude = render({ ...baseStatus, agent: 'claude', claudeInstalled: false }, 'x');
  assert.match(claude, /value="claude" checked/);
  assert.match(claude, /data-cmd="installAgent"/);
});

test('escapeHtml', () => {
  assert.strictEqual(escapeHtml('"<&>'), '&quot;&lt;&amp;&gt;');
});

test('render leads with Reopen in container outside, Open agent inside', () => {
  const outside = render({ ...baseStatus, agent: 'claude', inContainer: false }, 'x');
  assert.match(outside, /data-cmd="reopenInContainer" class="primary">Reopen in container/);
  assert.ok(outside.indexOf('reopenInContainer') < outside.indexOf('data-cmd="openAgent"'));
  assert.ok(!outside.includes('rebuildContainer'));

  const inside = render({ ...baseStatus, agent: 'claude', inContainer: true }, 'x');
  assert.match(inside, /data-cmd="openAgent" class="primary"/);
  assert.match(inside, /data-cmd="rebuildContainer">Rebuild container/);
  assert.ok(!inside.includes('reopenInContainer'));
});

test('before Initialize, Initialize project is the only action', () => {
  const html = render({ ...baseStatus, agent: 'claude', initialized: false, inContainer: false }, 'x');
  assert.match(html, /data-cmd="initProject" class="primary">Initialize project/);
  for (const hidden of ['doctor', 'openAgent', 'startRepl', 'verify', 'reopenInContainer', 'addMcpServer']) {
    assert.ok(!html.includes(`data-cmd="${hidden}"`), hidden);
  }
});

test('after Initialize, the Initialize button is gone', () => {
  for (const inContainer of [true, false]) {
    const html = render({ ...baseStatus, agent: 'claude', initialized: true, inContainer }, 'x');
    assert.ok(!html.includes('data-cmd="initProject"'));
  }
});

test('render shows the version footer', () => {
  const html = render({ ...baseStatus, version: 'berzileux.clojure-ai-pack 1.2.3' }, 'x');
  assert.match(html, /<div class="version">berzileux\.clojure-ai-pack 1\.2\.3<\/div>/);
});

test('an outdated project leads with Update project files', () => {
  for (const inContainer of [true, false]) {
    const html = render({ ...baseStatus, agent: 'claude', initialized: true, outdated: true, inContainer }, 'x');
    assert.match(html, /data-cmd="updateProject" class="primary">Update project files/);
  }
  const current = render({ ...baseStatus, agent: 'claude', initialized: true, outdated: false, inContainer: true }, 'x');
  assert.ok(!current.includes('updateProject'));
});

test('missing prerequisites put Check prerequisites first; otherwise Initialize leads', () => {
  let html = render({ ...baseStatus, agent: 'claude', initialized: false, inContainer: false, prereqsOk: false }, 'x');
  assert.match(html, /data-cmd="checkPrerequisites" class="primary">Check prerequisites/);
  html = render({ ...baseStatus, agent: 'claude', initialized: false, inContainer: false, prereqsOk: true }, 'x');
  assert.match(html, /data-cmd="initProject" class="primary">Initialize project/);
  assert.match(html, /data-cmd="checkPrerequisites"/);
  html = render({ ...baseStatus, agent: 'claude', initialized: true, inContainer: false, prereqsOk: false }, 'x');
  assert.match(html, /data-cmd="checkPrerequisites" class="primary"/);
});
