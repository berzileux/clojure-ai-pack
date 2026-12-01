'use strict';

// Initialize only sets up an empty folder. Run in a home folder, a drive root
// or an existing project, it would scatter the pack's files among someone's
// own, so those are refused. A fresh clone of a new repository (README,
// LICENSE, .gitignore) and editor leftovers still count as empty.

const fs = require('fs');
const os = require('os');
const path = require('path');

const HARMLESS = new Set([
  '.git',
  '.gitignore',
  '.gitattributes',
  '.vscode',
  '.idea',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  'readme',
  'readme.md',
  'readme.txt',
  'license',
  'license.md',
  'license.txt',
]);

const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();

// Returns { ok: true } or { ok: false, reason, entries }:
//   initialized  already a Clojure AI project
//   protected    a filesystem root, the home folder, or a folder above it
//   not-empty    holds files other than the harmless ones above
function checkInitTarget(root, home = os.homedir()) {
  const target = norm(root);
  if (fs.existsSync(path.join(root, '.clojure-ai'))) {
    return { ok: false, reason: 'initialized', entries: [] };
  }
  const h = norm(home);
  const isFsRoot = path.parse(path.resolve(root)).root.replace(/[\\/]+$/, '').toLowerCase() === target;
  if (isFsRoot || target === h || h.startsWith(target + path.sep.toLowerCase()) || h.startsWith(target + '/')) {
    return { ok: false, reason: 'protected', entries: [] };
  }
  const entries = fs.readdirSync(root).filter((e) => !HARMLESS.has(e.toLowerCase()));
  if (entries.length) {
    return { ok: false, reason: 'not-empty', entries: entries.sort() };
  }
  return { ok: true };
}

module.exports = { checkInitTarget, HARMLESS };
