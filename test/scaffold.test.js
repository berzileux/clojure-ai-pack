'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { copyTree, render, targetName, toSlug } = require('../src/lib/scaffold');

const TEMPLATES = path.join(__dirname, '..', 'templates');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));
}

const vars = { 'project-name': 'my-app', 'ns-root': 'my-app', 'ns-path': 'my_app', 'pack-version': '9.9.9' };

test('targetName maps leading underscore to dot', () => {
  assert.strictEqual(targetName('_claude'), '.claude');
  assert.strictEqual(targetName('deps.edn'), 'deps.edn');
});

test('render replaces known keys and leaves unknown ones', () => {
  assert.strictEqual(render('{{a}}-{{b}}', { a: 'x' }), 'x-{{b}}');
});

test('toSlug', () => {
  assert.strictEqual(toSlug('Donor CSV Import!'), 'donor-csv-import');
  assert.strictEqual(toSlug('  Café  '), 'cafe');
  assert.strictEqual(toSlug('***'), '');
});

test('project template renders paths, dotfiles and namespaces', () => {
  const dest = tmpDir();
  const result = copyTree(path.join(TEMPLATES, 'project'), dest, vars);

  for (const f of [
    '.claude/settings.json',
    '.claude/hooks/kondo-lint.bb',
    '.mcp.json',
    '.devcontainer/devcontainer.json',
    '.devcontainer/post-create.sh',
    '.vscode/settings.json',
    '.gitignore',
    '.editorconfig',
    'AGENTS.md',
    'CLAUDE.md',
    'deps.edn',
    'bb.edn',
    'src/my_app/core.clj',
    'test/my_app/core_test.clj',
    'dev/user.clj',
    '.gemini/settings.json',
    '.gemini/hooks/paren-repair.bb',
  ]) {
    assert.ok(fs.existsSync(path.join(dest, f)), `missing ${f}`);
  }
  assert.strictEqual(result.skipped.length, 0);

  const core = fs.readFileSync(path.join(dest, 'src/my_app/core.clj'), 'utf8');
  assert.match(core, /^\(ns my-app\.core/);
  const testNs = fs.readFileSync(path.join(dest, 'test/my_app/core_test.clj'), 'utf8');
  assert.match(testNs, /\[my-app\.core :as core\]/);

  const leftover = result.created
    .map((f) => fs.readFileSync(path.join(dest, f), 'utf8'))
    .filter((t) => /\{\{[a-z-]+\}\}/.test(t));
  assert.deepStrictEqual(leftover, [], 'unrendered placeholders');

  const mode = fs.statSync(path.join(dest, '.devcontainer/post-create.sh')).mode;
  assert.ok(mode & 0o100, 'post-create.sh should be executable');
});

test('JSON templates parse after rendering', () => {
  const dest = tmpDir();
  copyTree(path.join(TEMPLATES, 'project'), dest, vars);
  for (const f of [
    '.claude/settings.json',
    '.mcp.json',
    '.devcontainer/devcontainer.json',
    '.vscode/settings.json',
    '.vscode/extensions.json',
    '.gemini/settings.json',
  ]) {
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(dest, f), 'utf8')), f);
  }
});

test('clojure-mcp starts the project REPL alias in both agent configs', () => {
  const dest = tmpDir();
  copyTree(path.join(TEMPLATES, 'project'), dest, vars);
  for (const f of ['.mcp.json', '.gemini/settings.json']) {
    const args = JSON.parse(fs.readFileSync(path.join(dest, f), 'utf8')).mcpServers['clojure-mcp'].args;
    assert.deepStrictEqual(args.slice(0, 4), ['-Tmcp', 'start', ':config-profile', ':repl']);
    assert.strictEqual(args[args.indexOf(':start-nrepl-cmd') + 1], '["clojure" "-M:nrepl"]');
  }
});

test('existing files are never overwritten', () => {
  const dest = tmpDir();
  fs.writeFileSync(path.join(dest, 'deps.edn'), 'MINE');
  const result = copyTree(path.join(TEMPLATES, 'project'), dest, vars);
  assert.strictEqual(fs.readFileSync(path.join(dest, 'deps.edn'), 'utf8'), 'MINE');
  assert.deepStrictEqual(result.skipped, ['deps.edn']);
});

test('spec template renders the title', () => {
  const dest = tmpDir();
  copyTree(path.join(TEMPLATES, 'spec'), dest, {
    'feature-title': 'Donor import',
    'feature-slug': 'donor-import',
  });
  const req = fs.readFileSync(path.join(dest, 'requirements.md'), 'utf8');
  assert.match(req, /^# Requirements: Donor import/);
});

test('Calva jack-in uses an alias without :main-opts', () => {
  const dest = tmpDir();
  copyTree(path.join(TEMPLATES, 'project'), dest, vars);
  const settings = JSON.parse(fs.readFileSync(path.join(dest, '.vscode/settings.json'), 'utf8'));
  const seq = settings['calva.replConnectSequences'][0];
  assert.deepStrictEqual(seq.menuSelections.cljAliases, ['dev']);
  assert.strictEqual(seq.autoSelectForJackIn, true);
  const deps = fs.readFileSync(path.join(dest, 'deps.edn'), 'utf8');
  const devAlias = deps.slice(deps.indexOf(':dev {'), deps.indexOf(';; clojure -X:test'));
  assert.ok(devAlias.includes(':extra-paths ["dev" "test"]'));
  assert.ok(!devAlias.includes(':main-opts'), ':dev must not run a main');
});

test('Initialize records the pack version', () => {
  const dest = tmpDir();
  copyTree(path.join(TEMPLATES, 'project'), dest, vars);
  assert.strictEqual(fs.readFileSync(path.join(dest, '.clojure-ai', 'version'), 'utf8'), '9.9.9\n');
});

test('makeExecutable reports a refused chmod instead of throwing', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { makeExecutable } = require('../src/lib/scaffold');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-')), 'be-x');
  fs.writeFileSync(f, '#!/bin/sh\n', { mode: 0o644 });
  assert.strictEqual(makeExecutable(f), true);
  assert.strictEqual(fs.statSync(f).mode & 0o111, 0o111);
  const orig = fs.chmodSync;
  fs.writeFileSync(f + '2', '', { mode: 0o644 });
  fs.chmodSync = () => {
    const e = new Error('EPERM: operation not permitted, chmod');
    e.code = 'EPERM';
    throw e;
  };
  try {
    assert.strictEqual(makeExecutable(f + '2'), false);
  } finally {
    fs.chmodSync = orig;
  }
});

test('be- scripts are not changed by placeholder rendering when copied into a project', () => {
  const fs = require('fs');
  const path = require('path');
  const { render } = require('../src/lib/scaffold');
  const vars = { 'project-name': 'clojure3', 'ns-root': 'clojure3', 'ns-path': 'clojure3', 'pack-version': '9.9.9' };
  const bin = path.join(__dirname, '..', 'templates', 'project', '_clojure-ai', 'bin');
  for (const f of fs.readdirSync(bin)) {
    const text = fs.readFileSync(path.join(bin, f), 'utf8');
    assert.strictEqual(render(text, vars), text, `${f} would change when copied`);
  }
});
