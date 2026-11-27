#!/usr/bin/env bash
# Reports which tools in the Clojure AI toolchain are installed.
# Exits 1 if a required tool is missing.

export PATH="$PATH:$HOME/.local/bin"
missing=0

check() {
  local name="$1" required="$2"; shift 2
  local output
  # The command's own exit status decides; head is applied afterwards so it
  # cannot mask a failure. JVM notices are dropped from the version line.
  if output="$("$@" 2>&1)"; then
    printf '  %-34s %s\n' "$name" "$(printf '%s\n' "$output" | grep -v '^Picked up' | head -n 1)"
  else
    if [ "$required" = "required" ]; then
      printf '  %-34s MISSING (required)\n' "$name"
      missing=1
    else
      printf '  %-34s missing (optional)\n' "$name"
    fi
  fi
}

echo "Clojure AI toolchain"
command -v be-version >/dev/null 2>&1 && be-version | head -n 1 | sed 's/^/  /' 
check "java"                           required java -version
check "clojure"                        required clojure --version
check "bb (babashka)"                  required bb --version
check "clj-kondo"                      required clj-kondo --version
check "clojure-mcp (clojure -Tmcp)"    optional bash -c "clojure -Ttools list | grep -E '^mcp'"
check "clj-paren-repair-claude-hook"   optional bash -c "command -v clj-paren-repair-claude-hook"
check "clj-paren-repair"               optional bash -c "command -v clj-paren-repair"
check "claude (Claude Code CLI)"       optional claude --version
check "gemini (Gemini CLI)"            optional gemini --version
check "npx (MCP Toolbox databases)"    optional npx --version
check "github-mcp-server"              optional bash -c "command -v github-mcp-server"
check "be- commands"                   optional bash -c "command -v be-help be-update be-version be-add-debug be-remove-debug be-list-debug >/dev/null && echo be-help be-update be-version be-add-debug be-remove-debug be-list-debug"

if [ "$missing" -ne 0 ]; then
  echo "Some required tools are missing. Run .devcontainer/post-create.sh or install them manually."
  exit 1
fi
echo "Required tools present."
