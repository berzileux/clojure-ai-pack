#!/usr/bin/env node
'use strict';

// Registers sub-folder Clojure projects as Calva REPL/debug targets by adding
// or removing connect sequences in .vscode/settings.json.
//
//   node .clojure-ai/repl-target.js add <folder>
//   node .clojure-ai/repl-target.js remove <folder>
//   node .clojure-ai/repl-target.js list
//
// Run from the project root. The be-add-debug / be-remove-debug /
// be-list-debug commands and the bb add-debug / remove-debug / list-debug
// tasks do that for you.
// The Clojure AI Pack sidebar uses the same functions, so both stay in step.
// No dependencies beyond Node.

const fs = require('fs');
const path = require('path');

const SETTINGS = path.join('.vscode', 'settings.json');
const KEY = 'calva.replConnectSequences';
const SKIP_DIRS = new Set(['.git', 'node_modules', '.cpcache', 'target', '.clojure-ai', '.lsp', '.clj-kondo', '.calva', 'dist']);

// "app", "./app/", "services\\api" -> ["app"], ["services", "api"]. Rejects
// absolute paths, "..", and the root itself, which the template already covers.
function toSegments(folder) {
  if (typeof folder !== 'string' || !folder.trim()) {
    throw new Error('give a folder, for example: app');
  }
  const raw = folder.trim().replace(/\\/g, '/');
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    throw new Error('use a folder relative to the project root, for example: app');
  }
  const segments = raw.split('/').filter((s) => s && s !== '.');
  if (segments.length === 0) {
    throw new Error('the project root already has its own REPL target');
  }
  for (const s of segments) {
    if (s === '..' || !/^[A-Za-z0-9._-]+$/.test(s)) {
      throw new Error(`invalid folder name: ${folder}`);
    }
  }
  return segments;
}

function sameRoot(seq, segments) {
  const p = Array.isArray(seq.projectRootPath) ? seq.projectRootPath.filter((s) => s !== '.') : [];
  return p.length === segments.length && p.every((s, i) => s === segments[i]);
}

function parseSettings(text) {
  if (!text || !text.trim()) {
    return {};
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `${SETTINGS} is not plain JSON (comments or a trailing comma?). Fix it or add the connect sequence by hand; nothing was changed.`
    );
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`${SETTINGS} is not a JSON object; nothing was changed.`);
  }
  return doc;
}

function sequences(doc) {
  return Array.isArray(doc[KEY]) ? doc[KEY] : [];
}

// True when a deps.edn text defines a :dev alias. A text check is enough here:
// it only decides whether the jack-in menu preselects :dev.
function hasDevAlias(depsText) {
  const at = depsText.indexOf(':aliases');
  return at !== -1 && /[{\s,]:dev\s*\{/.test(depsText.slice(at));
}

function targetSequence(segments, devAlias) {
  const seq = {
    name: `${segments.join('/')} (deps.edn)`,
    projectType: 'deps.edn',
    cljsType: 'none',
    autoSelectForJackIn: true,
    autoSelectForConnect: true,
    projectRootPath: segments,
  };
  if (devAlias) {
    seq.menuSelections = { cljAliases: ['dev'] };
  }
  return seq;
}

function addTarget(settingsText, segments, devAlias) {
  const doc = parseSettings(settingsText);
  const seqs = sequences(doc);
  const existing = seqs.find((s) => sameRoot(s, segments));
  if (existing) {
    // Targets added before 0.7.0 lack autoSelectForConnect, which be-debug and
    // the sidebar's Debug rely on to connect without a menu.
    if (existing.autoSelectForConnect === true) {
      return { text: settingsText, changed: false };
    }
    existing.autoSelectForConnect = true;
    return { text: JSON.stringify(doc, null, 2) + '\n', changed: true, upgraded: true };
  }
  doc[KEY] = [...seqs, targetSequence(segments, devAlias)];
  return { text: JSON.stringify(doc, null, 2) + '\n', changed: true };
}

function removeTarget(settingsText, segments) {
  const doc = parseSettings(settingsText);
  const seqs = sequences(doc);
  const kept = seqs.filter((s) => !sameRoot(s, segments));
  if (kept.length === seqs.length) {
    return { text: settingsText, changed: false };
  }
  doc[KEY] = kept;
  return { text: JSON.stringify(doc, null, 2) + '\n', changed: true };
}

// Registered sub-folder targets (the root sequence is not listed).
function listTargets(settingsText) {
  return sequences(parseSettings(settingsText))
    .map((s) => (Array.isArray(s.projectRootPath) ? s.projectRootPath.filter((p) => p !== '.') : []))
    .filter((p) => p.length > 0)
    .map((p) => p.join('/'));
}

// Sub-folders (up to `depth` levels) that contain a deps.edn.
function findProjects(root, depth = 3) {
  const found = [];
  function walk(dir, rel, level) {
    if (level > depth) {
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name) || e.name.startsWith('.')) {
        continue;
      }
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      const childDir = path.join(dir, e.name);
      if (fs.existsSync(path.join(childDir, 'deps.edn'))) {
        found.push(childRel);
      }
      walk(childDir, childRel, level + 1);
    }
  }
  walk(root, '', 1);
  return found.sort();
}

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

