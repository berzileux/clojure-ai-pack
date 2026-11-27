'use strict';

// Brings an initialized project up to the installed pack version. Pure Node,
// shared by the "Update project files" command and the be-update terminal
// command. Three kinds of template file are treated differently:
//
//   managed  pack-owned scripts: replaced when they differ
//   config   files the user may have edited: added if missing, otherwise the
//            new version is written beside them as <file>.new for a manual merge
//   user     the user's code (src, test, dev, specs): never touched

const fs = require('fs');
const path = require('path');
const { render, targetName, toSlug } = require('./scaffold');

const MANAGED = new Set([
  '.clojure-ai/repl-target.js',
  '.clojure-ai/version',
  '.devcontainer/post-create.sh',
  '.devcontainer/doctor.sh',
  '.claude/hooks/kondo-lint.bb',
  '.gemini/hooks/paren-repair.bb',
]);

const USER_PREFIXES = ['src/', 'test/', 'dev/', 'specs/'];

function kindOf(rel) {
  if (MANAGED.has(rel)) {
    return 'managed';
  }
  if (USER_PREFIXES.some((p) => rel.startsWith(p))) {
    return 'user';
  }
  return 'config';
}

// The same variables Initialize uses, derived from the project folder name.
function projectVars(root, packVersion) {
  const name = toSlug(path.basename(root)) || 'app';
  return {
    'project-name': name,
    'ns-root': name,
    'ns-path': name.replace(/-/g, '_'),
    'pack-version': packVersion,
  };
}

// Every template file as { rel, content }, with names and contents rendered.
function templateFiles(templateDir, vars) {
  const out = [];
  function walk(srcRel) {
    const entries = fs.readdirSync(path.join(templateDir, srcRel), { withFileTypes: true });
    for (const e of entries) {
      const childSrc = srcRel ? path.join(srcRel, e.name) : e.name;
      if (e.isDirectory()) {
        walk(childSrc);
      } else if (e.isFile()) {
        const rel = childSrc
          .split(path.sep)
          .map((seg) => render(targetName(seg), vars))
          .join('/');
        out.push({ rel, content: render(fs.readFileSync(path.join(templateDir, childSrc), 'utf8'), vars) });
      }
    }
  }
  walk('');
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

// Decides what to do with each file, without writing anything.
function planUpdate(templateDir, root, vars) {
  return templateFiles(templateDir, vars).map(({ rel, content }) => {
    const kind = kindOf(rel);
    const dest = path.join(root, ...rel.split('/'));
    const exists = fs.existsSync(dest);
    const current = exists ? fs.readFileSync(dest, 'utf8') : null;
    let action;
    if (kind === 'user') {
      action = 'skip';
    } else if (!exists) {
      action = 'add';
    } else if (current === content) {
      action = 'same';
    } else if (kind === 'managed') {
      action = 'replace';
    } else {
      const newPath = `${dest}.new`;
      const pending = fs.existsSync(newPath) ? fs.readFileSync(newPath, 'utf8') : null;
      action = pending === content ? 'pending' : 'new-copy';
    }
    return { rel, kind, action, content };
  });
}

function applyUpdate(root, plan) {
  for (const item of plan) {
    const dest = path.join(root, ...item.rel.split('/'));
    if (item.action === 'add' || item.action === 'replace') {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, item.content);
      if (dest.endsWith('.sh')) {
        fs.chmodSync(dest, 0o755);
      }
    } else if (item.action === 'new-copy') {
      fs.writeFileSync(`${dest}.new`, item.content);
    }
  }
}

function summarize(plan, fromVersion, toVersion) {
  const pick = (a) => plan.filter((p) => p.action === a).map((p) => p.rel);
  const added = pick('add');
  const replaced = pick('replace');
  const newCopies = [...pick('new-copy'), ...pick('pending')];
  const lines = [`Clojure AI Pack: project files ${fromVersion || 'unknown'} -> ${toVersion}`];
  const section = (title, items, suffix = '') => {
    if (items.length) {
      lines.push(`${title} (${items.length}):`);
      items.forEach((r) => lines.push(`  ${r}${suffix}`));
    }
  };
  section('Added', added);
  section('Updated pack scripts', replaced);
  section('Your version kept; new version written beside it, merge by hand', newCopies, '.new');
  if (!added.length && !replaced.length && !newCopies.length) {
    lines.push('Already up to date.');
  }
  if (replaced.some((r) => r.startsWith('.devcontainer/'))) {
    lines.push('Dev container scripts changed: rebuild the container, or run bash .devcontainer/post-create.sh.');
  }
  lines.push('Your code in src, test, dev and specs was not touched.');
  return { lines, added, replaced, newCopies };
}

function readVersion(root) {
  const file = path.join(root, '.clojure-ai', 'version');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

// Plans, applies and summarizes. Returns the summary.
function updateProject(templateDir, root, packVersion) {
  const from = readVersion(root);
  const plan = planUpdate(templateDir, root, projectVars(root, packVersion));
  applyUpdate(root, plan);
  return summarize(plan, from, packVersion);
}

module.exports = { MANAGED, kindOf, projectVars, planUpdate, applyUpdate, summarize, readVersion, updateProject };
