'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { copyTree } = require('../src/lib/scaffold');
const up = require('../src/lib/update');

const TEMPLATE = path.join(__dirname, '..', 'templates', 'project');
const CLI = path.join(__dirname, '..', 'src', 'update-cli.js');
const PACK_VERSION = require('../package.json').version;

// A project initialized with an older pack, then edited by its user.
function oldProject() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const root = path.join(parent, 'my-app');
  fs.mkdirSync(root);
  copyTree(TEMPLATE, root, up.projectVars(root, '0.4.0'));
  const p = (rel) => path.join(root, ...rel.split('/'));
  fs.rmSync(p('.clojure-ai/repl-target.js')); // new in a later version
  fs.writeFileSync(p('.devcontainer/post-create.sh'), '#!/bin/sh\necho old\n'); // pack script, outdated
  fs.writeFileSync(p('bb.edn'), '{:tasks {mine {:task (println "mine")}}}\n'); // user-edited config
  fs.writeFileSync(p('src/my_app/core.clj'), '(ns my-app.core)\n(defn mine [] 1)\n'); // user code
  fs.rmSync(p('test/my_app/core_test.clj')); // user deleted a test on purpose
  return { root, p };
}

test('kindOf', () => {
  assert.strictEqual(up.kindOf('.devcontainer/post-create.sh'), 'managed');
  assert.strictEqual(up.kindOf('.clojure-ai/version'), 'managed');
  assert.strictEqual(up.kindOf('bb.edn'), 'config');
  assert.strictEqual(up.kindOf('.vscode/settings.json'), 'config');
  assert.strictEqual(up.kindOf('src/x/core.clj'), 'user');
  assert.strictEqual(up.kindOf('specs/README.md'), 'user');
});

test('update adds, replaces pack scripts, writes .new for edited config, never touches user code', () => {
  const { root, p } = oldProject();
  const summary = up.updateProject(TEMPLATE, root, PACK_VERSION);

  assert.ok(summary.added.includes('.clojure-ai/repl-target.js'));
  assert.ok(fs.existsSync(p('.clojure-ai/repl-target.js')));

  assert.ok(summary.replaced.includes('.devcontainer/post-create.sh'));
  assert.match(fs.readFileSync(p('.devcontainer/post-create.sh'), 'utf8'), /be-add-debug/);
  assert.ok(fs.statSync(p('.devcontainer/post-create.sh')).mode & 0o100, 'stays executable');

  assert.ok(summary.newCopies.includes('bb.edn'));
  assert.strictEqual(fs.readFileSync(p('bb.edn'), 'utf8'), '{:tasks {mine {:task (println "mine")}}}\n');
  assert.match(fs.readFileSync(p('bb.edn.new'), 'utf8'), /add-debug/);

  assert.strictEqual(fs.readFileSync(p('src/my_app/core.clj'), 'utf8'), '(ns my-app.core)\n(defn mine [] 1)\n');
  assert.ok(!fs.existsSync(p('test/my_app/core_test.clj')), 'deleted user test is not restored');

  assert.strictEqual(fs.readFileSync(p('.clojure-ai/version'), 'utf8').trim(), PACK_VERSION);
  assert.ok(summary.lines.some((l) => /post-create\.sh/.test(l)));
  assert.ok(summary.lines[0].includes(`0.4.0 -> ${PACK_VERSION}`));
});

test('a second update changes nothing and keeps pointing at pending .new files', () => {
  const { root, p } = oldProject();
  up.updateProject(TEMPLATE, root, PACK_VERSION);
  const before = fs.statSync(p('bb.edn.new')).mtimeMs;
  const again = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.deepStrictEqual(again.added, []);
  assert.deepStrictEqual(again.replaced, []);
  assert.deepStrictEqual(again.newCopies, ['bb.edn']);
  assert.strictEqual(fs.statSync(p('bb.edn.new')).mtimeMs, before);
});

test('a fresh project from the current pack is already up to date', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const root = path.join(parent, 'fresh');
  fs.mkdirSync(root);
  copyTree(TEMPLATE, root, up.projectVars(root, PACK_VERSION));
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.ok(s.lines.includes('Already up to date.'));
});

