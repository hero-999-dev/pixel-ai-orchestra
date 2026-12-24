# Orchestra — test record

What is tested, how to run it, what was verified manually, and what changed as a result of testing.
Update this file whenever tests are added or a verification run reveals a fix.

## How to run

```bash
npm test                 # all unit/integration tests (Vitest) — no CLIs, no network, no paid calls
npx vitest run packages/core          # one package
npm run typecheck        # tsc --noEmit across packages + server
npm run demo             # end-to-end demo 1 on a temp git repo with real `npm test`
```

Rules that every test obeys: providers are `SimulatedAdapter`s scripted per test via `createHarness()`;
the test runner is `ScriptedTestRunner` in core tests and the real `ShellTestRunner` in runtime tests;
no secret or real model is ever needed.

## Current status

| Date | Suite | Result |
|---|---|---|
| 2026-10-10 02:26 | core (first run) | 29 / 32 — 3 failures, fixed (see change log) |
| 2026-10-10 02:27 | core | 32 / 32 |
| 2026-10-10 02:31 | runtime (first run) | 5 / 6 — test bug (`node --test tests/` directory arg) + `ℹ pass` parser, fixed |
| 2026-10-10 02:32 | core + runtime | 38 / 38, typecheck clean |
| 2026-10-10 02:35 | providers (first run) | 5 / 6 — cursor stream-json branch selection, fixed |
| 2026-10-10 02:36 | all | **44 / 44**, typecheck clean |
| 2026-10-10 02:44 | all + demo (after git nested-project fix) | 44 / 44, `DEMO 1: PASS` |
| 2026-10-10 12:3x | all + demo (handover session, favicon/launcher added) | 44 / 44, `DEMO 1: PASS` |
| 2026-10-12 01:3x | Electron version check (release checklist) | latest npm **44.7.0** = installed 44.7.0 |
| 2026-10-12 02:2x | all + demo (canvas polish) | **45 / 45**, `DEMO 1: PASS` |

## Test inventory (45)

### `packages/core/src/orchestration/qa.test.ts` — QA workflow (10)
| Test | Proves |
|---|---|
| passes on first Mistral attempt when the real runner passes | one attempt, one runner call, Composer/Grok untouched, routing summary "Selected: tester", task completed with `testStatus=passed` |
| never trusts the agent: agent claims success but runner fails → retry | second attempt receives actual failing output (`AssertionError`) and `attempt: 2` |
| escalates to Composer after two Mistral failures; Grok untouched | classification `infrastructure`, escalation to `advanced_worker`, `task.escalated` event, compact escalation package (< 4 KB), Grok absent from candidates |
| routes reasoning-class failures to the architect, not Composer | `reasoning` → `architect`; Composer and Grok 0 calls |
| falls back to Codex when the cursor pool is in the reserve region | Composer rejected with "reserve region" reason; `coder` selected |
| reports failure when escalation also fails; no further automatic hops | exactly 3 runner calls; no Claude/Grok calls; task `failed` |
| respects "do not escalate" | no escalation, Composer 0 calls |
| applies Mistral proposed test edits but rejects out-of-scope source edits | `tests/new.test.ts` written; `src/secret.ts` and `../outside.ts` rejected; `permission.requested(modify_unscoped_source)` emitted; note recorded |
| quota failure on Mistral is a hard failure that escalates immediately | 1 Mistral call, pool `mistral` marked `exhausted`, escalation to Composer |
| budget guard stops runaway QA | `maxAgentCalls=1` → report `blocked`, "max agent calls" message |

### `packages/core/src/routing/router.test.ts` — router (8)
| Test | Proves |
|---|---|
| routes test generation to Mistral and explains why | Grok rejected "protected reasoning reserve" |
| routes hard reasoning to Claude; Grok ineligible without justification | |
| uses Grok when Claude and Codex are unavailable and the task is reasoning-hard | justification appears in the explanation |
| never gives Grok routine test work even with a justification | `fix_tests` rejected for reserve agent |
| user can force Grok explicitly | `override` recorded |
| a forced agent is still blocked by an exhausted pool | safety over preference |
| Composer loses automatic eligibility when the cursor pool enters the reserve region | 61/100 units → `reserved`, `reserveProtected`; Grok still eligible with justification |
| Composer usage debits the pool Grok depends on | shared `usedUnits`, remaining 0.7 |

