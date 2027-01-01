# Orchestra architecture

## Pixel AI Orchestra 0.4.11 · Test desktop

The prompt builder keeps evidence separate from instructions. Identical versions of the same path can share a complete audit row through its `also` field. Differences in casing, whitespace or line endings preserve separate rows. An omitted combined row also marks the proposal incomplete. Local format observations advise the reviewer and never decide the verdict.

Analytics derives review and failed-attempt shares in the same filtered pass as the totals. Each group reports measurement coverage. The denominator counts each recorded attempt once even when both groups contain it.

The Test application runs its own controller, provider transports and SQLite store inside Electron 45.8.2. The renderer is sandboxed. The main process serves an allowlist of bundled files under `pomo://office`, restricts navigation, verifies the calling frame and delegates named operations through a narrow preload bridge. The classic daemon is outside this execution path.

| Layer | Responsibility |
|---|---|
| Pixel Pomo Engine | Dart projection, camera, routing and stateful actors. The JavaScript scene paints work, visits, carried notes, ballots and sleep. Each canvas owns an independent instance. |
| React shell | Project selection and roster on the left, live floor, analytics or project CLI in the center, chat and attachments on the right. Modal layers handle planning, connections, preview, approval and F1 help. |
| OfficeController | Project identity, user settings, recovery, work queue, test execution, credential operations and lifecycle. Up to three projects run concurrently. Each project runs one job or explicit test at a time. |
| Workflow | Persistent plan, branches, critiques, replies, independent votes, tally and final delivery. A direct message has one response stage. Accepted results use stable phase and branch keys. |
| Capacity | Rank roles and preferences against usable quota, activity, recent use and headroom. Multiple seats on one account share reservations. A separate copy supports a forecast without reading the draft. The actual scheduler enforces the monthly account cap and a per-job limit in integer microdollars. The default prefers eligible subscriptions. Policies can include paid APIs in balancing or exclude them. |
| Transports | CLI processes run in fresh temporary directories. HTTP adapters use fixed endpoints. Secret material stays in the main process. The renderer receives only availability and safe usage metadata. |
| ClaWus | The tray publishes a versioned feed. Office validates provider, scope, timestamp, reset, percentages and currency. A packaged, isolated Python reader handles older deployments and manual refresh. |
| Accounting | SQLite attempt rows hold stable billing identity independently of job content. Measured totals, estimates and absent counters stay separate. Charts and exports query the same ledger. |
| Scope | The main process rechecks the brief independently of the client forecast. A coordination request influences team size. Independent reviews, plan approval, host identity and budget controls remain hard constraints. |
| Project memory | The task references previewed note IDs and revisions. Each prompt checks scope and revocation immediately before inclusion. No notes in simulation or general chat. |
| Learning | Numeric job signals join metered attempts within the same project and 30-day window. Real outcomes are compared by exact model, effort, provider, task family and stage. |
| Activity | A transient public stream is read only for the selected model and run. A chat that is stopped keeps the last visible part in `unfinished`. Persist final records and usage even when a delivery fails validation. |
| Studio | Only approved renderer sources and self-generated logos enter the package. Camera projection and zoom are adapted from the Engine. No library or game image assets are used. |

### Forecast and renewal

The renderer classifies a draft with the same task-domain logic as routing. The forecast accepts only a boolean code hint, image count and permitted switch overrides. The isolated workflow emits a reason per step. Recent successful timings and reported tokens match the account, model and effort. A preview never calls an adapter. In strict mode a fresh short window cannot mask a stale weekly or monthly reading. After an automatic reset the normal wake timer checks for new data once a minute for about ten minutes. Manual windows need a manual refresh.

### Connection identity and desktop state

The team editor can read a filtered list of model IDs through a fixed CLI command. It caches the result for 15 minutes. A display name does not change routing. Review and voting exclusions compare both the account and normalized model ID stored with the original contribution. Budget reservations use the shared account or the reported model group.

After the first painted frame, the desktop tracks screen lock and system sleep separately. Either state pauses the scene. The narrow preload channel interrupts dictation immediately, even when a rapid unlock would hide an intermediate state update. The renderer releases tracks and discards the recording. Only the user can start another recording. Locking a running machine leaves the work queue and quota updates active. The renderer separately rests the scene after two quiet minutes. Local input or a new event resumes it. The idle timer never interrupts voice input, a running task or replay.

### Review evidence

The delivery view compares immutable version IDs across the current review, earlier reviews, and the active proposals. UI version numbers use per-path proposal order. Project test evidence stands on its own. Local notes use optimistic concurrency with a stamp of the review, selection, and test. Only the local job view reads the note. Reruns, provider requests, public events, and HTML reports omit it.

### Live collaboration and review

Admission checks run before scoring. The surplus above the midpoint of the unprotected allowance and a pacing surplus above ten points have 15% of their original marginal effect when usable benchmark evidence exists. Workstream fit receives a 1.2 multiplier and final review 1.5. This is a local scheduling heuristic. It changes no holds or budgets, and cannot override a forced selection. Disabling benchmarks restores the quota-only weights.

