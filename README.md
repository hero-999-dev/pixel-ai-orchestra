<p align="center"><img src="assets/orchestra.png" width="96" alt="Orchestra logo"></p>

# Orchestra — local AI workspace OS

Run several AI CLIs (Claude Code, Codex, Cursor `agent` for Composer/Grok), the
Mistral API and plain shells side by side across multiple projects; let them
delegate work to each other through a normalized orchestrator; route tasks by
role, cost and quota; run Mistral-first QA against the **real** test runner with
bounded escalation to Composer; and keep Grok as a protected reasoning reserve
that shares the Cursor quota pool with Composer. Every automatic decision is
explainable in the UI.

## Desktop app

Orchestra is a native desktop application (Electron shell + local daemon). The main
view is a **canvas**: CLI session boxes (Claude, Codex, Cursor, shell — each a live
terminal running inside the connected project folder, no separate PowerShell needed),
project **diamonds** created from a native folder picker, and **connectors** you drag
from a CLI's ● port onto a project and label with its role (Reasoning, Coding, Testing,
Review…). Layout and connections persist in the local SQLite store.

```
# this machine
Orchestra.exe                      # or: npm run app      (npm run app:sim for simulated providers)

# another computer, after cloning from GitHub (needs Node 22+ and git)
npm run setup                      # install, approve native build scripts, download Electron, build UI
npm run app                        # or double-click Orchestra.exe, which runs setup for you on first start
```

The Classic view (project sidebar + terminal grid) is still available from the header
or `View` menu. `File > Add project folder…` (Ctrl+O) and `File > Add CLI session…` (Ctrl+N)
work in both views.

## Documents

| File | Purpose |
|---|---|
| **`Orchestra.exe`** | Double-click launcher for the desktop app: runs `npm run setup` on first start, then opens the Electron window. `--simulate` for offline mode, `--handover` opens the handover page. |
| [`docs/handover.html`](docs/handover.html) | Self-contained visual handover (architecture, routing, quota, QA flow, API, config, extension guide, checklist for the next AI). |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Design spec: the 15 deliverables from the brief. |
| [`log.md`](log.md) | Session log: every prompt and what was done (full prompts in `docs/prompts/`). |
| [`test.md`](test.md) | Test inventory, verification runs, and the change log driven by testing. |
| [`orchestra.config.yaml`](orchestra.config.yaml) | Annotated workspace configuration. |

## Quick start

```bash
npm install
npm run demo                 # offline demo 1: real git + real `npm test`, simulated models
npm test                     # 44 orchestration/runtime/provider tests, no paid calls

npm run build:web
npm run start:server         # http://localhost:7777 — real CLIs (claude / codex / agent) if installed
ORCHESTRA_SIMULATE=1 npm run start:server   # same UI with simulated providers
```

Rebuild `Orchestra.exe` with `npm run build:exe` after changing `tools/launcher/Orchestra.cs`; regenerate the logo with `npm run logo`.

Dev loop: `npm run dev:server` + `npm run dev:web` (Vite on :5173 proxies to the daemon); the Electron shell (`electron .`) reuses an already-running daemon on `ORCHESTRA_PORT`.

Configuration lives in `orchestra.config.yaml` (providers, agents, quota pools,
projects, workflows, QA policy, permissions, limits). Secrets are never stored:
`MISTRAL_API_KEY` is read from the environment or a configured secret command.

## What the demo proves (brief §40)

```
Codex edits src/math.js  →  working-tree change detected  →  QA task
  Mistral #1: tests (wrong expectation)  → npm test: 4/5     ✗
  Mistral #2: adjusted                   → npm test: 4/5     ✗
  classify: code_or_test → Composer (cursor pool healthy, reserve 40% intact)
  Composer: repairs test, adds edge case → npm test: 6/6     ✓
  Grok calls: 0
```

The task view shows attempts, real test output, escalation history, routing
explanations (scores, rejections such as "protected reasoning reserve"), agent
messages, changed files and per-pool usage.

## Layout

```
Orchestra.exe    launcher (source: tools/launcher)
apps/desktop     Electron shell: runs the daemon, native window, folder picker, menu
apps/server      daemon: composition root, HTTP + WS API, demo
apps/web         cockpit UI (React + xterm.js): Canvas view + Classic view
packages/core    pure, deterministic: events, tasks, routing, quota, permissions,
                 QA/orchestra/ask/council engines — fully unit-tested with simulated adapters
packages/runtime PTY sessions (node-pty / pipe fallback), CLI detection, git, test runner,
                 context builder, SQLite persistence (node:sqlite), secrets, YAML config
packages/providers  AgentAdapter implementations: claude, codex, cursor, mistral, shell
examples/sample-repo  tiny Node project used by the demo
assets/          logo (png/ico)
```

## Routing rules in one paragraph

Mistral is the default QA worker. After two real test failures the output is
classified: code/test/infra problems go to Composer (or Codex if the Cursor
pool is in its 40 % reserve region); reasoning problems go to Claude. Grok is
only eligible with an explicit justification (primaries unavailable or
quota-constrained, user request, reasoning-hard, second opinion, disagreement)
and never for test/lint/log work. Composer usage debits the same pool Grok
depends on. Users can force any agent, skip QA, or disable escalation; forced
choices still respect exhausted pools and permission rules.

## Status

Phases 1–5 of the brief are implemented as working vertical slices (terminals,
adapters, tasks, bus, QA escalation, quota pools, routing explanations, council).
The desktop shell (Electron) and the canvas workspace are in place. Phase 6
(project relationship context, worktrees, conflict management, workflow editor)
and installer packaging (electron-builder) are the next steps.
