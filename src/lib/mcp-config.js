'use strict';

// Pure functions for adding MCP servers to the agent config files and for the
// local env files that hold their settings. No dependency on the vscode module.

const RUNNER = '.clojure-ai/mcp-env.js';
const SECRETS_DIR = '.clojure-ai/secrets';
const GITIGNORE_LINE = '.clojure-ai/secrets/';

const ID = /^[a-z0-9-]{1,40}$/;
const ENV_KEY = /^[A-Z][A-Z0-9_]{0,63}$/;

// The entry both agents run. It names the server's env file, not its values.
function serverEntry(id, launch) {
  if (!ID.test(id)) {
    throw new Error(`invalid server id: ${id}`);
  }
  return {
    command: 'node',
    args: [RUNNER, id, '--', launch.command, ...launch.args],
  };
}

// Adds or replaces one server under mcpServers and returns the new file text.
// Other keys and other servers are kept. Invalid JSON is an error, so a file
// the user broke by hand is never overwritten.
function upsertServer(text, id, entry) {
  let doc = {};
  if (text && text.trim()) {
    doc = JSON.parse(text);
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
      throw new Error('config file is not a JSON object');
    }
  }
  const servers =
    doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
      ? doc.mcpServers
      : {};
  doc.mcpServers = { ...servers, [id]: entry };
  return JSON.stringify(doc, null, 2) + '\n';
}

function removeServer(text, id) {
  if (!text || !text.trim()) {
    return { text, removed: false };
  }
  const doc = JSON.parse(text);
  if (!doc.mcpServers || !Object.prototype.hasOwnProperty.call(doc.mcpServers, id)) {
    return { text, removed: false };
  }
  delete doc.mcpServers[id];
  return { text: JSON.stringify(doc, null, 2) + '\n', removed: true };
}

function listServers(text) {
  if (!text || !text.trim()) {
    return [];
  }
  try {
    const doc = JSON.parse(text);
    return doc && doc.mcpServers && typeof doc.mcpServers === 'object'
      ? Object.keys(doc.mcpServers)
      : [];
  } catch (_) {
    return [];
  }
}

function hasServer(text, id) {
  return listServers(text).includes(id);
}

// Env file format: KEY=<JSON string>. JSON keeps quotes, spaces, '=' and '#'
// in passwords intact, and rules out multi-line values.
function envFileText(id, vars) {
  const lines = [
    `# Settings for the "${id}" MCP server. Written by Clojure AI: Add MCP Server.`,
    '# Local to this machine and git-ignored. Do not commit or share.',
  ];
  for (const [key, value] of Object.entries(vars)) {
    if (!ENV_KEY.test(key)) {
      throw new Error(`invalid env key: ${key}`);
    }
    if (value === null || value === undefined) {
      continue;
    }
    lines.push(`${key}=${JSON.stringify(String(value))}`);
  }
  return lines.join('\n') + '\n';
}

function parseEnvFile(text) {
  const vars = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 1) {
      throw new Error(`bad env line: ${line.slice(0, 20)}`);
    }
    const key = line.slice(0, eq);
    if (!ENV_KEY.test(key)) {
      throw new Error(`invalid env key: ${key}`);
    }
    const value = JSON.parse(line.slice(eq + 1));
    if (typeof value !== 'string') {
      throw new Error(`value for ${key} is not a string`);
    }
    vars[key] = value;
  }
  return vars;
}

// Returns gitignore text that ignores the secrets folder, adding the line
// only if no line already covers it.
function ensureGitignore(text) {
  const current = text || '';
  const covered = current
    .split(/\r?\n/)
    .map((l) => l.trim())
    .some((l) => l === GITIGNORE_LINE || l === '.clojure-ai/secrets' || l === '.clojure-ai/' || l === '.clojure-ai');
  if (covered) {
    return { text: current, changed: false };
  }
  const sep = current === '' || current.endsWith('\n') ? '' : '\n';
  return { text: `${current}${sep}${GITIGNORE_LINE}\n`, changed: true };
}

module.exports = {
  RUNNER,
  SECRETS_DIR,
  GITIGNORE_LINE,
  serverEntry,
  upsertServer,
  removeServer,
  listServers,
  hasServer,
  envFileText,
  parseEnvFile,
  ensureGitignore,
};
