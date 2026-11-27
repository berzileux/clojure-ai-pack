'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const vscode = require('vscode');
const { copyTree, toSlug } = require('./lib/scaffold');
const { buildContext } = require('./lib/ns-context');
const { AGENTS, pickClaudeCommand, geminiCommand, normalizeAgent } = require('./lib/agents');
const { AgentPanel } = require('./panel');
// The same module the project's bb add-debug / remove-debug tasks run.
const replTarget = require('../templates/project/_clojure-ai/repl-target');
const { makeAddMcpServer, makeRemoveMcpServer, configuredServers } = require('./mcp-commands');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const GEMINI_SECRET = 'clojureAiPack.geminiApiKey';

let extContext = null;
let panel = null;

function config() {
  return vscode.workspace.getConfiguration('clojureAiPack');
}

function singleRoot() {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length > 0 ? folders[0].uri.fsPath : null;
}

function workspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    vscode.window.showErrorMessage('Clojure AI: open a folder first.');
    return Promise.resolve(null);
  }
  if (folders.length === 1) {
    return Promise.resolve(folders[0].uri.fsPath);
  }
  return vscode.window
    .showWorkspaceFolderPick({ placeHolder: 'Pick the project folder' })
    .then((folder) => (folder ? folder.uri.fsPath : null));
}

// Resolves true when `cmd --version` exits 0. Used only for status display.
function commandExists(cmd) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      ['--version'],
      { timeout: 8000, shell: process.platform === 'win32' },
      (err) => resolve(!err)
    );
  });
}

function report(title, result) {
  const output = vscode.window.createOutputChannel('Clojure AI');
  output.appendLine(`${title}`);
  output.appendLine(`Created (${result.created.length}):`);
  result.created.forEach((f) => output.appendLine(`  ${f}`));
  output.appendLine(`Kept existing (${result.skipped.length}):`);
  result.skipped.forEach((f) => output.appendLine(`  ${f}`));
  output.show(true);
  vscode.window.showInformationMessage(
    `Clojure AI: created ${result.created.length} file(s), kept ${result.skipped.length} existing.`
  );
}

function runInTerminal(name, root, text, env) {
  // Terminals that carry a secret are transient, so VS Code does not persist
  // and restore them, along with their environment, across window reloads.
  const terminal = vscode.window.createTerminal({
    name,
    cwd: root || undefined,
    env,
    isTransient: Boolean(env),
  });
  terminal.show();
  terminal.sendText(text);
  return terminal;
}

// Project commands

async function initProject() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  const name = toSlug(path.basename(root)) || 'app';
  // Clojure namespaces use hyphens; source paths use underscores.
  const vars = {
    'project-name': name,
    'ns-root': name,
    'ns-path': name.replace(/-/g, '_'),
  };
  const result = copyTree(path.join(TEMPLATES, 'project'), root, vars);
  report(`Initialized agent-ready project in ${root}`, result);
  if (panel) {
    panel.refresh();
  }
  if (!inDevContainer() && hasDevcontainerConfig(root)) {
    const mode = config().get('afterInitialize', 'reopen');
    if (mode === 'reopen') {
      vscode.window.showInformationMessage(
        'Clojure AI: project ready. Opening it in the dev container; the first build takes a few minutes.'
      );
      await reopenInContainer();
    } else if (mode === 'ask') {
      const choice = await vscode.window.showInformationMessage(
        'Clojure AI: project ready. Open it in the dev container now? The first build takes a few minutes.',
        'Reopen in Container',
        'Later'
      );
      if (choice === 'Reopen in Container') {
        await reopenInContainer();
      }
    }
  }
}

async function newSpec() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  const title = await vscode.window.showInputBox({
    prompt: 'Feature name',
    placeHolder: 'e.g. donor CSV import',
    validateInput: (v) => (toSlug(v) ? null : 'Use letters or digits'),
  });
  if (!title) {
    return;
  }
  const slug = toSlug(title);
  const dest = path.join(root, 'specs', slug);
  const result = copyTree(path.join(TEMPLATES, 'spec'), dest, {
    'feature-title': title.trim(),
    'feature-slug': slug,
  });
  const doc = await vscode.workspace.openTextDocument(path.join(dest, 'requirements.md'));
  await vscode.window.showTextDocument(doc);
  if (result.skipped.length > 0) {
    vscode.window.showWarningMessage(
      `Clojure AI: spec "${slug}" already had ${result.skipped.length} file(s); they were kept.`
    );
  }
}

