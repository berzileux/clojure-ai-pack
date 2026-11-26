#!/usr/bin/env node
'use strict';

// Starts an MCP server with its settings from .clojure-ai/secrets/<name>.env.
// The agent config files only name the server; host, user and password stay
// in that local, git-ignored file.
//
//   node .clojure-ai/mcp-env.js <name> -- <command> [args...]
//
// Written by the Clojure AI Pack. No dependencies beyond Node.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function fail(message, code) {
  process.stderr.write(`mcp-env: ${message}\n`);
  process.exit(code);
}

const argv = process.argv.slice(2);
const name = argv[0];
if (!name || argv[1] !== '--' || argv.length < 3) {
  fail('usage: mcp-env.js <name> -- <command> [args...]', 64);
}
if (!/^[a-z0-9-]{1,40}$/.test(name)) {
  fail(`invalid server name: ${name}`, 64);
}
const [command, ...args] = argv.slice(2);

const file = path.join(__dirname, 'secrets', `${name}.env`);
if (!fs.existsSync(file)) {
  fail(
    `${file} not found. In VS Code run "Clojure AI: Add MCP Server" and choose "${name}" to set it up on this machine.`,
    78
  );
}

const vars = {};
for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) {
    continue;
  }
  const eq = line.indexOf('=');
  const key = eq > 0 ? line.slice(0, eq) : '';
  if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(key)) {
    fail(`bad line in ${file}`, 65);
  }
  let value;
  try {
    value = JSON.parse(line.slice(eq + 1));
  } catch (_) {
    fail(`bad value for ${key} in ${file}`, 65);
  }
  if (typeof value !== 'string') {
    fail(`value for ${key} in ${file} is not a string`, 65);
  }
  vars[key] = value;
}

// stdio is inherited: the MCP protocol runs over this process's stdin/stdout.
const child = spawn(command, args, {
  stdio: 'inherit',
  env: { ...process.env, ...vars },
  shell: process.platform === 'win32',
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => child.kill(signal));
}
child.on('error', (err) => fail(`could not start ${command}: ${err.message}`, 69));
// A child stopped by a signal exits non-zero here; re-raising the signal on
// this process would be swallowed by the forwarding handlers above.
child.on('exit', (code) => process.exit(code === null ? 1 : code));
