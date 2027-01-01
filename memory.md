# memory.md — things to remember while developing Orchestra

Read this before every change. Add to it whenever something non-obvious is learned.

## Pixel AI Orchestra on 20 December 2026

The pilot's 24 calls include three starts with no meter. Preserve unknown amounts in filtered totals. Review and failure shares overlap. An identical source, revision and proposed file can share one complete audit row, and an omitted row cannot support approval.

- An authenticated, OS-managed Cursor session can return real Grok counters while the dashboard is unavailable. Leave the balance unknown and keep strict mode conservative. Only the tested short-lived Ask workspace is trusted.
- Routing treats branch and ballot counts separately. Only an explicit retry of the currently selected failed turn follows that turn in the foreground. Reviewer counterexamples are suggestions. Preserve test evidence, review history and separate accounting rows.

For route changes, see `tests/routing.case.mjs`. Keep identity for billing, holds and failover distinct from identity for reviews and votes. A new host can serve the same model when its first account is exhausted. Reducing the surplus score for a full account must preserve the reserve, local caps and forced choices. The desktop probe uses separate watchdogs for each phase so a slow PDF does not report a startup failure.

The Test application has its own lifecycle. Read [handover.md](handover.md) and [prompt.md](prompt.md) for Office 0.4.11. The checklist below is retained for the classic 0.2.0 canvas.

- A fresh short reading may coexist with an expired weekly cap. In strict mode require all applicable windows. Use the existing wake timer for a bounded service refresh while leaving manual readings to the owner.
- The chat renderer computes the code hint using `taskDomain`. Pass only sanitized scope hints, counts and flags to the forecast. Model-specific history must match the provider and effort. Keep quota projection conservative with fewer than three samples.
- Review version numbers follow proposal order per path. Use `auditFiles` for current choices and `reviewStamp` for local notes. A recorded test, a reviewer verdict and a local note represent separate evidence. Never pass local notes to a provider, event or report.

- Keep `dev.hero999.orchestra.test`, product name `Pixel AI Orchestra`, the existing unpacked install and the dedicated SQLite profile. The classic Test database is a read-only source for valid project names and paths on first use. Never clone its sessions into Office.
- Use the Pixel Pomo Engine motion runtime and projection. Original procedural artwork only. No library sprites, drawings or visuals by another artist. Review the art and both code pin lists before updating either one.
- Ctrl+6 shows shared notes. Never share private review evidence. Ctrl+7 compares only local project history. A model card shows visible response updates for that project and seat, plus manual follow-up.
- The Office workspace pins Electron 45.8.2. The normal root package stays at 0.2.0 and Electron 44.8.0. Office does not load the legacy PTY daemon. The first-frame smoke check also tests Windows storage round-trips and three PDF paths.
- The Dart office manifest binds inputs and outputs. A change to a Pomo source requires a fresh extension build before bundling Office. The engine is part of the artifact.
- ClaWus 2.1.4 prioritizes the active Cursor CLI session. Its total, Auto and API percentages can overlap. Only the overall monthly window carries the account amount. The Office reader includes `cursor_plan.py`. Leave the login and editor state untouched.
- Always show the actual route under each agent. Google and Claude can both offer Opus, with separate quotas. The selected supervisor can differ from the effective manager after a handoff. The Engine floor and rest list must agree across visible floors.
- The member card uses dated public benchmarks and a separate local sample. Three valid readings and three successful matching calls are required for an inferred quota reservation. Model or effort changes must not reuse the previous route’s size.
- Ctrl + 5 is a project CLI monitor with a single-message input. It never grants terminal shell access. A pair revision has a two-call bound. Review precision depends on the exact proposal and current disk content. Saving an edit preserves the original and clears selections.
- GLM 5.3 uses the Vibe alias `glm-5-3`. Cursor CLI model discovery is independent of its dashboard. Grok shares Cursor. No standalone meter for either hosted model. Use only reported window types. Unknown usage must remain visible as unknown.
- The model list uses a fixed local CLI and a per-connection cache. An alias cannot give one model on one account another vote. The saved source model survives a roster edit. Only the display and voice recorder react to screen lock.
- Use a private, isolated forecast. Never mutate the quota book on preview. Commit actual reservations before contacting a provider. A missing worker preference is a valid unassigned branch. Keep retries, active calls and confirmed versus provisional sleep times distinct.
- Preserve language context per running task. A saved project can have live and rehearsal turns. Thread drafts are window-local. Shared CSV data must exclude prompts, responses, raw logs, files and credentials.
- A live reading can arrive before an answer or after the CLI has closed. Keep eligible attempt IDs and observed deltas together until all counters arrive. Allocate only once. Never infer a different model’s cost from a missing counter.
- Preserve the read-only analysis worker, the saved report snapshot and the three protected export paths. A direct chat document is a download. It never enters the project write pipeline. History browsing must preserve the separate eight-turn context bound.
- Keep the engine’s `setRoster` integration on the main floor. A static page explicitly selects nine seats. Replays use stable IDs from the recorded team.
- Refresh the F1 lessons and both offline HTML guides from one source. Preserve existing historical sections and local backups. Packaging is local and publishing is disabled.

