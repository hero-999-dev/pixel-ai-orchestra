# Orchestra — AI Workspace OS: Architecture

Status: v0.1 (MVP design, implemented incrementally). Date: 2026-10-10.

This document is the single design reference for the Orchestra MVP. It covers the
fifteen deliverables requested in the product brief, in order. Everything here is
reflected in code under `packages/` and `apps/`; where the code is ahead of or
behind this document, the code's tests are authoritative and this doc should be
updated.

---

## 1. Architecture proposal

Orchestra is a **local daemon + cockpit UI** split into a deterministic core and a
side-effecting runtime.

```text
+-------------------------------------------------------------------+
| apps/web  (React + xterm.js cockpit)                               |
|   projects | terminals | tasks | council | quota | routing log     |
+-----------------------------+-------------------------------------+
                              | HTTP (commands/queries) + WebSocket (events, PTY streams)
+-----------------------------v-------------------------------------+
| apps/server  (local daemon, Node 24)                               |
|   wires core + runtime + providers; owns process lifecycle         |
+------------------+------------------------+-----------------------+
                   |                        |
+------------------v------+   +-------------v---------------------+
| packages/core           |   | packages/runtime                   |
| PURE, deterministic     |   | Node side effects                  |
|  events/   bus + types  |   |  terminal/  PTY session manager    |
|  tasks/    state machine|   |  git/       diff, changed files    |
|  routing/  scorer+why   |   |  testing/   real test runner       |
|  quota/    pools+reserve|   |  context/   context bundles        |
|  permissions/ engine    |   |  detect/    CLI detection          |
|  orchestration/         |   |  persistence/ sqlite (node:sqlite) |
|   qa, orchestra, ask,   |   |  secrets/   OS keychain / env      |
|   council, limits       |   +-----------------------------------+
|  agents/   registry     |
+-------------------------+
                   |
+------------------v------------------------------------------------+
| packages/providers  (AgentAdapter implementations)                 |
|  shell | claude | codex | cursor(composer, grok) | mistral | sim    |
+-------------------------------------------------------------------+
```

Key architectural decisions:

1. **Core is pure.** `packages/core` has no Node imports besides types. Every
   decision (routing, escalation, quota state, permission verdicts, council
   termination) is a pure function or a class with injected clocks/IDs. This is
   what makes orchestration unit-testable without paid model calls.
2. **Adapters are the only place provider knowledge lives.** The orchestrator
   sends a normalized `TaskRequest` and receives a normalized `TaskResult`.
   Claude/Codex/Cursor/Mistral specifics (flags, output parsing, auth errors)
   stay inside `packages/providers/<name>`.
3. **Two interaction channels per provider.** (a) *Interactive PTY session* for
   the human (a real terminal running `claude`, `codex`, `agent`, or a shell);
   (b) *Headless task execution* for orchestration (`claude -p`, `codex exec`,
   `agent -p`, Mistral HTTP). The lead agent never scrapes another agent's
   terminal; it goes through the bus.
4. **Safety is enforced outside the LLM.** The permission engine and
   quota/limit guards run in core on every action request regardless of what
   any model "decided".
5. **Real runners are truth.** `TestRunner` executes the project's configured
   command and parses exit code + summary. Agent claims are never consulted.

## 2. Technology recommendation

Evaluated:

| Option | PTY | Native deps | Desktop packaging | Verdict |
|---|---|---|---|---|
| Tauri (Rust) + web UI | portable-pty | requires cargo toolchain (absent here) | excellent | Later option |
| Electron + node-pty | node-pty | prebuilt binaries | good | Phase 1b wrap |
| **Node daemon + browser UI** | node-pty (fallback: piped child process) | one optional native dep | runs now; Electron can wrap the same web app | **Chosen for MVP** |
| Python (Textual/FastAPI) | pywinpty | several | weak | rejected: CLIs and UI libs are JS-centric |

Chosen stack:

- TypeScript (ESM) everywhere, **npm workspaces** monorepo (pnpm not installed).
- Daemon: Node 24, `ws` for streaming, built-in `http`, `node:sqlite` for persistence.
- PTY: `node-pty` when available; automatic fallback to `child_process` pipes so
  the system still works if the native module fails to build.
- UI: Vite + React + `@xterm/xterm`.
- Tests: Vitest. Providers are simulated via `SimulatedAdapter` scripts.
- Desktop shell: Electron (`apps/desktop`). The shell spawns the daemon as a
  child process using the **system** Node (so node-pty / `node:sqlite` need no
  Electron-ABI rebuild), opens a native window on it, and exposes a native folder
  picker + application menu through a preload bridge. The UI's main view is a
  canvas (CLI boxes with embedded PTYs, project diamonds, role-labelled
  connectors; layout persisted via `/api/layout`).

## 3. Repository structure

