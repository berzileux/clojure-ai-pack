# Agent steering: {{project-name}}

Rules for any AI agent working in this repository. Humans can read them too.

## Workflow: REPL first

1. Before changing code, load the namespace and evaluate in the live REPL (`clojure_eval` from clojure-mcp). Confirm what the code does now; do not guess from reading alone.
2. Develop the change as forms evaluated in the REPL. Only write a function to a file after it returns the expected value at the REPL.
3. After editing a file, reload it with `(require 'the.ns :reload)` and evaluate the affected function again.
4. Finish with `bb test` and `bb lint`. Both must pass before you say the task is done.

## Specs

Feature work starts from `specs/<feature>/`:
- `requirements.md` states what must be true, in WHEN / THE SYSTEM SHALL form.
- `design.md` states how, including data shapes.
- `tasks.md` is the checklist. Work tasks in order and tick each one only after its tests pass.

If a requirement is ambiguous, stop and ask. Do not invent behaviour.

## Code style

- Plain data first: maps, vectors and sets. Use namespaced keywords for domain data, e.g. `:donor/id`.
- Small pure functions. Keep side effects (IO, time, randomness, database) at the edges and pass them in.
- Prefer `->` and `->>` threading over deeply nested calls.
- No `def` inside functions. No global mutable state outside an explicit `atom` with a clear owner.
- Validate data at system boundaries, not in every function.
- Fix every clj-kondo warning you introduce. Do not add `#_:clj-kondo/ignore` without a comment saying why.

## Parentheses

Do not count or hand-balance delimiters. The paren-repair hook fixes them after each edit. If a file still fails to read, evaluate the smallest enclosing top-level form in the REPL to locate the problem.

## Safety

- Never commit secrets. Configuration comes from environment variables.
- Never run destructive commands against shared environments.
- Do not add a dependency without stating why in your summary.

## Commands

| Command | What it does |
|---|---|
| `bb repl` | Start an nREPL server (writes `.nrepl-port`) |
| `bb test` | Run the test suite |
| `bb lint` | Lint `src` and `test` with clj-kondo |
| `bb doctor` | Check the toolchain |