`modelIdentity` includes the provider for handoff and accounting. `contributorIdentity` unifies the model behind distinct hosts when selecting peers and voters. Final review always excludes the final model. Automatic selection also prefers someone outside the author group. Newly logged messages and proposals record display metadata, independent of later seat changes.

The project console reads workflow events and attempt metadata, including adapter process status, elapsed time, last output, bytes and exit. It maintains independent model threads per project. Text input starts one allowed CLI request in a separate thread. A busy project cannot interleave another command with its existing worker. Standard input, credentials and private reasoning are never displayed as a shell transcript.

`benchmarks.mjs` applies a bounded, domain-aware preference after quota and capability gates. Public model scores, recent live medians, current capacity and estimated usage serve distinct purposes. A size forecast needs three matching successful observations on the same host, model and reasoning level. A route change invalidates that sample. Overlapping Cursor scopes share one account and only one reported monetary total.

The two-call workflow requests a delivery and an independent audit. A team workflow can also run the audit after votes and synthesis. Branch replies receive the relevant critique. Voting consumes decision text without duplicating entire file bodies. The audit evaluates the actual delivery, selected file versions and recorded test status. Its verdict tracks revision and disk changes. Local edits add a proposal linked to its parent, with a separate confirmation and guarded undo.

The accounting worker records workflow, immutable requested model, effort, timing and verdict per attempt. It merges active intervals, excludes idle gaps and groups unmeasured calls separately. All views and CSV use the same filtered records. Full prompt bodies remain outside the usage ledger.

### Execution and recovery

Before any asynchronous provider work the office picks a seat, assigns an attempt ID, reserves a call and any applicable budget, then checkpoints. A rejected request still uses an attempt. A supervisor can take over from an unavailable preferred manager when handoff is allowed. A review excludes the current author. Replies target the original author or an eligible successor. Ballots exclude other voters and never contain the preceding votes. The final manager receives the tally and supporting evidence.

The plan can pause for user edits. A quota wait releases its project slot. Confirmed reset information survives concurrent, less precise replies from the same pool. On restart a dated wait is armed again. Other interrupted work is paused for review. Job identity includes project and thread, so two projects named alike and general chats stay isolated. Tests, file writes and edits are guarded while another job is active in that project.

### Context and output

The packet preserves the request, vote IDs and complete selected source rows within a byte ceiling. Reviewers receive their branch’s current file versions. An excerpt is explicitly marked and omitted files generate a visible event. Uploaded images reach an image-capable manager in a team request. The public description accompanies later work. The original model response is never executed as a command.

The user decides whether to approve a delivery, request a linked revision, apply specific files, run a recognized project test or undo a write. These are separate operations. Relative paths, links, extensions, source hashes and post-write hashes are checked. A local journal reconciles interrupted writes before projects are loaded for use. Reports and static proposals render to sandboxed HTML and PDF. The independent PDF.js worker is local. Dictation uses a temporary audio permission, voice activity detection and an offline Whisper worker.

### Quota and accounting

Each call stores its model, connection, pricing snapshot, start/end timestamps and normalized meter. A model under Mistral Vibe shares Mistral's pool with other Vibe seats. Separate Google model groups are tracked where the service reports them. Local call ceilings, provider percentages and monetary ceilings are separate checks. Subscription deltas require compatible readings in a common reset cycle. The ledger finds requests whose activity overlaps the measurement interval even if the relay arrives late. While a call is open, `meter-pending` stores the identities and aggregate delta only. The last completion atomically settles the change by token share, or leaves the delta unallocated if any counter was missing. A partial interval does not train the estimator. Concurrent activity outside Office can bias that estimate. These allocations never become a paid API charge.

Live and rehearsal data are queried separately. Use the local calendar for month boundaries, a separate elapsed-prior-month comparison and stable per-attempt aggregation. Pixel charts display tokens, calls, one quota scope at a time or one currency and cost basis at a time. A missing measurement remains unknown. Deleting a conversation does not remove its quota effect.

### History and reporting

A paginated index searches the project history and groups linked turns. Earlier messages are loaded on demand, while the prompt receives at most eight shortened turns. A direct answer can contain a complete HTML document. These cards are read-only and use the same inert offline renderer and PDF path as a delivery. Rich responses use a Markdown lexer and a limited React element tree.

Disk-backed aggregate queries run on a read-only SQLite worker. Interactive refreshes coalesce while exports are preserved. The report renderer reads only typed aggregates and data labels. Up to three recent snapshots stay in process memory for printing and saving. The current report is independent of later quota updates. CSV retains all filtered rows. HTML and PDF limit each table to its 120 largest rows.

### Operational references

The [Turkish guide](office/guide/tr.html), [English guide](office/guide/en.html), [handover](handover.md) and [provider references](office/sources.md) describe the active Test product. The office engine is a private copy of one Pixel Pomo export, pinned by `apps/office/engine.lock.json`; builds never read the Engine folder. Build checks package the matching ClaWus modules. The normal desktop retains the older architecture below.

## Classic Orchestra · terminal canvas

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
