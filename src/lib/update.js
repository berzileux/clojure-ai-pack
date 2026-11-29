'use strict';

// Brings an initialized project up to the installed pack version. Pure Node,
// shared by the "Update project files" command and the be-update terminal
// command. Three kinds of template file are treated differently:
//
//   managed  pack-owned scripts: replaced when they differ
//   config   files the user may have edited: added if missing, otherwise the
//            new version is written beside them as <file>.new for a manual merge
//   user     the user's code (src, test, dev, specs): never touched
//   seed     the team's scripts.d: added if missing, then never touched

const fs = require('fs');
const path = require('path');
const { render, targetName, toSlug, isExecutable, makeExecutable } = require('./scaffold');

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
  if (MANAGED.has(rel) || rel.startsWith('.clojure-ai/bin/')) {
    return 'managed';
  }
  if (USER_PREFIXES.some((p) => rel.startsWith(p))) {
    return 'user';
  }
  if (rel.startsWith('scripts.d/')) {
    return 'seed';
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
    } else if (current === content || kind === 'seed') {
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

// Returns the files whose executable bit could not be set.
function applyUpdate(root, plan) {
  const notExecutable = [];
  for (const item of plan) {
    const dest = path.join(root, ...item.rel.split('/'));
    if (item.action === 'add' || item.action === 'replace') {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, item.content);
      if (isExecutable(item.rel) && !makeExecutable(dest)) {
        notExecutable.push(item.rel);
      }
    } else if (item.action === 'new-copy') {
      fs.writeFileSync(`${dest}.new`, item.content);
    }
  }
  return notExecutable;
}

function summarize(plan, fromVersion, toVersion, pathMissing = false, notExecutable = []) {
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
  const commands = [...added, ...replaced].filter((r) => /^\.clojure-ai\/bin\/be-(?!lib\.sh$)/.test(r));
  if (commands.length) {
    lines.push(`be- commands updated in place: ${commands.map((r) => r.split('/').pop()).join(', ')}.`);
  }
  if (replaced.some((r) => r.startsWith('.devcontainer/')) || added.some((r) => r.startsWith('.devcontainer/'))) {
    lines.push('Dev container scripts changed: run bash .devcontainer/post-create.sh (or Rebuild container).');
  } else if (pathMissing) {
    lines.push('The be- commands are not on PATH in this shell yet: run bash .devcontainer/post-create.sh once, then open a new terminal.');
  }
  if (notExecutable.length) {
    lines.push(
      `Could not mark ${notExecutable.length} file(s) executable (this folder does not let this user chmod them). ` +
        'If a be- command then says "Permission denied", run: sudo chmod +x .clojure-ai/bin/be-* .devcontainer/*.sh'
    );
  }
  lines.push('Your code in src, test, dev and specs was not touched.');
  return { lines, added, replaced, newCopies };
}

function readVersion(root) {
  const file = path.join(root, '.clojure-ai', 'version');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

// Plans, applies and summarizes. Returns the summary.
// True when <root>/.clojure-ai/bin is not on the PATH given (the caller's).
function binMissingFromPath(root, pathEnv) {
  const bin = path.join(root, '.clojure-ai', 'bin');
  return !(pathEnv || '').split(path.delimiter).some((p) => p && path.resolve(p) === bin);
}

function updateProject(templateDir, root, packVersion, pathEnv) {
  const from = readVersion(root);
  const plan = planUpdate(templateDir, root, projectVars(root, packVersion));
  const notExecutable = applyUpdate(root, plan);
  return summarize(plan, from, packVersion, pathEnv !== undefined && binMissingFromPath(root, pathEnv), notExecutable);
}

module.exports = { MANAGED, kindOf, binMissingFromPath, projectVars, planUpdate, applyUpdate, summarize, readVersion, updateProject };
