'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { copyTree } = require('../src/lib/scaffold');
const up = require('../src/lib/update');

const TEMPLATE = path.join(__dirname, '..', 'templates', 'project');
const CLI = path.join(__dirname, '..', 'src', 'update-cli.js');
const PACK_VERSION = require('../package.json').version;

// A project initialized with an older pack, then edited by its user.
function oldProject() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const root = path.join(parent, 'my-app');
  fs.mkdirSync(root);
  copyTree(TEMPLATE, root, up.projectVars(root, '0.4.0'));
  const p = (rel) => path.join(root, ...rel.split('/'));
  fs.rmSync(p('.clojure-ai/repl-target.js')); // new in a later version
  fs.writeFileSync(p('.devcontainer/post-create.sh'), '#!/bin/sh\necho old\n'); // pack script, outdated
  fs.writeFileSync(p('bb.edn'), '{:tasks {mine {:task (println "mine")}}}\n'); // user-edited config
  fs.writeFileSync(p('src/my_app/core.clj'), '(ns my-app.core)\n(defn mine [] 1)\n'); // user code
  fs.rmSync(p('test/my_app/core_test.clj')); // user deleted a test on purpose
  return { root, p };
}

test('kindOf', () => {
  assert.strictEqual(up.kindOf('.devcontainer/post-create.sh'), 'managed');
  assert.strictEqual(up.kindOf('.clojure-ai/version'), 'managed');
  assert.strictEqual(up.kindOf('bb.edn'), 'config');
  assert.strictEqual(up.kindOf('.vscode/settings.json'), 'config');
  assert.strictEqual(up.kindOf('src/x/core.clj'), 'user');
  assert.strictEqual(up.kindOf('specs/README.md'), 'user');
});

test('update adds, replaces pack scripts, writes .new for edited config, never touches user code', () => {
  const { root, p } = oldProject();
  const summary = up.updateProject(TEMPLATE, root, PACK_VERSION);

  assert.ok(summary.added.includes('.clojure-ai/repl-target.js'));
  assert.ok(fs.existsSync(p('.clojure-ai/repl-target.js')));

  assert.ok(summary.replaced.includes('.devcontainer/post-create.sh'));
  assert.match(fs.readFileSync(p('.devcontainer/post-create.sh'), 'utf8'), /be-add-debug/);
  assert.ok(fs.statSync(p('.devcontainer/post-create.sh')).mode & 0o100, 'stays executable');

  assert.ok(summary.newCopies.includes('bb.edn'));
  assert.strictEqual(fs.readFileSync(p('bb.edn'), 'utf8'), '{:tasks {mine {:task (println "mine")}}}\n');
  assert.match(fs.readFileSync(p('bb.edn.new'), 'utf8'), /add-debug/);

  assert.strictEqual(fs.readFileSync(p('src/my_app/core.clj'), 'utf8'), '(ns my-app.core)\n(defn mine [] 1)\n');
  assert.ok(!fs.existsSync(p('test/my_app/core_test.clj')), 'deleted user test is not restored');

  assert.strictEqual(fs.readFileSync(p('.clojure-ai/version'), 'utf8').trim(), PACK_VERSION);
  assert.ok(summary.lines.some((l) => /post-create\.sh/.test(l)));
  assert.ok(summary.lines[0].includes(`0.4.0 -> ${PACK_VERSION}`));
});

test('a second update changes nothing and keeps pointing at pending .new files', () => {
  const { root, p } = oldProject();
  up.updateProject(TEMPLATE, root, PACK_VERSION);
  const before = fs.statSync(p('bb.edn.new')).mtimeMs;
  const again = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.deepStrictEqual(again.added, []);
  assert.deepStrictEqual(again.replaced, []);
  assert.deepStrictEqual(again.newCopies, ['bb.edn']);
  assert.strictEqual(fs.statSync(p('bb.edn.new')).mtimeMs, before);
});

test('a fresh project from the current pack is already up to date', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const root = path.join(parent, 'fresh');
  fs.mkdirSync(root);
  copyTree(TEMPLATE, root, up.projectVars(root, PACK_VERSION));
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.ok(s.lines.includes('Already up to date.'));
});

test('the be-update CLI', () => {
  const { root } = oldProject();
  const r = spawnSync('node', [CLI, root], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Updated pack scripts/);
  assert.match(r.stdout, /bb\.edn\.new/);
  const bad = spawnSync('node', [CLI, os.tmpdir()], { encoding: 'utf8' });
  assert.strictEqual(bad.status, 1);
  assert.match(bad.stderr, /no Clojure AI project/);
});

test('be- commands live in .clojure-ai/bin, are pack-managed and executable', () => {
  const { root, p } = oldProject();
  fs.rmSync(p('.clojure-ai/bin'), { recursive: true });
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION, '/usr/bin');
  for (const cmd of ['be-help', 'be-version', 'be-update', 'be-add-debug', 'be-remove-debug', 'be-list-debug']) {
    assert.ok(s.added.includes(`.clojure-ai/bin/${cmd}`), cmd);
    assert.ok(fs.statSync(p(`.clojure-ai/bin/${cmd}`)).mode & 0o100, `${cmd} executable`);
  }
  assert.strictEqual(up.kindOf('.clojure-ai/bin/be-help'), 'managed');
  assert.ok(s.lines.some((l) => /be- commands updated in place/.test(l)));
});

test('binMissingFromPath', () => {
  assert.strictEqual(up.binMissingFromPath('/w/p', '/usr/bin:/w/p/.clojure-ai/bin'), false);
  assert.strictEqual(up.binMissingFromPath('/w/p', '/usr/bin'), true);
});

test('scripts.d is seeded once and then left to the team', () => {
  const os = require('os');
  const fs = require('fs');
  const path = require('path');
  const { planUpdate, projectVars } = require('../src/lib/update');
  const tpl = path.join(__dirname, '..', 'templates', 'project');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-'));
  const vars = projectVars(root, '9.9.9');
  const first = planUpdate(tpl, root, vars).find((i) => i.rel === 'scripts.d/README.md');
  assert.strictEqual(first.kind, 'seed');
  assert.strictEqual(first.action, 'add');
  fs.mkdirSync(path.join(root, 'scripts.d'));
  fs.writeFileSync(path.join(root, 'scripts.d', 'README.md'), 'our own notes\n');
  const again = planUpdate(tpl, root, vars).find((i) => i.rel === 'scripts.d/README.md');
  assert.strictEqual(again.action, 'same');
});

test('be-reload is a managed, executable command', () => {
  const { kindOf } = require('../src/lib/update');
  const { isExecutable } = require('../src/lib/scaffold');
  assert.strictEqual(kindOf('.clojure-ai/bin/be-reload'), 'managed');
  assert.strictEqual(isExecutable('.clojure-ai/bin/be-reload'), true);
});

test('be-init and be-eval are managed commands, and the sub-project template ships', () => {
  const fs = require('fs');
  const path = require('path');
  const { kindOf } = require('../src/lib/update');
  const { isExecutable } = require('../src/lib/scaffold');
  for (const c of ['be-init', 'be-eval', 'be-run']) {
    assert.strictEqual(kindOf(`.clojure-ai/bin/${c}`), 'managed');
    assert.strictEqual(isExecutable(`.clojure-ai/bin/${c}`), true);
  }
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'templates', 'subproject', 'bb.edn')));
});
