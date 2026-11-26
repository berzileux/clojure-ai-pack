'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { CATALOG, findServer } = require('./lib/mcp-catalog');
const {
  RUNNER,
  SECRETS_DIR,
  serverEntry,
  upsertServer,
  removeServer,
  listServers,
  hasServer,
  envFileText,
  ensureGitignore,
} = require('./lib/mcp-config');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const CLAUDE_CONFIG = '.mcp.json';
const GEMINI_CONFIG = path.join('.gemini', 'settings.json');

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function envFile(root, id) {
  return path.join(root, SECRETS_DIR, `${id}.env`);
}

function configuredServers(root) {
  const ids = new Set([
    ...listServers(readIfExists(path.join(root, CLAUDE_CONFIG))),
    ...listServers(readIfExists(path.join(root, GEMINI_CONFIG))),
  ]);
  return CATALOG.filter((s) => ids.has(s.id)).map((s) => ({
    id: s.id,
    label: s.label,
    hasSettings: fs.existsSync(envFile(root, s.id)),
  }));
}

function validator(field) {
  return (value) => {
    const v = value === undefined ? '' : value;
    if (/[\r\n]/.test(v)) {
      return 'Must be a single line';
    }
    if (!v.trim()) {
      return field.optional ? null : 'Required';
    }
    if (field.pattern && !field.pattern.test(v.trim())) {
      return 'Not a valid value';
    }
    return null;
  };
}

// Asks for every setting. Returns null if the user cancels any prompt.
async function askSettings(server) {
  const vars = {};
  for (const field of server.fields) {
    const value = await vscode.window.showInputBox({
      title: `${server.label}: ${field.prompt}`,
      prompt: field.secret ? 'Stored only in a git-ignored file on this machine.' : undefined,
      value: field.secret ? undefined : field.default,
      password: Boolean(field.secret),
      ignoreFocusOut: true,
      validateInput: validator(field),
    });
    if (value === undefined) {
      return null;
    }
    const v = field.secret ? value : value.trim();
    if (v !== '') {
      vars[field.key] = v;
    }
  }
  if (server.choice) {
    const picked = await vscode.window.showQuickPick(
      server.choice.options.map((o) => ({ label: o.label, value: o.value })),
      { title: `${server.label}: ${server.choice.prompt}`, ignoreFocusOut: true }
    );
    if (!picked) {
      return null;
    }
    if (picked.value !== null) {
      vars[server.choice.key] = picked.value;
    }
  }
  return vars;
}

function writeSecret(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, text, { mode: 0o600 });
  // writeFileSync applies mode only when it creates the file.
  fs.chmodSync(file, 0o600);
}

function makeAddMcpServer({ workspaceRoot, commandExists, onChange }) {
  return async function addMcpServer() {
    const root = await workspaceRoot();
    if (!root) {
      return;
    }
    const claudePath = path.join(root, CLAUDE_CONFIG);
    const geminiPath = path.join(root, GEMINI_CONFIG);
    const claudeText = readIfExists(claudePath);
    const geminiText = readIfExists(geminiPath);

    const picked = await vscode.window.showQuickPick(
      CATALOG.map((s) => ({
        label: s.label,
        detail: s.detail,
        description: hasServer(claudeText, s.id) || hasServer(geminiText, s.id) ? 'configured' : '',
        id: s.id,
      })),
      { title: 'Clojure AI: Add MCP Server', placeHolder: 'Which server should the agent get?' }
    );
    if (!picked) {
      return;
    }
    const server = findServer(picked.id);

    if (picked.description) {
      const replace = await vscode.window.showWarningMessage(
        `${server.label} is already configured. Replace its settings on this machine?`,
        { modal: true },
        'Replace'
      );
      if (replace !== 'Replace') {
        return;
      }
    }

    const ok = await vscode.window.showWarningMessage(
      server.warning,
      { modal: true, detail: 'Settings are saved to a git-ignored file in this project, readable only by you.' },
      'Continue'
    );
    if (ok !== 'Continue') {
      return;
    }

    const vars = await askSettings(server);
    if (!vars) {
      return;
    }

    // Build every new file first, so a parse error changes nothing on disk.
    const entry = serverEntry(server.id, server.launch);
    let newClaude;
    let newGemini;
    try {
      newClaude = upsertServer(claudeText, server.id, entry);
      newGemini = upsertServer(geminiText, server.id, entry);
    } catch (err) {
      vscode.window.showErrorMessage(
        `Clojure AI: could not update the agent config (${err.message}). Fix ${CLAUDE_CONFIG} or ${GEMINI_CONFIG} and try again; nothing was changed.`
      );
      return;
    }
    const gitignorePath = path.join(root, '.gitignore');
    const gitignore = ensureGitignore(readIfExists(gitignorePath));

    // Ignore rule first, so the secret is never briefly un-ignored.
    if (gitignore.changed) {
      fs.writeFileSync(gitignorePath, gitignore.text);
    }
    writeSecret(envFile(root, server.id), envFileText(server.id, vars));
    const runnerPath = path.join(root, RUNNER);
    fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
    fs.copyFileSync(path.join(TEMPLATES, 'mcp', 'mcp-env.js'), runnerPath);
    fs.writeFileSync(claudePath, newClaude);
    fs.mkdirSync(path.dirname(geminiPath), { recursive: true });
    fs.writeFileSync(geminiPath, newGemini);

    const installed = await commandExists(server.requires);
    const hint = installed
      ? ''
      : ` Note: "${server.requires}" was not found on PATH; install it (the dev container does) before starting the agent.`;
    vscode.window.showInformationMessage(
      `Clojure AI: added ${server.label} for Claude and Gemini. Start a new agent session to load it; Claude Code asks you to approve a new server the first time.${hint}`
    );
    if (onChange) {
      onChange();
    }
  };
}

function makeRemoveMcpServer({ workspaceRoot, onChange }) {
  return async function removeMcpServer() {
    const root = await workspaceRoot();
    if (!root) {
      return;
    }
    const servers = configuredServers(root);
    if (servers.length === 0) {
      vscode.window.showInformationMessage('Clojure AI: no MCP servers from the catalog are configured.');
      return;
    }
    const picked = await vscode.window.showQuickPick(
      servers.map((s) => ({ label: s.label, id: s.id })),
      { title: 'Clojure AI: Remove MCP Server' }
    );
    if (!picked) {
      return;
    }
    const confirm = await vscode.window.showWarningMessage(
      `Remove ${picked.label} from both agent configs and delete its local settings file?`,
      { modal: true },
      'Remove'
    );
    if (confirm !== 'Remove') {
      return;
    }
    for (const rel of [CLAUDE_CONFIG, GEMINI_CONFIG]) {
      const file = path.join(root, rel);
      const text = readIfExists(file);
      try {
        const result = removeServer(text, picked.id);
        if (result.removed) {
          fs.writeFileSync(file, result.text);
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Clojure AI: could not read ${rel}: ${err.message}`);
      }
    }
    const secrets = envFile(root, picked.id);
    if (fs.existsSync(secrets)) {
      fs.unlinkSync(secrets);
    }
    vscode.window.showInformationMessage(`Clojure AI: removed ${picked.label}.`);
    if (onChange) {
      onChange();
    }
  };
}

module.exports = { makeAddMcpServer, makeRemoveMcpServer, configuredServers };
