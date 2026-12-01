# Changelog

## 0.7.22

- **Check prerequisites** (sidebar button and command): checks what the dev container needs on this computer, Docker installed with its engine running and VS Code's Dev Containers extension, and offers the fix for what is missing: Install Dev Containers, Get Docker Desktop, or start Docker and Check again. Outside the container the sidebar shows both as status rows, and the button leads (ahead of Initialize project or Reopen in container) while either is missing.
- Outside the container, the Clojure CLI and Babashka rows appear only if they are installed locally, instead of showing as missing: they live in the container.

## 0.7.21

- Sidebar: before a project is initialized, Initialize project is the only action; Check toolchain appears once the project is set up.
- Fix: Check toolchain on Windows outside the dev container ran `bash` on a Windows path, which failed ("No such file or directory"). It now explains that the toolchain lives in the dev container.

## 0.7.20

- Initialize with no folder open no longer stops at "open a folder first": it offers **Select an empty folder…**, the dialog can create one (New Folder), the window opens there and the project is set up straight away, with no second click. A chosen folder that is not empty, a home folder or a drive root is explained and another one asked for. The not-empty warning uses the same wording and button. The extension now also activates after startup (`onStartupFinished`) so the setup can continue in the reopened window.

## 0.7.19

- Safety: Initialize Agent-Ready Project only sets up an empty folder. A folder with other content (it lists what is there), a home folder, a folder above it or a drive root is refused, with a button to open an empty folder instead; a fresh clone holding only README, LICENSE, .gitignore, .git or .vscode still counts as empty. An existing Clojure AI project points to Update project files. Existing Clojure code goes in a sub-folder of a Clojure AI project, set up with `be-init`.

## 0.7.18

- `agentcache/` file names follow `<type>-<topic>-<yyyy-mm-dd>.md`, with type `kb`, `note`, `issue`, `pattern`, `rule` or `other` (anything that fits none of the others), and the creation date; `agentcache/README.md` explains each type in a table. Agents ignore every other file there (apart from README.md and INDEX.md), so drafts can sit in the folder safely. `rule-` files stay people-only. Existing projects: the AGENTS.md section updates itself; `agentcache/README.md` is yours once created, so copy the new one from a fresh project or delete yours and run `be-update` to get it.

## 0.7.17

- `agentcache/`: the project's shared knowledge folder, extending AGENTS.md without editing it. Agents read `agentcache/INDEX.md` at the start of every task (Claude Code also loads it automatically through CLAUDE.md) and open the files that apply. Files are `type: note` (knowledge: problems and fixes, quirks, decisions; agents write and update these on their own) or `type: rule` (binding like AGENTS.md; only people create or change them, so an agent cannot give itself instructions). Never secrets or personal data; committed and shared. `be-update` adds the README and an empty INDEX.md if missing and never changes the folder otherwise.

## 0.7.16

- `post-create.sh` installs the Claude Code CLI with Anthropic's native installer (one download into `~/.local/bin`; Claude Code updates itself from there) instead of `npm install -g`, which could stall for many minutes without output on a slow connection to the npm registry. npm remains the fallback if the native installer fails, and a failed install no longer stops the rest of the setup.

## 0.7.15

Updates write `.new` files only when there is something for you to merge.

