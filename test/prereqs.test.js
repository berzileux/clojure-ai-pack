'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { checkDocker } = require('../src/lib/prereqs');

const fake = (answers) => async (cmd, args) => answers[args.join(' ')];

test('Docker running', async () => {
  const r = await checkDocker(fake({ 'version --format {{.Server.Version}}': { err: null, stdout: '29.1.0', stderr: '' } }));
  assert.deepStrictEqual([r.installed, r.running, r.version], [true, true, '29.1.0']);
});

test('Docker not installed', async () => {
  const enoent = Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' });
  const r = await checkDocker(fake({ 'version --format {{.Server.Version}}': { err: enoent, stdout: '', stderr: '' } }));
  assert.deepStrictEqual([r.installed, r.running], [false, false]);
});

test('Docker installed but the engine is not running', async () => {
  const r = await checkDocker(
    fake({
      'version --format {{.Server.Version}}': { err: new Error('exit 1'), stdout: '', stderr: 'error during connect: is the docker daemon running?' },
      '--version': { err: null, stdout: 'Docker version 29.1.0', stderr: '' },
    })
  );
  assert.deepStrictEqual([r.installed, r.running], [true, false]);
  assert.match(r.detail, /daemon running/);
});