## Classic release / update checklist
1. **Check Electron:** `npm view electron version` vs `node_modules/electron/package.json`. Upgrade the devDependency, re-run `node node_modules/electron/install.js`, re-test PTY + sqlite (Electron's bundled Node must be ≥ 22.13 for `node:sqlite`). Record the Electron version in `log.md`. Last checked **2026-10-17**: latest npm = installed = **44.8.0** (bundled Node 24.22.0).
2. Check `node-pty` has prebuilds for the new Electron ABI (`npx electron-rebuild -f -w node-pty` must succeed without a compiler).
3. Bump `version` in `package.json` (both flavours read it). Tag `v<version>`.
4. `npm test` (all green) → `npm run demo` (DEMO 1: PASS) → `npm run dist:win` and `npm run dist:win:test`.
5. Smoke-test both installers on a clean user profile: first launch detects CLIs, canvas loads, shell box starts.
6. Upload `release/*.exe` to the GitHub release; update download links/version on `docs/index.html`.
7. Append to `log.md` and `test.md`.

## Flavours
- `ORCHESTRA_FLAVOR=normal|test`. Test flavour = product name "Test Orchestra", amber accent, faded logo (`assets/orchestra-test.*`), separate `userData` folder (`Test Orchestra`), all `*.md` docs bundled under `resources/docs`. Both can be installed side by side.
- The daemon learns the flavour from `ORCHESTRA_FLAVOR`; the UI reads it from `/api/state.workspace.flavor` and applies `body[data-flavor=test]` styling.

## Runtime facts
- Installers come from `tools/build/dist.mjs` (+ `bundle-daemon.mjs`). `.gitignore` ignores `/build/` only — a bare `build/` once hid `tools/build/` and the scripts were lost. appIds `dev.hero999.orchestra` / `dev.hero999.orchestra.test` are fixed: NSIS derives the uninstall GUID from them, so changing one installs a second copy instead of upgrading.
- A silent upgrade (`Setup.exe /S /currentuser /D=<dir>`) removes files it does not know from the install folder; back up `Test Orchestra/Test-Orchestra-md` first.
- npm ≥ 11 blocks install scripts: `npm approve-scripts esbuild node-pty electron` then `npm rebuild …`; `npm run setup` does it.
- Electron binary is downloaded by `node node_modules/electron/install.js` (postinstall is blocked by the gate above).
- node-pty on Windows: kill through `taskkill /T /F` (node-pty's own kill forks a console-list helper that fails under some hosts).
- Dev mode runs the daemon with system Node + tsx; packaged mode runs `build/daemon/daemon.mjs` with Electron as Node (`ELECTRON_RUN_AS_NODE=1`). node-pty is rebuilt for Electron by electron-builder during packaging; afterwards run `npm rebuild node-pty` to restore the system-Node build for dev/tests.
- Daemon state in packaged mode lives in `ORCHESTRA_HOME` (= Electron `userData`): `orchestra.config.yaml`, `.orchestra/orchestra.sqlite`.
- Nested projects: git porcelain paths are repo-root relative → `GitService` re-bases via `--show-prefix`; diffs use `--relative`.
- `apps/web` must be rebuilt (`npm run build:web`) before `electron .`; `npm run app` does both.
- Windows command resolution must follow PATH order like the shell. This PC has an unrelated `~/.grok/bin/agent.exe` (Grok CLI) after Cursor's `agent.cmd`; preferring `.exe` picked the wrong, logged-out tool.
- node-pty + `cmd.exe`: pass args as one raw string (`/d /s /c "…"`). Array args get re-escaped and quoted paths break.
- Codex TUI needs `--no-daemon` here (its app-server install under `~/.codex/packages` fails with Access denied).
- Mistral works without an API key through Vibe CLI (`vibe -p … --output text`); interactive Start runs `vibe`.
- Edit guard: a CLI's turn = Enter submitted → 6 s without terminal output. Queue mode holds the Enter (not the typing) of other CLIs in the same project; headless Solo/QA/Orchestra wait via `acquireTask`. A CLI waiting on its own permission prompt looks idle.
- Relay `build_test_report`: Claude builds → Claude briefs Mistral → Mistral tests (no escalation) → Claude reports; Codex observes read-only. Bypass permissions (toolbar, `/api/bypass`) only reaches CLI boxes started after it is turned on.
- The daemon binds `127.0.0.1` only. Never expose it.
- The daemon owns every CLI box: one stray rejection used to exit it and close them all (2026-10-20, `spawn UNKNOWN` in the change poll). Keep spawn calls in `exec`'s try/catch, keep background loops in try/catch; the desktop restarts a dead daemon on the same port, but the PTYs are gone.
- Reopening a CLI box: the box's **Resume** button, or `POST /api/sessions {projectId, agentId, resume}` with the CLI's own conversation id or `latest` (`withResume`). The daemon links each box to its conversation (`SessionInfo.conversationId`, found by `listConversations`) and the canvas keeps it on the box, so it survives a daemon crash. A session started outside the canvas shows up in an idle box of the same CLI. Conversation ids: Claude `~/.claude/projects/<cwd with - for separators>/<id>.jsonl`, Codex `~/.codex/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl` (cwd in `session_meta`), Vibe `~/.vibe/logs/session/unified/<id>/meta.json` (`working_directory`).
- Launch the installed app from Explorer (`explorer.exe "<exe>"`), not from an agent's shell: the CLI boxes inherit the env, and Claude's `CLAUDECODE` / `CLAUDE_CODE_CHILD_SESSION` turn off transcript saving in the Claude box.

## Profiles (Session 10)
- Profiles live in db kv `profiles`; per-profile keys `layout:<id>`, `mindmap:<id>`, `mindmapLinks:<id>`. The old global `layout` key is only read once, by the migration.
- `state()` is filtered to the active profile — anything new in state that is per project must be filtered too.
- Sessions of a non-active profile keep running; STOP ALL still stops everything.

## Product invariants (tests enforce; keep green)
- Real test runner decides QA. Mistral first (2 attempts) → Composer (code/test/infra) or Claude (reasoning). Grok never auto for QA; needs a justification. Composer + Grok share the `cursor` pool, 40 % reserve. Every route has an explanation. Permissions/limits enforced in core, not by prompts. API agents write only through `EditApplier`.

## CLI detection
- `App.refreshHealth()` runs at startup and every 60 s (`/api/health/refresh` on demand). Missing CLIs → agent `available=false` (router skips; canvas shows "missing on this computer"; Start disabled). Re-installing is picked up on the next refresh.

## Docs to keep in sync
`README.md`, `docs/index.html` (download page), `docs/handover.html` (AI Orchestra Web), `docs/ARCHITECTURE.md`, `log.md`, `test.md`, this file.