- Fingerprints: `.clojure-ai/manifest.json` records what the pack wrote and last offered for each config file (commit it). A config file nobody edited is replaced automatically. An edited one keeps your version and gets a `.new` only when the pack changed that file since it last offered it, so the same `.new` no longer comes back on every update. Initialize records fingerprints for new projects.
- `.vscode/settings.json` is merged instead of copied: new settings added, settings you never changed follow the pack, settings you changed are kept (the pack's new default is mentioned once), REPL targets and your own settings untouched. No `settings.json.new` any more; a file with comments is left alone and reported.
- `AGENTS.md`: the pack's rules sit between `clojure-ai-pack:begin`/`:end` markers and only that part is updated; add project rules after the end marker. An `AGENTS.md` from an earlier pack is wrapped in markers automatically when it still starts with the pack's text; anyone else's is never changed and gets an `AGENTS.md.new` holding the pack's section above their text.
- `be-update --adopt`: after merging `.new` files by hand, records the merge and deletes them.
- Projects from before 0.7.15 have no fingerprints, so their first update may still offer a `.new` for a file you edited; it says so. Merge once, run `be-update --adopt`, and later updates handle the file automatically.

## 0.7.14

- Fix: `be-init` on an empty folder stopped after writing `deps.edn` ("templates/project/src/<name>/core.clj" not found). The pack fills in `{{...}}` placeholders in every file it copies into a project, including `be-init` itself, so the template folder name in the script became the project's name. The name is now built so it survives copying, and a test checks that no `be-` script changes when copied.
- `be-init` repairs half-made projects: when `src/` or `test/` has no Clojure files it adds the starter namespace (and its test only when that namespace is there), or an empty `test/`, and creates `resources/` when `deps.edn` lists it. These folders must exist before `be-debug` starts, or they are not on the REPL's classpath; `be-init` now says to restart `be-debug` when it adds folders while a REPL is running.
- `bb lint`, `bb fmt-check` and `bb fmt` (root and sub-project templates) also cover `resources/`, so ClojureScript served from it (for example with Scittle) is checked by `bb verify`; folders that do not exist are skipped. Existing projects get this in `bb.edn.new`.
- Dev container: `MCP_TIMEOUT=60000`. clojure-mcp starts two JVMs and could miss Claude Code's default 30-second MCP startup limit (`CONNECT_TIMEOUT`). Existing projects: merge `devcontainer.json.new` and rebuild.
- AGENTS.md: "New apps go in their own sub-folder" replaces "New sub-folder projects: be-init first". A new app goes in `<root>/<app-name>/` named after the app, never into the root `src/` or another sub-project; an existing folder of that name means asking first; stack order Clojure, Hiccup, ClojureScript through Scittle, shared code in `.cljc`; then `be-init`, spec, `be-debug`/`be-eval`, `:run` alias and README, `bb verify` from the sub-folder, and stopping any started server before handing over.

- AGENTS.md (read by Claude Code through CLAUDE.md, and by Gemini CLI) opens with an absolute rule: any request for new code is Clojure (JVM apps, Babashka scripts, ClojureScript in the browser) unless the user names another language; then the agent first asks "This is a Clojure environment. Do you want to proceed to code using <language>?" and waits for a yes. Existing non-Clojure files are edited in their own language. Existing projects get it in `AGENTS.md.new` after `be-update`.

## 0.7.13

- `be-run [name] [-- args]`: runs an app without remembering its alias. Apps are `deps.edn` aliases with `:main-opts` or `:exec-fn` (not `:dev`, `:test`, `:nrepl`, `:build`), from the project in the current folder, or from every project at the root (hidden, `node_modules` and `target` folders skipped). One app runs straight away; several get a numbered menu, or, without a terminal, a list and exit code 2. Pick by alias (`web`) or project and alias (`app/web`); arguments after `--` go to the app.

## 0.7.12

- Fix: Update project files / `be-update` stopped half-way with "EPERM: operation not permitted, chmod" in a folder shared from Windows where the container user does not own the files. Setting the executable bit is now best effort: files already executable are left alone, a refused chmod is reported with the one-line fix (`sudo chmod +x ...`), and the update always finishes.

## 0.7.11

- `be-init [folder]`: sets up a sub-folder project like the root, so a project an agent creates in `app2/` works the same as the root: a starter `deps.edn` in an empty folder, or the `:dev` and `:test` aliases added to an existing one (formatting and comments kept); `dev/user.clj` with the REPL helpers; `bb.edn` with `bb verify` if there is none; `specs/`; and a Calva REPL target. Never overwrites a file; safe to rerun.
- `be-eval [--ns NS] 'CODE'`: evaluates code in the running REPL of the project in the current folder. clojure-mcp's REPL is the root project's and can fail to connect; agents now use `be-eval` as their REPL check in sub-projects and whenever clojure-mcp is unavailable.
- AGENTS.md: run `be-init` before writing code in a new sub-folder project; use `be-eval` rather than skipping the REPL check.
- `be-reload`, `be-eval` and `be-init` ignore a `bb.edn` in the current folder (`bb --config /dev/null`), so a sub-project's own Babashka dependencies are never loaded or downloaded just to run them.

## 0.7.10

- Fix: Claude Code could not sign in after the 0.7.9 rebuild ("Failed to retrieve auth status after login") because the new `~/.claude` volume was owned by root. `onCreateCommand` now takes ownership of the volume folders before VS Code starts any extension; `post-create.sh` still repairs ownership inside them. Existing projects: merge `devcontainer.json.new`, or run `sudo chown -R vscode:vscode ~/.claude ~/.gemini` once.

## 0.7.9

- Claude Code and Gemini CLI history, sign-in and settings survive container rebuilds: `~/.claude` and `~/.gemini` are Docker volumes (`clojure-ai-claude`, `clojure-ai-gemini`, shared by all Clojure AI projects, like the Maven cache), and `CLAUDE_CONFIG_DIR` points Claude Code at `~/.claude`, so `.claude.json` is kept there too. Existing projects get it in `devcontainer.json.new`; copy the current history out before the rebuild that adds the volumes (see the README).

## 0.7.8

- New projects: `dev/user.clj`'s `user` namespace has `^{:clojure.tools.namespace.repl/unload false}`, so `defonce` state there survives `be-reload`, and its docstring shows the pattern (state in a `defonce`, passed in by `go`) that keeps logins and caches across reloads. Documented in `be-help be-reload`, the README and AGENTS.md. Existing projects keep their own `dev/user.clj`; AGENTS.md.new carries the guidance.

## 0.7.7

- `be-reload --watch`: keeps running next to `be-debug` and reloads whenever a `.clj`/`.cljc` file under the project's `src/` or `dev/` changes, from the editor or an agent. It polls (container file watching is unreliable), waits for edits to settle so a multi-file change reloads once, keeps watching after a failed reload, and re-reads `.nrepl-port` each time, so restarting `be-debug` is fine.

## 0.7.6

- `be-reload [--all]`: loads saved code into the REPL `be-debug` started, without Calva, so an agent can edit, reload and check the running app. Uses cider-nrepl's refresh (changed namespaces, dependency order), with `user/halt` before and `user/go` after when the project defines them.
- `scripts.d/`: the team's shared commands. Every executable file there is a terminal command (last on PATH, so it never shadows `be-` or system commands) and is listed by `be-help`. `be-update` adds the folder and its README if missing, makes its files executable, puts it on PATH in existing containers, and never changes its contents.
- AGENTS.md: agents add commands to `scripts.d/`, never to `bb.edn`, and never create `be-` commands. Existing projects get this in `AGENTS.md.new` after `be-update`.

## 0.7.5

- Dev container: ports 32768-65535 (nREPL and other temporary ports) are no longer auto-forwarded, so the Ports tab shows your app. Existing projects get it in `.devcontainer/devcontainer.json.new` after `be-update`; merge it, then Rebuild Container.

## 0.7.3

- Auto-connect after `be-debug` no longer depends only on VS Code's file watcher, which can miss files in a container: the extension also checks for be-debug's request every 2 seconds, in both the extension's temp folder and `/tmp`, and connects once the project's `.nrepl-port` exists.
- Every auto-connect step is logged to the **Clojure AI: Debug** output channel, so a failed connect says why.

## 0.7.2

- Sidebar: the REPL row updates the moment a REPL starts or stops (Calva jack-in, Debug, `be-debug`, or the agent), instead of only when the panel is reopened.
- A REPL that is not running shows as grey "off · REPL not started" rather than red "missing", since it is a normal state, not a broken tool.

## 0.7.1

- `be-debug` in a terminal now connects Calva automatically, the same as the sidebar's Debug button. `be-debug` leaves a marker in `$TMPDIR/clojure-ai-debug/`; when that REPL writes `.nrepl-port`, the extension connects Calva with the project's connect sequence. Markers older than 15 minutes are ignored, and Calva's own jack-in is never connected twice.
- New setting `clojureAiPack.autoConnectDebug` (default on).
- Run `be-update` in existing projects to get the new `be-debug`.

## 0.7.0

- Debug, in one step: the sidebar's **Debug** (and `be-debug [folder]` in the terminal) starts a project's REPL with nREPL and cider-nrepl, so Calva's debugger works, using the project's `:dev` alias if it has one, and runs `user/go` if the project defines it, so the app is up. The sidebar then connects Calva automatically. Works for the root project and any sub-project such as `app/`, with nothing added to their `deps.edn`.
- REPL targets now also set `autoSelectForConnect`, so Calva's Connect picks the right project without a menu. Targets added earlier get it the next time `be-add-debug` or `be-debug` runs on them.

## 0.6.1

- `post-create.sh` ends with a reminder to open a new terminal when it removed old `be-` copies from `~/.local/bin`, since terminals already open still point at them.
- `be-update` marks every `be-` command executable after each run, so commands written from Windows (for example by the sidebar's Update project files) always run in the container. Its body is read in full before it runs, so replacing itself mid-update is safe.
- The sidebar's Update project files, run on Windows, says to run `be-update` once in the container.

## 0.6.0

- The `be-` commands moved from `~/.local/bin` (written by `post-create.sh`) into the project, in `.clojure-ai/bin`, which the dev container puts on PATH. `be-update` now refreshes them in place, so a changed or new command works at once; `post-create.sh` is needed only when `be-update` says the dev container scripts changed.
- `post-create.sh` adds `.clojure-ai/bin` to PATH once (in `.bashrc`, and `devcontainer.json` sets it for new containers) and removes the copies older versions put in `~/.local/bin`.
- Upgrading from 0.5.x: `be-update`, then `bash .devcontainer/post-create.sh` once, then a new terminal.

## 0.5.6

- `be-help` lists every `be-` command in a table, marks any not installed yet, and points to the `bb` project tasks. `be-help <command>` explains one command.

## 0.5.5

- Container commands follow one naming standard, `be-<command>`: `add-debug`, `remove-debug` and `list-debug` are now `be-add-debug`, `be-remove-debug` and `be-list-debug`, next to `be-version` and `be-update`. `post-create.sh` removes the old names. The `bb add-debug` / `remove-debug` / `list-debug` tasks are unchanged.
- `bb doctor` reports whether the `be-` commands are installed.

## 0.5.4

- Update Project Files (sidebar, shown first when a project is older than the pack; command palette; `be-update` in the container terminal from any folder). Adds new template files, replaces pack scripts, and writes `<file>.new` beside config you may have edited. Never touches `src`, `test`, `dev` or `specs`.
- Status row "Project files <version>" shows whether a project matches the installed pack.
- `.gitignore` ignores `*.new` merge leftovers.

## 0.5.3

- `be-version` in the dev container prints `berzileux.clojure-ai-pack <version>`, with the extension version installed in the container and the version the project was initialized with. Also shown at the bottom of the sidebar, by the command Show Version, and at the top of `bb doctor`.
- Initialize records the pack version in `.clojure-ai/version`.

## 0.5.2

- Outside a container, on a machine without the Clojure CLI, offers once to set `calva.enableClojureLspOnStart` to `never` in user settings, which stops Calva's "LSP classpath lookup failed" warning. It changes the setting only when you click "Turn off here". Also available as the command Turn Off Clojure-LSP Outside Containers.
- Activates when a folder contains `deps.edn` or a dev container config, so that offer can appear without opening the sidebar first.

## 0.5.1

- `add-debug`, `remove-debug` and `list-debug` commands installed in the dev container. They work from any folder, including inside a sub-project such as `app/`, where `bb add-debug` cannot (Babashka reads only the current folder's `bb.edn`). Without an argument they use the current folder.
- `devcontainer.json` turns Calva's clojure-lsp on inside the container, so it can be switched off on Windows, where the Clojure CLI is absent.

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
