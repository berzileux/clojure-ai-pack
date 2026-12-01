'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const vscode = require('vscode');
const { copyTree, toSlug } = require('./lib/scaffold');
const { buildContext } = require('./lib/ns-context');
const { AGENTS, pickClaudeCommand, geminiCommand, normalizeAgent } = require('./lib/agents');
const { AgentPanel } = require('./panel');
// The same module the project's be-add-debug / be-remove-debug commands and
// bb add-debug / remove-debug tasks run.
const replTarget = require('../templates/project/_clojure-ai/repl-target');
const { updateProject: runUpdate, recordBaseline } = require('./lib/update');
const debugMarker = require('./lib/debug-marker');
const { checkInitTarget } = require('./lib/init-guard');
const prereqs = require('./lib/prereqs');
const { makeAddMcpServer, makeRemoveMcpServer, configuredServers } = require('./mcp-commands');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const PACK = require('../package.json');
const PACK_ID = `${PACK.publisher}.${PACK.name}`;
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

// Initialize only in an empty folder; see lib/init-guard.js.
async function initTargetAllowed(root) {
  const check = checkInitTarget(root);
  if (check.ok) {
    return true;
  }
  if (check.reason === 'initialized') {
    const choice = await vscode.window.showInformationMessage(
      'Clojure AI: this folder is already a Clojure AI project. To bring its files up to date, use Update project files.',
      'Update project files'
    );
    if (choice) {
      await vscode.commands.executeCommand('clojureAiPack.updateProject');
    }
    return false;
  }
  const why =
    check.reason === 'protected'
      ? `${root} is a home folder or a drive root.`
      : `${root} is not empty: ${check.entries.slice(0, 5).join(', ')}${check.entries.length > 5 ? `, and ${check.entries.length - 5} more` : ''}.`;
  const choice = await vscode.window.showWarningMessage(
    `Clojure AI: a new project needs an empty folder. ${why}`,
    {
      modal: true,
      detail:
        'Initialize never mixes the pack\'s files into existing work. Select an empty folder instead (a fresh clone with only README, LICENSE or .gitignore is fine); you can create one in the dialog with New Folder. ' +
        'To bring an existing Clojure project in, put it in a sub-folder of a Clojure AI project and run be-init there.',
    },
    'Select an empty folder…'
  );
  if (choice) {
    await pickEmptyFolderAndInit();
  }
  return false;
}

// Lets the user pick (or create) an empty folder, opens it, and initializes it
// as soon as the window has reopened there. Opening a folder restarts the
// extension, so the request is kept in globalState for a few minutes.
const PENDING_INIT = 'clojureAiPack.pendingInit';

async function pickEmptyFolderAndInit() {
  for (;;) {
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      openLabel: 'Use this empty folder',
      title: 'Select or create (New Folder) an empty folder for the new Clojure AI project',
    });
    if (!picked || !picked[0]) {
      return;
    }
    const folder = picked[0].fsPath;
    const check = checkInitTarget(folder);
    if (check.ok) {
      await extContext.globalState.update(PENDING_INIT, { path: folder, at: Date.now() });
      await vscode.commands.executeCommand('vscode.openFolder', picked[0]);
      return;
    }
    const why =
      check.reason === 'initialized'
        ? 'is already a Clojure AI project'
        : check.reason === 'protected'
          ? 'is a home folder or a drive root'
          : `is not empty (${check.entries.slice(0, 3).join(', ')}${check.entries.length > 3 ? ', …' : ''})`;
    const again = await vscode.window.showWarningMessage(
      `Clojure AI: ${path.basename(folder) || folder} ${why}. Select an empty folder.`,
      'Select another folder…'
    );
    if (!again) {
      return;
    }
  }
}

// After pickEmptyFolderAndInit reopened the window in the chosen folder.
async function runPendingInit() {
  const pending = extContext.globalState.get(PENDING_INIT);
  if (!pending) {
    return;
  }
  await extContext.globalState.update(PENDING_INIT, undefined);
  const folders = vscode.workspace.workspaceFolders || [];
  const here = folders.length === 1 ? folders[0].uri.fsPath : null;
  if (here && path.resolve(here) === path.resolve(pending.path) && Date.now() - pending.at < 5 * 60 * 1000) {
    await initProject();
  }
}