test('the be-update CLI', () => {
  const { root } = oldProject();
  const r = spawnSync('node', [CLI, root], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Updated pack scripts/);
  assert.match(r.stdout, /bb\.edn\.new/);
  const bad = spawnSync('node', [CLI, os.tmpdir()], { encoding: 'utf8' });
  assert.strictEqual(bad.status, 1);
  assert.match(bad.stderr, /no Clojure AI project/);
});

test('be- commands live in .clojure-ai/bin, are pack-managed and executable', () => {
  const { root, p } = oldProject();
  fs.rmSync(p('.clojure-ai/bin'), { recursive: true });
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION, '/usr/bin');
  for (const cmd of ['be-help', 'be-version', 'be-update', 'be-add-debug', 'be-remove-debug', 'be-list-debug']) {
    assert.ok(s.added.includes(`.clojure-ai/bin/${cmd}`), cmd);
    assert.ok(fs.statSync(p(`.clojure-ai/bin/${cmd}`)).mode & 0o100, `${cmd} executable`);
  }
  assert.strictEqual(up.kindOf('.clojure-ai/bin/be-help'), 'managed');
  assert.ok(s.lines.some((l) => /be- commands updated in place/.test(l)));
});

test('binMissingFromPath', () => {
  assert.strictEqual(up.binMissingFromPath('/w/p', '/usr/bin:/w/p/.clojure-ai/bin'), false);
  assert.strictEqual(up.binMissingFromPath('/w/p', '/usr/bin'), true);
});

test('scripts.d is seeded once and then left to the team', () => {
  const os = require('os');
  const fs = require('fs');
  const path = require('path');
  const { planUpdate, projectVars } = require('../src/lib/update');
  const tpl = path.join(__dirname, '..', 'templates', 'project');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-'));
  const vars = projectVars(root, '9.9.9');
  const first = planUpdate(tpl, root, vars).find((i) => i.rel === 'scripts.d/README.md');
  assert.strictEqual(first.kind, 'seed');
  assert.strictEqual(first.action, 'add');
  fs.mkdirSync(path.join(root, 'scripts.d'));
  fs.writeFileSync(path.join(root, 'scripts.d', 'README.md'), 'our own notes\n');
  const again = planUpdate(tpl, root, vars).find((i) => i.rel === 'scripts.d/README.md');
  assert.strictEqual(again.action, 'same');
});

test('be-reload is a managed, executable command', () => {
  const { kindOf } = require('../src/lib/update');
  const { isExecutable } = require('../src/lib/scaffold');
  assert.strictEqual(kindOf('.clojure-ai/bin/be-reload'), 'managed');
  assert.strictEqual(isExecutable('.clojure-ai/bin/be-reload'), true);
});

test('be-init and be-eval are managed commands, and the sub-project template ships', () => {
  const fs = require('fs');
  const path = require('path');
  const { kindOf } = require('../src/lib/update');
  const { isExecutable } = require('../src/lib/scaffold');
  for (const c of ['be-init', 'be-eval', 'be-run']) {
    assert.strictEqual(kindOf(`.clojure-ai/bin/${c}`), 'managed');
    assert.strictEqual(isExecutable(`.clojure-ai/bin/${c}`), true);
  }
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'templates', 'subproject', 'bb.edn')));
});

// ---- 0.7.15: fingerprints, settings merge, AGENTS.md section ----

function freshProject(name = 'fp-app') {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-'));
  const root = path.join(parent, name);
  fs.mkdirSync(root);
  const vars = up.projectVars(root, PACK_VERSION);
  copyTree(TEMPLATE, root, vars);
  up.recordBaseline(TEMPLATE, root, vars);
  return { root, p: (rel) => path.join(root, ...rel.split('/')), vars };
}

// A template directory that is the current one with some files changed.
function changedTemplate(edits) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-'));
  fs.cpSync(TEMPLATE, dir, { recursive: true });
  for (const [rel, fn] of Object.entries(edits)) {
    const f = path.join(dir, ...rel.split('/'));
    fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8')));
  }
  return dir;
}

