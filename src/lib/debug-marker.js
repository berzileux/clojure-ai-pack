'use strict';

// be-debug leaves a marker file naming the project folder whose REPL should be
// connected to Calva. The extension watches for .nrepl-port files and connects
// only when a fresh marker exists for that folder, then deletes the marker.

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_AGE_MS = 15 * 60 * 1000;

function markerDir(env = process.env) {
  return path.join(env.TMPDIR || os.tmpdir(), 'clojure-ai-debug');
}

function markerName(dir) {
  return dir.split('/').join('_');
}

function markerPath(dir, env) {
  return path.join(markerDir(env), markerName(dir));
}

// Consumes the marker for `dir` if it exists and is fresh. Returns true when
// the caller should connect.
function takeMarker(dir, env, now = Date.now()) {
  const file = markerPath(dir, env);
  let st;
  try {
    st = fs.statSync(file);
  } catch (_) {
    return false;
  }
  try {
    fs.unlinkSync(file);
  } catch (_) {
    // Another window took it first.
    return false;
  }
  return now - st.mtimeMs <= MAX_AGE_MS;
}

module.exports = { markerDir, markerName, markerPath, takeMarker, MAX_AGE_MS };
