'use strict';

// What has to be on the computer before the dev container can work: Docker
// (installed and its engine running) and VS Code's Dev Containers extension.
// Checked from the local window, before Initialize and Reopen in container.

const { execFile } = require('child_process');

const DEV_CONTAINERS_ID = 'ms-vscode-remote.remote-containers';
const DOCKER_DOWNLOAD = 'https://www.docker.com/products/docker-desktop/';

function run(cmd, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

// { installed, running, version, detail }
async function checkDocker(exec = run) {
  const server = await exec('docker', ['version', '--format', '{{.Server.Version}}']);
  if (!server.err && server.stdout) {
    return { installed: true, running: true, version: server.stdout, detail: '' };
  }
  if (server.err && server.err.code === 'ENOENT') {
    return { installed: false, running: false, version: null, detail: 'docker is not on PATH' };
  }
  const client = await exec('docker', ['--version']);
  if (client.err) {
    return { installed: false, running: false, version: null, detail: client.stderr || String(client.err.message) };
  }
  return { installed: true, running: false, version: null, detail: server.stderr.split('\n')[0] || 'the Docker engine did not answer' };
}

module.exports = { checkDocker, DEV_CONTAINERS_ID, DOCKER_DOWNLOAD };
