'use strict';

// Pure helpers for the agent launcher. No dependency on the vscode module.

const AGENTS = {
  claude: {
    id: 'claude',
    label: 'Claude (Claude Code)',
    extensionId: 'anthropic.claude-code',
    keyUrl: null,
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini (Google AI Studio)',
    cli: 'gemini',
    envKey: 'GEMINI_API_KEY',
    keyUrl: 'https://aistudio.google.com/app/apikey',
  },
};

// Claude Code's command ids are not a documented API, so the launcher looks
// for them at runtime. Preferred ids are tried first, then anything from the
// extension whose id says it opens or focuses the chat.
const CLAUDE_PREFERRED = [
  'claude-vscode.sidebar.open',
  'claude-vscode.editor.open',
  'claude-vscode.focus',
];

function pickClaudeCommand(allCommands) {
  const set = new Set(allCommands);
  for (const id of CLAUDE_PREFERRED) {
    if (set.has(id)) {
      return id;
    }
  }
  const candidates = allCommands
    .filter((id) => /^claude[\w-]*\./i.test(id))
    .filter((id) => /(open|focus|show)/i.test(id))
    .sort();
  return candidates[0] || null;
}

const MODEL_NAME = /^[A-Za-z0-9._:-]{1,64}$/;

function validModelName(name) {
  return typeof name === 'string' && MODEL_NAME.test(name);
}

// The model name is typed into a terminal, so it must be a plain token.
// Anything else is rejected rather than quoted.
function geminiCommand(model) {
  if (model === undefined || model === null || model === '') {
    return 'gemini';
  }
  if (!validModelName(model)) {
    throw new Error(`invalid model name: ${JSON.stringify(model)}`);
  }
  return `gemini -m ${model}`;
}

function normalizeAgent(id) {
  return Object.prototype.hasOwnProperty.call(AGENTS, id) ? id : 'claude';
}

module.exports = {
  AGENTS,
  CLAUDE_PREFERRED,
  pickClaudeCommand,
  geminiCommand,
  validModelName,
  normalizeAgent,
};