### `packages/core/src/orchestration/modes.test.ts` — Orchestra / Ask / Council (9)
| Test | Proves |
|---|---|
| plan → implement → QA → review with Claude lead, Codex coder, Mistral QA (demo 2) | 4 child tasks, QA received implementation's changed files only, reviewer received summarized history, Grok 0 |
| QA failure twice → Composer inside orchestra; root still completes | |
| a forced coder still leaves QA on the tester | non-QA stages are `coder`; QA stage agent is `tester`; one Mistral call; Grok 0 |
| skipQa and forced agent overrides are honoured | |
| Codex asks Claude one question; answer flows back over the bus | `coder->architect`, `architect->coder` messages; empty write scope |
| asking Grok without justification is refused; with `second_opinion` it is allowed | |
| council runs bounded rounds, stops on consensus, produces structured summary (demo 3) | 2 rounds, `[CONSENSUS]`, JSON summary parsed (decision/risks), Grok 2 calls as explicit participant |
| council hard-stops at max rounds without consensus | 3 rounds, 7 calls incl. summary |
| user interrupt stops the council after a round | `onRound` veto → status `stopped` |

### `packages/core/src/permissions/engine.test.ts` (6)
Default policies; specificity vs. base-level deny; destructive shell classifier (`git push --force`, `rm -rf`, `Remove-Item -Recurse`, `npm install x`, `DROP TABLE`, `terraform apply`); task state machine transitions; `classifyFailure` classes; `matchScope` globs.

### `packages/runtime/src/runtime.test.ts` (6)
Summary parsers (vitest/jest/pytest/node:test); SQLite round-trip (tasks, usage, events via bus sink); `FsEditApplier` writes inside root and refuses `../`; **real** `ShellTestRunner` with `node --test` passing then failing; `exec` output + timeout; YAML → domain mapping (snake_case keys from the brief).

### `packages/providers/src/providers.test.ts` (6)
Claude JSON result (summary, usage units); Codex JSONL (agent_message, file_change path normalisation, 429 → `quota_failure`); Cursor result + stream-json; Mistral JSON-block parsing and malformed output; Mistral HTTP with mocked `fetch` (429 → quota, 200 → proposed edits, units from tokens); auth/quota text classifier.

## End-to-end: `npm run demo` (brief §40)

Real temp git repo copied from `examples/sample-repo`, real `npm test` (`node --test`), simulated models.

```
shell PTY (pty): ok
Codex task: completed — added clamp(value, min, max) to src/math.js
working tree changes detected: src/math.js
ATTEMPTS
  #1 tester           failure  generated 3 tests … tests: 4 / 5 tests passed, 1 failed
  #2 tester           failure  adjusted expectation … tests: 4 / 5 tests passed, 1 failed
  #3 advanced_worker  success  fixed above-max expectation, added below-min case … tests: 6 / 6 tests passed
ESCALATION  tester -> advanced_worker  [code_or_test]
ROUTING     generate_tests: Selected tester · fix_tests: Selected advanced_worker (coder 4.55 < 7.8)
CONTEXT     diff 393 chars | changed: src/math.js | nearby tests: tests/math.test.js | ≈ 965 chars
Grok calls: 0
DEMO 1: PASS
```

## Manual verification (browser, simulate mode) — 2026-10-10 02:45–02:47

- Daemon served the built UI at `http://localhost:7777`.
- `+ Shell` opened a real PowerShell ConPTY session in `examples/sample-repo` (prompt visible, pid shown).
- Orchestra run: root task + `plan`/`implementation`/`qa`/`final_review` children, all completed; QA child shows `tests passed` with real `npm test` output (`2 / 2`, exit 0) and the routing table (tester 8.15).
- Council via `POST /api/council` (architect, coder, reasoning_backup, 2 rounds): rounds rendered in the Council tab, completed.
- `POST /api/ask` to `reasoning_backup`: allowed with auto-justification `user_requested`; explanation shows reserve reasoning.
- Quota panel: claude 5, openai 3, mistral 1, cursor 3 units after the runs; cursor reserve "not yet engaged".
- `Orchestra.exe --simulate` (12:2x): daemon started from the launcher, `/api/state` returned `simulate:true, terminalBackend:"pty"`, browser opened.

## Change log driven by testing

