#!/usr/bin/env bash
# Installs the Clojure toolchain and agent tooling inside the dev container.
# Safe to run again: each step skips what is already installed.
set -euo pipefail

BIN="$HOME/.local/bin"
mkdir -p "$BIN"
export PATH="$PATH:$BIN"

have() { command -v "$1" >/dev/null 2>&1; }

step() { printf '\n== %s\n' "$1"; }

step "Cache folders"
# ~/.m2 and ~/.gitlibs are Docker volumes (see devcontainer.json) so library
# downloads survive rebuilds. Docker creates new volumes owned by root, which
# the vscode user cannot write to; take ownership before anything downloads.
for dir in "$HOME/.m2" "$HOME/.gitlibs"; do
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
if ! have claude; then
  npm install -g @anthropic-ai/claude-code
fi

step "Gemini CLI"
if ! have gemini; then
  npm install -g @google/gemini-cli
fi

step "REPL target commands (be-add-debug, be-remove-debug, be-list-debug)"
# Plain commands, so they work from inside a sub-project such as app/, where
# Babashka would read app/bb.edn and not find the root's tasks. Each walks up
# to the folder holding .clojure-ai/repl-target.js. A folder argument is taken
# relative to the current folder; without one, the current folder is used.
for action in add remove list; do
  # Names before 0.5.5, without the be- prefix.
  rm -f "$BIN/$action-debug"
  cat > "$BIN/be-$action-debug" <<WRAPPER
#!/usr/bin/env bash
set -euo pipefail
root="\$PWD"
while [ "\$root" != "/" ] && [ ! -f "\$root/.clojure-ai/repl-target.js" ]; do
  root="\$(dirname "\$root")"
done
if [ ! -f "\$root/.clojure-ai/repl-target.js" ]; then
  echo "be-$action-debug: no .clojure-ai/repl-target.js in \$PWD or above. Run it inside a project set up by the Clojure AI Pack." >&2
  exit 1
fi
here="\${PWD#"\$root"}"
here="\${here#/}"
if [ "$action" = "list" ]; then
  cd "\$root" && exec node .clojure-ai/repl-target.js list
fi
target="\${1:-}"
if [ -n "\$here" ]; then
  target="\$here\${target:+/\$target}"
fi
cd "\$root" && exec node .clojure-ai/repl-target.js $action "\$target"
WRAPPER
  chmod +x "$BIN/be-$action-debug"
done

step "be-version command"
cat > "$BIN/be-version" <<'WRAPPER'
#!/usr/bin/env bash
# Prints the Clojure AI Pack version installed in this container and the
# version this project was initialized with.
set -uo pipefail
id="berzileux.clojure-ai-pack"
ext=""
for dir in "$HOME/.vscode-server/extensions" "$HOME/.vscode-server-insiders/extensions" "$HOME/.vscode/extensions"; do
  found="$(ls -d "$dir/$id"-* 2>/dev/null | sed "s|.*/$id-||" | sort -V | tail -n 1)"
  if [ -n "$found" ]; then ext="$found"; break; fi
done
root="$PWD"
while [ "$root" != "/" ] && [ ! -d "$root/.clojure-ai" ]; do root="$(dirname "$root")"; done
proj=""
if [ -f "$root/.clojure-ai/version" ]; then proj="$(tr -d '[:space:]' < "$root/.clojure-ai/version")"; fi
echo "$id ${ext:-not installed in this container}"
echo "  extension: ${ext:-not installed here (Install from VSIX inside the container)}"
echo "  project:   ${proj:-unknown (initialized before version tracking, or not a pack project)}"
if [ -n "$ext" ] && [ -n "$proj" ] && [ "$ext" != "$proj" ]; then
  echo "  The project was created with $proj. Run Initialize again to add files new since then."
fi
WRAPPER
chmod +x "$BIN/be-version"

step "be-update command"
cat > "$BIN/be-update" <<'WRAPPER'
#!/usr/bin/env bash
# Brings this project up to the Clojure AI Pack version installed in this
# container: adds new files, updates pack scripts, and writes <file>.new
# beside config files you may have edited. Never touches src, test, dev, specs.
set -euo pipefail
id="berzileux.clojure-ai-pack"
ext=""
for dir in "$HOME/.vscode-server/extensions" "$HOME/.vscode-server-insiders/extensions" "$HOME/.vscode/extensions"; do
  # "|| true": no match is a normal outcome, not a reason for set -e to exit.
  found="$(ls -d "$dir/$id"-* 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$found" ]; then ext="$found"; break; fi