test('an untouched config file follows the template; an edited one gets .new only when the template changed', () => {
  const { root, p } = freshProject();
  const tpl = changedTemplate({ 'bb.edn': (t) => t.replace('The gate:', 'The single gate:') });
  // untouched bb.edn: replaced, no .new
  let s = up.updateProject(tpl, root, PACK_VERSION);
  assert.ok(s.replaced.includes('bb.edn'));
  assert.match(fs.readFileSync(p('bb.edn'), 'utf8'), /The single gate:/);
  assert.ok(!fs.existsSync(p('bb.edn.new')));
  // user edits it; template unchanged since: kept quietly, no .new
  fs.writeFileSync(p('bb.edn'), fs.readFileSync(p('bb.edn'), 'utf8') + ';; mine\n');
  s = up.updateProject(tpl, root, PACK_VERSION);
  assert.deepStrictEqual(s.newCopies, []);
  assert.ok(!fs.existsSync(p('bb.edn.new')));
  assert.match(fs.readFileSync(p('bb.edn'), 'utf8'), /;; mine/);
  // template changes again: now a .new, user's file untouched
  const tpl2 = changedTemplate({ 'bb.edn': (t) => t.replace('The gate:', 'The one gate:') });
  s = up.updateProject(tpl2, root, PACK_VERSION);
  assert.deepStrictEqual(s.newCopies, ['bb.edn']);
  assert.match(fs.readFileSync(p('bb.edn'), 'utf8'), /;; mine/);
});

