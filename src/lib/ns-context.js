'use strict';

// Finds the (ns ...) form in Clojure source text. The scanner understands
// strings, character literals and line comments, so parentheses inside them
// do not break the balance count. Returns null when no complete ns form exists.

function skipString(text, i) {
  // i points at the opening quote.
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') {
      j++;
    } else if (text[j] === '"') {
      return j + 1;
    }
  }
  return text.length;
}

function skipComment(text, i) {
  const end = text.indexOf('\n', i);
  return end === -1 ? text.length : end + 1;
}

function readForm(text, start) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      i = skipString(text, i);
      continue;
    }
    if (ch === ';') {
      i = skipComment(text, i);
      continue;
    }
    if (ch === '\\') {
      // Character literal such as \( or \newline: skip the backslash and the
      // next character; named characters are plain letters and harmless.
      i += 2;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
    i++;
  }
  return null;
}

function findNsForm(text) {
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      i = skipString(text, i);
      continue;
    }
    if (ch === ';') {
      i = skipComment(text, i);
      continue;
    }
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '(' && /^\(\s*ns[\s)]/.test(text.slice(i, i + 8))) {
      return readForm(text, i);
    }
    i++;
  }
  return null;
}

function nsName(nsForm) {
  if (!nsForm) {
    return null;
  }
  const match = /^\(\s*ns\s+(?:\^\S+\s+)*([^\s()\[\]{}]+)/.exec(nsForm);
  return match ? match[1] : null;
}

// Builds the text placed on the clipboard for an agent: where the code lives,
// its namespace and requires, and the selected code if any.
function buildContext({ relPath, text, selection }) {
  const nsForm = findNsForm(text);
  const lines = [];
  lines.push(`File: ${relPath}`);
  lines.push(`Namespace: ${nsName(nsForm) || '(none found)'}`);
  if (nsForm) {
    lines.push('', 'Namespace form:', '```clojure', nsForm, '```');
  }
  if (selection && selection.trim()) {
    lines.push('', 'Selected code:', '```clojure', selection.trimEnd(), '```');
  }
  lines.push(
    '',
    'Evaluate in the REPL before proposing edits. Load this namespace first with (require \'' +
      (nsName(nsForm) || 'the.ns') +
      ' :reload).'
  );
  return lines.join('\n');
}

module.exports = { findNsForm, nsName, buildContext };