done
if [ -z "$ext" ] || [ ! -f "$ext/src/update-cli.js" ]; then
  echo "be-update: the Clojure AI Pack (0.5.4 or later) is not installed in this container. Install the .vsix here first." >&2
  exit 1
fi
root="$PWD"
while [ "$root" != "/" ] && [ ! -d "$root/.clojure-ai" ] && [ ! -f "$root/AGENTS.md" ]; do
  root="$(dirname "$root")"
done
exec node "$ext/src/update-cli.js" "$root"
WRAPPER
chmod +x "$BIN/be-update"

step "be-help command"
cat > "$BIN/be-help" <<'WRAPPER'
#!/usr/bin/env bash
# Lists the Clojure AI Pack's be- commands, or explains one: be-help <command>
set -uo pipefail

detail() {
  case "$1" in
    be-help)
      cat <<'TXT'
be-help [command]
  Without an argument, lists every be- command. With one, explains it.
TXT
      ;;
    be-version)
      cat <<'TXT'
be-version
  Prints berzileux.clojure-ai-pack <version>, then:
    extension  the pack version installed in this container
    project    the version this project was initialized with
  If they differ, run be-update.
TXT
      ;;
    be-update)
      cat <<'TXT'
be-update
  Brings this project up to the pack version installed in this container.
  Runs from any folder; finds the project root itself.
    pack scripts (post-create.sh, doctor.sh, repl-target.js, hooks)  replaced
    config you may have edited (bb.edn, deps.edn, devcontainer.json,
      .vscode/settings.json, AGENTS.md, ...)  kept; new version written as <file>.new
    your code (src, test, dev, specs)  never touched
  Afterwards: bash .devcontainer/post-create.sh (or Rebuild container) if the
  dev container scripts changed, and merge or delete any .new files.
TXT
      ;;
    be-add-debug)
      cat <<'TXT'
be-add-debug [folder]
  Registers a sub-folder project (one with its own deps.edn) as a REPL/debug
  target, so Start REPL and the debugger use it when a file under it is open.
    cd app && be-add-debug      registers app
    be-add-debug app            the same, from the project root
  Adds a Calva connect sequence to .vscode/settings.json. Refuses to rewrite a
  settings.json with comments or invalid JSON.
TXT
      ;;
    be-remove-debug)
      cat <<'TXT'
be-remove-debug [folder]
  Unregisters a REPL/debug target. Same folder rules as be-add-debug.
TXT
      ;;
    be-list-debug)
      cat <<'TXT'
be-list-debug
  Lists registered REPL/debug targets, and sub-folder projects with a
  deps.edn that are not registered yet.
TXT
      ;;
    *)
      echo "be-help: no command named $1. Run be-help for the list." >&2
      return 1
      ;;
  esac
}

if [ $# -gt 0 ]; then
  detail "$1"
  exit $?
fi

version="$(command -v be-version >/dev/null 2>&1 && be-version | head -n 1)"
echo "Clojure AI Pack commands${version:+ ($version)}"
echo
missing=0
row() {
  local mark=" "
  if ! command -v "$1" >/dev/null 2>&1; then mark="!"; missing=1; fi
  printf ' %s %-17s %-50s %s\n' "$mark" "$1" "$2" "$3"
}
printf '   %-17s %-50s %s\n' "COMMAND" "WHAT IT DOES" "EXAMPLE"
printf '   %-17s %-50s %s\n' "-------" "------------" "-------"
row be-help         "This list; be-help <command> for details"        "be-help be-update"
row be-version      "Pack version here, and the project's version"     "be-version"
row be-update       "Bring project files up to the installed pack"     "be-update"
row be-add-debug    "Register a sub-folder project as a REPL target"   "cd app && be-add-debug"
row be-remove-debug "Unregister a REPL target"                          "cd app && be-remove-debug"
row be-list-debug   "List REPL targets and unregistered projects"      "be-list-debug"
echo
echo "Project tasks (from the project root): bb verify, bb test, bb lint, bb fmt,"
echo "bb repl, bb kondo-init, bb doctor. Run 'bb tasks' for the full list."
if [ "$missing" -eq 1 ]; then
  echo
  echo "! not installed in this container yet: run bash .devcontainer/post-create.sh"
fi
WRAPPER
chmod +x "$BIN/be-help"

step "Warm the dependency cache"
clojure -P -M:test:nrepl

step "Teach clj-kondo the libraries on the classpath"
bb kondo-init

step "Done"
bash .devcontainer/doctor.sh
