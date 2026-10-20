# memory.md — things to remember while developing Orchestra

Read this before every change. Add to it whenever something non-obvious is learned.

## Release / update checklist (every version bump)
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
