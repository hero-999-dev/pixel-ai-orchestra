# Orchestra — session log

Chronological record of the user's prompts and what was done in response.
Full prompt texts live in `docs/prompts/`; this file keeps them short enough to scan.
Append a new entry at the end of every session.

---

## Session 1 — 2026-10-10 02:08 → 02:49 · Initial build

### Prompt 1 (verbatim: [`docs/prompts/2026-10-10-01-initial-brief.md`](docs/prompts/2026-10-10-01-initial-brief.md))

> **AI CLI ORCHESTRATOR / MULTI-AGENT DEVELOPMENT OS** — "You are the lead software architect and implementation agent for this project. Design and build a local-first developer application that can run multiple installed AI CLIs simultaneously, connect multiple software projects/workspaces, allow AI agents to communicate with one another, delegate work between agents, manage shared subscription/quota pools, and intelligently route tasks according to cost, capability, role, quota availability, and failure escalation rules…" (45 numbered sections: architecture, project graph, PTY system, agent roles, Cursor shared quota rule, routing, Mistral-first QA, retry/escalation, Grok reserve, four execution modes, message bus, context, router scoring, quota states, permissions, concurrency, test workflow, failure taxonomy, registry, workflows, UI, task view, events, persistence, observability, limits, user overrides, principles, non-goals, 6 MVP phases, stack guidance, module structure, interfaces, 3 demo targets, behavioural rules, 15 deliverables, final vision.)

### What was done

| # | Area | Result |
|---|---|---|
| 1 | Environment inspection | Empty folder, not a git repo. Node 24.16, npm 11.17, no pnpm, no cargo, Python 3.14. Installed CLIs: `claude` 2.1.282, `codex` 0.150.1, Cursor `agent` 2026.08.25 (`.ps1` shim). No Mistral CLI / API key. Captured headless flags from each CLI's `--help`. |
| 2 | Design | `docs/ARCHITECTURE.md` — all 15 deliverables (architecture, stack, structure, domain model, AgentAdapter, events, task state machine, routing, quota pools, Mistral→Composer escalation, Grok reserve, PTY, persistence schema, permissions, MVP plan). Stack: Node daemon + browser UI, npm workspaces, TypeScript, Vitest, node-pty (pipe fallback), `node:sqlite`, Vite+React+xterm. Tauri rejected (no cargo), Electron deferred. |
| 3 | Scaffold | Monorepo `apps/{server,web}`, `packages/{core,runtime,providers}`, `examples/sample-repo`; `git init`; npm 11 `allow-scripts` gate approved for esbuild + node-pty. |
| 4 | `packages/core` | Typed event bus; task state machine + `TaskService`; `QuotaManager` (pools, 40 % cursor reserve, provider/estimated/user sources); `PermissionEngine` + destructive-shell classifier; `AgentAdapter` + `AgentRegistry`; `TaskRouter` with hard filters, weighted score and plain-language explanations; `BudgetGuard`; `classifyFailure`; `executeAttempt` (permission-scoped edit application, usage accounting, failure events); `runQaWorkflow` (Mistral ×2 → classify → Composer / Claude, Grok excluded); `runOrchestra`; `askAgent`; `runCouncil` (consensus, limits, structured summary); defaults config; `SimulatedAdapter` + `createHarness` for tests. |
| 5 | Core tests | 32 tests across `qa.test.ts`, `router.test.ts`, `modes.test.ts`, `engine.test.ts`. Three initial failures fixed: glob `**` replacement, reasoning escalation routed as `reasoning` kind, reserve rejection reason ordering. |
| 6 | `packages/runtime` | `exec` with timeout/abort and `.ps1`/`.cmd` resolution; CLI detection; `SessionManager` (node-pty ConPTY, pipe fallback, scrollback, Windows `taskkill`); `GitService` (nested-project aware); `ShellTestRunner` + summary parsers (vitest/jest/pytest/node:test/cargo); `ContextBuilder` (diff + changed files + nearby tests + failing output, binary/noise filter, size budget); `FsEditApplier` (traversal guard); `Database` on `node:sqlite` (15 tables); `SecretResolver` (env → command); YAML `loadConfig`. 6 tests. |
| 7 | `packages/providers` | `HeadlessCliAdapter` (git-status before/after = changed files), `ClaudeAdapter`, `CodexAdapter` (JSONL), `CursorAdapter` (Composer & Grok), `MistralAdapter` (HTTP, proposed-edit JSON protocol, 401/429 mapping), `ShellAdapter`, `createAdapters()` factory with `simulate` switch. 6 fixture tests. |
| 8 | `apps/server` | `App` composition root (projects, sessions, health, qa/orchestra/council/ask/solo/shell, stop-all, change watcher + optional auto-QA, pending-permission prompter); `http.ts` REST + WS; `main.ts` (loopback only); `demo.ts`. |
| 9 | `apps/web` | Cockpit: projects sidebar, quota pools with manual state, agents, action bar (solo/orchestra/QA/council/ask, force agent, skip QA, no escalate), xterm terminals, permission banner, task list + detail (attempts, real test output, escalations, routing tables, messages, notes), council view, messages, event log. Layout bug (grid rows vs. child count) fixed. |
| 10 | Demo 1 (§40) | `npm run demo`: real temp git repo, real `npm test`, simulated models. Codex edit → change detected → Mistral fails twice (4/5) → `code_or_test` → Composer repairs → 6/6 → Grok calls 0. Fixed: sqlite leaking into context (moved DB out of repo, noise filter), node-pty kill noise. |
| 11 | Browser smoke test | Served UI from daemon (simulate mode): real PowerShell PTY, Orchestra run (plan→impl→QA→review), task detail with routing explanation, Council via API, Ask Grok (allowed via `user_requested`), quota debits. |
| 12 | Docs | `README.md`, `orchestra.config.yaml` (annotated example). |