| When | Finding | Change |
|---|---|---|
| core first run | `matchScope('**/*.test.ts', …)` false — `*` replacement clobbered the `.*` produced by `**` | placeholder-based glob compilation in `executor.ts` |
| core first run | reasoning-class escalation picked `coder` (routed as `fix_bug`) | QA escalates reasoning failures with kind `reasoning` |
| core first run | Grok rejection reason read "no matching role" instead of reserve | reserve filters evaluated before role filter in `router.ts` |
| runtime first run | test used `node --test tests/` (directory arg not supported) | test command fixed to a file path |
| runtime first run | `node --test` summary uses `ℹ pass N` | parser accepts `#`/`ℹ` prefixes |
| providers first run | Cursor stream-json lost assistant text because last line had `result` | prefer JSONL branch when > 1 JSON line |
| demo first run | sqlite files in the project leaked into context (29 KB) | DB moved out of the repo; `isContextWorthy()` noise filter; diff limited to changed paths |
| demo first run | node-pty Windows `kill()` spawned a failing console-list helper under tsx | PTY kill via `taskkill /T /F` on win32 |
| UI smoke test | bottom panel collapsed (grid rows assumed fixed child count) | `.top` wrapper + `auto minmax(0,1fr) 42%` rows |
| UI config | nested project paths (sample-repo inside this repo) produced root-relative git paths | `GitService.status()` re-bases via `--show-prefix`; `diff --relative` |
| review | daemon listened on all interfaces | bind `127.0.0.1` (override with `ORCHESTRA_HOST`) |

## Manual verification (desktop app + canvas) — 2026-10-12 00:50–01:05

- `GET/POST /api/layout` round-trip (5 nodes, 4 links) persisted in the `kv` table.
- Canvas in the daemon-served UI: project diamond placed from "place existing project", layout seeded to match the user's sketch, labels render on all four connectors after the edge-anchor fix.
- **Start** on the Shell box → real ConPTY PowerShell inside the box with cwd `examples/sample-repo`.
- **Start** on the Claude box → real `claude` TUI inside the box (workspace-trust prompt shown for the project folder).
- `electron . --simulate`: daemon child started on port 7777, window "Orchestra - AI Workspace OS", self-capture via `ORCHESTRA_SCREENSHOT` shows the canvas; closing the app kills the daemon (no orphan `main.ts` process).
- Second instance while running → single-instance lock quits it (earlier, before the lock, it only produced harmless cache-dir warnings).
- `Orchestra.exe --simulate` → Electron app opens; no console window.
- `npm test` 44 / 44 after the changes.

| When | Finding | Change |
|---|---|---|
| canvas first render | connector from a box whose port faced away from the project crossed the box and hid its label | connectors start at the box edge facing the project; labels drawn in a separate top SVG layer |
| canvas first render | per-project role list above the diamond collided with the toolbar | removed; roles shown on the arrows and in the diamond tooltip |
| Electron diag | second instance printed cache "Access is denied" errors | `requestSingleInstanceLock()` |

## Not yet tested

- Dragging a port onto a diamond with a real mouse (implemented with pointer events; exercised via API-seeded links and label clicks, not a physical drag).
- Fresh-clone `npm run setup` on a second machine (the script mirrors the steps run here). Prefer the Test Orchestra installer for that machine.

## Manual verification (v0.1.0 flavours + pages) — 2026-10-12

- 2026-10-12 02:2x canvas polish: empty canvas **Place installed CLIs** put five installed boxes on the canvas; Assign dialog offers "QA stays Mistral-first"; diamond context menu opens **Orchestra workflow for sample-backend**. `POST /api/projects` with a missing folder returns 500 and leaves `sample-backend`. Empty test command returns 500 and leaves the project.
- Electron latest on npm equals the pinned `44.7.0` in `package.json`.
- Test installer exists: `release/test/Test-Orchestra-Setup-0.1.0.exe` (~110 MB). Unpacked extraResources include `docs/handover.html`, `ARCHITECTURE.md`, `README.md`, `log.md`, `test.md`, `memory.md`, prompts, and `examples/sample-repo`.
- Help menu already opens “AI Orchestra Web (handover)” and the download page URL.
- Canvas code path: empty-canvas context menu, agent Assign dialog (solo/orchestra/ask), node input bar `sendLine()` → `terminal.input`, missing CLI dashed box + Start disabled.
- `docs/index.html` and `docs/handover.html` opened locally (GitHub Pages style) for layout and link checks.

