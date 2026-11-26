'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { CATALOG, findServer } = require('../src/lib/mcp-catalog');
const {
  RUNNER,
  serverEntry,
  upsertServer,
  removeServer,
  listServers,
  envFileText,
  parseEnvFile,
  ensureGitignore,
} = require('../src/lib/mcp-config');

const RUNNER_SRC = path.join(__dirname, '..', 'templates', 'mcp', 'mcp-env.js');

test('catalog has the four servers with unique ids', () => {
  assert.deepStrictEqual(CATALOG.map((s) => s.id), ['postgres', 'mysql', 'mssql', 'github']);
  for (const s of CATALOG) {
    assert.ok(s.warning && s.fields.length > 0, s.id);
    assert.doesNotThrow(() => serverEntry(s.id, s.launch));
  }
});

test('database entries use the pinned MCP Toolbox prebuilt configs', () => {
  for (const [id, prebuilt] of [['postgres', 'postgres'], ['mysql', 'mysql'], ['mssql', 'mssql']]) {
    const s = findServer(id);
    assert.deepStrictEqual(s.launch.args, ['-y', '@toolbox-sdk/server@1.18.0', '--prebuilt', prebuilt, '--stdio']);
    assert.ok(s.fields.some((f) => f.key.endsWith('_PASSWORD') && f.secret));
  }
});

test('github defaults to read-only', () => {
  const s = findServer('github');
  assert.strictEqual(s.choice.key, 'GITHUB_READ_ONLY');
  assert.strictEqual(s.choice.options[0].value, '1');
  assert.match(s.choice.options[0].label, /recommended/);
});

test('serverEntry wraps the launch command with the runner, no secrets', () => {
  const entry = serverEntry('postgres', findServer('postgres').launch);
  assert.strictEqual(entry.command, 'node');
  assert.deepStrictEqual(entry.args.slice(0, 3), [RUNNER, 'postgres', '--']);
  assert.ok(!JSON.stringify(entry).includes('PASSWORD'));
  assert.throws(() => serverEntry('../evil', { command: 'x', args: [] }), /invalid server id/);
});

test('upsertServer keeps other servers and keys', () => {
  const before = JSON.stringify({
    context: { fileName: ['AGENTS.md'] },
    mcpServers: { 'clojure-mcp': { command: 'clojure' } },
  });
  const after = JSON.parse(upsertServer(before, 'mysql', { command: 'node', args: [] }));
  assert.deepStrictEqual(Object.keys(after.mcpServers), ['clojure-mcp', 'mysql']);
  assert.deepStrictEqual(after.context, { fileName: ['AGENTS.md'] });
  assert.deepStrictEqual(listServers(JSON.stringify(after)), ['clojure-mcp', 'mysql']);
});

test('upsertServer creates a file from nothing and refuses broken JSON', () => {
  assert.deepStrictEqual(JSON.parse(upsertServer('', 'github', { command: 'n' })), {
    mcpServers: { github: { command: 'n' } },
  });
  assert.throws(() => upsertServer('{ broken', 'github', {}));
  assert.throws(() => upsertServer('[1,2]', 'github', {}), /not a JSON object/);
});

test('removeServer', () => {
  const text = upsertServer('', 'mssql', { command: 'n' });
  const r = removeServer(text, 'mssql');
  assert.strictEqual(r.removed, true);
  assert.deepStrictEqual(JSON.parse(r.text).mcpServers, {});
  assert.strictEqual(removeServer(r.text, 'mssql').removed, false);
});

test('env file round-trips awkward passwords', () => {
  const vars = { MYSQL_PASSWORD: 'p@ss "w=rd" #1 \\ ok', MYSQL_HOST: 'db', EMPTY: null };
  const text = envFileText('mysql', vars);
  assert.ok(!text.includes('EMPTY'));
  assert.deepStrictEqual(parseEnvFile(text), { MYSQL_PASSWORD: vars.MYSQL_PASSWORD, MYSQL_HOST: 'db' });
  assert.throws(() => envFileText('x', { 'bad-key': '1' }), /invalid env key/);
  assert.throws(() => parseEnvFile('A=1'), /not a string/);
});

test('ensureGitignore adds the secrets folder once', () => {
  const a = ensureGitignore('node_modules/');
  assert.strictEqual(a.text, 'node_modules/\n.clojure-ai/secrets/\n');
  assert.strictEqual(ensureGitignore(a.text).changed, false);
  assert.strictEqual(ensureGitignore('.clojure-ai/\n').changed, false);
  assert.strictEqual(ensureGitignore('').text, '.clojure-ai/secrets/\n');
});

function runnerProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-env-'));
  fs.mkdirSync(path.join(dir, '.clojure-ai', 'secrets'), { recursive: true });
  fs.copyFileSync(RUNNER_SRC, path.join(dir, RUNNER));
  return dir;
}

test('runner passes settings to the server and forwards stdio and exit code', () => {
  const dir = runnerProject();
  fs.writeFileSync(
    path.join(dir, '.clojure-ai', 'secrets', 'postgres.env'),
    envFileText('postgres', { POSTGRES_PASSWORD: 's3cr=t "x"', POSTGRES_HOST: 'db.local' })
  );
  const child = `process.stdin.on('data', d => { process.stdout.write(JSON.stringify({in: d.toString().trim(), pw: process.env.POSTGRES_PASSWORD, host: process.env.POSTGRES_HOST})); process.exit(3); })`;
  const r = spawnSync('node', [RUNNER, 'postgres', '--', process.execPath, '-e', child], {
    cwd: dir,
    input: 'ping\n',
    encoding: 'utf8',
  });
  assert.strictEqual(r.status, 3, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout), { in: 'ping', pw: 's3cr=t "x"', host: 'db.local' });
});

test('runner explains a missing settings file and rejects bad names', () => {
  const dir = runnerProject();
  const missing = spawnSync('node', [RUNNER, 'mysql', '--', 'true'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(missing.status, 78);
  assert.match(missing.stderr, /Add MCP Server/);
  const bad = spawnSync('node', [RUNNER, '../x', '--', 'true'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(bad.status, 64);
});
