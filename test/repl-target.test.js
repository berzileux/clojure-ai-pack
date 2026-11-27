'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { copyTree } = require('../src/lib/scaffold');
const rt = require('../templates/project/_clojure-ai/repl-target');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const vars = { 'project-name': 'demo', 'ns-root': 'demo', 'ns-path': 'demo', 'pack-version': '9.9.9' };

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'));
  copyTree(path.join(TEMPLATES, 'project'), dir, vars);
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'app', 'deps.edn'),
    '{:paths ["src"]\n :aliases {:web {:main-opts ["-m" "hello.web"]}}}\n'
  );
  fs.mkdirSync(path.join(dir, 'services', 'api'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'services', 'api', 'deps.edn'),
    '{:aliases {:dev {:extra-paths ["dev"]}}}\n'
  );
  fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'deps.edn'), '{}');
  return dir;
}

function settings(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.vscode', 'settings.json'), 'utf8'));
}

test('Initialize ships the script', () => {
  assert.ok(fs.existsSync(path.join(project(), '.clojure-ai', 'repl-target.js')));
});

test('toSegments accepts relative folders and rejects the rest', () => {
  assert.deepStrictEqual(rt.toSegments('app'), ['app']);
  assert.deepStrictEqual(rt.toSegments('./services/api/'), ['services', 'api']);
  assert.deepStrictEqual(rt.toSegments('services\\api'), ['services', 'api']);
  for (const bad of ['', '.', '/etc', 'C:\\x', '../up', 'a/../b', 'bad name', '$(id)']) {
    assert.throws(() => rt.toSegments(bad), undefined, bad);
  }
});

test('hasDevAlias', () => {
  assert.strictEqual(rt.hasDevAlias('{:aliases {:dev {:extra-paths ["dev"]}}}'), true);
  assert.strictEqual(rt.hasDevAlias('{:aliases {:web {:main-opts []}}}'), false);
  assert.strictEqual(rt.hasDevAlias('{:paths ["src"]}'), false);
});

test('findProjects lists sub-folders with deps.edn, skipping node_modules and the root', () => {
  assert.deepStrictEqual(rt.findProjects(project()), ['app', 'services/api']);
});

test('add keeps the root sequence, is idempotent, and remove reverses it', () => {
  const dir = project();
  assert.match(rt.apply(dir, 'add', 'app'), /Added app/);
  assert.match(rt.apply(dir, 'add', 'app'), /already/);
  let seqs = settings(dir)['calva.replConnectSequences'];
  assert.strictEqual(seqs.length, 2);
  assert.deepStrictEqual(seqs[0].projectRootPath, ['.']);
  assert.deepStrictEqual(seqs[1], {
    name: 'app (deps.edn)',
    projectType: 'deps.edn',
    cljsType: 'none',
    autoSelectForJackIn: true,
    autoSelectForConnect: true,
    projectRootPath: ['app'],
  });
  assert.ok(settings(dir)['files.exclude'], 'other settings are kept');

  rt.apply(dir, 'add', 'services/api');
  seqs = settings(dir)['calva.replConnectSequences'];
  assert.deepStrictEqual(seqs[2].menuSelections, { cljAliases: ['dev'] }, ':dev preselected when present');
  assert.deepStrictEqual(rt.listTargets(fs.readFileSync(path.join(dir, '.vscode/settings.json'), 'utf8')), [
    'app',
    'services/api',
  ]);

  assert.match(rt.apply(dir, 'remove', 'app'), /Removed app/);
  assert.match(rt.apply(dir, 'remove', 'app'), /was not/);
  seqs = settings(dir)['calva.replConnectSequences'];
  assert.deepStrictEqual(seqs.map((s) => s.projectRootPath), [['.'], ['services', 'api']]);
});

test('add refuses a folder without deps.edn', () => {
  const dir = project();
  fs.mkdirSync(path.join(dir, 'docs'));
  assert.throws(() => rt.apply(dir, 'add', 'docs'), /deps\.edn not found/);
});

test('settings.json with comments is never overwritten', () => {
  const dir = project();
  const file = path.join(dir, '.vscode', 'settings.json');
  const withComment = '// mine\n{ "editor.tabSize": 2 }\n';
  fs.writeFileSync(file, withComment);
  assert.throws(() => rt.apply(dir, 'add', 'app'), /not plain JSON/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), withComment);
});

test('add works when settings.json does not exist yet', () => {
  const dir = project();
  fs.rmSync(path.join(dir, '.vscode'), { recursive: true });
  rt.apply(dir, 'add', 'app');
  assert.deepStrictEqual(settings(dir)['calva.replConnectSequences'][0].projectRootPath, ['app']);
});

test('the CLI that bb add-debug / remove-debug / list-debug run', () => {
  const dir = project();
  const run = (...args) =>
    spawnSync('node', [path.join('.clojure-ai', 'repl-target.js'), ...args], { cwd: dir, encoding: 'utf8' });
  let r = run('list');
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /no sub-folder REPL targets/);
  assert.match(r.stdout, /Not registered yet: app, services\/api/);
  r = run('add', 'app');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(run('list').stdout, /^app$/m);
  r = run('add');
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /give a folder/);
  r = run('remove', 'app');
  assert.strictEqual(r.status, 0);
  assert.strictEqual(run('nope').status, 64);
});

test('targets added before 0.7.0 get autoSelectForConnect on the next add', () => {
  const dir = project();
  const file = path.join(dir, '.vscode', 'settings.json');
  const doc = settings(dir);
  doc['calva.replConnectSequences'].push({ name: 'app (deps.edn)', projectType: 'deps.edn', autoSelectForJackIn: true, projectRootPath: ['app'] });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  assert.match(rt.apply(dir, 'add', 'app'), /enabled automatic Calva connect/);
  assert.strictEqual(settings(dir)['calva.replConnectSequences'][1].autoSelectForConnect, true);
  assert.match(rt.apply(dir, 'add', 'app'), /already a REPL target\.$/);
});

test('sequenceName finds the root and sub-project sequences', () => {
  const dir = project();
  rt.apply(dir, 'add', 'app');
  const text = fs.readFileSync(path.join(dir, '.vscode', 'settings.json'), 'utf8');
  assert.strictEqual(rt.sequenceName(text, ''), 'demo (deps.edn)');
  assert.strictEqual(rt.sequenceName(text, 'app'), 'app (deps.edn)');
  assert.strictEqual(rt.sequenceName(text, 'services/api'), null);
});