async function startRepl() {
  try {
    await vscode.commands.executeCommand('calva.jackIn');
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: Calva jack-in failed: ${err.message}`);
  }
}

async function verify() {
  const root = await workspaceRoot();
  if (root) {
    runInTerminal('Clojure AI: verify', root, 'bb verify');
  }
}

function doctor() {
  const script = path.join(TEMPLATES, 'project', '_devcontainer', 'doctor.sh');
  runInTerminal('Clojure AI: doctor', singleRoot(), `bash "${script}"`);
}

async function copyNamespaceContext() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showErrorMessage('Clojure AI: open a Clojure file first.');
    return;
  }
  const doc = editor.document;
  const context = buildContext({
    relPath: vscode.workspace.asRelativePath(doc.uri),
    text: doc.getText(),
    selection: doc.getText(editor.selection),
  });
  await vscode.env.clipboard.writeText(context);
  vscode.window.showInformationMessage('Clojure AI: namespace context copied. Paste it into your agent.');
}

// REPL/debug targets for sub-folder projects

function settingsText(root) {
  const file = path.join(root, '.vscode', 'settings.json');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

async function addReplTarget() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  let registered;
  try {
    registered = replTarget.listTargets(settingsText(root));
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: ${err.message}`);
    return;
  }
  const candidates = replTarget.findProjects(root).filter((p) => !registered.includes(p));
  if (candidates.length === 0) {
    vscode.window.showInformationMessage(
      'Clojure AI: no unregistered sub-folder with a deps.edn found (searched 3 levels deep).'
    );
    return;
  }
  const picked = await vscode.window.showQuickPick(candidates, {
    title: 'Clojure AI: Add REPL target',
    placeHolder: 'Which sub-folder project should Start REPL and the debugger use?',
  });
  if (!picked) {
    return;
  }
  try {
    vscode.window.showInformationMessage(`Clojure AI: ${replTarget.apply(root, 'add', picked)}`);
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: ${err.message}`);
  }
  if (panel) {
    panel.refresh();
  }
}

async function removeReplTarget() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  let registered;
  try {
    registered = replTarget.listTargets(settingsText(root));
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: ${err.message}`);
    return;
  }
  if (registered.length === 0) {
    vscode.window.showInformationMessage('Clojure AI: no sub-folder REPL targets are registered.');
    return;
  }
  const picked = await vscode.window.showQuickPick(registered, { title: 'Clojure AI: Remove REPL target' });
  if (!picked) {
    return;
  }
  try {
    vscode.window.showInformationMessage(`Clojure AI: ${replTarget.apply(root, 'remove', picked)}`);
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: ${err.message}`);
  }
  if (panel) {
    panel.refresh();
  }
}

// Dev container commands

const DEV_CONTAINERS_EXT = 'ms-vscode-remote.remote-containers';

function inDevContainer() {
  return vscode.env.remoteName === 'dev-container';
}

function hasDevcontainerConfig(root) {
  return Boolean(root) && fs.existsSync(path.join(root, '.devcontainer', 'devcontainer.json'));
}

// Runs a Dev Containers command by id; if the id is not available in this
// version, falls back to the Command Palette filtered to that command.
async function runDevContainersCommand(id, title) {
  if (!vscode.extensions.getExtension(DEV_CONTAINERS_EXT)) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: the Dev Containers extension (Microsoft) is needed to open the project in a container.',
      'Install'
    );
    if (choice === 'Install') {
      await vscode.commands.executeCommand('workbench.extensions.installExtension', DEV_CONTAINERS_EXT);
      vscode.window.showInformationMessage('Clojure AI: Dev Containers installed. Click the container button again.');
    }
    return;
  }
  const all = await vscode.commands.getCommands(true);
  if (all.includes(id)) {
    await vscode.commands.executeCommand(id);
  } else {
    await vscode.commands.executeCommand('workbench.action.quickOpen', `>${title}`);
  }
}

async function reopenInContainer() {
  if (inDevContainer()) {
    vscode.window.showInformationMessage('Clojure AI: already running inside the dev container.');
    return;
  }
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  if (!hasDevcontainerConfig(root)) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: this folder has no .devcontainer yet. Initialize the project first.',
      'Initialize project'
    );
    if (choice === 'Initialize project') {
      await initProject();
    }
    return;
  }
  await runDevContainersCommand('remote-containers.reopenInContainer', 'Dev Containers: Reopen in Container');
}

async function rebuildContainer() {
  if (inDevContainer()) {
    await runDevContainersCommand('remote-containers.rebuildContainer', 'Dev Containers: Rebuild Container');
  } else {
    await runDevContainersCommand(
      'remote-containers.rebuildAndReopenInContainer',
      'Dev Containers: Rebuild and Reopen in Container'
    );
  }
}

// Agent commands

async function installAgent() {
  const id = config().get('agentExtensionId', AGENTS.claude.extensionId);
  if (vscode.extensions.getExtension(id)) {
    vscode.window.showInformationMessage(`Clojure AI: ${id} is already installed.`);
    return;
  }
  try {
    await vscode.commands.executeCommand('workbench.extensions.installExtension', id);
    vscode.window.showInformationMessage(`Clojure AI: installed ${id}.`);
  } catch (err) {
    // Forks such as Kiro or VSCodium use Open VSX, which may not carry every extension.
    vscode.window.showErrorMessage(
      `Clojure AI: could not install ${id} from this editor's marketplace: ${err.message}`
    );
  }
}

