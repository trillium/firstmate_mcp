# First-mate lifecycle through the doorway: before -> after

One ship, brief to teardown, driven by MCP `tools/call` only.
Green = callable; red = refused or broken; amber = Tier 3, needs an
`I authorize ...` string or a standing grant.

## Before (main at 8d0f359)

```mermaid
flowchart LR
  A[scaffold_brief]:::t3 --> B[fill the brief<br/>no tool]:::bad
  B --> C[spawn_crew]:::t3
  C --> D[crew_state<br/>status_tail]:::ok
  D --> E[send_message]:::ok
  E --> F[wake_drain]:::ok
  F --> G[acknowledge the wake<br/>no tool]:::bad
  G --> H[merge_pr<br/>forbidden, and its argv<br/>omitted the PR URL]:::bad
  G --> I[merge_local<br/>forbidden]:::bad
  H --> J[teardown_crew<br/>forbidden]:::bad
  I --> J
  classDef ok fill:#d7f5dd,stroke:#2e7d32,color:#111
  classDef t3 fill:#ffe9b3,stroke:#b26a00,color:#111
  classDef bad fill:#ffd6d6,stroke:#b71c1c,color:#111
```

The chain stopped twice before a crew could even be launched and landed:
a scaffolded brief could not be filled (so `spawn_crew` was refused by the
script), and nothing could acknowledge a wake, land, or tear down.

## After (branch fm/task-fm-mcp-full)

```mermaid
flowchart LR
  A[scaffold_brief]:::t3 --> B[brief_fill]:::t3
  B --> C[spawn_crew]:::t3
  C --> D[crew_state<br/>status_tail]:::ok
  D --> E[send_message]:::ok
  E --> F[wake_drain]:::ok
  F --> G[wake_ack]:::t3
  G --> H[merge_pr<br/>fm-pr-merge.sh]:::t3
  G --> I[merge_local<br/>fm-merge-local.sh]:::t3
  H --> J[teardown_crew<br/>no --force]:::t3
  I --> J
  X[repo_merge, daemon_*, watch_start/stop,<br/>cross-machine verbs, installs mutators]:::bad
  classDef ok fill:#d7f5dd,stroke:#2e7d32,color:#111
  classDef t3 fill:#ffe9b3,stroke:#b26a00,color:#111
  classDef bad fill:#ffd6d6,stroke:#b71c1c,color:#111
```

## Measured

| | Before | After |
|---|---|---|
| Mirrored command areas (`manifest/COVERAGE.md`) | 68 | 78 |
| Denied by design | 73 | 65 |
| Unmirrored gaps | 2 | 0 |
| Code-forbidden names (`FORBIDDEN_TOOLS`) | | 40 |
| `pnpm test` | | 823 pass, 0 fail |

## The lifecycle run (22 calls, every expectation asserted)

| # | Tool | Tier | Result |
|---|---|---|---|
| 1 | `scaffold_brief` (no approval) | 3 | refused: approval required |
| 2 | `scaffold_brief` | 3 | ok, real pinned `fm-brief.sh` |
| 3 | `spawn_crew` (unfilled brief) | 3 | refused by the script: placeholders present |
| 4 | `brief_fill` | 3 | ok, both placeholders replaced |
| 5 | `spawn_crew` | 3 | ok (stand-in script) |
| 6-7 | `crew_state`, `status_tail` | 1 | working |
| 8 | `send_message` | 2 | delivered (stand-in script plays the crew) |
| 9 | `wake_drain` | 1 | one wake presented, `ack_required` returned, real pinned `fm-wake-drain.sh` |
| 10-11 | `crew_state`, `status_tail` | 1 | done |
| 12 | `wake_ack` (no approval) | 3 | refused: approval required |
| 13 | `wake_ack` | 3 | ok, real pinned `fm-wake-drain.sh --ack-through` |
| 14 | `wake_drain` | 1 | empty |
| 15 | `teardown_crew` (before landing) | 3 | refused by the script: unlanded work |
| 16 | `merge_local` (no approval) | 3 | refused: approval required |
| 17 | `merge_local` | 3 | ok, main fast-forwarded, real pinned `fm-merge-local.sh` |
| 18 | `teardown_crew` | 3 | ok (stand-in script) |
| 19 | `crew_state` | 1 | no task record |
| 20-21 | `repo_merge`, `watch_start` (with approval) | forbidden | refused: forbidden |
| 22 | `remote_provision` (with approval) | forbidden | refused: unknown tool |

The run used a scratch home, never a live fleet. Three scripts were the
real pinned ones; four were labeled stand-ins because the pinned versions
need a shared worktree pool or a live harness pane. The full transcript,
with every request and response, is kept with the task record.