| When | Finding | Change |
|---|---|---|
| test flavour packaging | electron-builder tried to node-gyp rebuild node-pty and failed (no VS C++) | `npmRebuild: false` / `buildDependenciesFromSource: false` — N-API prebuilds load under Electron |

- Live calls to `claude`, `codex`, `agent`, Mistral API (flag sets from `--help`; parsers from documented shapes).
- Permission "ask" round-trip through the UI with a real agent (unit-tested at engine level and via events).
- Concurrency/conflicts (Phase 6 — not implemented).

### 2026-10-15 — real CLI sessions through the daemon (Session 7)

| Check | Result |
|---|---|
| `npm run typecheck` / `npm test` / `npm run build:web` | clean / 45 / 45 / OK |
| Dev daemon, `POST /api/sessions` per agent, scrollback after 9–24 s | Claude (`System32\claude.cmd` → 2.1.296): trust prompt · Codex 0.157.1 `--no-daemon`: no Access denied, sign-in screen · Cursor agent + Grok (`agent.cmd`): trust prompt · Vibe 2.25.7: update prompt, then TUI |
| Provider health | all six resolve to the shell's PATH choice; shell = `5.1.26100.9549` |
| Installed bundle under Electron-as-Node (`ELECTRON_RUN_AS_NODE=1`, scratch home, port 7795) | `terminals=pty`, Grok session reaches the trust prompt |
| `ORCHESTRA_SCREENSHOT` on the installed app | canvas, zoom bar, bottom panel and dark scrollbars render |

| When | Finding | Change |
|---|---|---|
| Cursor box asked for browser sign-in | `agent` resolved to `~/.grok/bin/agent.exe` | `which()` keeps PATH order |

### 2026-10-15 — edit guard (Session 8)

| Check | Result |
|---|---|
| `npm run typecheck` / `npx vitest run` / `npm run build:web` | clean / 60 / 60 (15 new in `editGuard.test.ts`) / OK |
| Dev daemon (port 7796), two real PowerShell writers in one project | A runs a 4 s loop → B's Enter held (`queued`, waits for writer_a), B's command not executed; ~6 s after A's last output B runs (`edit.released` reason `turn`) |
| Send now | A held behind B → `POST /sessions/:id/release` → A's command runs at once |
| Warn mode | both busy, `shared.txt` written → one `edit.conflict` naming both writers; file listed in the turn |

| When | Finding | Change |
|---|---|---|
| First e2e run | "B has not run" check matched PowerShell's echo of the typed line | Check for output the echo cannot contain (`'B' + 'RAN'` → `BRAN`) |

### 2026-10-15 — relay + bypass permissions (Session 9)

| Check | Result |
|---|---|
| `npm run typecheck` / `npx vitest run` / `npm run build:web` | clean / 67 / 67 (7 new in `relay.test.ts`) / OK |
| `--help` + a real "PONG" run per CLI with its bypass flag | claude `--dangerously-skip-permissions`, codex `exec --dangerously-bypass-approvals-and-sandbox`, vibe `-p --auto-approve --trust`: all answer |
| Dev daemon (port 7797), bypass on, real CLIs, tiny git project (`node --test`), request "Add multiply(a, b) … TypeError …" | build Claude 197 s → brief Claude 156 s → test Mistral/Vibe agent mode 45 s (added edge-case + error-message tests itself, 5/5 pass, real test command agrees) → Codex observed each step + assessment (~10 s each) → final report Claude 153 s. Root completed in 578 s; report in the root task's notes |

| When | Finding | Change |
|---|---|---|
| First real relay run | Root title = request cut at 80 chars; agents read it as `# Task:` and reported "your brief was cut off at …"; the brief step re-checked the build instead of only writing the brief | Title shortened at a word boundary with "…", prompts say the title is a label and the full request follows; brief prompt: build is done, only write the brief, start with "1. Project" |

### 2026-10-16 — profiles + mind map (Session 10)

| Check | Result |
|---|---|
| `npm run typecheck` / `npx vitest run` / `npm run build:web` | clean / 73 (6 new in `profiles.test.ts`) / OK |
| Dev daemon (port 7798, `ORCHESTRA_SIMULATE=1`, fresh home), `scratchpad/profiles_e2e.mjs` | first profile = `sample-backend` (config project) + alpha; new profile "Shop plan" shows only beta, bypass off, own empty canvas; first canvas kept; mind map saved/loaded per profile; `mindmap/send` solo → link got the root task id, task completed; send to another profile's project refused; back on the first profile: bypass on, links and other-profile tasks hidden; active profile cannot be deleted; rename + delete work. (Two checks failed only because the script expected alpha alone — the default config adds `sample-backend`) |