async function selectAgent() {
  const picked = await vscode.window.showQuickPick(
    Object.values(AGENTS).map((a) => ({ label: a.label, id: a.id })),
    { placeHolder: 'Which agent should Open Agent start?' }
  );
  if (picked) {
    await config().update('agent', picked.id, vscode.ConfigurationTarget.Global);
    if (panel) {
      panel.refresh();
    }
  }
}

async function setGeminiKey() {
  const key = await vscode.window.showInputBox({
    prompt: `Gemini API key from Google AI Studio (${AGENTS.gemini.keyUrl})`,
    password: true,
    ignoreFocusOut: true,
    validateInput: (v) => (v && v.trim().length >= 20 ? null : 'Paste the full key'),
  });
  if (!key) {
    return;
  }
  // Stored in VS Code's secret storage (the OS keychain), never in settings.json.
  await extContext.secrets.store(GEMINI_SECRET, key.trim());
  vscode.window.showInformationMessage('Clojure AI: Gemini API key saved to secure storage.');
}

async function clearGeminiKey() {
  await extContext.secrets.delete(GEMINI_SECRET);
  vscode.window.showInformationMessage('Clojure AI: Gemini API key removed.');
}

async function openClaude() {
  const ext = vscode.extensions.getExtension(AGENTS.claude.extensionId);
  if (!ext) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: the Claude Code extension is not installed.',
      'Install'
    );
    if (choice === 'Install') {
      await installAgent();
    }
    return;
  }
  if (!ext.isActive) {
    await ext.activate();
  }
  const id = pickClaudeCommand(await vscode.commands.getCommands(true));
  if (id) {
    await vscode.commands.executeCommand(id);
  } else {
    await vscode.commands.executeCommand('workbench.action.quickOpen', '>Claude Code');
  }
}

