'use strict';

// Runs the real be-debug script with a stand-in `clojure` that records its
// arguments, so the command line can be checked without a JVM.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { copyTree } = require('../src/lib/scaffold');

const TEMPLATE = path.join(__dirname, '..', 'templates', 'project');

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbg-'));
  const root = path.join(base, 'demo');
  fs.mkdirSync(root);
  copyTree(TEMPLATE, root, { 'project-name': 'demo', 'ns-root': 'demo', 'ns-path': 'demo', 'pack-version': '0.7.0' });
  fs.mkdirSync(path.join(root, 'app'));
  fs.writeFileSync(path.join(root, 'app', 'deps.edn'), '{:paths ["src"] :aliases {:dev {:extra-paths ["dev"]}}}\n');
  fs.mkdirSync(path.join(root, 'plain'));
  fs.writeFileSync(path.join(root, 'plain', 'deps.edn'), '{:paths ["src"]}\n');
  fs.writeFileSync(path.join(root, 'app', '.nrepl-port'), '1111'); // stale, must be removed
  const bin = path.join(base, 'fakebin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'clojure'),
    '#!/usr/bin/env bash\nprintf "%s\\n" "$PWD" "$@" > "$BE_DEBUG_RECORD"\n'
  );
  fs.chmodSync(path.join(bin, 'clojure'), 0o755);
  return { root, bin, record: path.join(base, 'record.txt') };
}

function run(env, cwd, ...args) {
  const r = spawnSync(path.join(env.root, '.clojure-ai', 'bin', 'be-debug'), args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: fs.mkdtempSync(path.join(os.tmpdir(), 'bedm-')), PATH: `${env.bin}:${process.env.PATH}`, BE_DEBUG_RECORD: env.record },
  });
  const lines = fs.existsSync(env.record) ? fs.readFileSync(env.record, 'utf8').split('\n') : [];
  return { r, cwd: lines[0], argv: lines.slice(1, -1) };
}

test('be-debug in app/: registers it, uses :dev, starts nREPL with cider-nrepl and user/go', () => {
  const env = setup();
  const { r, cwd, argv } = run(env, path.join(env.root, 'app'));
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Added app as a REPL target/);
  assert.strictEqual(cwd, path.join(env.root, 'app'));
  assert.ok(!fs.existsSync(path.join(env.root, 'app', '.nrepl-port')), 'stale .nrepl-port removed');
  assert.strictEqual(argv[0], '-Sdeps');
  assert.match(argv[1], /nrepl\/nrepl \{:mvn\/version "1\.5\.1"\}/);
  assert.match(argv[1], /cider\/cider-nrepl \{:mvn\/version "0\.58\.0"\}/);
  assert.strictEqual(argv[2], '-M:dev');
  assert.strictEqual(argv[3], '-e');
  assert.match(argv[4], /resolve \(quote user\/go\)/);
  assert.match(argv[4], /catch Throwable/);
  assert.deepStrictEqual(argv.slice(5), ['-m', 'nrepl.cmdline', '--middleware', '[cider.nrepl/cider-middleware]']);
  const seqs = JSON.parse(fs.readFileSync(path.join(env.root, '.vscode', 'settings.json'), 'utf8'))['calva.replConnectSequences'];
  assert.ok(seqs.some((s) => s.name === 'app (deps.edn)' && s.autoSelectForConnect === true));
});

test('be-debug with a folder from the root, no :dev alias, and BE_DEBUG_GO=0', () => {
  const env = setup();
  process.env.BE_DEBUG_GO = '0';
  try {
    const { r, cwd, argv } = run(env, env.root, 'plain');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(cwd, path.join(env.root, 'plain'));
    assert.strictEqual(argv[2], '-M');
    assert.ok(!/user\/go/.test(argv[4]), 'go skipped');
  } finally {
    delete process.env.BE_DEBUG_GO;
  }
});

test('be-debug at the root debugs the root project without registering it', () => {
  const env = setup();
  const { r, cwd, argv } = run(env, env.root);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(cwd, env.root);
  assert.strictEqual(argv[2], '-M:dev');
  assert.ok(!/REPL target/.test(r.stdout));
});

test('be-debug refuses a folder without deps.edn', () => {
  const env = setup();
  fs.mkdirSync(path.join(env.root, 'docs'));
  const { r } = run(env, env.root, 'docs');
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /docs has no deps\.edn/);
});
