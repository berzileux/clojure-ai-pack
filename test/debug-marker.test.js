'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const dm = require('../src/lib/debug-marker');

function tmpEnv() {
  return { TMPDIR: fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')) };
}

function write(env, dir) {
  fs.mkdirSync(dm.markerDir(env), { recursive: true });
  fs.writeFileSync(dm.markerPath(dir, env), dir + '\n');
}

test('marker name flattens the folder path', () => {
  assert.strictEqual(dm.markerName('/workspaces/clojure1/app'), '_workspaces_clojure1_app');
});

test('missing marker means no connect', () => {
  assert.strictEqual(dm.takeMarker('/w/app', tmpEnv()), false);
});

test('fresh marker connects once, then is gone', () => {
  const env = tmpEnv();
  write(env, '/w/app');
  assert.strictEqual(dm.takeMarker('/w/app', env), true);
  assert.strictEqual(fs.existsSync(dm.markerPath('/w/app', env)), false);
  assert.strictEqual(dm.takeMarker('/w/app', env), false);
});

test('stale marker is removed but does not connect', () => {
  const env = tmpEnv();
  write(env, '/w/app');
  const later = Date.now() + dm.MAX_AGE_MS + 1000;
  assert.strictEqual(dm.takeMarker('/w/app', env, later), false);
  assert.strictEqual(fs.existsSync(dm.markerPath('/w/app', env)), false);
});

test('marker for another folder does not match', () => {
  const env = tmpEnv();
  write(env, '/w/app');
  assert.strictEqual(dm.takeMarker('/w', env), false);
  assert.strictEqual(dm.takeMarker('/w/app', env), true);
});

test('be-debug writes the marker the extension looks for', () => {
  const env = tmpEnv();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dmroot-'));
  const bin = path.join(root, '.clojure-ai', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const src = path.join(__dirname, '..', 'templates', 'project', '_clojure-ai');
  for (const f of ['be-debug', 'be-lib.sh']) {
    fs.copyFileSync(path.join(src, 'bin', f), path.join(bin, f));
  }
  fs.copyFileSync(path.join(src, 'repl-target.js'), path.join(root, '.clojure-ai', 'repl-target.js'));
  fs.writeFileSync(path.join(root, 'deps.edn'), '{:paths ["src"]}\n');
  const fake = path.join(root, 'fakebin');
  fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake, 'clojure'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  execFileSync('bash', [path.join(bin, 'be-debug')], {
    cwd: root,
    env: { ...process.env, ...env, PATH: `${fake}:${process.env.PATH}` },
    stdio: 'pipe',
  });
  const real = fs.realpathSync(root);
  assert.ok(
    fs.existsSync(dm.markerPath(real, env)) || fs.existsSync(dm.markerPath(root, env)),
    'marker written for the project folder'
  );
});

test('readyMarkers waits for the port file, then claim connects once', () => {
  const env = tmpEnv();
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  write(env, proj);
  const dirs = [dm.markerDir(env)];
  assert.deepStrictEqual(dm.readyMarkers(dirs), []);
  fs.writeFileSync(path.join(proj, '.nrepl-port'), '1234');
  const ready = dm.readyMarkers(dirs);
  assert.strictEqual(ready.length, 1);
  assert.strictEqual(ready[0].dir, proj);
  assert.strictEqual(dm.claim(ready[0].file), true);
  assert.strictEqual(dm.claim(ready[0].file), false);
  assert.deepStrictEqual(dm.readyMarkers(dirs), []);
});

test('readyMarkers deletes stale markers', () => {
  const env = tmpEnv();
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  fs.writeFileSync(path.join(proj, '.nrepl-port'), '1234');
  write(env, proj);
  const later = Date.now() + dm.MAX_AGE_MS + 1000;
  assert.deepStrictEqual(dm.readyMarkers([dm.markerDir(env)], later), []);
  assert.strictEqual(fs.existsSync(dm.markerPath(proj, env)), false);
});
