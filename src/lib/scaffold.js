'use strict';

// Pure Node helpers for copying template trees. No dependency on the vscode
// module, so they can be unit tested with node:test.

const fs = require('fs');
const path = require('path');

// Template entries whose names start with "_" are written with a leading ".".
// Dotfiles are stored this way so packaging tools never drop or treat them
// as ignore files for the extension itself.
function targetName(name) {
  return name.startsWith('_') ? '.' + name.slice(1) : name;
}

// Shell scripts and the be- commands in .clojure-ai/bin must stay executable.
// (On a Windows host chmod has no effect; post-create.sh sets the bits in the
// container.)
function isExecutable(rel) {
  const r = rel.split(path.sep).join('/');
  return (r.endsWith('.sh') && !r.endsWith('/be-lib.sh')) || /^\.clojure-ai\/bin\/be-(?!lib\.sh$)/.test(r);
}

// Sets the executable bit, best effort. A file in a folder shared from Windows
// may refuse chmod (EPERM) for a user who does not own it; that must not stop
// an update half-way. Returns false when the bit could not be set.
function makeExecutable(file) {
  try {
    if ((fs.statSync(file).mode & 0o111) === 0o111) {
      return true;
    }
    fs.chmodSync(file, 0o755);
    return true;
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'EROFS'].includes(err.code)) {
      return false;
    }
    throw err;
  }
}

function render(text, vars) {
  return text.replace(/\{\{([a-z0-9-]+)\}\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  );
}

// Copies every file under srcDir into destDir. Existing files are never
// overwritten; they are reported in `skipped` so the caller can tell the user.
function copyTree(srcDir, destDir, vars = {}, rel = '') {
  const result = { created: [], skipped: [] };
  const entries = fs.readdirSync(path.join(srcDir, rel), { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const srcRel = path.join(rel, entry.name);
    // Path segments are rendered too, so templates/src/{{ns-path}} becomes
    // src/my_app for a project named my-app.
    const destRel = path.join(
      ...srcRel.split(path.sep).map((seg) => render(targetName(seg), vars))
    );
    const destPath = path.join(destDir, destRel);

    if (entry.isDirectory()) {
      fs.mkdirSync(destPath, { recursive: true });
      const sub = copyTree(srcDir, destDir, vars, srcRel);
      result.created.push(...sub.created);
      result.skipped.push(...sub.skipped);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    if (fs.existsSync(destPath)) {
      result.skipped.push(destRel);
      continue;
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const raw = fs.readFileSync(path.join(srcDir, srcRel), 'utf8');
    fs.writeFileSync(destPath, render(raw, vars));
    if (isExecutable(destRel) && !makeExecutable(destPath)) {
      result.notExecutable = (result.notExecutable || []).concat(destRel);
    }
    result.created.push(destRel);
  }
  return result;
}

// Lowercase, hyphen separated, safe as a directory name and a Clojure
// namespace segment once hyphens are kept.
function toSlug(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

module.exports = { copyTree, render, targetName, toSlug, isExecutable, makeExecutable };
