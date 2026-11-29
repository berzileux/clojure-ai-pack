# Agent steering: {{project-name}}

Rules for any AI agent working in this repository. Humans can read them too.

## Workflow: REPL first, fresh JVM last

1. Before changing code, load the namespace and evaluate in the live REPL. Confirm what the code does now; do not guess from reading alone. Which REPL:
   - Root project: `clojure_eval` from clojure-mcp.
   - A sub-folder project (for example `app/`), or whenever the clojure-mcp tools are not connected: the sub-project's own REPL through `be-eval`, run from that folder: `cd app && be-eval '(+ 1 2)'`, or `be-eval --ns app.core '(f 1)'`. If `be-eval` says no REPL is running, start one with `be-debug` in that folder (in the background) and wait for "nREPL server started".
   - Never skip the REPL check because clojure-mcp is unavailable; use `be-eval`.
2. **Check that every function you plan to use exists.** Evaluate `(exists? 'clojure.string/blank?)` or `(check-symbols '[ns/a ns/b])` (helpers in `dev/user.clj`). If a symbol does not resolve, do not use it. Read its real signature with `(signature 'ns/f)`.
3. Turn on schema checks while you work: `(instrument! 'the.ns)`. A call or return value with the wrong shape then throws immediately.
4. Develop the change as forms evaluated in the REPL. Only write a function to a file after it returns the expected value at the REPL.
5. After editing a file, reload it with `(require 'the.ns :reload)` (or `be-reload` in a sub-project) and evaluate the affected function again.
6. **The REPL is not the verdict.** It remembers everything evaluated in this session, so code can pass there and fail in a clean run. A task is done only when `bb verify` passes. `bb verify` runs lint, the format check and the tests in a fresh JVM.

## Tests

- Every public function with logic gets example tests (`deftest`) and, where it has an invariant, a property test (`defspec`) whose inputs come from its Malli schema via `mg/generator`.
- Give public functions a `:malli/schema` (`[:=> [:cat Input] Output]`). Tests run with instrumentation on, so wrong shapes fail even without an explicit assertion.
- Never weaken or delete a failing test to make `bb verify` pass. Fix the code, or stop and explain why the test is wrong.

## Specs

Feature work starts from `specs/<feature>/`:
- `requirements.md` states what must be true, in WHEN / THE SYSTEM SHALL form.
- `design.md` states how, including data shapes.
- `tasks.md` is the checklist. Work tasks in order and tick each one only after `bb verify` passes.

If a requirement is ambiguous, stop and ask. Do not invent behaviour.

## Code style

- Plain data first: maps, vectors and sets. Use namespaced keywords for domain data, e.g. `:donor/id`.
- Small pure functions. Keep side effects (IO, time, randomness, database) at the edges and pass them in.
- Prefer `->` and `->>` threading over deeply nested calls.
- No `def` inside functions. No global mutable state outside an explicit `atom` with a clear owner.
- Validate data at system boundaries, not in every function.
- Fix every clj-kondo warning you introduce. Do not add `#_:clj-kondo/ignore` without a comment saying why.
- Validate data from outside the system (HTTP, files, other services) against its schema with `m/validate` or `m/explain` at the edge.

## Parentheses

Do not count or hand-balance delimiters. A hook repairs them after each edit. If a file still fails to read, run `clj-paren-repair <file>` (or the `paren_repair` tool from clojure-mcp) instead of editing parentheses by hand. If that does not fix it, evaluate the smallest enclosing top-level form in the REPL to locate the problem.

## Safety

- Never commit secrets. Configuration comes from environment variables.
- Never run destructive commands against shared environments.
- Do not add a dependency without stating why in your summary.

## Databases and GitHub (MCP servers)

If a database or GitHub MCP server is configured:
- Inspect before you query: list tables and read the schema first.
- Read-only by default. Never run INSERT, UPDATE, DELETE, DDL or anything that changes data or schema unless the user asks for that exact change in this conversation.
- Always use a LIMIT on exploratory queries.
- Do not copy personal data from query results into code, tests, fixtures or commit messages.
- On GitHub, do not create, close or merge anything unless the user asks.

## Commands

| Command | What it does |
|---|---|
| `bb verify` | **The gate.** Lint, format check, then all tests in a fresh JVM. Stops at the first failure. |
| `bb repl` | Start an nREPL server (writes `.nrepl-port`, loads `dev/user.clj`) |
| `bb test` | Example and property tests in a fresh JVM |
| `bb lint` | clj-kondo: syntax, undefined vars, wrong arity |
| `bb fmt` / `bb fmt-check` | Format files / fail if any file is unformatted |
| `bb kondo-init` | Teach clj-kondo the libraries on the classpath. Run after changing `deps.edn`. |
| `be-debug [folder]` | Start a project's REPL with debugger support (nREPL + cider-nrepl) and its app via `user/go`, for Calva to connect |
| `be-run [name] [-- args]` | Run an app (a deps.edn alias with `:main-opts` or `:exec-fn`). With several apps and no name it lists them and exits 2; run it again with one, e.g. `be-run app/web`. |
| `be-init [folder]` | Set up a sub-folder project like the root (deps aliases, `dev/user.clj`, `bb.edn` with verify, `specs/`, REPL target). Run before writing code in a new sub-project. Never overwrites. |
| `be-eval [--ns NS] 'CODE'` | Evaluate code in the REPL of the project in this folder (started by `be-debug`). The REPL check for sub-projects, and whenever clojure-mcp is not connected. Exits 1 if the code throws. |
| `be-reload [--all] [--watch]` | Load changed code into the running `be-debug` REPL: changed namespaces in dependency order, with `user/halt` before and `user/go` after, so the app serves the new code. Use it after editing code while the app runs. If the user runs `be-reload --watch`, reloads happen on save and you do not need to run it. Each reload restarts the app: keep state that must survive (sessions, caches, connections) in a `defonce` in `dev/user.clj` and pass it to the app from `go`. |
| `be-add-debug` / `be-remove-debug` / `be-list-debug` (any folder), or `bb add-debug <folder>` (root) | Register sub-folder projects (their own `deps.edn`) as REPL/debug targets |
| `be-help` | List every be- command; `be-help <command>` for details |
| `be-version` / `be-update` | Show the pack version / bring project files up to the installed pack version |
| `bb doctor` | Check the toolchain |

## New sub-folder projects: be-init first

When asked to create a project in a sub-folder (for example `app2/`), run `be-init app2` from the root, or `cd app2 && be-init`, **before** writing any code. It never overwrites anything and gives the folder what the root project has: a starter `deps.edn` (or the `:dev` and `:test` aliases added to an existing one), `dev/user.clj` with the REPL helpers above, `bb.edn` with `bb verify`, `specs/`, and a Calva REPL target. Then write the code with the workflow above, using `be-eval` for the REPL. Do not hand-write these files instead. For an existing sub-project that lacks `bb verify` or `dev/user.clj`, run `be-init` in it as well.

## Adding commands: scripts.d, never bb.edn

- Do not edit any `bb.edn` (the root one or a sub-project's) to add a task, script or alias. `bb.edn` is shared project config that the pack updates.
- To add a command, create one executable file in `scripts.d/` at the project root, following `scripts.d/README.md`: the file name is the command, line 1 is `#!/usr/bin/env bb`, line 2 is a `;;` description, then `chmod +x`. It is then a command in every terminal and listed by `be-help`, and the team can share it by copying the file.
- Do not create `be-` commands; that prefix belongs to the pack. Check `be-help` first: the command may already exist (for example `be-reload`).
- Only change `bb.edn` if the user explicitly asks for that file to change.
