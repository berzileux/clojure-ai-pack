'use strict';

// Brings an initialized project up to the installed pack version. Pure Node,
// shared by the "Update project files" command and the be-update terminal
// command. Three kinds of template file are treated differently:
//
//   managed  pack-owned scripts: replaced when they differ
//   config   files the user may also edit: added if missing; replaced when
//            their fingerprint shows nobody edited them since the pack wrote
//            them; otherwise, only if the template changed since it was last
//            offered, the new version is written beside them as <file>.new
//            (.vscode/settings.json and AGENTS.md are merged instead; see merge.js)
//   user     the user's code (src, test, dev, specs): never touched
//   seed     scripts.d and agentcache: added if missing, then never touched

const fs = require('fs');
const path = require('path');
const { render, targetName, toSlug, isExecutable, makeExecutable } = require('./scaffold');
const { hash, readManifest, writeManifest, mergeSettings, mergeAgents } = require('./merge');

const SETTINGS = '.vscode/settings.json';
const AGENTS = 'AGENTS.md';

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
  if (rel.startsWith('scripts.d/') || rel.startsWith('agentcache/')) {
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
function planUpdate(templateDir, root, vars, manifest = readManifest(root)) {
  return templateFiles(templateDir, vars).map(({ rel, content: tpl }) => {
    const kind = kindOf(rel);
    const dest = path.join(root, ...rel.split('/'));
    const exists = fs.existsSync(dest);
    const current = exists ? fs.readFileSync(dest, 'utf8') : null;
    const record = manifest.files[rel] || {};
    const item = { rel, kind, content: tpl, tplHash: hash(tpl), noRecord: !record.written && !record.offered };
    const newPath = `${dest}.new`;
    const pendingText = fs.existsSync(newPath) ? fs.readFileSync(newPath, 'utf8') : null;
    if (kind === 'user') {
      return { ...item, action: 'skip' };
    }
    if (!exists) {
      return { ...item, action: 'add' };
    }
    if (current === tpl || kind === 'seed') {
      return { ...item, action: 'same' };
    }
    if (kind === 'managed') {
      return { ...item, action: 'replace' };
    }
    if (rel === SETTINGS) {
      const merged = mergeSettings(current, tpl, manifest.settings);
      if (!merged.error) {
        return { ...item, action: merged.changed ? 'merged' : 'same-settings', content: merged.text, merged };
      }
      item.mergeError = merged.error;
    }
    if (rel === AGENTS) {
      const m = mergeAgents(current, tpl);
      if (m.action === 'same') {
        return { ...item, action: 'same', content: current };
      }
      if (m.action === 'section' || m.action === 'migrated') {
        return { ...item, action: m.action, content: m.text };
      }
      // Unmarked and not recognisably the pack's: their text, unchanged, under
      // the pack's section, as a .new to accept by renaming.
      item.content = m.text;
    }
    if (record.written && hash(current) === record.written) {
      // Nobody edited it since the pack wrote it.
      return { ...item, action: 'replace' };
    }
    if (record.offered === item.tplHash) {
      // Edited, and the pack has nothing new for it since the last offer;
      // an unmerged .new from that offer is still pointed at.
      return { ...item, action: pendingText === item.content ? 'pending' : 'kept' };
    }
    return { ...item, action: pendingText === item.content ? 'pending' : 'new-copy' };
  });
}

// Writes the plan and the manifest. Returns the files whose executable bit
// could not be set.
function applyUpdate(root, plan, manifest = readManifest(root)) {
  const notExecutable = [];
  for (const item of plan) {
    const dest = path.join(root, ...item.rel.split('/'));
    const write = ['add', 'replace', 'merged', 'section', 'migrated'].includes(item.action);
    if (write) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, item.content);
      if (isExecutable(item.rel) && !makeExecutable(dest)) {
        notExecutable.push(item.rel);
      }
    } else if (item.action === 'new-copy') {
      fs.writeFileSync(`${dest}.new`, item.content);
    }
    if (item.kind === 'config') {
      // A .new left from an earlier update is obsolete once the file holds
      // the pack's current version or has been merged.
      if (write || item.action === 'same' || item.action === 'same-settings') {
        try {
          fs.unlinkSync(`${dest}.new`);
        } catch (_) {
          // none
        }
      }
      const rec = manifest.files[item.rel] || {};
      if (write || item.action === 'same') {
        rec.written = hash(item.content);
      }
      if (item.action !== 'kept') {
        rec.offered = item.tplHash;
      }
      if (item.action === 'adopted') {
        try {
          fs.unlinkSync(`${dest}.new`);
        } catch (_) {
          // none
        }
      }
      manifest.files[item.rel] = rec;
      if (item.merged) {
        Object.assign(manifest.settings, item.merged.offered);
      }
    }
  }
  writeManifest(root, manifest);
  return notExecutable;
}

