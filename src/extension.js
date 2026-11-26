'use strict';

const path = require('path');
const vscode = require('vscode');
const { copyTree, toSlug } = require('./lib/scaffold');
const { buildContext } = require('./lib/ns-context');

const TEMPLATES = path.join(__dirname, '..', 'templates');

function workspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    vscode.window.showErrorMessage('Clojure AI: open a folder first.');
    return null;
  }
  if (folders.length === 1) {
    return Promise.resolve(folders[0].uri.fsPath);
  }
  return vscode.window
    .showWorkspaceFolderPick({ placeHolder: 'Pick the project folder' })
    .then((folder) => (folder ? folder.uri.fsPath : null));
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

async function installAgent() {
  const id = vscode.workspace
    .getConfiguration('clojureAiPack')
    .get('agentExtensionId', 'anthropic.claude-code');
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

function doctor() {
  const terminal = vscode.window.createTerminal('Clojure AI Doctor');
  terminal.show();
  const script = path.join(TEMPLATES, 'project', '_devcontainer', 'doctor.sh');
  terminal.sendText(`bash "${script}"`);
}

function activate(context) {
  const commands = {
    'clojureAiPack.initProject': initProject,
    'clojureAiPack.newSpec': newSpec,
    'clojureAiPack.startRepl': startRepl,
    'clojureAiPack.copyNamespaceContext': copyNamespaceContext,
    'clojureAiPack.installAgent': installAgent,
    'clojureAiPack.doctor': doctor,
  };
  for (const [id, fn] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
