'use strict';

const vscode = require('vscode');
const { normalizeAgent } = require('./lib/agents');
const { ACTIONS, render } = require('./lib/panel-html');

// Sidebar webview: pick the agent, see what is ready, and run the common
// actions. All work is done by extension commands; the webview only posts
// the command id it wants.

const ALLOWED = new Set([
  'checkPrerequisites',
  ...ACTIONS.map(([id]) => id),
  'setGeminiKey',
  'clearGeminiKey',
  'installAgent',
  'reopenInContainer',
  'rebuildContainer',
  'updateProject',
]);

class AgentPanel {
  constructor(context, getStatus) {
    this.context = context;
    this.getStatus = getStatus;
    this.view = null;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.onDidReceiveMessage((msg) => this.onMessage(msg));
    view.onDidChangeVisibility(() => view.visible && this.refresh());
    this.refresh();
  }

  async onMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return;
    }
    if (msg.type === 'selectAgent') {
      const agent = normalizeAgent(msg.agent);
      await vscode.workspace
        .getConfiguration('clojureAiPack')
        .update('agent', agent, vscode.ConfigurationTarget.Global);
      return this.refresh();
    }
    if (msg.type === 'run' && ALLOWED.has(msg.command)) {
      await vscode.commands.executeCommand(`clojureAiPack.${msg.command}`);
      return this.refresh();
    }
  }

  async refresh() {
    if (!this.view) {
      return;
    }
    const status = await this.getStatus();
    this.view.webview.html = render(status, this.view.webview.cspSource);
  }
}

module.exports = { AgentPanel };