// Records what a fresh project holds, so its first update can tell untouched
// files from edited ones. Called right after Initialize.
function recordBaseline(templateDir, root, vars) {
  const manifest = readManifest(root);
  for (const { rel, content } of templateFiles(templateDir, vars)) {
    if (kindOf(rel) !== 'config') {
      continue;
    }
    const dest = path.join(root, ...rel.split('/'));
    if (fs.existsSync(dest) && fs.readFileSync(dest, 'utf8') === content) {
      manifest.files[rel] = { written: hash(content), offered: hash(content) };
      if (rel === SETTINGS) {
        Object.assign(manifest.settings, mergeSettings(content, content, {}).offered);
      }
    }
  }
  writeManifest(root, manifest);
}

function summarize(plan, fromVersion, toVersion, pathMissing = false, notExecutable = []) {
  const pick = (...as) => plan.filter((p) => as.includes(p.action)).map((p) => p.rel);
  const added = pick('add');
  const replacedScripts = plan.filter((p) => p.action === 'replace' && p.kind === 'managed').map((p) => p.rel);
  const replacedConfig = plan.filter((p) => p.action === 'replace' && p.kind === 'config').map((p) => p.rel);
  const replaced = [...replacedScripts, ...replacedConfig];
  const newCopies = pick('new-copy', 'pending');
  const lines = [`Clojure AI Pack: project files ${fromVersion || 'unknown'} -> ${toVersion}`];
  const section = (title, items, suffix = '') => {
    if (items.length) {
      lines.push(`${title} (${items.length}):`);
      items.forEach((r) => lines.push(`  ${r}${suffix}`));
    }
  };
  section('Added', added);
  section('Updated pack scripts', replacedScripts);
  section('Updated (you had not edited them)', replacedConfig);
  for (const p of plan) {
    if (p.action === 'section') {
      lines.push(`${p.rel}: the pack's section was updated; your own rules outside it were kept.`);
    } else if (p.action === 'migrated') {
      lines.push(`${p.rel}: the pack's rules are now between markers; from now on updates change only that part.`);
    } else if (p.merged) {
      const m = p.merged;
      if (m.added.length || m.updated.length) {
        lines.push(`${p.rel}: merged; added ${m.added.length}, updated ${m.updated.length}; your other settings and REPL targets kept.`);
        [...m.added, ...m.updated].forEach((id) => lines.push(`  ${id}`));
      }
      m.kept.forEach((k) =>
        lines.push(`${p.rel}: kept your value of ${k.id}; the pack now suggests ${JSON.stringify(k.suggested)}.`)
      );
    } else if (p.mergeError) {
      lines.push(`${p.rel}: could not merge (${p.mergeError}); left unchanged.`);
    }
  }
  const pickNew = (noRecord) =>
    plan.filter((p) => ['new-copy', 'pending'].includes(p.action) && p.noRecord === noRecord).map((p) => p.rel);
  section('You edited these and the pack changed them too; its version is beside them, merge by hand', pickNew(false), '.new');
  section(
    "Not fingerprinted yet (made before 0.7.15), so the pack cannot tell what you changed; compare once with the version beside them",
    pickNew(true),
    '.new'
  );
  section('Recorded as already merged (be-update --adopt); no .new written', pick('adopted'));
  if (newCopies.length) {
    lines.push('After merging, run be-update --adopt so the pack records your merge and stops offering these versions.');
  }
  const changed = added.length || replaced.length || newCopies.length || pick('adopted').length || plan.some((p) => ['merged', 'section', 'migrated'].includes(p.action));
  if (!changed) {
    lines.push('Already up to date.');
  }
  const commands = [...added, ...replaced].filter((r) => /^\.clojure-ai\/bin\/be-(?!lib\.sh$)/.test(r));
  if (commands.length) {
    lines.push(`be- commands updated in place: ${commands.map((r) => r.split('/').pop()).join(', ')}.`);
  }
  if (replaced.some((r) => r.startsWith('.devcontainer/')) || added.some((r) => r.startsWith('.devcontainer/'))) {
    lines.push('Dev container files changed: Rebuild container (or run bash .devcontainer/post-create.sh for script-only changes).');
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

// options.adopt: the user has already merged the pack's current versions by
// hand; record that instead of writing .new copies.
function updateProject(templateDir, root, packVersion, pathEnv, options = {}) {
  const from = readVersion(root);
  const manifest = readManifest(root);
  let plan = planUpdate(templateDir, root, projectVars(root, packVersion), manifest);
  if (options.adopt) {
    plan = plan.map((p) => (p.action === 'new-copy' || p.action === 'pending' ? { ...p, action: 'adopted' } : p));
  }
  const notExecutable = applyUpdate(root, plan, manifest);
  return summarize(plan, from, packVersion, pathEnv !== undefined && binMissingFromPath(root, pathEnv), notExecutable);
}

module.exports = { MANAGED, kindOf, recordBaseline, binMissingFromPath, projectVars, planUpdate, applyUpdate, summarize, readVersion, updateProject };
