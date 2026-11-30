'use strict';

// How be-update changes files the user may also edit, without .new copies
// where it can avoid them:
//
//   fingerprints  .clojure-ai/manifest.json records, per file, the hash of the
//                 content the pack last wrote and of the template it last
//                 offered. A file still matching what the pack wrote was not
//                 edited, so it is replaced. An edited file gets a .new copy
//                 only when the template changed since it was last offered.
//   settings      .vscode/settings.json is merged key by key: missing keys are
//                 added, a value the user never changed follows the template,
//                 a value the user changed is kept (and reported once).
//                 Connect sequences are merged by name.
//   AGENTS.md     only the part between the pack's markers is replaced.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MANIFEST = '.clojure-ai/manifest.json';
const BEGIN = '<!-- clojure-ai-pack:begin';
const END = '<!-- clojure-ai-pack:end -->';
const SEQ_KEY = 'calva.replConnectSequences';

function hash(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function readManifest(root) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, ...MANIFEST.split('/')), 'utf8'));
    return { files: m.files || {}, settings: m.settings || {} };
  } catch (_) {
    return { files: {}, settings: {} };
  }
}

function writeManifest(root, manifest) {
  const file = path.join(root, ...MANIFEST.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  fs.writeFileSync(
    file,
    JSON.stringify({ note: 'Written by be-update: what the pack last wrote and offered. Commit it.', files: sorted(manifest.files), settings: sorted(manifest.settings) }, null, 2) + '\n'
  );
}

// ---- .vscode/settings.json ------------------------------------------------

const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const same = (a, b) => stable(a) === stable(b);

// One entry per setting the pack owns: top-level keys, keys inside top-level
// objects (files.exclude patterns), and connect sequences by name.
function settingEntries(doc) {
  const out = [];
  for (const [k, v] of Object.entries(doc)) {
    if (k === SEQ_KEY && Array.isArray(v)) {
      v.filter((s) => s && s.name).forEach((s) => out.push({ id: `${SEQ_KEY}#${s.name}`, value: s }));
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.entries(v).forEach(([sub, x]) => out.push({ id: `${k}/${sub}`, value: x }));
    } else {
      out.push({ id: k, value: v });
    }
  }
  return out;
}

function getEntry(doc, id) {
  if (id.startsWith(`${SEQ_KEY}#`)) {
    const name = id.slice(SEQ_KEY.length + 1);
    return (Array.isArray(doc[SEQ_KEY]) ? doc[SEQ_KEY] : []).find((s) => s && s.name === name);
  }
  const slash = id.indexOf('/');
  if (slash !== -1 && doc[id.slice(0, slash)] && typeof doc[id.slice(0, slash)] === 'object') {
    return doc[id.slice(0, slash)][id.slice(slash + 1)];
  }
  return slash === -1 ? doc[id] : undefined;
}

function setEntry(doc, id, value) {
  if (id.startsWith(`${SEQ_KEY}#`)) {
    const name = id.slice(SEQ_KEY.length + 1);
    const list = Array.isArray(doc[SEQ_KEY]) ? doc[SEQ_KEY] : (doc[SEQ_KEY] = []);
    const i = list.findIndex((s) => s && s.name === name);
    if (i === -1) {
      list.unshift(value);
    } else {
      list[i] = value;
    }
    return;
  }
  const slash = id.indexOf('/');
  if (slash !== -1) {
    const top = id.slice(0, slash);
    if (!doc[top] || typeof doc[top] !== 'object' || Array.isArray(doc[top])) {
      doc[top] = {};
    }
    doc[top][id.slice(slash + 1)] = value;
  } else {
    doc[id] = value;
  }
}

// Returns { text, changed, added, updated, kept, offered } or { error }.
// offered: the template value of every pack setting, to store in the manifest.
function mergeSettings(currentText, templateText, lastOffered = {}) {
  let doc;
  try {
    doc = currentText && currentText.trim() ? JSON.parse(currentText) : {};
  } catch (_) {
    return { error: 'not plain JSON (comments or a trailing comma?)' };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { error: 'not a JSON object' };
  }
  const tpl = JSON.parse(templateText);
  const result = { added: [], updated: [], kept: [], offered: {} };
  for (const { id, value } of settingEntries(tpl)) {
    result.offered[id] = stable(value);
    const current = getEntry(doc, id);
    if (current === undefined) {
      setEntry(doc, id, value);
      result.added.push(id);
    } else if (same(current, value)) {
      // already the pack's value
    } else if (lastOffered[id] !== undefined && stable(current) === lastOffered[id]) {
      // the user never changed it: follow the template
      setEntry(doc, id, value);
      result.updated.push(id);
    } else if (lastOffered[id] !== stable(value)) {
      // the user's own value: keep it, mention the pack's once
      result.kept.push({ id, suggested: value });
    }
  }
  result.changed = result.added.length > 0 || result.updated.length > 0;
  result.text = result.changed ? JSON.stringify(doc, null, 2) + '\n' : currentText;
  return result;
}

// ---- AGENTS.md ------------------------------------------------------------

function splitSection(text) {
  const b = text.indexOf(BEGIN);
  const e = text.indexOf(END);
  if (b === -1 || e === -1 || e < b) {
    return null;
  }
  return { before: text.slice(0, b), block: text.slice(b, e + END.length), after: text.slice(e + END.length) };
}

// Returns { text, action }: 'same', 'section' (pack part replaced),
// 'migrated' (old unmarked pack text wrapped in markers), or 'unmarked'
// (no markers and not recognisably the pack's: text is the suggested .new).
function mergeAgents(currentText, templateText) {
  const tpl = splitSection(templateText);
  if (!tpl) {
    return { text: templateText, action: currentText === templateText ? 'same' : 'unmarked' };
  }
  const cur = splitSection(currentText);
  if (cur) {
    if (cur.block === tpl.block) {
      return { text: currentText, action: 'same' };
    }
    return { text: cur.before + tpl.block + cur.after, action: 'section' };
  }
  // No markers yet. If the file starts with the pack's text as it is inside
  // the markers (a project made by an earlier pack, maybe with rules added at
  // the end), wrap that part and keep the rest.
  const inner = tpl.block.slice(tpl.block.indexOf('\n') + 1, tpl.block.length - END.length);
  if (currentText.startsWith(inner)) {
    const rest = currentText.slice(inner.length);
    return { text: tpl.before + tpl.block + (rest.trim() ? rest.replace(/^\n*/, '\n\n') : tpl.after), action: 'migrated' };
  }
  return { text: tpl.before + tpl.block + '\n\n' + currentText, action: 'unmarked' };
}

module.exports = { MANIFEST, hash, readManifest, writeManifest, mergeSettings, mergeAgents, splitSection, BEGIN, END };