Commits: `a68cd58` core · `303058f` runtime · `90695b9` providers · `7ed23f0` server+demo · `f4e1bdc` web+README.

Final state: 44 tests passing, typecheck clean, demo passes.

---

## Session 2 — 2026-10-10 02:49 · Notification follow-up

### Prompt 2
> (system notification about two finished shell tasks) "Briefly inform the user about the task result and perform any follow-up actions (if needed)."

### What was done
Confirmed both were expected: the version check completed normally; the simulate-mode daemon exit code came from my own deliberate `Stop-Process` after the browser smoke test. No changes.

---

## Session 3 — 2026-10-10 12:16 · Handover package

### Prompt 3 (verbatim)
> create handover  exe for this project if I have to deliver to other ais, create a local html that explains everything , use diagrams, visual explanations, do read me , do log.md which stores my prompts and what has been done, create test.md which record tests and what has been done and changed. create an exe. file with logo in orchestra so I can  open it directly from there

### What was done

| # | Item | Result |
|---|---|---|
| 1 | Logo | `tools/launcher/make-logo.py` draws the logo procedurally with Pillow: orchestration core (blue) on a message-bus ring with four worker nodes (green) and one protected reserve node (red). Outputs `assets/orchestra.png`, multi-size `assets/orchestra.ico`, and `apps/web/public/orchestra.png` (now the UI favicon). |
| 2 | `Orchestra.exe` | `tools/launcher/Orchestra.cs` compiled with the .NET Framework 4 `csc.exe` present on Windows (`tools/launcher/build.ps1`, `npm run build:exe`). Checks for Node, installs deps / builds the UI on first run, starts the daemon in a visible console, waits for `http://127.0.0.1:7777`, opens the browser. Flags `--simulate`, `--handover`, `--port`. Verified: launching with `--simulate` brought the daemon up and `/api/state` answered. |
| 3 | `docs/handover.html` | Self-contained (no network) handover page with CSS/SVG diagrams: layered architecture, routing pipeline (hard filters → score → decision with a real example), Cursor pool reserve bar, 7-step QA/escalation flow, modes, permissions table, task state machine, repo map, interfaces, full daemon API, config, per-provider invocation table, extension recipes, test inventory, decisions, next steps, and a checklist for the next AI. Opens via `Orchestra.exe --handover` or directly. |
| 4 | `log.md` | This file; prompts stored verbatim (long brief under `docs/prompts/`). |
| 5 | `test.md` | Test inventory, manual verification record, and change log of fixes made while testing. |
| 6 | `README.md` | Updated with launcher, handover links, and document map. |
| 7 | Verification | Rebuilt web (favicon), ran `npm test` (44 green) and the demo again; stopped the daemon instance the exe had started; committed. |
