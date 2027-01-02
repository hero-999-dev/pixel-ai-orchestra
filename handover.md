# Pixel AI Orchestra 0.4.12

[Fable ve Opus için Türkçe görev devri · 21 Aralık 2026](HANDOVER-FABLE-OPUS.md) · [Teslim kaydı ve ilk kararlar](docs/devir-PAO-21A.md)

Local Windows x64 handover, 20 December 2026. **Pixel AI Orchestra** is the Windows product name. Keep the existing app ID and data paths for upgrades. The normal Orchestra 0.2.0 desktop, classic simulated canvas and their daemon remain separate.

## Where to start

| Concern | Source |
|---|---|
| Product and setup | `apps/office/README.md` and the F1 guide in `apps/office/guide/topics.mjs` |
| Runtime | `apps/office/main.cjs`, `preload.cjs`, `lib/controller.mjs` and `lib/repository.mjs` |
| Routing and work | `lib/catalog.mjs`, `lib/capacity.mjs`, `lib/reset.mjs`, `lib/forecast.mjs`, `lib/workflow.mjs` and `lib/protocol.mjs` |
| Providers | `lib/runner.mjs`, `lib/services.mjs`, `lib/meter.mjs`, `clawus_runtime.py` and `speech.py` |
| Team and quality | `lib/model-labels.mjs`, `lib/benchmarks.mjs`, `lib/efficiency.mjs` and `lib/quality.mjs` |
| Project CLI | `lib/console.mjs`, `lib/runner.mjs` and `renderer/console.jsx` |
| Live analytics | `lib/ledger.mjs`, `lib/analytics.mjs`, `lib/trends.mjs`, `lib/analysis-service.mjs`, `lib/usage-report.mjs` and `renderer/analytics.jsx` |
| Delivery | `lib/workspace.mjs`, `lib/artifacts.mjs` and `renderer/overlays.jsx` |
| Pixel floor | `renderer/floor.jsx` and the sibling Pixel Pomo engine’s `office` sources |
| Localization | `lib/i18n.mjs`, `lib/en.mjs` and the two lesson sets |
| Release | `tools/build/dist-office.mjs`, `office-runtime.mjs` and `install-office.mjs` |

Paths in the table are relative to `apps/office` unless they start with `apps` or `tools`. See the architecture, prompt brief, memory, log and test report beside this file.

## Rebuild on Windows

Use Node 24 with npm workspaces. `Pixel Pomo` and `Mistral/clawus` are looked up in the nearest folder above the repository that has them. Override the latter two roots with `PIXEL_POMO_ROOT` and `CLAWUS_ROOT`. Only `npm run office:engine` reads the Pomo root: it takes the newest Office export from `Engine/dist/office` into `apps/office/engine`. That copy is private and stays out of git; `apps/office/engine.lock.json` records its fingerprints, and every build and test checks them. ClaWus must contain `office_bridge.py`, `collectors.py` and `cursor_plan.py`. A changed, missing or unreviewed engine file stops the build. An older export comes back with `npm run office:engine -- --id=<id>`.

```powershell
npm ci
npm run office:runtime
npm run office:check
npm run typecheck
npm test
npm run dist:win:test
npm run office:verify-install
```

After changing the Pomo extension, run `python office/build_office.py`, then `python office/export_office.py`, and take the result here with `npm run office:engine`. In the Engine also run `python -W error::ResourceWarning -m unittest discover -s tests -t .` from `Pixel Pomo/Engine`. The Dart build requires the sibling garden sources. Follow the Engine handover for the offline page and executable. In ClaWus run `python -X utf8 -W error::ResourceWarning -m unittest discover -s tests` and `python -X utf8 make_docs.py`. Rebuild Office whenever the reader modules change.

For a separate in-memory UI use `npm run preview -w @orchestra/pixel-office`. It disables live model calls. The isolated desktop smoke test uses `--office-self-test` and finishes by itself. `npm run office:dev` opens the actual Test profile.

## Install and restore

The installer is built in `release/test/office` with publishing disabled. For an existing unpacked Test desktop close its windows, run `node tools/build/dist.mjs --test --dir` and use the following commands at the repository root.

```powershell
node tools/build/install-office.mjs --dry-run
npm run office:install
```

The local target defaults to the sibling `Uygulama` directory, or `Test Orchestra` in the older layout. An explicit `TEST_ORCHESTRA_DIR` must contain the Test app ID, entry point and executable. The in-place upgrader checks the package identity, rejects links and hash changes, backs up overwritten bytes and runs a hidden desktop probe. It does not uninstall the previous package or touch user profiles. The Windows image is `Pixel AI Orchestra.exe`. Existing copies also keep the former executable path for pinned links and the uninstaller. A clean package has just the new image.

