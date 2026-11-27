# Shared by the be- commands. Sourced, not run; be-help does not list it.
# ROOT is the project this bin folder belongs to: <root>/.clojure-ai/bin.
ROOT="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[1]}")")/../.." && pwd)"

# HERE is the current folder relative to ROOT ("" at the root). Commands that
# take a folder resolve it against HERE, so "cd app && be-add-debug" means app.
be_here() {
  case "$PWD/" in
    "$ROOT"/*) HERE="${PWD#"$ROOT"}"; HERE="${HERE#/}" ;;
    *) echo "$1: run it inside $ROOT" >&2; exit 1 ;;
  esac
}

# Newest Clojure AI Pack installed in this VS Code server, or "".
be_extension_dir() {
  local id="berzileux.clojure-ai-pack" dir found
  for dir in "$HOME/.vscode-server/extensions" "$HOME/.vscode-server-insiders/extensions" "$HOME/.vscode/extensions"; do
    found="$(ls -d "$dir/$id"-* 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$found" ]; then echo "$found"; return; fi
  done
}