async function openGemini() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  if (!(await commandExists(AGENTS.gemini.cli))) {
    vscode.window.showErrorMessage(
      'Clojure AI: Gemini CLI not found. Install it with "npm install -g @google/gemini-cli" or reopen in the dev container.'
    );
    return;
  }
  let command;
  try {
    command = geminiCommand(config().get('geminiModel', ''));
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: setting clojureAiPack.geminiModel: ${err.message}`);
    return;
  }
  const key = (await extContext.secrets.get(GEMINI_SECRET)) || null;
  if (!key && !process.env[AGENTS.gemini.envKey]) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: no Gemini API key set. Set one from Google AI Studio, or continue and sign in with Google in the CLI.',
      'Set API key',
      'Continue'
    );
    if (choice === 'Set API key') {
      await setGeminiKey();
      return openGemini();
    }
    if (choice !== 'Continue') {
      return;
    }
  }
  // The key goes into this terminal's environment only; it is not written to disk.
  const env = key ? { [AGENTS.gemini.envKey]: key } : undefined;
  runInTerminal('Clojure AI: Gemini', root, command, env);
}

async function openAgent() {
  const agent = normalizeAgent(config().get('agent', 'claude'));
  return agent === 'gemini' ? openGemini() : openClaude();
}

// Status for the sidebar

async function getStatus() {
  const root = singleRoot();
  const agent = normalizeAgent(config().get('agent', 'claude'));
  const geminiKeySet = Boolean(await extContext.secrets.get(GEMINI_SECRET));
  const claudeInstalled = Boolean(vscode.extensions.getExtension(AGENTS.claude.extensionId));
  const exists = (rel) => Boolean(root) && fs.existsSync(path.join(root, rel));

  const [hasBb, hasClojure, hasGemini] = await Promise.all([
    commandExists('bb'),
    commandExists('clojure'),
    agent === 'gemini' ? commandExists('gemini') : Promise.resolve(true),
  ]);

  const checks = [];
  if (agent === 'claude') {
    checks.push({
      ok: claudeInstalled,
      label: 'Claude Code extension',
      hint: claudeInstalled ? 'Sign in from its panel the first time.' : 'Install it below.',
    });
  } else {
    checks.push({ ok: hasGemini, label: 'Gemini CLI', hint: hasGemini ? '' : 'npm install -g @google/gemini-cli' });
    checks.push({
      ok: geminiKeySet || Boolean(process.env[AGENTS.gemini.envKey]),
      label: 'Gemini API key',
      hint: geminiKeySet ? 'Stored in secure storage.' : 'Or sign in with Google inside the CLI.',
    });
  }
  const container = inDevContainer();
  checks.push({
    ok: container,
    label: 'Running in dev container',
    hint: container
      ? ''
      : hasDevcontainerConfig(root)
        ? 'Use Reopen in container.'
        : 'Initialize the project, then reopen in container.',
  });
  checks.push({ ok: Boolean(vscode.extensions.getExtension('betterthantomorrow.calva')), label: 'Calva' });
  checks.push({ ok: hasClojure, label: 'Clojure CLI' });
  checks.push({ ok: hasBb, label: 'Babashka (bb)' });
  checks.push({
    ok: exists('AGENTS.md'),
    label: 'Project initialized',
    hint: exists('AGENTS.md') ? '' : 'Use Initialize project.',
  });
  // A REPL may run in the root or in any registered sub-folder target.
  let targets = [];
  try {
    targets = root ? replTarget.listTargets(settingsText(root)) : [];
  } catch (_) {
    targets = [];
  }
  const running = ['', ...targets].filter((t) => exists(path.join(t, '.nrepl-port')));
  checks.push({
    ok: running.length > 0,
    label: running.length > 0 ? `REPL running (${running.map((t) => t || 'root').join(', ')})` : 'REPL running',
    hint: running.length > 0 ? '' : 'Use Start REPL; the agent can also start one.',
  });

  if (root) {
    for (const server of configuredServers(root)) {
      checks.push({
        ok: server.hasSettings,
        label: `MCP: ${server.label}`,
        hint: server.hasSettings ? '' : 'Settings missing on this machine. Use Add MCP server.',
      });
    }
  }

  return {
    agent,
    checks,
    geminiKeySet,
    claudeInstalled,
    inContainer: container,
    initialized: exists('AGENTS.md'),
  };
}

function activate(context) {
  extContext = context;
  panel = new AgentPanel(context, getStatus);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('clojureAiPack.panel', panel)
  );

  const commands = {
    'clojureAiPack.initProject': initProject,
    'clojureAiPack.newSpec': newSpec,
    'clojureAiPack.startRepl': startRepl,
    'clojureAiPack.verify': verify,
    'clojureAiPack.copyNamespaceContext': copyNamespaceContext,
    'clojureAiPack.installAgent': installAgent,
    'clojureAiPack.doctor': doctor,
    'clojureAiPack.openAgent': openAgent,
    'clojureAiPack.reopenInContainer': reopenInContainer,
    'clojureAiPack.addReplTarget': addReplTarget,
    'clojureAiPack.removeReplTarget': removeReplTarget,
    'clojureAiPack.rebuildContainer': rebuildContainer,
    'clojureAiPack.selectAgent': selectAgent,
    'clojureAiPack.setGeminiKey': setGeminiKey,
    'clojureAiPack.clearGeminiKey': clearGeminiKey,
    'clojureAiPack.addMcpServer': makeAddMcpServer({
      workspaceRoot,
      commandExists,
      onChange: () => panel && panel.refresh(),
    }),
    'clojureAiPack.removeMcpServer': makeRemoveMcpServer({
      workspaceRoot,
      onChange: () => panel && panel.refresh(),
    }),
  };
  for (const [id, fn] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  }
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('clojureAiPack') && panel) {
        panel.refresh();
      }
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