The backup manifest is under the private sibling `Calisma Dosyalari/backups/installed/<timestamp>` (`.pixel-office-work` in the older layout). To restore an earlier entry point, close the Test desktop and use `node tools/build/install-office.mjs --restore=<timestamp> --dry-run` first. Run the same command without `--dry-run` after reviewing the preview. Restore incremental backups newest first. Files introduced by a newer build can remain dormant. The restore guards against edits made after the backup.

## Runtime boundaries

The active database is `%APPDATA%\Pixel AI Orchestra\pixel-office\office.sqlite` in the installed version and `%APPDATA%\Test Orchestra\pixel-office\office.sqlite` in the local Test copy. `resources/orchestra-public.json` marks the installed version; `install-office.mjs` never copies that mark. The first start copies an older Test profile ([PAO-67A](docs/karar-PAO-67A.md)). Close Pixel AI Orchestra before copying the profile. Never move a Windows-protected key between users. The database contains task text, selected sources, attachments, proposed files and recovery copies. A task deletion retains accounting entries to prevent budget refunds. Treat the whole profile as private.

The first live run requires the desired CLI login and a model available on the account. Vibe hosts both GLM and Mistral. Cursor model discovery and Cursor billing can have different session states. If a dashboard is unavailable, the UI leaves its window unmeasured. Disable unmeasured subscriptions through the strict workflow option if necessary. A catalogue probe confirms model discovery only.

The shared usage feed is `%LOCALAPPDATA%\ClaWus\office-usage-v1.json`. Install ClaWus separately for tray updates. The packaged fallback reader verifies its four bundled modules and accepts a data-only settings path. ClaWus 2.15.0 and later also writes daily token totals (`tokens`) and counts the calls in this ledger, read-only ([PAO-68A](docs/karar-PAO-68A.md)). Never add the two totals. Refreshing meters must not trigger a model response. Local speech is optional and uses Python 3.13, faster-whisper and a local small, base or tiny model. The installer does not include personal credentials or checkpoint weights.

## Workflow choices

Start with a single model for small, testable work. Use **Produce + review** for a bounded independent check. Reserve a full team for separable tasks that benefit from critique, parallel work and voting. The optional final audit reads the exact file proposals with the delivery and the available test summary. A declined or unavailable reviewer must never manufacture a pass. Reviewers cannot use another effort level of the final model as a separate identity. Use the explicit revision path to choose inputs, producer and reviewer.

**Ctrl + 4** compares outcomes, effort, duration and usage. Active time merges concurrent intervals. Missing token observations stay visible. A late ClaWus sample can update the quota allocation after delivery. **Ctrl + 5** follows public project events, process timing, input volume and exits. New text starts a single separate CLI turn. It does not inject text into a running worker. Verify project switching and conversation isolation before changing either path.

ClaWus 2.1.4 uses the Cursor CLI account first and a separate editor fallback when the CLI login is absent. Only the total window carries currency. A hosted model can still belong to a different quota pool from the same model sold by another provider. Pin official catalogue identifiers, distinguish version and reasoning level, and keep public scores dated. See `docs/office/sources.md`. A protected CLI login has no editor fallback.

### Verification evidence and quota resets

The quality panel keeps earlier reviews, including the version numbers used by each reviewer. Compare those with the applied or most recent complete proposal for each file. A new successful project test is separate evidence. It cannot change a prior verdict. During review, the optional local note is tied to the exact review, selection, and test. The controller checks that the note and its target are still current. Do not copy the note into CLI requests, job events, usage exports, or delivery reports.

The chat window classifies the draft locally. The allocation preview receives sanitized scope flags, fixed reason codes and a photo count, never draft contents. It uses a private book and returns selection reasons. Expand a subscription for recent use on the same host, model and reasoning setting. The measured-only rule requires all applicable reported windows to be current. Right after a service reset, Office can wait for the next measurement for about ten minutes. Manual readings need an explicit update. Earlier valid measurements may release a blocked route ahead of its next check.

### One checked message in a single-model project

