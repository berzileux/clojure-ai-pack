# agentcache: the project's shared knowledge for agents and people

AGENTS.md tells every agent to read `INDEX.md` here at the start of a task, and
to open the files it lists that bear on the task. So anything in this folder
extends AGENTS.md without editing it. Commit it: the whole team, and every
agent, shares it. `be-update` adds this README and an empty INDEX.md if they are
missing, and never changes anything else here.

## File names

    <type>-<topic>-<yyyy-mm-dd>.md

- `<type>`, one of:

  | Type      | For                                                          |
  |-----------|--------------------------------------------------------------|
  | `kb`      | How part of the system works, where things live              |
  | `note`    | An observation, or a decision and its reason                 |
  | `issue`   | A problem that was hit, its cause and its fix                |
  | `pattern` | A way of doing something here that should be reused          |
  | `rule`    | An instruction agents must follow, like a line of AGENTS.md. People write rules; an agent creates or changes one only when a person asks, so an agent can never give itself new instructions |
  | `other`   | Useful knowledge that fits none of the above                 |

- `<topic>`: a few lowercase words joined with `-`.
- `<yyyy-mm-dd>`: the day the file was created. It stays the same when the
  file is updated.

Examples: `issue-port-8090-busy-2026-12-01.md`, `kb-billing-plans-2026-11-28.md`,
`pattern-defonce-dev-state-2026-11-28.md`, `rule-money-in-cents-2026-12-01.md`.

**Agents ignore every other file here** (apart from this README and
INDEX.md), so drafts and scratch files can sit here safely: give a file a
proper name when it is ready.

## Contents

Start with a short header, then the substance:

```markdown
---
title: Port 8090 stays busy after be-debug
updated: 2026-12-01
by: agent             # agent, or a person's name
---
```

- One topic per file. Update the existing file on a topic instead of adding a
  second one; change `updated:` and remove what is no longer true.
- Short: the problem or rule, the cause, the fix or the reason, and how to tell
  it applies. Under about 60 lines.
- Every file has one line in `INDEX.md`: `- file-name.md: one-line summary`.
- Never write secrets, passwords, tokens, keys, customer data or personal data.