// Applies add/remove to a project on disk. Returns a message for the user.
function apply(root, action, folder) {
  const segments = toSegments(folder);
  const rel = segments.join('/');
  const settingsPath = path.join(root, SETTINGS);
  const current = readIfExists(settingsPath);

  if (action === 'add') {
    const depsPath = path.join(root, ...segments, 'deps.edn');
    if (!fs.existsSync(depsPath)) {
      throw new Error(`${rel}/deps.edn not found; a REPL target needs a deps.edn project.`);
    }
    const result = addTarget(current, segments, hasDevAlias(fs.readFileSync(depsPath, 'utf8')));
    if (!result.changed) {
      return `${rel} is already a REPL target.`;
    }
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, result.text);
    if (result.upgraded) {
      return `${rel} is already a REPL target; enabled automatic Calva connect for it.`;
    }
    return `Added ${rel} as a REPL target. Open a file under ${rel}/ and use Start REPL; Calva picks the target closest to the open file.`;
  }
  if (action === 'remove') {
    const result = removeTarget(current, segments);
    if (!result.changed) {
      return `${rel} was not a REPL target.`;
    }
    fs.writeFileSync(settingsPath, result.text);
    return `Removed ${rel} as a REPL target.`;
  }
  throw new Error(`unknown action: ${action}`);
}

// The connect sequence name for a project folder: "" or "." is the root.
function sequenceName(settingsText, folder) {
  const segments = folder && folder !== '.' ? toSegments(folder) : [];
  const seq = sequences(parseSettings(settingsText)).find((s) => {
    const p = Array.isArray(s.projectRootPath) ? s.projectRootPath.filter((x) => x !== '.') : [];
    return p.length === segments.length && p.every((x, i) => x === segments[i]);
  });
  return seq ? seq.name : null;
}

module.exports = {
  sequenceName,
  toSegments,
  addTarget,
  removeTarget,
  listTargets,
  findProjects,
  hasDevAlias,
  apply,
};

if (require.main === module) {
  const [action, folder] = process.argv.slice(2);
  try {
    if (action === 'list') {
      const targets = listTargets(readIfExists(SETTINGS));
      console.log(targets.length ? targets.join('\n') : '(no sub-folder REPL targets)');
      const candidates = findProjects('.').filter((p) => !targets.includes(p));
      if (candidates.length) {
        console.log(`\nNot registered yet: ${candidates.join(', ')}`);
      }
    } else if (action === 'add' || action === 'remove') {
      console.log(apply('.', action, folder));
    } else {
      console.error('usage: repl-target.js add <folder> | remove <folder> | list');
      process.exit(64);
    }
  } catch (err) {
    console.error(`repl-target: ${err.message}`);
    process.exit(1);
  }
}
