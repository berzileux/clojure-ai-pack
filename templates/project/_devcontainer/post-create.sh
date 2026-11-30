#!/usr/bin/env bash
# Installs the Clojure toolchain and agent tooling inside the dev container.
# Run from the project root (Dev Containers does this as postCreateCommand).
# Safe to run again: each step skips what is already installed.
set -euo pipefail

BIN="$HOME/.local/bin"
mkdir -p "$BIN"
export PATH="$PATH:$BIN"

have() { command -v "$1" >/dev/null 2>&1; }

step() { printf '\n== %s\n' "$1"; }

step "Cache and agent folders"
# ~/.m2 and ~/.gitlibs are Docker volumes (see devcontainer.json) so library
# downloads survive rebuilds; so are ~/.claude (with CLAUDE_CONFIG_DIR, it holds
# Claude Code's sign-in, settings and chat history) and ~/.gemini. Docker creates new volumes owned by root, which
# the vscode user cannot write to; take ownership before anything downloads.
for dir in "$HOME/.m2" "$HOME/.gitlibs" "$HOME/.claude" "$HOME/.gemini"; do
  mkdir -p "$dir" 2>/dev/null || sudo mkdir -p "$dir"
  if [ "$(stat -c %U "$dir")" != "$(id -un)" ]; then
    sudo chown -R "$(id -u):$(id -g)" "$dir"
  fi
done

step "Clojure CLI"
if ! have clojure; then
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/linux-install.sh" \
    https://github.com/clojure/brew-install/releases/latest/download/linux-install.sh
  bash "$tmp/linux-install.sh" --prefix "$HOME/.local"
  rm -rf "$tmp"
fi
clojure --version

step "Babashka"
if ! have bb; then
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/install" https://raw.githubusercontent.com/babashka/babashka/master/install
  bash "$tmp/install" --dir "$BIN"
  rm -rf "$tmp"
fi
bb --version

step "clj-kondo"
if ! have clj-kondo; then
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/install-clj-kondo" \
    https://raw.githubusercontent.com/clj-kondo/clj-kondo/master/script/install-clj-kondo
  bash "$tmp/install-clj-kondo" --dir "$BIN"
  rm -rf "$tmp"
fi
clj-kondo --version

step "bbin"
if ! have bbin; then
  curl -fsSL -o "$BIN/bbin" https://raw.githubusercontent.com/babashka/bbin/v0.2.5/bbin
  chmod +x "$BIN/bbin"
fi

# Third-party agent tooling, pinned so an upstream release cannot change the
# setup without notice. Both are by Bruce Hauman, EPL-2.0. Bump deliberately.
CLOJURE_MCP_TAG="v0.6.0"
CLOJURE_MCP_SHA="2b0213f"
CLOJURE_MCP_LIGHT_TAG="v0.2.2"
GITHUB_MCP_TAG="v2.3.0"

step "clojure-mcp $CLOJURE_MCP_TAG (live REPL for agents)"
if ! clojure -Ttools list 2>/dev/null | grep -q '^mcp'; then
  clojure -Ttools install io.github.bhauman/clojure-mcp \
    "{:git/tag \"$CLOJURE_MCP_TAG\" :git/sha \"$CLOJURE_MCP_SHA\"}" :as mcp
fi

step "clojure-mcp-light $CLOJURE_MCP_LIGHT_TAG (paren repair)"
if ! have clj-paren-repair-claude-hook; then
  bbin install https://github.com/bhauman/clojure-mcp-light.git --tag "$CLOJURE_MCP_LIGHT_TAG"
fi
if ! have clj-paren-repair; then
  bbin install https://github.com/bhauman/clojure-mcp-light.git --tag "$CLOJURE_MCP_LIGHT_TAG" \
    --as clj-paren-repair --main-opts '["-m" "clojure-mcp-light.paren-repair"]'
fi

step "github-mcp-server $GITHUB_MCP_TAG (used by Add MCP Server > GitHub)"
if ! have github-mcp-server; then
  case "$(uname -m)" in
    x86_64) gh_arch="x86_64" ;;
    aarch64|arm64) gh_arch="arm64" ;;
    *) gh_arch="" ;;
  esac
  if [ -n "$gh_arch" ]; then
    tmp="$(mktemp -d)"
    curl -fsSL -o "$tmp/gh.tar.gz" \
      "https://github.com/github/github-mcp-server/releases/download/$GITHUB_MCP_TAG/github-mcp-server_Linux_$gh_arch.tar.gz"
    tar -xzf "$tmp/gh.tar.gz" -C "$tmp"
    install -m 0755 "$tmp/github-mcp-server" "$BIN/github-mcp-server"
    rm -rf "$tmp"
  else
    echo "Unsupported CPU for github-mcp-server: $(uname -m). Skipping."
  fi
fi

step "Claude Code CLI"
# Anthropic's native installer: one download into ~/.local/bin, and Claude Code
# updates itself from there. npm is only the fallback: its many registry
# requests can stall silently on a slow connection.
export PATH="$HOME/.local/bin:$PATH"
if ! have claude; then
  if curl -fsSL --max-time 300 https://claude.ai/install.sh | bash; then
    hash -r
  else
    echo "Native installer failed; trying npm (this can take a few minutes)."
    npm install -g @anthropic-ai/claude-code || true
  fi
fi
claude --version 2>/dev/null || echo "Claude Code CLI not installed; the VS Code panel still works. Retry: curl -fsSL https://claude.ai/install.sh | bash"

step "Gemini CLI"
if ! have gemini; then
  npm install -g @google/gemini-cli
fi

step "be- commands (.clojure-ai/bin) and team scripts (scripts.d) on PATH"
# The be- commands live in the project, in .clojure-ai/bin, so be-update
# refreshes them in place and they work at once. This step puts that folder
# on PATH, once, and removes copies older versions installed in ~/.local/bin.
proj="$(pwd)"
chmod +x "$proj"/.clojure-ai/bin/be-* 2>/dev/null || true
removed_old=0
for old in add-debug remove-debug list-debug be-add-debug be-remove-debug be-list-debug \
           be-version be-update be-help; do
  if [ -e "$BIN/$old" ]; then
    rm -f "$BIN/$old"
    removed_old=1
  fi
done
path_line="export PATH=\"$proj/.clojure-ai/bin:\$PATH\""
grep -qxF "$path_line" "$HOME/.bashrc" 2>/dev/null || echo "$path_line" >> "$HOME/.bashrc"
export PATH="$proj/.clojure-ai/bin:$PATH"
# The team's shared commands in scripts.d, last on PATH so they never shadow
# be- commands or system tools.
scripts_line="export PATH=\"\$PATH:$proj/scripts.d\""
grep -qxF "$scripts_line" "$HOME/.bashrc" 2>/dev/null || echo "$scripts_line" >> "$HOME/.bashrc"
find "$proj/scripts.d" -maxdepth 1 -type f ! -name '*.md' -exec chmod +x {} + 2>/dev/null || true

step "Warm the dependency cache"
clojure -P -M:test:nrepl

step "Teach clj-kondo the libraries on the classpath"
bb kondo-init

step "Done"
bash .devcontainer/doctor.sh
if [ "$removed_old" -eq 1 ]; then
  echo
  echo "Open a new terminal to use the be- commands. Terminals opened before this"
  echo "run still point at the old copies in ~/.local/bin, which were removed."
  echo "(Or, in an open terminal: hash -r && source ~/.bashrc)"
fi