```text
apps/
  server/          local daemon: composition root, HTTP+WS API
  web/             cockpit UI
packages/
  core/            pure domain + orchestration (see tree above)
  runtime/         Node side effects: pty, git, tests, context, sqlite, secrets, detect
  providers/       AgentAdapter implementations + simulated adapter
examples/
  sample-repo/     tiny Node project used by the demo scenario
docs/
  ARCHITECTURE.md  this file
orchestra.config.yaml   providers, agents, quota pools, workflows, permissions
```

The brief's finer-grained package list (`routing/`, `quota/`, ...) is preserved
as **directories inside `core`** rather than separate npm packages. Rationale:
these modules share one domain model and evolve together; splitting them into
a dozen packages now would be empty abstraction. They can be extracted later
without changing import paths beyond the package prefix.

## 4. Core domain model

```text
Workspace { id, name, projects[], agents[], quotaPools[], workflows[] }
Project   { id, name, path, repository?, branch?, language?, framework?,
            env, dependencies[], relatedProjects[{projectId, relation}],
            commands: { test?, build?, lint? }, permissions? }
ProviderDefinition { id, name, type: 'cli'|'api', command?, args?, env?,
            capabilities[], quotaPool, priority, headless: {...} }
AgentDefinition { id, provider, roles[], canDelegate, maxAttempts,
            reserveAgent, automaticInvocation: 'allowed'|'restricted'|'manual',
            quotaPool?, model? }
AgentSession / TerminalSession { id, agentId|'shell', projectId, pid, status,
            cols, rows, startedAt, endedAt }
Task { id, title, projectId, parentTaskId?, kind, mode, assignedAgentId?,
       status, priority, files[], dependsOn[], attempts: TaskAttempt[],
       escalations: Escalation[], testStatus?, routing: RoutingDecision[],
       createdAt, startedAt?, endedAt?, usage }
TaskAttempt { n, agentId, startedAt, endedAt?, outcome, failure?, summary }
Message { id, type, from, to, projectId, thread, payload, ts }
CouncilThread { id, topic, participants[], rounds[], limits, status, summary? }
QuotaPool { id, agents[], state, reasoningReserve?, estimate?, budget? }
UsageRecord { ts, agentId, poolId, taskId?, units, kind }
PermissionRule { scope, action, policy: allow|ask|deny, match? }
Event { id, type, ts, payload }
```

Task kinds (routing input): `plan | implement_feature | fix_bug | refactor |
review | generate_tests | fix_tests | analyze_logs | qa | reasoning | question |
shell`.

## 5. AgentAdapter interface

```ts
interface AgentAdapter {
  readonly providerId: string;
  readonly type: 'cli' | 'api';
  capabilities(): Capability[];
  healthCheck(): Promise<HealthStatus>;              // installed? authenticated?
  // interactive channel (optional for api providers)
  startSession?(opts: SessionOptions): Promise<TerminalHandle>;
  // headless channel used by the orchestrator
  sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult>;
  cancelTask(taskId: string): Promise<void>;
  parseOutput(raw: string): ParsedOutput;             // provider-specific → normalized
}
```

`TaskResult` is normalized: `{ status: 'completed'|'failed', summary, changedFiles[],
proposedEdits?[], failure?: AgentFailure, usage, rawRef }`. API-only providers
(Mistral) cannot edit files, so they return `proposedEdits` which the runtime
applies after the permission engine approves each path.

## 6. Event / message definitions

All inter-component traffic is a typed `OrchestraEvent` on the in-process bus
(persisted to `events`, fanned out over WebSocket). Families:

`workspace.*, project.*, agent.{started,stopped,message,failure}, task.{created,
assigned,started,completed,failed,escalated,cancelled}, test.{started,completed,
failed}, file.changed, git.diff.updated, git.conflict, quota.{updated,low,
reserved,exhausted}, council.{started,round,completed}, permission.{requested,
approved,denied}, routing.decided, terminal.{data,exit}`.

Agent messages (`agent.message`) carry `{from, to, project, thread, message}`;
task messages carry `task.request` / `task.result` as in the brief.

## 7. Task state machine

```text
queued --> running --> testing --> completed
  |          |   ^        |
  |          |   |        +--> failed --> (escalate) --> queued (new attempt)
  |          v   |
  |        waiting / blocked / review
  +--> cancelled   (from any non-terminal state)
```

Allowed transitions are a table in `core/tasks/stateMachine.ts`; illegal
transitions throw. Terminal states: `completed | failed | cancelled`.

## 8. Routing policy

`route(task, snapshot) -> RoutingDecision` where snapshot contains agents,
quota pool states, history, and user override. Score per candidate:

```text
score = roleMatch*4 + capability*2 + historicalSuccess*1 + availability*2
      - quotaPressure*3 - monetaryCost*1 - latency*0.5 - strategicReserve*6
```

