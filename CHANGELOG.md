# Changelog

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