async function initProject() {
  if (!vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length === 0) {
    const choice = await vscode.window.showInformationMessage(
      'Clojure AI: choose an empty folder for the new project. It opens in VS Code and is set up straight away.',
      'Select an empty folder…'
    );
    if (choice) {
      await pickEmptyFolderAndInit();
    }
    return;
  }
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  if (!(await initTargetAllowed(root))) {
    return;
  }
  const name = toSlug(path.basename(root)) || 'app';
  // Clojure namespaces use hyphens; source paths use underscores.
  const vars = {
    'project-name': name,
    'ns-root': name,
    'ns-path': name.replace(/-/g, '_'),
    'pack-version': PACK.version,
  };
  const result = copyTree(path.join(TEMPLATES, 'project'), root, vars);
  // Fingerprints of the files just written, so the first update can tell
  // untouched files from edited ones.
  recordBaseline(path.join(TEMPLATES, 'project'), root, vars);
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

// Check prerequisites: Docker installed and running, Dev Containers installed.
// Offers the fix for whatever is missing.
async function checkPrerequisites() {
  if (inDevContainer()) {
    vscode.window.showInformationMessage('Clojure AI: you are inside the dev container, so Docker and Dev Containers are working. Use Check toolchain for the tools in here.');
    return;
  }
  const docker = await prereqs.checkDocker();
  const devContainers = Boolean(vscode.extensions.getExtension(prereqs.DEV_CONTAINERS_ID));
  if (panel) {
    panel.refresh();
  }
  if (docker.running && devContainers) {
    vscode.window.showInformationMessage(
      `Clojure AI: all set. Docker ${docker.version} is running and the Dev Containers extension is installed. Next: Initialize project (or Reopen in container).`
    );
    return;
  }
  if (!devContainers) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: the Dev Containers extension is missing. It opens the project inside the dev container.',
      'Install Dev Containers'
    );
    if (choice) {
      await vscode.commands.executeCommand('workbench.extensions.installExtension', prereqs.DEV_CONTAINERS_ID);
      if (panel) {
        panel.refresh();
      }
    }
  }
  if (!docker.installed) {
    const choice = await vscode.window.showWarningMessage(
      'Clojure AI: Docker is not installed (or not on PATH). The dev container runs in Docker; install Docker Desktop, start it, then check again.',
      'Get Docker Desktop',
      'Check again'
    );
    if (choice === 'Get Docker Desktop') {
      await vscode.env.openExternal(vscode.Uri.parse(prereqs.DOCKER_DOWNLOAD));
    } else if (choice === 'Check again') {
      await checkPrerequisites();
    }
  } else if (!docker.running) {
    const choice = await vscode.window.showWarningMessage(
      `Clojure AI: Docker is installed but its engine is not running (${docker.detail}). Start Docker Desktop, wait until it says it is running, then check again.`,
      'Check again'
    );
    if (choice) {
      await checkPrerequisites();
    }
  }
}