Hard filters before scoring: agent unavailable, pool exhausted, agent's
`automaticInvocation = 'restricted'` and no justification, user override to
exclude. `reserveAgent` candidates (Grok) are only *eligible* when a
`ReserveJustification` is present (primary unavailable, reasoning-hard,
explicit user request, second-opinion, disagreement). Every decision carries an
`explanation: { selected, candidates:[{agentId, score, reasons[], rejected?}] }`
rendered verbatim in the UI.

## 9. Quota pool design

Pools: `claude`, `openai`, `mistral`, `cursor` (composer + grok). State ladder:
`unknown → healthy → moderate → low → reserved → exhausted`. Sources, in priority
order: provider-reported numbers → user budget + local usage counters →
qualitative state set by the user or inferred from `quota_failure` events.
`cursor.reasoning_reserve = 0.40`: when the estimated remaining fraction of the
cursor pool ≤ 0.40 the pool is `reserved`; non-reserve agents in that pool
(Composer) lose automatic eligibility, reserve agents (Grok) keep it. Precision
is never faked: unknown stays unknown and routes as "moderate" for scoring.

## 10. Mistral → Composer escalation

`QaWorkflow` (core/orchestration/qa.ts):

1. Build QA context bundle (diff, changed files, nearby tests, failing output).
2. Attempt with `tester` (Mistral). Apply proposed edits under permission scope
   (`tests/**` allowed, source only when the task says so).
3. Run real test runner. Pass → done. Fail → attempt 2 with failure output.
4. Second failure → `classifyFailure(output, attempts)` → `code_or_test` or
   `reasoning` or `infrastructure`.
5. `code_or_test` / `infrastructure` → Composer (if cursor pool not reserved),
   else Codex. `reasoning` → Claude/Codex. Grok is **never** a QA target.
6. Every hop emits `task.escalated` with the classification and routing
   explanation.

## 11. Grok reserve policy

Grok: `reserveAgent: true`, `automaticInvocation: 'restricted'`, pool `cursor`.
Eligible only with a justification from the allowed list (Section 8). Explicitly
denied kinds: `generate_tests, fix_tests, lint, format, analyze_logs` unless the
user forces. Usage by Composer debits the same pool and can push it into
`reserved`, protecting Grok's remaining capacity.

## 12. PTY / process architecture

`SessionManager` (runtime/terminal) owns a map of `TerminalSession`s. Each
session spawns via node-pty (`conpty` on Windows) with `cwd = project.path`,
merged env, and provider args. It exposes `write`, `resize`, `kill`, and emits
`terminal.data` / `terminal.exit` on the bus. Headless task runs use
`child_process.spawn` with stdout/stderr capture, timeouts, and AbortSignal.
PID, exit code, and signal are recorded on the session row; the real process
state is authoritative for UI status.

## 13. Persistence schema (SQLite via node:sqlite)

Tables: `workspaces, projects, project_relations, agent_definitions,
sessions, tasks, task_attempts, messages, council_threads, workflows,
permission_rules, quota_pools, usage_records, git_snapshots, events`. JSON
columns hold nested structures (files, explanation). Secrets are **not** stored:
API keys resolve from env or OS credential storage (`runtime/secrets`), the DB
stores only the key name.

## 14. Security / permission model

`PermissionEngine.evaluate(action, scope) -> allow | ask | deny` with rules
layered workspace → project → agent → mode; most specific wins; `deny` is
never overridden by a less specific `allow`. Defaults mirror the brief
(read/search/diff/test/lint/create tests/modify scoped source = allow; install,
delete, commit, push = ask; force push, deploy, drop DB = deny). Shell commands
pass through a destructive-pattern classifier (`rm -rf`, `git push --force`,
`DROP TABLE`, ...) before execution. `ask` suspends the task in `blocked` and
emits `permission.requested`; the UI resolves it. Concurrency: per-file
advisory locks owned by tasks; a second task touching a locked file is `blocked`
with `git.conflict`-style event (worktrees in Phase 6).

## 15. MVP implementation plan

| Phase | Scope | Status |
|---|---|---|
| 1 | workspace/project manager, PTY sessions, CLI detection, adapters (claude, codex, cursor, mistral, shell), basic UI | this iteration |
| 2 | task system, bus, registry, agent messaging, ask-agent | this iteration (core) |
| 3 | QA workflow, retry, Composer escalation, real test runner | this iteration (core + runtime) |
| 4 | quota pools, cursor shared pool, Grok reserve, routing explanations | this iteration (core) |
| 5 | council mode with limits + summary | core engine this iteration, UI minimal |
| 6 | project graph, cross-project context, worktrees, workflow editor | deferred |

Demo 1 (Section 40 of the brief) runs as `npm run demo` against
`examples/sample-repo` with simulated providers and the real test runner.