### 2026-10-16/17 — Test Orchestra QA fixes (Session 11)

| Check | Result |
|---|---|
| Mistral Vibe's report | typecheck clean, web build OK, 75 / 75 (2 new in `app.test.ts`: stopping one of two concurrent Solo runs; council stopped mid-round leaves no summary task) |
| Re-run 2026-10-17 (Session 12) | `npm run typecheck` / `npx vitest run` / `npm run build:web`: clean / 75 / OK |

### 2026-10-17 — build scripts + Electron 44.8.0 (Session 12)

| Check | Result |
|---|---|
| New `daemon.mjs` under the installed Electron 44.7.0 (`ELECTRON_RUN_AS_NODE=1`, scratch home, port 7796) | `/api/state` flavor test, `terminals=pty`, UI 200 |
| `npm run dist:win:test` (Electron 44.8.0) | installer built; `win-unpacked` layout matches the old install (app/, docs/ with root `*.md`, examples/, app-update.yml) |
| `ORCHESTRA_SCREENSHOT` on `win-unpacked` and on the installed copy after the silent upgrade | canvas, profile "Orchestra", daemon connected, `terminals: pty`; one "Test Orchestra 0.1.0" uninstall entry |

### 2026-10-17 — v0.2.0 release (Session 13)

| Check | Result |
|---|---|
| `npm run typecheck` / `npx vitest run` / `npm run demo` | clean / 75 / `DEMO 1: PASS` |
| Each `win-unpacked` daemon under its own Electron, empty home (ports 7801 normal, 7802 test) | version 0.2.0, right flavour, `terminals=pty`; health refresh finds claude, codex, mistral (Vibe), composer, grok, shell; new project + shell box → PowerShell prompt in the project folder; UI 200 |
| Installed Test Orchestra after the silent upgrade, `ORCHESTRA_SCREENSHOT` | header "v0.2.0", profile and projects kept, daemon connected; one "Test Orchestra 0.2.0" uninstall entry |

| When | Finding | Change |
|---|---|---|
| Smoke cleanup | daemons started with `ELECTRON_RUN_AS_NODE` carry the home only in env, so a kill by command line matching the home path missed them and the installer refused to run (app still open) | kill by the `win-unpacked` exe path |

### 2026-10-17 — normal Orchestra upgrade (Session 14)

| Check | Result |
|---|---|
| Installed `C:\Program Files\Orchestra\Orchestra.exe`, `ORCHESTRA_SCREENSHOT` | header "v0.2.0", profile Default, daemon connected, `terminals=pty`, flavor=normal, home `%APPDATA%\Orchestra` |

### 2026-10-20 — daemon crash fix + resume (Session 15)

| Check | Result |
|---|---|
| `npm run typecheck` / `npx vitest run` | clean / 78 (new: `withResume` per CLI + id validation, `exec` with a spawn that throws) |
| Installed Test Orchestra, `POST /api/sessions` with `resume` for 4 boxes | processes run `vibe … --resume <id>`, `claude … --resume <id>`, `codex resume <id> --no-daemon --dangerously-bypass-approvals-and-sandbox`; each screen shows the old conversation |

| When | Finding | Change |
|---|---|---|
| First reopen | the app was started from a Claude Code shell, so `CLAUDECODE` / `CLAUDE_CODE_CHILD_SESSION` reached the Claude box ("Transcript saving is off") | relaunched through `explorer.exe` and resumed again; start the app from Explorer, not from an agent shell |

### 2026-10-21 — Resume button (Session 16)

| Check | Result |
|---|---|
| `npm run typecheck` / `tsc -p apps/web` / `npx vitest run` | clean / clean / 84 (new: `listConversations` for Claude, Codex, Vibe and `since`; a fake `vibe` CLI: two boxes in one folder each get their own conversation, `resume` by id and `latest` pass `--resume <id>` and skip a conversation open in another box) |
| `listConversations` on the real Nebula folder | Claude `44444444…`, Codex `55555555…`, Vibe `33333333…` / `11111111…` newest first |

