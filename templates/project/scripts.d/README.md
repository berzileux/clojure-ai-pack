# scripts.d: the team's shared commands

Every executable file in this folder is a command in the dev container's
terminal, from any folder, with no change to `bb.edn`. To share a useful
command, commit its file here, or send it to a teammate to drop into their own
`scripts.d/`. `be-update` never changes or removes anything in this folder.

Rules:

- One command per file. The file name is the command name: `db-reset`, not
  `db-reset.clj`. Do not start names with `be-`; that prefix is the pack's.
- First line is the interpreter: `#!/usr/bin/env bb` for Babashka (preferred),
  or `#!/usr/bin/env bash`.
- Second line is a one-line description in a comment (`;; ...` or `# ...`).
  `be-help` shows it.
- The command runs in the folder it is called from, so `cd app && db-reset`
  works on `app/`. Find files relative to the current folder, not to the script.
- Make it executable: `chmod +x scripts.d/<name>`, or run `be-update`, which
  does it for every file here.

Example, `scripts.d/hello`:

```clojure
#!/usr/bin/env bb
;; Say hello from the current project folder
(println "hello from" (str (babashka.fs/cwd)))
```
