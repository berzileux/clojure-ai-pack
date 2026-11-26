# Clojure AI Pack

An agent-ready Clojure setup for VS Code and VS Code forks (Kiro, Cursor, VSCodium). One install gives you the editor tooling; one command turns any folder into a project where an AI agent works REPL-first, follows specs, and has its edits checked automatically.

## What you get

**Extensions (installed with the pack)**

| Extension | Why |
|---|---|
| Calva (`betterthantomorrow.calva`) | Clojure language support, REPL, paredit, clojure-lsp and clj-kondo |
| Error Lens (`usernamehw.errorlens`) | Lint errors shown inline |
| EditorConfig (`EditorConfig.EditorConfig`) | Consistent whitespace |

The AI agent extension is not bundled, so the pack still installs from Open VSX in forks that may not carry it. Run **Clojure AI: Install Claude Code Extension**, or set `clojureAiPack.agentExtensionId` to another agent.

**Default settings**: format on save and a 100-column ruler for Clojure files; Calva's start-up message off.

**Commands** (Command Palette, prefix `Clojure AI:`)

| Command | What it does |
|---|---|
| Initialize Agent-Ready Project | Writes the project template into the open folder. Never overwrites existing files; lists what it kept. |
| New Feature Spec | Creates `specs/<feature>/requirements.md`, `design.md`, `tasks.md` |
| Start REPL (Calva Jack-In) | Starts and connects the REPL |
| Copy Namespace Context for Agent | Copies file path, `ns` form and selection, ready to paste into an agent. Also on the editor right-click menu. |
| Install Claude Code Extension | Installs the configured agent extension |
| Check Toolchain | Reports java, clojure, bb, clj-kondo, clojure-mcp, the paren-repair hook and the Claude CLI |

## The project template

`Initialize Agent-Ready Project` writes:

```
AGENTS.md                  agent steering: REPL-first workflow, style, safety
CLAUDE.md                  imports AGENTS.md for Claude Code
deps.edn                   Clojure 1.12, :test and :nrepl aliases
bb.edn                     bb repl | test | lint | doctor
src/<name>/core.clj        starter namespace with a rich comment block
test/<name>/core_test.clj
specs/README.md
.mcp.json                  clojure-mcp: gives the agent a live REPL
.claude/settings.json      hooks: paren repair before and after edits, clj-kondo after edits
.claude/hooks/kondo-lint.bb
.devcontainer/             JDK 21, Node, Clojure CLI, Babashka, clj-kondo, clojure-mcp, hook, Claude CLI
.vscode/                   Calva connect sequence, recommended extensions
.clj-kondo/config.edn
.editorconfig  .gitignore
```

### How the agent loop works

1. **Steering.** `AGENTS.md` tells the agent to evaluate in the REPL before editing, work from `specs/`, and finish only when `bb test` and `bb lint` pass.
2. **Live REPL.** `.mcp.json` starts [clojure-mcp](https://github.com/bhauman/clojure-mcp) with its `:repl` profile. It attaches to the REPL in `.nrepl-port` (written by Calva jack-in or `bb repl`), or starts one if none is running.
3. **Hooks.** Before and after every `Write`/`Edit`, [clojure-mcp-light](https://github.com/bhauman/clojure-mcp-light)'s `clj-paren-repair-claude-hook` fixes delimiters. After every edit, `kondo-lint.bb` lints the file; lint errors exit with code 2, which sends them back to the agent to fix.

## Install

### From a GitHub Release (no marketplace account needed)

1. Download `clojure-ai-pack-<version>.vsix` from the Releases page.
2. In VS Code: Extensions view, `...` menu, **Install from VSIX...**. Or on the command line:

   ```
   code --install-extension clojure-ai-pack-0.1.0.vsix
   ```

The listed extensions install automatically from your editor's marketplace.

### Use the dev container (recommended)

1. Install Docker and the Dev Containers extension.
2. In a project initialized by the pack, run **Dev Containers: Reopen in Container**.
3. `post-create.sh` installs the toolchain and warms the dependency cache. `bb doctor` confirms it.

### Without a container

Install JDK 17+, the [Clojure CLI](https://clojure.org/guides/install_clojure), [Babashka](https://github.com/babashka/babashka#installation), [clj-kondo](https://github.com/clj-kondo/clj-kondo/blob/master/doc/install.md) and [bbin](https://github.com/babashka/bbin), then:

```
clojure -Ttools install-latest :lib io.github.bhauman/clojure-mcp :as mcp
bbin install https://github.com/bhauman/clojure-mcp-light.git --tag v0.2.2
```

`.devcontainer/post-create.sh` also works on a Linux host.

## Daily use

```
bb repl            # or Clojure AI: Start REPL
claude             # agent picks up AGENTS.md, .mcp.json and the hooks
bb test
bb lint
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

## License

MIT
