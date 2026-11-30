#!/usr/bin/env node
'use strict';

// Command-line entry for be-update: brings the project at <root> up to this
// installed pack's version.
//
//   node <extension>/src/update-cli.js <project-root> [--adopt]

const fs = require('fs');
const path = require('path');
const { updateProject } = require('./lib/update');

const PACK = require('../package.json');
const TEMPLATES = path.join(__dirname, '..', 'templates', 'project');

const root = process.argv[2];
// Projects from before 0.5.0 have AGENTS.md but no .clojure-ai folder yet.
const isProject = (dir) =>
  fs.existsSync(path.join(dir, '.clojure-ai')) || fs.existsSync(path.join(dir, 'AGENTS.md'));
if (!root || !isProject(root)) {
  process.stderr.write(
    'be-update: no Clojure AI project here or above (no .clojure-ai folder or AGENTS.md). Run it inside a project set up by the pack.\n'
  );
  process.exit(1);
}

try {
  const adopt = process.argv.includes('--adopt');
  const { lines } = updateProject(TEMPLATES, path.resolve(root), PACK.version, process.env.PATH, { adopt });
  console.log(lines.join('\n'));
} catch (err) {
  process.stderr.write(`be-update: ${err.message}\n`);
  process.exit(1);
}