| When | Finding | Change |
|---|---|---|
| New test | `App.close()` closed the database before the killed boxes reported their exit, so `saveSession` threw after shutdown | the exit save is best-effort |


## 2026-12-20 · Pixel Office 0.3.1

Run `npm run office:check` from the repository root for the active Test product. Keep the classic Vitest suite as a separate regression check. The Office tests use temporary project directories, in-memory and reopened SQLite databases, stubbed transports and a rehearsal. They do not consume subscription generation credits.

| Scenario | Observed result |
|---|---|
| Stage routing | Default five-branch schedule used 13 successful calls. A simulated rejection followed by takeover used 14 attempts. A full single-round review used 19 successful calls. A 9-call ceiling paused the review and recovered without duplicating finished reviews. |
| Concurrency | Four project submissions ran in three slots. Same-project work was serialized. A dated wait survived reopening and a pause prevented wake-up. |
| Quota | Shared Vibe calls reduced one pool. Google external and Gemini pools remained separate. Timed, undated and compound-language resets, overlapping replies, fresh-only mode and paid holds were tested. |
| Accounting | A synthetic 1,000,000-token project split into 280,000 Astra, 200,000 GLM, 220,000 Opus, 100,000 Neon, 120,000 Mistral and 80,000 Grok. Vibe correctly contained 320,000 tokens. General chat and a separate API project added 58,000 and 34,000 outside the project. |
| Charts | The React checks generated pixel bars for tokens, calls, six independent scopes, two subscription currencies, API estimates and CLI reference spending. Stale and unknown meters did not become zero use. |
| Delivery | Checked a real temporary project test, empty/failed/stale tests, hash conflicts, rollback, protected paths, large and partial context, static artifact serialization and separate PDF paths for delivery, a document and the analytics report. |
| Voice | An artificial audio sample produced the expected two-sentence draft. Automatic stop, cancellation, project switching and draft recovery were checked. No human microphone capture was used. |
| UI | Verified a rendered office, meeting and rate-limit handoff, PDF pages, controlled HTML, English guide search, the queue and nested subscription totals. The separate synthetic quota and money series have component-level checks. |
| Accounting order | Two in-flight Vibe attempts with 300 and 100 tokens split four points and EUR 2 into 3/1 points and EUR 1.50/0.50. Checked duplicate data, a late arrival, restart and missing counters. |
| Reports | Visually inspected two A4 pages in Turkish for the six-model project, two in English for the full month and one for General chat. Matching filters and currency-specific totals, no embedded job text. |
| Recovery | Verified queued saves on disk errors, no lost completed answers on retry, and safe restoration on an intentionally failed desktop probe. |
| Engine | The sibling engine suite passed 44 checks. Its JavaScript runner exercised 729 route pairs, simultaneous actors, seven actions and more than two million drawing operations. Fourteen-person playback, three off-floor couriers and a 150-event replay queue passed. The packaged engine served the expected eight files. |
| ClaWus | The 2.1.1 suite passed 71 tests. A running tray exported four measured accounts and nine individual windows on the validation machine. Dashboard sign-in can change and model access is account-dependent. |

### Release checks

The Office run passed 232 tests, followed by the Electron 45.8.2 desktop check. The hidden rehearsal rendered a first frame, ended at user review, reconciled fourteen calls with the report worker and produced three real PDF byte streams. Static analysis of 78 Office source and build files returned zero errors and zero warnings. The classic TypeScript check and all 84 classic tests passed separately.

The model selector was checked against 387 identifiers from the installed Cursor CLI and 23 from Google. The test suite also covers renamed seats, duplicate votes and authorship after a roster edit. Four simulated power-event sequences check startup while locked, overlapping suspend and lock events, an unavailable status probe and a missed lock during sleep. Three additional tests exercise the local idle timer, immediate input wake, queue guards and precedence of desktop lock over input. The Engine replay test advances 80 frame intervals while suspended and checks that no new draw was recorded.

An additional multi-hour stability check on the earlier integration build completed over 200 cycles. Each cycle exercised a local fixture, reopened its database, checked the SQLite structure, reconciled call totals and read the sanitized quota feed. Repeated runs used no provider generations. Later changes are covered by the separate Office suite above.

Limitations of these checks include live vendor response formats, external API billing and access to models beyond the locally available catalogue. The installer does not carry the user’s accounts, quota history, local speech weights or projects.

