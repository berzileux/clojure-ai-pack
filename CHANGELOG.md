# Changelog

## 0.5.0

- REPL targets for sub-folder projects (for example `app/` with its own `deps.edn`): sidebar Add / Remove REPL target, and `bb add-debug <folder>`, `bb remove-debug <folder>`, `bb list-debug`. Each adds a Calva connect sequence so Start REPL and the debugger use the project closest to the open file.
- Both use one script, `.clojure-ai/repl-target.js`, shipped by Initialize. It refuses to rewrite a `settings.json` with comments or invalid JSON.
- The REPL status row recognises a REPL running in any registered target, for example "REPL running (app)".

## 0.4.4

- Sidebar buttons follow the project's state. Before Initialize, only Initialize project (leading) and Check toolchain show. After it, Initialize is hidden; it stays in the Command Palette for restoring deleted files.

## 0.4.3

- Fix Start REPL: the Calva connect sequence used the `:test` alias, whose `:main-opts` ran the test runner and exited instead of starting a REPL. A new `:dev` alias (dev and test paths, no main) is used for jack-in.
- Start REPL no longer asks for the project type or root: the connect sequence is auto-selected.
- Initialize Project now reopens the folder in the dev container automatically. Setting `clojureAiPack.afterInitialize`: `reopen` (default), `ask` or `stay`.

## 0.4.2

- Sidebar: "Reopen in container" button (outside the container) and "Rebuild container" (inside), with a status row showing which one you are in. Offers to install Dev Containers if missing.
- Initialize project now offers to reopen in the dev container straight away.

## 0.4.1

- Dev container: take ownership of the root-owned `~/.m2` and `~/.gitlibs` volumes before downloading, which caused "Error building classpath".
- `bb repl` marked as an intentional override of Babashka's built-in command, removing the warning.
- Starter files formatted to match cljfmt, so `bb verify` passes the format check on a fresh project.
- Starter schema caps `:donation/amount`. The property test found that uncapped amounts overflow `long` when summed; the cap is now a validated domain rule with its own test.

## 0.4.0

- Add MCP Server: PostgreSQL, MySQL and SQL Server through Google's MCP Toolbox for Databases (pinned 1.18.0), and GitHub through the official github-mcp-server, read-only by default. Writes the entry to both `.mcp.json` and `.gemini/settings.json`.
- Settings and secrets go to `.clojure-ai/secrets/<server>.env` (mode 600, git-ignored first). A launcher, `.clojure-ai/mcp-env.js`, loads them, so committed configs hold no credentials.
- Remove MCP Server, sidebar buttons for both, and status rows for configured servers.
- Dev container installs github-mcp-server v2.3.0.

## 0.3.0

- Clojure AI sidebar: pick Claude or Gemini, see toolchain status, and run Open agent, Start REPL, `bb verify`, Initialize project, New spec and Check toolchain.
- Gemini support: launches Gemini CLI in the project with a Google AI Studio key from VS Code secret storage. `.gemini/settings.json` gives Gemini `AGENTS.md`, clojure-mcp and the paren-repair and clj-kondo hooks.
- Claude Code is now part of the extension pack.
- clojure-mcp is pinned to v0.6.0 and starts the project's `:nrepl` alias when no REPL is running, instead of a fallback REPL in the home folder.
- `clj-paren-repair` installed for repairs outside hooks.
- Credits section for Bruce Hauman's clojure-mcp and clojure-mcp-light and the other tools used.

## 0.2.0

- `bb verify`: one gate for agents. Runs clj-kondo, the cljfmt check and all tests in a fresh JVM, stopping at the first failure.
- Made-up function detection: clj-kondo `:unresolved-var` is an error, and `bb kondo-init` teaches it every library on the classpath. `dev/user.clj` adds `exists?`, `check-symbols` and `signature` for the REPL.
- Malli in the starter project: schemas, `:malli/schema` function schemas, edge validation, and instrumentation during tests and at the REPL.
- Property tests with test.check, generated from the Malli schemas.
- `AGENTS.md`: check that functions exist before use, the REPL is not the verdict, never weaken a failing test.

## 0.1.0

- Extension pack: Calva, Error Lens, EditorConfig.
- Commands: initialize project, new spec, start REPL, copy namespace context, install agent, check toolchain.
- Project template: AGENTS.md steering, specs, deps.edn and bb.edn, clojure-mcp config, Claude Code hooks for paren repair and clj-kondo, dev container.
