'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkInitTarget } = require('../src/lib/init-guard');

const dir = (files = []) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-'));
  files.forEach((f) => (f.endsWith('/') ? fs.mkdirSync(path.join(d, f)) : fs.writeFileSync(path.join(d, f), '')));
  return d;
};
const home = '/home/someone';

test('an empty folder, or a fresh clone, may be initialized', () => {
  assert.deepStrictEqual(checkInitTarget(dir(), home), { ok: true });
  assert.deepStrictEqual(checkInitTarget(dir(['.git/', 'README.md', 'LICENSE', '.gitignore', '.vscode/', '.DS_Store']), home), { ok: true });
});

test('a folder with other content is refused and the content is listed', () => {
  const r = checkInitTarget(dir(['deps.edn', 'src/', 'README.md']), home);
  assert.strictEqual(r.reason, 'not-empty');
  assert.deepStrictEqual(r.entries, ['deps.edn', 'src']);
});

test('an existing Clojure AI project is reported as initialized', () => {
  assert.strictEqual(checkInitTarget(dir(['.clojure-ai/']), home).reason, 'initialized');
});

test('the home folder, folders above it and the filesystem root are protected', () => {
  const h = dir();
  assert.strictEqual(checkInitTarget(h, h).reason, 'protected');
  assert.strictEqual(checkInitTarget(path.dirname(h), h).reason, 'protected');
  assert.strictEqual(checkInitTarget(path.parse(h).root, h).reason, 'protected');
  const child = path.join(h, 'new-project');
  fs.mkdirSync(child);
  assert.deepStrictEqual(checkInitTarget(child, h), { ok: true });
});