The rules and known limits are in [PAO-74A](docs/karar-PAO-74A.md). The composer button sends `secondCheck: true` with one `run`. `secondCheck()` in `lib/controller.mjs` then overlays the pair settings on a copy of the project, for that job and for the allocation preview; nothing is saved to the project. Demo runs, other modes, console calls, corrections, plan starts and inbox jobs ignore the flag, and the inbox rejects it as an unknown field. The flag lives in the chat draft next to `answerOnly`. A checked job is an ordinary pair job: it ends in `review`. Its correction dialog works in a single-model project only with two named models.

A discussion ends with one plan or with a vote (`rules.discussEnd`, default `plan`); see [PAO-75A](docs/karar-PAO-75A.md). The vote runs in `ballot()` in `lib/workflow.mjs`, the app counts in `countVotes()` in `lib/discuss.mjs`, and `startPlan` then needs the chosen `option`. Released in 0.4.6; never tried with live models.

The project team is chosen in `Team` (`renderer/team.jsx`) with the pure helpers in `lib/team-pick.mjs`; the team size chip, the rail title and a new project open it. Released in 0.4.6. See [PAO-76A](docs/karar-PAO-76A.md).

### Stopped chats, provider limits and the quota question

The rules and known limits are in [PAO-73A](docs/karar-PAO-73A.md). A live chat ended by a stop, app close, timeout or the output cap first looks for a finished result line from Claude, Cursor or Google. Without one, the newest 8,000 visible characters that pass the privacy filter go to `j.unfinished`, never to `final`. The text is never approved, learned from or added to a later prompt, and a later delivery removes it. Raw stdout must stay inside `cliTurn`. Its temporary folder is removed with `fs.promises.rm`: on Windows `fs.rmSync` was measured to ignore `maxRetries`, and a failed removal would throw the answer away. The inbox result file carries this text in its own `unfinished` field; senders must not read it as `answer`.

After a failed Claude call only, `cliResponse` reads the last `rate_limit_event` and `api_error_status`. An unknown shape falls back to the error text. A stated reset puts the whole account to sleep until then. A limit that names one Claude model gives only the 15 minute rest, so the other models are not blocked for days. `lib/reset.mjs` reads dated texts such as “resets Dec 30, 5pm (Zone)”. The event was seen by name in the installed program, not in a real refused call.

The question below 5% is one line between the title bar and the page (`RestAsk` in `renderer/team.jsx`, order in `pickAsk` in `lib/rest.mjs`). It shows one account window at a time. Keep the three grid rows of `.shell` in step when changing the title bar height. Ultracode also runs in steps that only read (PAO-77A): `ULTRA_READ_ARGS` in `lib/ultracode.mjs` approves only the Workflow tool and refuses worktrees; keep both. Cancelling Ultracode ends the process tree, but a helper that detached itself can go on writing.

### Auto, memory and the live member view

Auto selects a single response, a producer and reviewer, two to five branches or a full meeting. The queue reclassifies the submitted brief in the main process. Revisions and explicit reviews retain their independent check. The ceiling respects project settings. Retry only the failed stage and leave room for the remaining check. A decision to use an alternate subscription never grants a paid API route.

Project notes are a separate feature from local verification notes. The user sees matched notes before submitting a request. Queue only the matching IDs and revisions. Recheck permission at each call and skip changed or removed notes. Eligibility requires the same named project and a live request. A suggested decision is saved only after explicit acceptance with a fresh independent review. Team jobs from the inbox and jobs started from a discussion plan can also suggest one. For inbox jobs the option starts unticked, and any later step that changed the delivery (audit fix, added instruction, test repair) drops the suggestion. The activity panel records prompt inclusion counts. Inclusion cannot prove what a model read.

The member window combines settings with a separate transcript for the selected project, run, mode and seat. Stream only allowlisted public text. Omit private thinking, tool arguments, raw packets and incomplete proposals. A receipt can contain metering without a valid delivery. Store performance by project, host, model, effort and stage, using at most 30 days of live history. Noisy quota errors and interruptions do not count as poor answers.

The Engine supplies the camera and motion. Pixel AI Orchestra uses original studio drawing code. Never use game, ArtKit or DevKit artwork or another artist’s drawings. Check the source pin list in the Engine and the renderer graph in `apps/office/studio.mjs`. A generated manifest by itself cannot approve an art change.

## Operational checks

- Use the quota and capability gates before any ranking. In a healthy window the extra score for surplus capacity diminishes when comparable benchmarks are enabled. Verify fallback with benchmarks off as well.
- Count underlying model identities for review and voting. Account routing, quota holds, analytics and failures stay host-specific. A quota failure can hand off to another host for the same model, but it does not create an additional independent vote.
- A new delivery, message or file stores its original model and reasoning setting. The isolated desktop probe watches its first frame, rehearsal, three PDF renders and analytics separately. If a probe times out, check the named phase.

