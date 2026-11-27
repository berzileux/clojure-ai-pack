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

// Every place a terminal's be-debug may have written to: the extension's own
// temp dir and /tmp, in case the terminal and the extension host disagree.
function markerDirs(env = process.env) {
  return [...new Set([markerDir(env), path.join(os.tmpdir(), 'clojure-ai-debug'), '/tmp/clojure-ai-debug'])];
}

// Markers whose project already has its .nrepl-port, ready to connect. Stale
// markers are deleted. be-debug removes .nrepl-port before it writes the
// marker, so a port file that exists now belongs to that REPL.
function readyMarkers(dirs, now = Date.now(), log = () => {}) {
  const ready = [];
  for (const d of dirs) {
    let names;
    try {
      names = fs.readdirSync(d);
    } catch (_) {
      continue;
    }
    for (const name of names) {
      const file = path.join(d, name);
      let st;
      let target;
      try {
        st = fs.statSync(file);
        target = fs.readFileSync(file, 'utf8').trim();
      } catch (_) {
        continue;
      }
      if (now - st.mtimeMs > MAX_AGE_MS) {
        log(`stale marker removed: ${file}`);
        try {
          fs.unlinkSync(file);
        } catch (_) {
          // ignore
        }
        continue;
      }
      if (target && fs.existsSync(path.join(target, '.nrepl-port'))) {
        ready.push({ file, dir: target });
      }
    }
  }
  return ready;
}

// Deletes a marker; true if this caller removed it (so only one connect).
function claim(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch (_) {
    return false;
  }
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

module.exports = { markerDir, markerDirs, markerName, markerPath, takeMarker, readyMarkers, claim, MAX_AGE_MS };