test('settings.json is merged: REPL targets and user values kept, new keys added, untouched values follow', () => {
  const { root, p } = freshProject('merge-app');
  const file = p('.vscode/settings.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc['calva.replConnectSequences'].push({ name: 'app (deps.edn)', projectType: 'deps.edn', projectRootPath: ['app'] });
  doc['editor.fontSize'] = 15;
  doc['files.exclude']['**/.cpcache'] = false; // user changed a pack value
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  const tpl = changedTemplate({
    '_vscode/settings.json': (t) => {
      const d = JSON.parse(t);
      d['calva.evalOnSave'] = true; // new key
      d['files.exclude']['**/.cpcache'] = 'changed'; // user's value must win
      d['files.exclude']['**/.lsp/.cache'] = false; // untouched by user: follows
      d['calva.replConnectSequences'][0].menuSelections.cljAliases = ['dev', 'test']; // root sequence, untouched: follows
      return JSON.stringify(d, null, 2);
    },
  });
  const s = up.updateProject(tpl, root, PACK_VERSION);
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(!fs.existsSync(file + '.new'));
  assert.strictEqual(after['calva.evalOnSave'], true);
  assert.strictEqual(after['editor.fontSize'], 15);
  assert.strictEqual(after['files.exclude']['**/.cpcache'], false);
  assert.strictEqual(after['files.exclude']['**/.lsp/.cache'], false);
  const seqs = after['calva.replConnectSequences'];
  assert.ok(seqs.some((x) => x.name === 'app (deps.edn)'), 'REPL target kept');
  assert.deepStrictEqual(seqs.find((x) => x.name === 'merge-app (deps.edn)').menuSelections.cljAliases, ['dev', 'test']);
  assert.ok(s.lines.some((l) => /kept your value of files\.exclude\/\*\*\/\.cpcache/.test(l)));
  // reported once only
  const again = up.updateProject(tpl, root, PACK_VERSION);
  assert.ok(!again.lines.some((l) => /kept your value/.test(l)));
  assert.ok(again.lines.includes('Already up to date.'));
});

test('settings.json with comments is left alone and reported', () => {
  const { root, p } = freshProject('jsonc-app');
  fs.writeFileSync(p('.vscode/settings.json'), '{\n  // mine\n  "a": 1\n}\n');
  const tpl = changedTemplate({ '_vscode/settings.json': (t) => t.replace('"files.exclude"', '"calva.x": 1,\n  "files.exclude"') });
  const s = up.updateProject(tpl, root, PACK_VERSION);
  assert.match(fs.readFileSync(p('.vscode/settings.json'), 'utf8'), /\/\/ mine/);
  assert.ok(s.lines.some((l) => /could not merge \(not plain JSON/.test(l)));
});

test('AGENTS.md: only the pack section changes; old unmarked pack text is migrated; foreign text gets a .new', () => {
  const { root, p } = freshProject('agents-app');
  const file = p('AGENTS.md');
  fs.appendFileSync(file, '\n- Always greet in Tagalog.\n');
  const tpl = changedTemplate({ 'AGENTS.md': (t) => t.replace('## Tests', '## Tests and checks') });
  let s = up.updateProject(tpl, root, PACK_VERSION);
  let text = fs.readFileSync(file, 'utf8');
  assert.match(text, /## Tests and checks/);
  assert.match(text, /Always greet in Tagalog/);
  assert.ok(!fs.existsSync(file + '.new'));
  assert.ok(s.lines.some((l) => /pack's section was updated/.test(l)));

  // a project from an earlier pack: the pack text without markers, plus a rule
  const { merge } = { merge: require('../src/lib/merge') };
  const block = merge.splitSection(fs.readFileSync(path.join(TEMPLATE, 'AGENTS.md'), 'utf8')).block;
  const inner = up.projectVars ? block.slice(block.indexOf('\n') + 1, block.length - merge.END.length) : '';
  const old = freshProject('old-agents');
  const rendered = require('../src/lib/scaffold').render(inner, old.vars);
  fs.writeFileSync(old.p('AGENTS.md'), rendered + '\n- Project rule.\n');
  s = up.updateProject(TEMPLATE, old.root, PACK_VERSION);
  text = fs.readFileSync(old.p('AGENTS.md'), 'utf8');
  assert.ok(text.startsWith(merge.BEGIN));
  assert.match(text, /clojure-ai-pack:end -->\n\n- Project rule\./);
  assert.ok(!fs.existsSync(old.p('AGENTS.md.new')));

  // someone else's AGENTS.md: untouched, .new = pack section + their text
  const other = freshProject('other-agents');
  // a project another tool set up: Initialize kept their file, so no fingerprint
  fs.writeFileSync(other.p('AGENTS.md'), '# Our rules\n\nUse tabs.\n');
  fs.rmSync(other.p('.clojure-ai/manifest.json'));
  up.updateProject(TEMPLATE, other.root, PACK_VERSION);
  assert.strictEqual(fs.readFileSync(other.p('AGENTS.md'), 'utf8'), '# Our rules\n\nUse tabs.\n');
  const offered = fs.readFileSync(other.p('AGENTS.md.new'), 'utf8');
  assert.ok(offered.startsWith(merge.BEGIN));
  assert.ok(offered.endsWith('# Our rules\n\nUse tabs.\n'));
});

test('a fresh project records fingerprints and the first update leaves no .new files', () => {
  const { root } = freshProject('baseline-app');
  assert.ok(fs.existsSync(path.join(root, '.clojure-ai', 'manifest.json')));
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.deepStrictEqual(s.newCopies, []);
});

test('--adopt records a hand merge: no .new now, and none until the template changes', () => {
  const { root, p } = oldProject();
  const first = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.ok(first.newCopies.includes('bb.edn'));
  const adopted = up.updateProject(TEMPLATE, root, PACK_VERSION, undefined, { adopt: true });
  assert.ok(adopted.lines.some((l) => /Recorded as already merged/.test(l)));
  assert.ok(!fs.existsSync(p('bb.edn.new')));
  const again = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.deepStrictEqual(again.newCopies, []);
  assert.strictEqual(fs.readFileSync(p('bb.edn'), 'utf8'), '{:tasks {mine {:task (println "mine")}}}\n');
});

test('agentcache is seeded once and then left to the team; CLAUDE.md loads its index', () => {
  const { root, p } = freshProject('cache-app');
  assert.ok(fs.existsSync(p('agentcache/README.md')));
  assert.ok(fs.existsSync(p('agentcache/INDEX.md')));
  assert.match(fs.readFileSync(p('CLAUDE.md'), 'utf8'), /@agentcache\/INDEX\.md/);
  fs.writeFileSync(p('agentcache/INDEX.md'), '- [note] port.md: port 8090 stays busy\n');
  fs.writeFileSync(p('agentcache/port.md'), '---\ntype: note\n---\n');
  const s = up.updateProject(TEMPLATE, root, PACK_VERSION);
  assert.strictEqual(fs.readFileSync(p('agentcache/INDEX.md'), 'utf8'), '- [note] port.md: port 8090 stays busy\n');
  assert.ok(!fs.existsSync(p('agentcache/INDEX.md.new')));
  assert.deepStrictEqual(s.newCopies, []);
  assert.strictEqual(up.kindOf('agentcache/anything.md'), 'seed');
});