## 2026-12-20 · Pixel Office 0.3.4

- Office passed 273 Node tests including isolated CLI exchanges, quota handoffs, independent review, two-call revisions, pressure estimates, local proposal edits, accounting and stale disk checks. Electron 45.8.2 rendered the first frame and generated delivery, proposal and usage PDFs. Lint covered 89 files with zero findings. Static localization found no missing keys. Classic typecheck and all 84 tests passed.
- ClaWus 2.1.3 passed 95 tests. Cursor returned the monthly total, Auto and API scopes. Only the total reports money. The engine check covered nine simultaneous sleepers, named labels, full routes, Flutter analysis, 44 Python tests and a packaged web bundle.
- In an authorized live project, the installed app delegated work, rerouted a failed branch, exhausted a call ceiling and continued from the saved checkpoint. A separate single-model CLI run and two-call revision used the same project. Two delivered reviews requested changes.
- The December export matched the accounting reconstruction across 18 rows and 28 fields. There were 14 usable responses, one true zero token report and three attempts without token reports. Reported input 309,099 and output 159,188 totalled 468,287 tokens. Cross-checked project, thread, subscription, model, stage, windows and currency. No separate paid API was routed. Account-window changes are estimates and may arrive late.
- Common first-pass checks passed 39 of 42 for the team and 38 of 42 for the single model. Later reviewer-selected probes are a separate diagnosis. This is one small task with different prompts and budgets. The local integrated implementation passed all 48 checks, including six added after reviews. No provider prompt, credential or user path is stored in this record.

## Pixel Office 0.3.5 · 20 December 2026

- Passed all 282 Office tests. Focused cases include review version pairs, checked IDs, test evidence, note privacy, stale updates, escaping, quota renewal with a still-current shorter window, code-specific scheduling without sending draft content, and localized durations.
- Electron 45.8.2 rendered the office from the packaged engine. An isolated rehearsal reached review with 15 calls. Delivery, usage and proposal PDF checks passed. Classic TypeScript checking and all 84 classic tests passed.
- The final December live export from the installed application matched the usage ledger in 19 rows and 28 fields. It contains 15 usable responses, one reported zero and three unmeasured attempts. The 335,507 reported input and 159,900 output tokens totalled 495,407. Of the 19 calls, three were independent audits, including a manual recheck after revision. Office routed no paid API calls.
- The last review found a valid issue with very small positive values. A second suggestion to show two mutually exclusive reasoning settings together was rejected against the local catalogue. After editing and applying through the desktop, the selected files and the integrated code passed all 51 checks. The project test action ran 17 passing Python tests. The last model review applies to the earlier files. No further model call was made for this release.

## Pixel Office 0.3.6 · 20 December 2026

- All 291 tests passed and the isolated Electron rehearsal rendered all three PDFs. The new cases check independent identities across hosts, fallback within a model family, historic labels, model effort, busy and exhausted seats, the monotonic effect of remaining quota, and benchmark toggling.
- Ran 1,250 local scheduling scenarios using varied quota windows, reservations, team rules and availability. 1,073 reached a ready plan, 79 waited and 98 stopped at the call ceiling. All 21,476 applicable window checks preserved the configured reserve. The 2,316 ballots had no repeated model within a vote, and 1,000 final checks excluded the delivery author. The 14,997 simulated attempts made no network requests and wrote no live usage entries.
- Replayed the same two-branch code forecast with the same account readings before and after the change. The leading worker moved from Grok to Neon and the most used quota pool went from four calls to three. This is a forecast comparison, with no new claim about generated code quality.
- The previous clean build once exceeded a shared 35-second UI timer while printing. The unchanged standalone probe subsequently passed. Phase-specific watchdogs now identify stalled PDF or analytics operations separately. The installed-update fixture passed all checks across 118 original files after increasing the outer test timeout.
- The 19 real attempts still match all 28 fields of the desktop CSV after saving and reopening a local verification note. Reported usage remains 495,407 tokens. No new live model request was needed.

## Pixel AI Orchestra 0.4.0 · 20 December 2026