- The main floor supplies a full team to `PixelStage.setRoster`. Static floor selection uses `setActors`. A response can wake a recorded sleeper on replay. The team, time and language belong to the job.
- The tray watcher accepts complete, fresh updates and checks waiting tasks. An explicit provider retry time wins. Keep rate samples limited to complete, measured intervals. When the tray updates during a call, the same checkpoint that completes the final affected call also settles its pending deltas.
- Analysis runs on a separate read-only worker. Use the same filter for a report or CSV. The local report cache keeps three inert, immutable documents. Closing the program clears them. The user must save a copy to retain one.
- Direct chat cards are downloads. Project writes require a current live delivery, full source context for replacements and explicit confirmation. Review changes and run an applicable test. If a local checkpoint fails, keep the app open and retry saving after freeing disk space.
- `npm run office:verify-install` exercises install, rejected targets, a deliberately failed boot, rollback and restoration in a disposable copy. Run after building the release directory.

## Model selection and lock behavior

In a member’s details, **Choose from list** shows model IDs available from that connection, a local catalogue or clearly labelled presets. Cursor seats for Astra, Fable and Opus are optional. A role’s name is cosmetic. Independent voting and review rely on the stored model identity. Recheck the relevant adapter if a CLI changes its catalogue output.

The shell observes lock and sleep through `lib/display.mjs`. The stage paints its initial frame even if the machine starts locked. After that it can suspend rendering. Capture is cancelled immediately on a lock event and must be started by the user after unlock. A locked screen alone does not pause the work queue.

## 0.4.0 routing and release notes

An explicit two-to-five branch request uses the project cap and the available distinct seats. Three concurrent slots may run five packages in waves. Voters and packages have separate limits. Unknown or contradictory hints never override the saved project ceiling. The main process classifies the request again and a dry run makes no live calls. Historical token references require at least three successful reported calls in the same project, stage, domain, account, model and effort within 30 days. Partial subtotals have coverage counts.

A failed single CLI call can be edited. A confirmed retry links the old and new records without merging charges or inheriting notes. The foreground chat follows a retry only if it originated in that selected failed turn. A card also has an explicit shortcut back to the main conversation. The office retains the project roster while a one-seat turn is selected. Closing a delivery still requires user action.

Reviewers can return up to four counterexamples with exact inputs, expectations and predictions. These are plain text. File paths must be present in the inspected manifest. A pass paired with a counterexample or with a reviewer-authored file becomes uncertain. Numerical routing feedback never treats that as an independent pass. A revision draft includes the findings within the UTF-8 byte budget. Project notes on revisions require a visible opt-in and are revalidated on every call.

The actual Windows Cursor route uses a clean, temporary Ask workspace, tool denials and a text prompt through stdin. Windows rejects the macOS and Linux sandbox flag. Never add force or global trust. Verify the authenticated route separately from the dashboard. The system-managed Cursor session on this PC returned counters for a Grok 4.7 Medium turn but did not expose a monthly amount. ClaWus reports `managed_login`. Never reuse a balance from a previous login.

## 0.4.0 validation

The installed desktop and the Windows package carry the same 22 reviewed runtime files. The 402-test Office suite exercises the controller, bilingual views and transports with isolated fixtures. A separate live trial used the installed desktop. The results and limits of that trial are in `test.md`. The packaged installer is an unsigned local build.

A performance query counts review and failed-attempt tokens against the same filtered total. These two groups can overlap. A missing receipt is excluded from the percentage and remains visible in the coverage count. In an audit, an `also` list is valid only on a complete row with the same exact path and text. A row outside the packet must still be reported as missing. Never turn a local format count into an automatic pass.

For a reproducible offline stress run from `apps/office`, use `node --test tests/forecast-matrix.mjs`. This exercises all four automatic routing modes without connecting an account. It is separate from the default suite.

## Verification notes

Rehearsal and stubbed transport coverage cannot establish live provider availability. Check actual provider responses separately when conducting a user-authorized live task. Never treat a charge estimate, local cap or inferred quota change as a vendor bill. The project test operation runs trusted project code, and therefore requires a distinct explicit confirmation in the interface. An accepted delivery and applied files are separate states.

Before a release, update `test.md` with observed results, `log.md` with changes, `memory.md` with operating constraints, both guides, the architecture note and the handover. Keep version changes scoped to the Office workspace unless the classic desktop is being released separately.
