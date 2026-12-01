# Clojure AI Pack

An agent-ready Clojure setup for VS Code and VS Code forks (Kiro, Cursor, VSCodium). One install gives you the editor tooling and a **Clojure AI** sidebar where you pick the agent, **Claude** or **Gemini** (Google AI Studio). One command turns any folder into a project where either agent works REPL-first, follows specs, and has its edits checked automatically.

Built on [clojure-mcp](https://github.com/bhauman/clojure-mcp) and [clojure-mcp-light](https://github.com/bhauman/clojure-mcp-light) by Bruce Hauman; see [Credits](#credits).

## What you get

**Extensions (installed with the pack)**

| Extension | Why |
|---|---|
| Calva (`betterthantomorrow.calva`) | Clojure language support, REPL, paredit, clojure-lsp and clj-kondo |
| Claude Code (`anthropic.claude-code`) | The Claude agent panel. Also on Open VSX for Kiro and other forks. |
| Error Lens (`usernamehw.errorlens`) | Lint errors shown inline |
| EditorConfig (`EditorConfig.EditorConfig`) | Consistent whitespace |

## The Clojure AI sidebar

Click the **Clojure AI** icon in the Activity Bar.

- **Agent**: choose Claude or Gemini. The choice is saved in the `clojureAiPack.agent` setting.
- **Status**: shows what is ready: the agent, its key or sign-in, Calva, the Clojure CLI, Babashka, whether the project is initialized, and whether a REPL is running.
- **Actions**: Open agent, Start REPL, Run `bb verify`, Initialize project, New feature spec, Check toolchain.

| Agent | What Open agent does | Sign-in |
|---|---|---|
| Claude | Opens the Claude Code panel | Your Claude subscription (Pro, Max, Team, Enterprise) or a Claude Console account, the first time the panel opens |
| Gemini | Starts Gemini CLI in a terminal in the project folder | A Google AI Studio key set with **Set Gemini API key**, or Google sign-in inside the CLI |

Both agents get the same setup: `AGENTS.md` as instructions, clojure-mcp as a live REPL, and hooks that repair delimiters and run clj-kondo after every edit (`.claude/settings.json` for Claude, `.gemini/settings.json` for Gemini).

**About the Gemini key.** It is stored in VS Code's secret storage (your OS keychain), never in `settings.json` or the project. It is passed only to the Gemini terminal's environment, and that terminal is not persisted across reloads. Remove it any time with **Remove Gemini API key**. Get a key at https://aistudio.google.com/app/apikey. To pick a specific model, set `clojureAiPack.geminiModel` (for example `gemini-2.5-pro`); leave it empty for the CLI default.

**Default settings**: format on save and a 100-column ruler for Clojure files; Calva's start-up message off.

**Commands** (Command Palette, prefix `Clojure AI:`)

| Command | What it does |
|---|---|
| Open Agent | Starts the selected agent (Claude or Gemini) |
| Select Agent (Claude or Gemini) | Switches the agent |
| Run bb verify | Runs the verification gate in a terminal |
| Set / Remove Gemini API Key | Manages the key in secure storage |
| Add MCP Server | Adds PostgreSQL, MySQL, SQL Server or GitHub for both agents |
| Remove MCP Server | Removes one and deletes its local settings |
| Check Prerequisites | Checks Docker (installed, engine running) and the Dev Containers extension on this computer, and offers the fix for anything missing. Leads in the sidebar until both are there. |
| Initialize Agent-Ready Project | Only in an **empty** folder (a fresh clone holding just README, LICENSE, .gitignore or .git counts as empty); a folder with other content, a home folder or a drive root is refused, with a button to open an empty folder instead. Writes the project template into it, then reopens the folder in the dev container (setting `clojureAiPack.afterInitialize`: `reopen`, `ask` or `stay`). |
| Reopen in Dev Container / Rebuild Dev Container | Also on the sidebar; offers to install Dev Containers if it is missing |
| New Feature Spec | Creates `specs/<feature>/requirements.md`, `design.md`, `tasks.md` |
| Start REPL (Calva Jack-In) | Starts and connects the REPL |
| Copy Namespace Context for Agent | Copies file path, `ns` form and selection, ready to paste into an agent. Also on the editor right-click menu. |
| Install Claude Code Extension | Installs the configured agent extension |
| Update Project Files to This Pack Version | See [Updating a project](#updating-a-project-to-a-new-pack-version). In the container terminal: `be-update` |
| Show Version | `berzileux.clojure-ai-pack <version>`, and the version this project was initialized with. In the container terminal: `be-version` |
| Check Toolchain | Reports java, clojure, bb, clj-kondo, clojure-mcp, the paren-repair hook and the Claude CLI |

## Updating a project to a new pack version

Install the new `.vsix`, then run **Update project files** (sidebar, shown first when the project is older than the pack) or `be-update` in the container terminal, from any folder.

| Kind of file | Examples | What happens |
|---|---|---|
| Pack scripts | the `be-` commands in `.clojure-ai/bin`, `.devcontainer/post-create.sh`, `doctor.sh`, `.clojure-ai/repl-target.js`, hook scripts, `.clojure-ai/version` | Replaced with the new version |
| Config you may have edited | `devcontainer.json`, `bb.edn`, `deps.edn`, `.mcp.json`, … | Added if missing. Replaced if you never edited it (the pack keeps fingerprints in `.clojure-ai/manifest.json`; commit it). If you edited it, yours is kept, and the pack's version is written beside it as `<file>.new` only when the pack changed that file since it last offered it |
| `.vscode/settings.json` | | Merged key by key, never a `.new`: new settings are added, a setting you never changed follows the pack, a setting you changed is kept (and the pack's new default is mentioned once). REPL targets and your own settings are never touched. A file with comments is left alone and reported |
| `AGENTS.md` | | Only the part between the `clojure-ai-pack:begin` and `:end` markers is replaced; your rules after the end marker are kept. An `AGENTS.md` from before 0.7.15 is wrapped in markers automatically if it still starts with the pack's text; anyone else's gets an `AGENTS.md.new` with the pack's section above their text, unchanged |
| Your code | `src/`, `test/`, `dev/`, `specs/` | Never touched, not even to restore a deleted file |

The `be-` commands are pack scripts too, so they update in place. Only when `be-update` reports that dev container scripts changed do you run `bash .devcontainer/post-create.sh` (or rebuild). After merging a `.new` by hand, run `be-update --adopt`: it records the merge, deletes the `.new`, and the pack stops offering that version.

**Upgrading from 0.5.x:** run `be-update` once with 0.6.0 installed, then `bash .devcontainer/post-create.sh` once, then open a new terminal. That puts `.clojure-ai/bin` on PATH and removes the old copies from `~/.local/bin`. After that, `be-update` alone is enough.

## REPL targets for sub-folder projects

A repository can hold more than one Clojure project, for example a web app in `app/` with its own `deps.edn`. Start REPL and the debugger need to know which project to start, because each has its own classpath.

| Where | Add | Remove | List |
|---|---|---|---|
| Sidebar | **Add REPL target** (picks from sub-folders that have a `deps.edn`) | **Remove REPL target** | |
| Terminal, any folder (dev container) | `cd app && be-add-debug`, or `be-add-debug app` from the root | `be-remove-debug` (same rules) | `be-list-debug` |
| Terminal, from the project root | `bb add-debug app` | `bb remove-debug app` | `bb list-debug` |

Each target is a Calva connect sequence in `.vscode/settings.json` with `autoSelectForJackIn`, so **Start REPL picks the target closest to the file you have open**: open a file under `app/` and it starts the `app` REPL; open one in the root and it starts the root REPL. If the sub-project's `deps.edn` has a `:dev` alias, it is preselected.

All entry points use the same script, `.clojure-ai/repl-target.js`. It never overwrites a `settings.json` that has comments or invalid JSON.

Why two terminal forms: Babashka reads only the `bb.edn` in the current folder, so inside `app/` (which usually has its own `bb.edn`) `bb add-debug` cannot find the root's task. So the project carries `be-add-debug`, `be-remove-debug` and `be-list-debug` commands, which take a folder relative to where you are.

All the pack's terminal commands start with `be-`: `be-help`, `be-debug`, `be-add-debug`, `be-remove-debug`, `be-list-debug`, `be-version`, `be-update`. Run `be-help` for a table of them, or `be-help <command>` for details.

They live in the project, in `.clojure-ai/bin`, which the dev container puts on PATH. So `be-update` refreshes them in place and a changed command works at once, with no `post-create.sh` run and no new terminal. Run `post-create.sh` only when `be-update` says the dev container scripts changed. Tasks in `bb.edn` keep plain names (`bb add-debug`), since they already live under `bb`.

**On Windows outside the container,** Calva may warn "LSP classpath lookup failed … Cannot run program clojure", because the Clojure CLI exists only in the container. It is harmless. The pack offers once to turn clojure-lsp off outside containers (it sets `"calva.enableClojureLspOnStart": "never"` in your user settings, only if you click **Turn off here**; also the command **Turn Off Clojure-LSP Outside Containers**). The project's `devcontainer.json` turns it back on inside the container.

## Debugging a project

**Debug** in the sidebar (or `be-debug` in the terminal) is the one-step way to step through running code:

1. Pick the project (the root, or a sub-project such as `app/`).
2. Its REPL starts in a terminal with nREPL and cider-nrepl, which Calva's debugger needs, using the project's `:dev` alias if it has one. Nothing has to be added to the project's `deps.edn`.
3. If the project defines `user/go` (in its `dev/user.clj`), it runs, so the app is up. If it fails, for example because the port is taken, the REPL starts anyway.
4. Calva connects to the REPL by itself, whether you started it from the sidebar or with `be-debug` in a terminal. `be-debug` leaves a short-lived marker; when the REPL writes its `.nrepl-port`, the extension sees the marker and connects. Calva's own Start REPL (jack-in) leaves no marker, so nothing connects twice. Turn this off with the `clojureAiPack.autoConnectDebug` setting.

Then put `#dbg` before a `defn`, evaluate it (Alt+Enter), and trigger it, for example by loading the page in the browser. Ctrl+C in the REPL terminal stops it. `BE_DEBUG_GO=0 be-debug` starts the REPL without running `user/go`.

### Reloading code while the app runs

`be-reload` (in the project's folder, for example `cd app && be-reload`) loads saved code into the REPL `be-debug` started, with no Calva needed, so an agent can edit, reload and check the running app itself. It uses cider-nrepl's refresh: only changed namespaces are reloaded, in dependency order. If `dev/user.clj` defines `halt` and `go`, the app is stopped before and started after, so the server serves the new code. `be-reload --all` reloads everything. `be-reload --watch`, left running in a second terminal next to `be-debug`, reloads on every save to `src/` or `dev/`, whether you or the agent made the edit; several files saved together reload once.

Each reload restarts the app, so in-memory state such as logins resets unless it lives in a `defonce` in `dev/user.clj` and `go` passes it in. The template's `user` namespace has `^{:clojure.tools.namespace.repl/unload false}`, which keeps those `defonce`s through every reload; its docstring shows the pattern.

## Running apps: be-run

`be-run` runs an app without remembering its alias: any `deps.edn` alias with `:main-opts` or `:exec-fn` counts, except `:dev`, `:test`, `:nrepl` and `:build`. With one app it runs it; with several it shows a numbered menu (in a project folder, that project's apps; at the root, every project's). `be-run web` or `be-run app/web` picks one by name, and anything after `--` goes to the app: `be-run web -- --port 8091`. An agent without a terminal gets the list and exit code 2, and runs it again with a name. For the REPL and the debugger, use `be-debug`.

## Sub-folder projects: be-init and be-eval

Initialize sets up the project root. A project in a sub-folder, for example one an agent creates in `app2/`, starts with only what the agent wrote: no `:dev` alias, no `dev/user.clj`, no `bb verify`. `be-init` (in the folder, or `be-init app2` from the root) adds what is missing without overwriting anything: a starter project in an empty folder, or the `:dev` and `:test` aliases in an existing `deps.edn`, plus `dev/user.clj`, a `bb.edn` with `bb verify`, `specs/`, and a Calva REPL target. AGENTS.md tells agents to run it before writing code in a new sub-project.

clojure-mcp gives agents the root project's REPL, and can fail to connect. `be-eval '(code)'` evaluates in the REPL of the project in the current folder (the one `be-debug` started) and exits 1 if the code throws, so agents keep checking code in the REPL in sub-projects and when clojure-mcp is unavailable.

## Shared knowledge: agentcache/

`agentcache/` holds Markdown files that extend AGENTS.md without editing it, written by people or agents. Agents read `agentcache/INDEX.md` at the start of every task and open what applies (Claude Code loads the index automatically). File names are `<type>-<topic>-<yyyy-mm-dd>.md` with type `kb`, `note`, `issue`, `pattern`, `rule` or `other`; agents ignore anything else there, so drafts are safe. `kb`, `note`, `issue`, `pattern` and `other` files are knowledge that agents add and update themselves; `rule` files bind agents like AGENTS.md, and only people create or change them. Commit the folder so the team and every agent share it. `agentcache/README.md` has the details.

## Team commands: scripts.d

`scripts.d/` at the project root holds the team's own commands. Each executable file there is a command in every dev container terminal, from any folder, and `be-help` lists it with the description on its second line. To share a command, commit the file, or send it to a teammate to drop into their `scripts.d/`. No `bb.edn` edits, and `be-update` never changes the folder's contents. Agents are told (in AGENTS.md) to add commands here rather than to `bb.edn`. See `scripts.d/README.md` for the three rules a script follows.

## Agent history across rebuilds

A container rebuild replaces everything in the container except Docker volumes. The dev container keeps four volumes, shared by all Clojure AI projects: `clojure-ai-m2` and `clojure-ai-gitlibs` (library downloads), `clojure-ai-claude` (`~/.claude`: Claude Code's sign-in, settings and chat history; `CLAUDE_CONFIG_DIR` points there) and `clojure-ai-gemini` (`~/.gemini`). Chat history is kept per project folder, so each project still sees only its own sessions.

To keep history from a container made before 0.7.9, copy it into the project folder (the only folder outside the volumes that survives a rebuild) before the rebuild that adds these volumes, and back afterwards. Run both from the project root. The backup holds your sign-in, so it is git-ignored; delete it when you are done.

```bash
# before rebuilding (in the old container)
mkdir -p .agent-backup && cp -a ~/.claude ~/.gemini .agent-backup/ 2>/dev/null; cp ~/.claude.json .agent-backup/ 2>/dev/null; ls -a .agent-backup
# after rebuilding (in the new container)
cp -a .agent-backup/.claude/. ~/.claude/ && cp .agent-backup/.claude.json ~/.claude/.claude.json 2>/dev/null; cp -a .agent-backup/.gemini/. ~/.gemini/ 2>/dev/null; rm -rf .agent-backup
```

## Add MCP Server: databases and GitHub

**Clojure AI: Add MCP Server** (or **Add MCP server** in the sidebar) gives both agents a new tool in a few prompts.

| Choice | Server | What the agent can do |
|---|---|---|
| PostgreSQL | [MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox), prebuilt `postgres` | List tables, run SQL |
| MySQL | MCP Toolbox, prebuilt `mysql` | List tables, run SQL |
| Microsoft SQL Server | MCP Toolbox, prebuilt `mssql` | List tables, run SQL |
| GitHub | [github-mcp-server](https://github.com/github/github-mcp-server) | Repos, issues, pull requests. Read-only by default |

What the command does:

1. Asks for the connection settings (host, port, database, user, password) or, for GitHub, a token, the toolsets and read-only or read-write.
2. Saves them to `.clojure-ai/secrets/<server>.env`, readable only by you (mode 600) and added to `.gitignore` before it is written.
3. Adds the server to `.mcp.json` (Claude) and `.gemini/settings.json` (Gemini). The entry runs `node .clojure-ai/mcp-env.js <server> -- <command>`, a small launcher that reads the env file and starts the real server. **The committed files hold no password, token, host or path.**
4. Start a new agent session to load it. Claude Code asks you to approve a new project server the first time.

**Teammates** who clone the project get the server entry but not your settings. The launcher tells them to run Add MCP Server on their own machine.

**Databases: use a read-only user.** The database tools run whatever SQL the user is allowed to run, so the database decides what is safe, not the agent. Point it at a replica or a development copy, never a production primary. **GitHub:** use a fine-grained token limited to the repositories the agent needs, and keep read-only unless you want it to open issues or pull requests.

**Remove MCP Server** takes the entry out of both configs and deletes its settings file.

Requirements: `npx` for the databases (the MCP Toolbox package is pinned to `@toolbox-sdk/server@1.18.0`), and `github-mcp-server` on PATH for GitHub. The dev container installs both.

## The project template

`Initialize Agent-Ready Project` writes:

```
AGENTS.md                  agent steering: REPL-first workflow, style, safety
CLAUDE.md                  imports AGENTS.md for Claude Code
deps.edn                   Clojure 1.12, Malli; :test (test.check, test-runner) and :nrepl aliases
bb.edn                     bb verify | repl | test | lint | fmt | fmt-check | kondo-init
                           | add-debug | remove-debug | list-debug | doctor
.clojure-ai/repl-target.js adds and removes sub-folder REPL targets
src/<name>/core.clj        starter namespace: Malli schemas, a function schema, edge validation
test/<name>/core_test.clj  example tests, property tests, instrumentation fixture
dev/user.clj               REPL helpers: exists?, check-symbols, signature, instrument!
specs/README.md
.mcp.json                  clojure-mcp: gives the agent a live REPL
.claude/settings.json      Claude hooks: paren repair before and after edits, clj-kondo after edits
.claude/hooks/kondo-lint.bb
.gemini/settings.json      Gemini: AGENTS.md as context, clojure-mcp, paren repair and clj-kondo hooks
.gemini/hooks/paren-repair.bb
.devcontainer/             JDK 21, Node, Clojure CLI, Babashka, clj-kondo, clojure-mcp, paren repair, Claude CLI, Gemini CLI
.vscode/                   Calva connect sequence, recommended extensions
.clj-kondo/config.edn
.editorconfig  .gitignore
```

### How the agent loop works

1. **Steering.** `AGENTS.md` tells the agent to evaluate in the REPL before editing, check that functions exist, work from `specs/`, and finish only when `bb verify` passes.
2. **Live REPL.** `.mcp.json` (Claude) and `.gemini/settings.json` (Gemini) start [clojure-mcp](https://github.com/bhauman/clojure-mcp) with its `:repl` profile. It attaches to the REPL in `.nrepl-port` (written by Calva jack-in or `bb repl`). If none is running it starts one with the project's `:nrepl` alias, so the `dev/user.clj` helpers are loaded.
3. **Hooks.** Before and after every `Write`/`Edit`, [clojure-mcp-light](https://github.com/bhauman/clojure-mcp-light)'s `clj-paren-repair-claude-hook` fixes delimiters. After every edit, `kondo-lint.bb` lints the file; lint errors exit with code 2, which sends them back to the agent to fix.

### Verification layers

Each layer catches mistakes the cheaper ones miss.

| # | Layer | Tool | Catches | When |
|---|---|---|---|---|
| 1 | Syntax | clj-paren-repair hook | Unbalanced delimiters | Every edit |
| 2 | Static analysis | clj-kondo | Undefined symbols, wrong arity, unused code | Every edit, `bb lint` |
| 3 | Formatting | cljfmt | Style drift | `bb fmt-check` |
| 4 | Made-up functions | clj-kondo `:unresolved-var` after `bb kondo-init`; `exists?` in `dev/user.clj` | Calls to functions that do not exist | Every edit, and at the REPL before use |
| 5 | REPL evaluation | clojure-mcp `clojure_eval` | Runtime errors, wrong results | While developing |
| 6 | Data contracts | Malli `:malli/schema` with instrumentation | Wrong map shapes, missing keys, unexpected `nil` | REPL (`instrument!`) and every test run |
| 7 | Example tests | clojure.test | Known cases | `bb test` |
| 8 | Property tests | test.check with generators from the Malli schemas | Edge cases nobody wrote down | `bb test` |
| 9 | Fresh JVM | `clojure -X:test` | Code that only works because of stale REPL state | `bb verify` |

`bb verify` runs 2, 3 and 7 to 9 in order and stops at the first failure. It is the only verdict the agent may report as done.

## Install

### From a GitHub Release (no marketplace account needed)

1. Download `clojure-ai-pack-<version>.vsix` from the Releases page.
2. In VS Code: Extensions view, `...` menu, **Install from VSIX...**. Or on the command line:

   ```
   code --install-extension clojure-ai-pack-0.7.0.vsix
   ```

The listed extensions install automatically from your editor's marketplace.

### Use the dev container (recommended)

1. Install Docker and the Dev Containers extension.
2. In a project initialized by the pack, run **Dev Containers: Reopen in Container**.
3. `post-create.sh` installs the toolchain and warms the dependency cache. `bb doctor` confirms it.

### Without a container

Install JDK 17+, the [Clojure CLI](https://clojure.org/guides/install_clojure), [Babashka](https://github.com/babashka/babashka#installation), [clj-kondo](https://github.com/clj-kondo/clj-kondo/blob/master/doc/install.md) and [bbin](https://github.com/babashka/bbin), then:

```
clojure -Ttools install io.github.bhauman/clojure-mcp '{:git/tag "v0.6.0" :git/sha "2b0213f"}' :as mcp
bbin install https://github.com/bhauman/clojure-mcp-light.git --tag v0.2.2
bbin install https://github.com/bhauman/clojure-mcp-light.git --tag v0.2.2 \
  --as clj-paren-repair --main-opts '["-m" "clojure-mcp-light.paren-repair"]'
npm install -g @google/gemini-cli     # only if you use Gemini
```

`.devcontainer/post-create.sh` also works on a Linux host.

## Daily use

```
bb repl            # or Clojure AI: Start REPL
# Open the agent from the Clojure AI sidebar, or in a terminal:
claude             # or: gemini
                   # either one picks up AGENTS.md, the REPL tool and the hooks
bb verify          # the gate: lint, format, tests in a fresh JVM
```

Start a feature with **Clojure AI: New Feature Spec**, fill in `requirements.md`, then ask the agent to work through `tasks.md`.

## Develop the pack

```
npm install
npm test           # unit tests for the scaffolder and ns parser
npm run package    # builds dist/clojure-ai-pack-<version>.vsix
```

Press F5 in VS Code to run it in an Extension Development Host.

### Release

```
npm version patch
git push --follow-tags
```

The `release` workflow runs the tests, builds the `.vsix` and attaches it to the GitHub Release for the tag.

### Publishing to a marketplace (optional)

- **Open VSX** (Kiro, VSCodium, Cursor): create a namespace `berzileux` at open-vsx.org, then `npx ovsx publish dist/*.vsix -p <token>`.
- **VS Code Marketplace**: create the publisher `berzileux`, then `npx vsce publish`.

## Credits

This pack assembles other people's work. The two pieces that do the hardest part are by **Bruce Hauman**:

| Project | What it provides here | License |
|---|---|---|
| [clojure-mcp](https://github.com/bhauman/clojure-mcp) | The live REPL for agents (`clojure_eval`, `list_nrepl_ports`, `paren_repair`) | EPL-2.0 |
| [clojure-mcp-light](https://github.com/bhauman/clojure-mcp-light) | `clj-paren-repair-claude-hook` and `clj-paren-repair`, which fix delimiters in agent edits | EPL-2.0 |

Database and GitHub servers offered by Add MCP Server: [MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox) by Google (Apache-2.0) and [github-mcp-server](https://github.com/github/github-mcp-server) by GitHub (MIT). They are downloaded when you use them, not bundled.

Also used: [Calva](https://github.com/BetterThanTomorrow/calva), [clj-kondo](https://github.com/clj-kondo/clj-kondo), [cljfmt](https://github.com/weavejester/cljfmt), [Malli](https://github.com/metosin/malli), [test.check](https://github.com/clojure/test.check), [Babashka](https://github.com/babashka/babashka), [bbin](https://github.com/babashka/bbin), [Claude Code](https://code.claude.com) and [Gemini CLI](https://github.com/google-gemini/gemini-cli).

None of their code is included in this repository or the `.vsix`. The dev container installs each tool from its own source, with clojure-mcp pinned to `v0.6.0` and clojure-mcp-light to `v0.2.2`, so an upstream release cannot change your setup without notice. To upgrade, change the versions at the top of `.devcontainer/post-create.sh`.

## License

MIT for this pack. Each tool above keeps its own license.
