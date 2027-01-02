<p align="center"><img src="assets/orchestra.png" width="96" alt="Orchestra logo"></p>

# Orchestra and Pixel AI Orchestra

| Desktop | What opens | Local command |
|---|---|---|
| **Pixel AI Orchestra 0.4.12** | Original studio scene with live AI activity, shared project notes, automatic team sizing and usage analytics | `npm run app:test` |
| **Orchestra 0.2.0** | Classic terminal canvas, profiles and the local daemon | `npm run app` |

### Pixel AI Orchestra

Pick a manager and type a task. Auto shows the recommended team and its call budget before you send. You can also choose one model, a producer with a reviewer or a full team. The office follows assignments, handoffs, meetings and quota breaks. Review proposed files, inspect a PDF or HTML report and apply selected changes. The analytics screen separates subscriptions, models, projects and conversations, including General chat. Take a filtered snapshot as an HTML or PDF usage report, or save the underlying rows as CSV. Use **F1** for the guide and the language menu at the top for any of eight languages.

**Ctrl + 4** compares the active time, reported tokens, successful responses and audit outcomes for each workflow. **Ctrl + 5** shows the current project’s CLI calls, status and recorded output. Send one follow-up to a chosen CLI from its own thread. A card shows the model version, reasoning level, host, quota and local measurements. Use the sleep list to identify a blocked account and its reset time. Click a person to see their public messages, current stage and any live draft. **Ctrl + 6** opens shared project memory. **Ctrl + 7** shows comparable performance on that project. GLM uses Mistral and Grok uses Cursor.

- Guide: [English](docs/office/guide/en.html) · [Türkçe](docs/office/guide/tr.html) · [Polski](docs/office/guide/pl.html) · [Deutsch](docs/office/guide/de.html) · [Français](docs/office/guide/fr.html) · [Italiano](docs/office/guide/it.html) · [Español](docs/office/guide/es.html) · [Português](docs/office/guide/pt.html) · [Office setup](apps/office/README.md)
- [Maintenance brief](prompt.md) · [Build and recovery](handover.md) · [Architecture](docs/ARCHITECTURE.md) · [Integration references](docs/office/sources.md)
- Run `npm run office:check` for the Office suite and hidden desktop smoke test. Use `npm run dist:win:test` for the local installer at `release/test/office/Pixel-AI-Orchestra-Setup-0.4.12.exe`. The classic simulated canvas is available with `npm run app:test:legacy`.

The Test build uses Electron 45.8.2 and its own profile: `%APPDATA%\Pixel AI Orchestra\pixel-office` for the installer, `%APPDATA%\Test Orchestra\pixel-office` for the local Test copy. The installed version copies an older `Test Orchestra` profile once and leaves the old folder in place. The normal desktop keeps its pinned runtime and existing data.

## Classic Orchestra

Run several AI CLIs (Claude Code, Codex, Cursor `agent` for Composer/Grok), the
Mistral API and plain shells side by side across multiple projects; let them
delegate work to each other through a normalized orchestrator; route tasks by
role, cost and quota; run Mistral-first QA against the **real** test runner with
bounded escalation to Composer; and keep Grok as a protected reasoning reserve
that shares the Cursor quota pool with Composer. Every automatic decision is
explainable in the UI.

## Desktop app

Orchestra is a native desktop application (Electron 44 + local loopback daemon).
The main view is a **canvas**: CLI session boxes (Claude, Codex, Cursor, shell —
each a live terminal in the connected project folder), project **diamonds**, and
**connectors** tagged Reasoning / Coding / Testing / Review. Right-click anywhere
to add a node or assign a task; type into the box input bar to talk to a live CLI.
Installed CLIs are detected on launch and every 60s — uninstall one and the box
marks itself `missing on this computer`.

### Classic Windows releases

| Flavour | Installer | What it is |
|---|---|---|
| **Orchestra** | [`Orchestra-Setup-0.2.0.exe`](https://github.com/hero-999-dev/pixel-ai-orchestra/releases/download/v0.2.0/Orchestra-Setup-0.2.0.exe) | Daily driver. Cyan theme. Data in `%APPDATA%\Orchestra`. |
| **Test Orchestra 0.2.0** | [Archived canvas installer](https://github.com/hero-999-dev/pixel-ai-orchestra/releases/download/v0.2.0/Test-Orchestra-Setup-0.2.0.exe) | Historical version. Use the local 0.3.1 build for Pixel Office. |

What's new in 0.2.0: profiles (a separate canvas per plan) with a mind map whose branches can be sent to agents, the build → test → report relay (Claude builds and briefs, Mistral tests, Codex observes), the edit guard that keeps CLIs in one project from writing at once, bypass permissions, and a Stop that ends only the task you stopped. Electron 44.8.0.

GitHub download page: [`docs/index.html`](docs/index.html). Local copies after `npm run dist:win` / `npm run dist:win:test` live under `release/normal/` and `release/test/`.

For the classic canvas run `npm run setup` followed by `npm run app` or `npm run app:sim`.
`File > Add project folder…` (Ctrl+O), `File > Add CLI session…` (Ctrl+N), `F5` re-detects CLIs.

## Documents

| File | Purpose |
|---|---|
| [`docs/index.html`](docs/index.html) | Public GitHub download page for v0.2.0 (both flavours). |
| [`docs/handover.html`](docs/handover.html) | **AI Orchestra Web** — self-contained visual handover (architecture, routing, quota, QA, API, canvas, flavours, checklist). |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Design spec: the 15 deliverables from the brief. |
| [`memory.md`](memory.md) | App-development memory: Electron check on every bump, flavours, runtime facts. |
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

Rebuild the Windows installers with `npm run dist:win` and `npm run dist:win:test`.
Regenerate logos with `npm run logo`. The in-repo `Orchestra.exe` launcher (`npm run build:exe`) is only for running from a clone.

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
The desktop shell, canvas workspace, CLI detection loop, and Windows installers
(Orchestra + Test Orchestra 0.2.0) are in place. Phase 6 (project relationship
context, worktrees, conflict management, workflow editor) is the next product step.