function doctor() {
  // doctor.sh is a bash script for the container's Linux tools. On Windows,
  // outside the container, there is no toolchain to check (and bash mangles
  // Windows paths), so say where it runs instead.
  if (!inDevContainer() && process.platform === 'win32') {
    vscode.window.showInformationMessage(
      'Clojure AI: the toolchain (Java, Clojure CLI, Babashka, clj-kondo) lives in the dev container. Initialize the project and reopen it in the container; Check toolchain works there.'
    );
    return;
  }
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

// Version

function projectVersion(root) {
  const file = root ? path.join(root, '.clojure-ai', 'version') : null;
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

async function showVersion() {
  const project = projectVersion(singleRoot());
  const detail = project
    ? project === PACK.version
      ? 'This project was initialized with the same version.'
      : `This project was initialized with ${project}. Run Initialize again to add files that are new since then; existing files are kept.`
    : 'This folder was not initialized by the pack, or predates version tracking.';
  vscode.window.showInformationMessage(`${PACK_ID} ${PACK.version}. ${detail}`);
}

async function updateProject() {
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  if (!fs.existsSync(path.join(root, 'AGENTS.md')) && !fs.existsSync(path.join(root, '.clojure-ai'))) {
    vscode.window.showWarningMessage('Clojure AI: this folder is not initialized yet. Use Initialize project.');
    return;
  }
  let summary;
  try {
    summary = runUpdate(path.join(TEMPLATES, 'project'), root, PACK.version);
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: update failed: ${err.message}`);
    return;
  }
  const output = vscode.window.createOutputChannel('Clojure AI');
  summary.lines.forEach((l) => output.appendLine(l));
  if (process.platform === 'win32' && !inDevContainer()) {
    // chmod has no effect on Windows; be-update in the container sets the bits.
    output.appendLine('Updated from Windows: inside the dev container, run be-update once so new be- commands are executable.');
  }
  output.show(true);
  const merges = summary.newCopies.length;
  vscode.window.showInformationMessage(
    `Clojure AI: project updated to ${PACK.version}: ${summary.added.length} added, ${summary.replaced.length} pack scripts updated` +
      (merges ? `, ${merges} file(s) to merge (see .new files).` : '.')
  );
  if (panel) {
    panel.refresh();
  }
}

// Calva's language server outside containers

const LSP_SETTING = 'calva.enableClojureLspOnStart';
const LSP_OFFER_KEY = 'clojureAiPack.lspOfferDismissed';

// Sets Calva's clojure-lsp to "never" in the user settings of this machine.
// The project's devcontainer.json sets it back on inside the container.
async function lspOffOutsideContainers() {
  await vscode.workspace
    .getConfiguration()
    .update(LSP_SETTING, 'never', vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(
    'Clojure AI: clojure-lsp is off outside containers. Reload the window to stop the running server; inside the dev container it stays on.'
  );
}

// Offers, once, to turn clojure-lsp off when this machine has no Clojure CLI
// and the project is meant to run in a dev container. Never changes the
// setting without the user's click.
async function maybeOfferLspOff() {
  if (vscode.env.remoteName || extContext.globalState.get(LSP_OFFER_KEY)) {
    return;
  }
  const root = singleRoot();
  if (!hasDevcontainerConfig(root)) {
    return;
  }
  const current = vscode.workspace.getConfiguration().inspect(LSP_SETTING);
  if (current && current.globalValue === 'never') {
    return;
  }
  if (await commandExists('clojure')) {
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    "Clojure AI: Clojure isn't installed on this machine, only in the dev container, so Calva's language server fails here. Turn it off outside containers? It stays on inside the container.",
    'Turn off here',
    'Not now',
    "Don't ask again"
  );
  if (choice === 'Turn off here') {
    await lspOffOutsideContainers();
    await extContext.globalState.update(LSP_OFFER_KEY, true);
  } else if (choice === "Don't ask again") {
    await extContext.globalState.update(LSP_OFFER_KEY, true);
  }
}

// Debug: be-debug (terminal or sidebar) starts a REPL with debugger support
// and leaves a marker; when that REPL writes .nrepl-port, connectDebugRepl
// connects Calva to it. One path for both, so the terminal needs no clicks.

const DEBUG_WAIT_MS = 300000;
const debugWaiters = new Map(); // project dir -> resolve(port | null)

async function connectDebugRepl(root, dir) {
  const portFile = path.join(dir, '.nrepl-port');
  let port;
  try {
    port = fs.readFileSync(portFile, 'utf8').trim();
  } catch (_) {
    return;
  }
  if (!/^\d+$/.test(port)) {
    return;
  }
  const rel = path.relative(root, dir).split(path.sep).join('/');
  const label = rel || 'root';
  let name = null;
  try {
    name = replTarget.sequenceName(settingsText(root), rel);
  } catch (_) {
    name = null;
  }
  const waiter = debugWaiters.get(dir);
  debugWaiters.delete(dir);
  try {
    await vscode.commands.executeCommand('calva.connect', {
      host: 'localhost',
      port,
      ...(name ? { connectSequence: name } : {}),
    });
  } catch (err) {
    logDebug(`calva.connect failed: ${err.message}`);
    vscode.window.showErrorMessage(
      `Clojure AI: the ${label} REPL is on port ${port}, but connecting Calva failed: ${err.message}. Use Calva: Connect to a Running REPL Server.`
    );
    if (waiter) {
      waiter(null);
    }
    return;
  }
  logDebug(`calva.connect done: ${label}, port ${port}, sequence ${name || '(none)'}`);
  vscode.window.showInformationMessage(
    `Clojure AI: Calva connected to the ${label} REPL (port ${port}). Put #dbg before a defn and evaluate it (Alt+Enter) to step through it.`
  );
  if (waiter) {
    waiter(port);
  }
  if (panel) {
    panel.refresh();
  }
}

let debugLog;
function logDebug(line) {
  if (!debugLog) {
    debugLog = vscode.window.createOutputChannel('Clojure AI: Debug');
  }
  debugLog.appendLine(`${new Date().toISOString().slice(11, 19)} ${line}`);
}

// Two triggers, one check: a .nrepl-port watcher for speed, and a 2-second
// poll of the marker folders in case the watcher misses the file (it can in
// containers). readyMarkers + claim make sure each REPL is connected once.
function checkDebugMarkers(reason) {
  if (!config().get('autoConnectDebug', true)) {
    return;
  }
  const root = singleRoot();
  if (!root) {
    return;
  }
  for (const m of debugMarker.readyMarkers(debugMarker.markerDirs(), Date.now(), logDebug)) {
    if (debugMarker.claim(m.file)) {
      logDebug(`${reason}: REPL ready in ${m.dir}, connecting Calva`);
      connectDebugRepl(root, m.dir);
    }
  }
}

function watchDebugRepls(context) {
  logDebug(`watching for be-debug markers in ${debugMarker.markerDirs().join(', ')}`);
  const watcher = vscode.workspace.createFileSystemWatcher('**/.nrepl-port');
  // Any REPL starting or stopping (Calva jack-in, be-debug, the agent) updates
  // the sidebar's REPL row.
  const refresh = () => panel && panel.refresh();
  watcher.onDidCreate((uri) => {
    logDebug(`port file created: ${uri.fsPath}`);
    refresh();
    checkDebugMarkers('watcher');
  });
  watcher.onDidChange(() => checkDebugMarkers('watcher'));
  watcher.onDidDelete(refresh);
  const timer = setInterval(() => checkDebugMarkers('poll'), 2000);
  context.subscriptions.push(watcher, { dispose: () => clearInterval(timer) });
}

async function debugProject() {
  if (!inDevContainer() && process.platform === 'win32') {
    vscode.window.showWarningMessage('Clojure AI: Debug runs inside the dev container. Reopen in container first.');
    return;
  }
  const root = await workspaceRoot();
  if (!root) {
    return;
  }
  let registered = [];
  try {
    registered = replTarget.listTargets(settingsText(root));
  } catch (err) {
    vscode.window.showErrorMessage(`Clojure AI: ${err.message}`);
    return;
  }
  const choices = [
    ...(fs.existsSync(path.join(root, 'deps.edn')) ? [{ label: '(project root)', folder: '' }] : []),
    ...replTarget.findProjects(root).map((p) => ({
      label: p,
      description: registered.includes(p) ? 'REPL target' : 'will be registered',
      folder: p,
    })),
  ];
  if (choices.length === 0) {
    vscode.window.showErrorMessage('Clojure AI: no deps.edn project found to debug.');
    return;
  }
  const picked =
    choices.length === 1
      ? choices[0]
      : await vscode.window.showQuickPick(choices, {
          title: 'Clojure AI: Debug',
          placeHolder: 'Which project? Its REPL starts with debugger support, and (user/go) if it has one.',
        });
  if (!picked) {
    return;
  }
  const dir = picked.folder ? path.join(root, ...picked.folder.split('/')) : root;
  const connected = new Promise((resolve) => debugWaiters.set(dir, resolve));
  const terminal = runInTerminal(
    `Clojure AI: debug ${picked.folder || 'root'}`,
    root,
    picked.folder ? `be-debug ${picked.folder}` : 'be-debug'
  );
  const port = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Clojure AI: starting the ${picked.folder || 'root'} REPL (the first run downloads dependencies)`,
      cancellable: true,
    },
    (_progress, cancel) =>
      Promise.race([
        connected,
        new Promise((resolve) => setTimeout(() => resolve(null), DEBUG_WAIT_MS)),
        new Promise((resolve) => cancel.onCancellationRequested(() => resolve(null))),
      ])
  );
  if (!port && debugWaiters.has(dir)) {
    debugWaiters.delete(dir);
    vscode.window.showWarningMessage(
      `Clojure AI: no REPL connected for ${picked.folder || 'root'} yet. Check the terminal "${terminal.name}".`
    );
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
  // Outside the container: what the container needs on this computer.
  let prereqsOk = true;
  if (!container) {
    const docker = await prereqs.checkDocker();
    const devContainers = Boolean(vscode.extensions.getExtension(prereqs.DEV_CONTAINERS_ID));
    prereqsOk = docker.running && devContainers;
    checks.push({
      ok: docker.running,
      label: docker.running ? `Docker ${docker.version} running` : docker.installed ? 'Docker not running' : 'Docker',
      hint: docker.running ? '' : docker.installed ? 'Start Docker Desktop.' : 'Install Docker Desktop: Check prerequisites.',
    });
    checks.push({
      ok: devContainers,
      label: 'Dev Containers extension',
      hint: devContainers ? '' : 'Install it: Check prerequisites.',
    });
  }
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
  // These live in the container; outside it they are only shown if present.
  if (container || hasClojure) {
    checks.push({ ok: hasClojure, label: 'Clojure CLI' });
  }
  if (container || hasBb) {
    checks.push({ ok: hasBb, label: 'Babashka (bb)' });
  }
  checks.push({
    ok: exists('AGENTS.md'),
    label: 'Project initialized',
    hint: exists('AGENTS.md') ? '' : 'Use Initialize project.',
  });
  const projVersion = projectVersion(root);
  const upToDate = projVersion === PACK.version;
  if (exists('AGENTS.md')) {
    checks.push({
      ok: upToDate,
      label: upToDate ? `Project files ${PACK.version}` : `Project files ${projVersion || 'unknown'}`,
      hint: upToDate ? '' : `Pack is ${PACK.version}. Use Update project files (terminal: be-update).`,
    });
  }
  // A REPL may run in the root or in any registered sub-folder target.
  let targets = [];
  try {
    targets = root ? replTarget.listTargets(settingsText(root)) : [];
  } catch (_) {
    targets = [];
  }
  const running = ['', ...targets].filter((t) => exists(path.join(t, '.nrepl-port')));
  // Not running is a normal state, not a missing tool: shown as "off", not red.
  checks.push({
    ok: running.length > 0,
    idle: running.length === 0,
    label: running.length > 0 ? `REPL running (${running.map((t) => t || 'root').join(', ')})` : 'REPL not started',
    hint:
      running.length > 0
        ? ''
        : 'Start REPL, Debug, or be-debug in a terminal. A REPL in an unregistered sub-folder is not shown; use Add REPL target.',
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
    version: `${PACK_ID} ${PACK.version}`,
    agent,
    checks,
    geminiKeySet,
    claudeInstalled,
    inContainer: container,
    prereqsOk,
    initialized: exists('AGENTS.md'),
    outdated: exists('AGENTS.md') && !upToDate,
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
    'clojureAiPack.checkPrerequisites': checkPrerequisites,
    'clojureAiPack.openAgent': openAgent,
    'clojureAiPack.reopenInContainer': reopenInContainer,
    'clojureAiPack.addReplTarget': addReplTarget,
    'clojureAiPack.debug': debugProject,
    'clojureAiPack.lspOffOutsideContainers': lspOffOutsideContainers,
    'clojureAiPack.showVersion': showVersion,
    'clojureAiPack.updateProject': updateProject,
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
  watchDebugRepls(context);
  runPendingInit();

  // Checked shortly after start so it never delays activation.
  setTimeout(() => {
    maybeOfferLspOff().catch(() => {});
  }, 3000);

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