- `npm run office:check` passed 402 tests, the isolated 15-call desktop rehearsal, analytics and three rendered PDFs. The classic type check and 84 classic tests also passed. Checked 127 office source files with no lint errors or warnings. The TR/EN scan found no missing static strings.
- Two offline scheduling runs exercised 4,000 forecasts with variable availability, role caps, stale readings, reserves and mandatory plan approval. 3,923 were ready and 77 waited. All 32,028 applicable quota-window checks preserved the configured reserve. None of the 1,611 ballots duplicated a contributor in the same vote. None of the 3,487 independent final reviews used the delivery author. The 21,900 simulated calls used no live models. A separate simulation retried only the failing merge after two interruptions and retained the completed branches.
- Verified identical audit rows and provenance in 800 reconstructions. In one synthetic request, three copies of a 12,000-byte file took 38,762 bytes before and 14,867 after deduplication. Three copies of 21,000 bytes now fit with full evidence. This measures packet size, not actual token savings. Combined rows that exceed the input ceiling cannot receive an unqualified pass.
- Live pilot through the installed UI, December 20, Akilli-Ofis only. 10 jobs, 24 attempts, 20 valid responses, 21 metered attempts, 3 missing receipts. 254,234 input and 267,458 output tokens, 521,692 reported in total. No paid API routing. Five checks accounted for 202,910 tokens and flagged four deliveries. One invalid response reported 19,641 tokens. The other three failures had no token receipt. SQLite consistency, project, thread, mode, stage, subscription, model, time window, currency and monthly aggregates were checked. The UI export and separately generated CSV matched, SHA-256 `C653D8C64746EEA73977F0421C629D18CA8DDA88E31191F5D3EC77D3CF97BFE0`.
- One identical request with the same shared note and manager scored 53/61 for direct Opus and 56/61 for the team. The team used at least 7.17 times the measured tokens and 4.09 times the active time. The 16-minute update pause is excluded. Both passed 252 unambiguous routing checks. The final implementation passed 61 language cases, all 288 cases under the chosen routing contract, 12 reviewer examples and 9 additional live examples. These checks cover known cases, not general model rankings.
- Verified project-specific memory and approvals, live public Claude text in the expanded worker card, effort and model labels, Cursor-hosted Grok and Mistral-hosted GLM, the independent quality gate, Windows CLI diagnostics and the reserve settings after the pilot. The UI did not send the four-branch preview. It showed the requested three votes and the configured maximum of two.
- Engine 0.2.3 passed 46 tests, 729 routes and 201 panel frames. Checked eight packaged engine resources. Compared the desktop runtime against 385 ArtKit, DevKit and game image files, including all 15 marked ArtKit entries. No shared image content was found. Inspected canvas origins separately. ClaWus 2.1.4 passed 96 offline tests. Cursor CLI succeeded with 16,874 reported tokens. The monthly balance is still unavailable with the managed sign-in and strict routing excludes it.
- The optional reproducible matrix runs with `node --test tests/forecast-matrix.mjs` from `apps/office`. It uses synthetic data, an empty usage book and a fixed clock. Four additional tests covered 512 plans, including unavailable providers, full reserves, distinct reviewers, shared-account capacity, voting limits and plan approval. 364 forecasts were ready. The 1,687 simulated attempts preserved reserves across 5,061 window checks and had 279 independent final checks and 112 votes. A fifth test checked ten boundary cases around a shared 25% weekly reserve. With one point available above the reserve the account could start one call. At or below the reserve both Codex seats were excluded, including the selected manager. Other subscriptions took over when allowed, and the task waited when no suitable account was available. A sixth test covered 32 combinations of Cursor, Mistral and obsolete standalone readings. Strict mode never charged a hosted route to a separate GLM or Grok plan or reused a protected Cursor session’s last budget.
- After building, run `node tests/offline-guide.mjs` from `apps/office` to verify the two published guides against their in-app lessons. Both passed with 10 topics and 64 steps in each language, including the language switch, navigation order and the absence of external media or scripts.
- A clean build using fresh dependencies passed the full 402-test suite and all three PDF checks. The installer update and rollback exercise verified 117 original files. All 115 files extracted from the installer payload matched the tested Windows build. The local installer is unsigned. Its SHA-256 is `106c6cf507a3b55d428d2456d69cd95a9cd09cfe971557c6eacec9f9365b8ccb`.
- In the installed Turkish and English analytics views, the pilot showed a 38.9% review share and a 3.8% failed-call share of all recorded tokens. Four attempts failed and one supplied its token count. The other three remain unmeasured.
