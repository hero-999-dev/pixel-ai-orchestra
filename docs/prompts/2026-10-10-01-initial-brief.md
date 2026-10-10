# Prompt 1 — initial brief (verbatim, 2026-10-10 02:08)

# AI CLI ORCHESTRATOR / MULTI-AGENT DEVELOPMENT OS

You are the lead software architect and implementation agent for this project.

Design and build a local-first developer application that can run multiple installed AI CLIs simultaneously, connect multiple software projects/workspaces, allow AI agents to communicate with one another, delegate work between agents, manage shared subscription/quota pools, and intelligently route tasks according to cost, capability, role, quota availability, and failure escalation rules.

The application should feel like a combination of:

* terminal multiplexer,
* project/workspace manager,
* AI agent orchestrator,
* multi-agent communication system,
* task router,
* quota-aware scheduler,
* development cockpit.

The system must NOT be tightly coupled to any single AI provider.

The architecture must allow new AI CLIs/providers to be added later through adapters/configuration.

---

# 1. CORE IDEA

The user has several AI systems available locally or through API access.

Current intended agents:

* Claude CLI
* OpenAI / Codex / GPT CLI
* Cursor CLI

  * Composer
  * Grok
* Mistral API or CLI
* normal system shell
* project test runners

The system should treat them as an AI compute pool, but each agent has a different role.

Primary principle:

> Do not waste expensive/high-value reasoning models on repetitive QA/test tasks when a cheaper worker can handle them.

The system must therefore support intelligent delegation and escalation.

---

# 2. GLOBAL ARCHITECTURE

High-level architecture:

```text
+------------------------------------------------------------------+
|                        AI WORKSPACE OS                            |
|                                                                  |
|  Projects | Agents | Terminals | Tasks | Council | Quotas | Git |
+-------------------------------+----------------------------------+
                                |
                                v
+------------------------------------------------------------------+
|                      ORCHESTRATION CORE                          |
|                                                                  |
|  Task Router                                                     |
|  Agent Registry                                                  |
|  Project Graph                                                   |
|  Message/Event Bus                                               |
|  Quota Manager                                                   |
|  Permission Engine                                               |
|  Context Builder                                                 |
|  Escalation Engine                                               |
|  Session Manager                                                 |
|  Audit / Logging                                                 |
+----------------------+----------------------+--------------------+
                       |                      |
          +------------+-----------+          |
          |                        |          |
          v                        v          v
+------------------+     +------------------+     +----------------+
| AI CLI ADAPTERS  |     | API ADAPTERS     |     | LOCAL TOOLS    |
|                  |     |                  |     |                |
| Claude           |     | Mistral          |     | shell          |
| Codex / GPT      |     | future APIs      |     | git            |
| Cursor           |     |                  |     | pytest         |
| future CLIs      |     |                  |     | vitest         |
+--------+---------+     +--------+---------+     | npm test       |
         |                        |               | linters        |
         v                        v               +--------+-------+
      PTY/process              HTTP/API                    |
         |                                                 |
         +----------------------+--------------------------+
                                |
                                v
                      REAL PROJECT FILESYSTEM
```

---

# 3. PROJECT MANAGEMENT

The system must support multiple projects simultaneously.

Example:

```text
Workspace: ecommerce-platform

+----------------------+----------------------+----------------------+
| frontend             | backend              | contracts            |
| React / Next.js      | Node / Python        | shared schemas       |
| /repos/frontend      | /repos/backend       | /repos/contracts     |
+----------------------+----------------------+----------------------+
          |                       |
          +-----------+-----------+
                      |
                 depends on
                      |
                shared contracts
```

Projects can have relationships.

Example graph:

```text
             +----------------+
             |   frontend     |
             +-------+--------+
                     |
                     | API dependency
                     v
             +----------------+
             |    backend     |
             +-------+--------+
                     |
                     | uses
                     v
             +----------------+
             |    database    |
             +----------------+

frontend --------+
                 +------> contracts
backend ----------+
```

Project model should support approximately:

```text
Project
|
+-- id
+-- name
+-- path
+-- repository
+-- branch
+-- language/framework metadata
+-- environment variables
+-- dependencies
+-- relatedProjects[]
+-- sessions[]
+-- agents[]
+-- permissions
+-- test commands
+-- build commands
+-- lint commands
```

An agent working in one project may request limited context from a related project.

Do NOT automatically send entire repositories between agents.

Use targeted context retrieval.

For example:

```text
frontend agent
     |
     | asks for backend API information
     v
Orchestrator
     |
     +--> git diff backend
     +--> relevant route definitions
     +--> schemas/types
     +--> changed API contracts
```

---

# 4. TERMINAL / CLI SYSTEM

The application must support multiple simultaneous CLI sessions.

Conceptually:

```text
PROJECT: backend

+------------------+------------------+------------------+
| Claude           | Codex            | Shell            |
| Architect        | Coder            | manual terminal  |
|                  |                  |                  |
| >                | >                | $                |
+------------------+------------------+------------------+

PROJECT: frontend

+------------------+------------------+
| Cursor           | Shell            |
| Composer         |                  |
|                  |                  |
| >                | $                |
+------------------+------------------+
```

Each CLI session should be backed by a real process/PTY where appropriate.

The system should:

* detect installed CLI commands,
* start them in a selected project directory,
* maintain session state,
* stream stdout/stderr,
* accept stdin,
* resize terminal,
* stop/restart sessions,
* track PID/process lifecycle,
* persist session metadata where possible.

Do NOT hardcode all providers directly into the terminal implementation.

Create an adapter abstraction.

Example conceptual interface:

```text
AgentProvider
|
+-- id
+-- name
+-- type: cli | api
+-- command
+-- args
+-- environment
+-- capabilities
+-- supportedModes
+-- quotaPool
+-- priority
+-- startSession()
+-- sendTask()
+-- cancelTask()
+-- parseOutput()
+-- healthCheck()
```

---

# 5. AGENT ROLES

The initial role assignment is:

```text
+------------+------------------------------------------------------+
| AGENT      | PRIMARY ROLE                                         |
+------------+------------------------------------------------------+
| Claude     | architecture, difficult reasoning, review            |
| Codex/GPT  | implementation, coding, debugging, refactoring       |
| Mistral    | tests, QA, logs, edge cases, repetitive test work    |
| Composer   | advanced test/code fallback after Mistral failure    |
| Grok       | reasoning reserve / Claude-Codex fallback             |
+------------+------------------------------------------------------+
```

Expanded:

```text
CLAUDE
  architecture
  system design
  difficult reasoning
  final review
  complex debugging
  planning

CODEX / GPT
  primary coding
  implementation
  refactoring
  debugging
  code changes
  repository work

MISTRAL
  unit test generation
  integration test generation
  QA
  test maintenance
  failure-log analysis
  fixtures
  mocks
  edge-case generation
  repetitive code/test work

COMPOSER
  advanced testing
  difficult test repairs
  code-heavy QA
  integration problems
  fallback when Mistral repeatedly fails

GROK
  emergency reasoning reserve
  second opinion
  Claude/Codex fallback
  difficult reasoning
  difficult debugging when primary reasoning capacity is unavailable
```

---

# 6. CRITICAL CURSOR QUOTA RULE

Composer and Grok share the same Cursor subscription/quota pool.

Therefore they MUST NOT be treated as independent unlimited resources.

Model it explicitly:

```text
                   CURSOR QUOTA POOL
                          |
              +-----------+-----------+
              |                       |
              v                       v
         +----------+            +----------+
         | Composer |            |   Grok   |
         +----------+            +----------+
         coding/test             reasoning reserve
```

The router must understand:

> Calling Composer consumes capacity that may later be needed by Grok.

Therefore Grok is a strategic reserve.

Example configuration:

```yaml
quota_pools:
  cursor:
    agents:
      - composer
      - grok

    reasoning_reserve: 0.40
```

Interpretation:

When Cursor quota enters the reserved region, automatic Composer usage should become restricted.

Do not burn the entire Cursor pool on test retries.

---

# 7. DEFAULT TASK ROUTING

Core routing philosophy:

```text
                 NEW DEVELOPMENT TASK
                         |
                         v
                +-----------------+
                | Claude / Codex  |
                | primary models  |
                +--------+--------+
                         |
                    implementation
                         |
                         v
                +-----------------+
                |     Mistral     |
                |    QA worker    |
                +--------+--------+
                         |
                  real test runner
                         |
             +-----------+-----------+
             |                       |
           PASS                    FAIL
             |                       |
             v                       v
           DONE               Mistral retry
                                     |
                              +------+------+
                              |             |
                            PASS           FAIL
                              |             |
                              v             v
                            DONE      classify failure
                                            |
                       +--------------------+------------------+
                       |                                       |
                 code/test problem                       reasoning problem
                       |                                       |
                       v                                       v
                  +----------+                      Claude / Codex
                  | Composer |                           |
                  +----------+                           |
                                                        |
                                               Grok only when justified
```

---

# 8. MISTRAL-FIRST TEST POLICY

Mistral should be the default QA/test worker.

After implementation:

```text
Primary Agent
     |
     v
Implementation complete
     |
     v
Mistral QA
     |
     +--> generate tests
     +--> inspect changed code
     +--> identify edge cases
     +--> inspect nearby tests
     +--> analyze test output
     +--> propose/fix routine failures
     |
     v
REAL TEST RUNNER
```

Mistral must NEVER be trusted when merely claiming:

> tests passed

The orchestrator must always execute the real project's test runner.

Examples:

```text
pytest
npm test
pnpm test
vitest
jest
cargo test
go test
dotnet test
```

The actual command is project configurable.

---

# 9. MISTRAL RETRY / ESCALATION POLICY

Default:

```text
Mistral attempt #1
        |
        +---- success ----> continue
        |
        v
Mistral attempt #2
        |
        +---- success ----> continue
        |
        v
Failure classifier
```

After two failed Mistral attempts:

```text
+--------------------------------------+---------------------------+
| FAILURE TYPE                         | ESCALATION                |
+--------------------------------------+---------------------------+
| fixture/mock issue                   | Composer                  |
| difficult integration test           | Composer                  |
| async test lifecycle                 | Composer                  |
| test infrastructure                  | Composer                  |
| complex test/code interaction        | Composer                  |
| difficult code repair                | Composer or Codex         |
| architectural contradiction          | Claude                    |
| deep reasoning bug                   | Claude/Codex              |
| primary models unavailable/limited   | Grok                      |
+--------------------------------------+---------------------------+
```

Do NOT automatically do:

```text
Mistral -> Composer -> Grok
```

Grok is not merely "the next stronger model."

Instead:

```text
Mistral -> Composer
```

is the normal QA escalation.

Grok belongs to a separate reasoning fallback path.

---

# 10. GROK RESERVE POLICY

Grok should be protected from routine use.

Allowed:

```text
GROK MAY BE USED WHEN

[YES] Claude is unavailable / quota-constrained
[YES] Codex/GPT is unavailable / quota-constrained
[YES] user explicitly requests Grok
[YES] task is classified reasoning-hard
[YES] independent second opinion is valuable
[YES] primary reasoning models disagree on a critical issue
```

Avoid:

```text
DO NOT USE GROK FOR

[NO] routine tests
[NO] basic test generation
[NO] linting
[NO] formatting
[NO] ordinary logs
[NO] Mistral's first failure
[NO] generic test repair
[NO] repetitive edits
[NO] simple refactors
```

Model Grok as:

```yaml
grok:
  role: reasoning_fallback
  reserve_agent: true
  automatic_invocation: restricted
  quota_pool: cursor
```

Composer:

```yaml
composer:
  role: advanced_code_worker
  reserve_agent: false
  automatic_invocation: allowed
  quota_pool: cursor
```

---

# 11. EXECUTION MODES

The system requires four primary collaboration modes.

```text
+---------------+---------------------------------------------------+
| MODE          | PURPOSE                                           |
+---------------+---------------------------------------------------+
| Solo          | one AI works normally                             |
| Orchestra     | lead agent delegates work to other agents         |
| Council       | multiple agents discuss/review together           |
| Ask Agent     | one agent asks another agent one focused question |
+---------------+---------------------------------------------------+
```

---

# 12. SOLO MODE

Simple execution.

```text
User
 |
 v
Agent
 |
 v
Project
```

Example:

```text
User -> Codex -> backend repository
```

No unnecessary multi-agent overhead.

---

# 13. ORCHESTRA MODE

One agent acts as lead.

Example:

```text
                         USER
                          |
                          v
                    +-----------+
                    | Lead Agent|
                    |  Claude   |
                    +-----+-----+
                          |
       +------------------+------------------+
       |                  |                  |
       v                  v                  v
   +-------+          +---------+        +---------+
   | Codex |          | Mistral |        |Composer |
   | code  |          | tests   |        |fallback |
   +-------+          +---------+        +---------+
```

Example feature workflow:

```text
User:
"Implement OAuth login."

Claude:
  plan architecture

Codex:
  implement backend changes

Codex:
  implement frontend changes

Mistral:
  generate tests
  run QA

Mistral failure twice:
  Composer handles difficult testing issue

Claude:
  final architecture/review pass
```

The lead agent should not need direct knowledge of every CLI implementation.

It should send normalized tasks through the orchestrator.

---

# 14. COUNCIL MODE

Agents can discuss a problem with one another.

Example:

```text
+------------------------------------------------------------+
|                    ARCHITECTURE COUNCIL                    |
+------------------------------------------------------------+
| Claude                                                     |
| "Use short-lived access tokens + refresh rotation."       |
|                                                            |
| Codex                                                      |
| "Current middleware makes this expensive to implement."   |
|                                                            |
| Grok                                                       |
| "There may be a race condition in refresh rotation."      |
|                                                            |
| Mistral                                                    |
| "These four edge cases need tests."                       |
+------------------------------------------------------------+
```

Council must NOT be allowed to run forever.

Required controls:

```text
max_rounds
max_messages
max_cost
max_agent_calls
timeout
consensus rule
user interrupt
manual stop
```

Example:

```yaml
council:
  participants:
    - claude
    - codex
    - mistral

  max_rounds: 4
  require_consensus: false
```

If a decision is reached early, terminate the council early.

---

# 15. ASK AGENT MODE

One agent asks another agent a single focused question.

Example:

```text
Codex
  |
  | ask_agent(
  |   agent = claude,
  |   question = "Review this transaction design"
  | )
  v
Claude
  |
  v
Focused answer
  |
  v
Codex continues working
```

This should be preferred over a full Council when only one opinion is needed.

It saves quota.

---

# 16. MESSAGE BUS

Do NOT tightly couple agents by manually piping arbitrary terminal text from one CLI to another.

Use a central normalized message/event system.

Concept:

```text
Claude -----+
Codex ------+
Mistral ----+----> MESSAGE / EVENT BUS ----> projects/tools
Composer ---+
Grok -------+
Shell ------+
```

Example normalized message:

```json
{
  "type": "agent.message",
  "from": "codex:backend",
  "to": "mistral:qa",
  "project": "backend",
  "thread": "oauth-feature",
  "message": "Generate integration tests for the changed authentication flow."
}
```

Task message:

```json
{
  "type": "task.request",
  "taskId": "task_123",
  "from": "claude",
  "to": "codex",
  "project": "backend",
  "task": "implement_feature",
  "context": {
    "files": [
      "src/auth/service.ts",
      "src/auth/routes.ts"
    ]
  }
}
```

Completion:

```json
{
  "type": "task.result",
  "taskId": "task_123",
  "agent": "codex",
  "status": "completed",
  "changedFiles": [
    "src/auth/service.ts",
    "src/auth/routes.ts"
  ]
}
```

---

# 17. CONTEXT MANAGEMENT

Avoid sending entire repositories unnecessarily.

Build minimal context bundles.

For QA/testing tasks, prefer:

```text
git diff
+
changed files
+
relevant interfaces/types
+
existing nearby tests
+
actual failing test output
+
relevant configuration
```

Example:

```text
              CONTEXT BUILDER
                     |
       +-------------+-------------+
       |             |             |
    git diff     related files   test logs
       |             |             |
       +-------------+-------------+
                     |
                     v
              Selected Agent
```

The context builder should support:

* changed-file detection,
* dependency analysis,
* neighboring test discovery,
* git diff,
* project relationship context,
* recent task history,
* selected previous agent outputs.

Do not blindly attach the full conversation history to every agent call.

---

# 18. TASK ROUTER

Routing should consider multiple dimensions.

Conceptually:

```text
route(task) based on:

task type
complexity
required capability
project
current agent availability
subscription quota
quota reserve
cost
latency
previous success rate
previous failures
user preference
```

Potential scoring:

```text
AgentScore =
    capabilityScore
  + roleMatch
  + historicalSuccess
  + availability
  - quotaPressure
  - monetaryCost
  - latencyPenalty
  - strategicReservePenalty
```

Example:

```text
TASK: generate unit tests

Mistral
roleMatch          HIGH
cost               LOW
quota impact        LOW

Composer
roleMatch          HIGH
cost               shared Cursor quota
strategic cost      MEDIUM

Grok
roleMatch           LOW
strategic cost      VERY HIGH

DECISION:
Mistral
```

Example:

```text
TASK: investigate subtle distributed race condition

Claude
reasoning           VERY HIGH

Codex
debugging           HIGH

Grok
reasoning fallback  HIGH

Mistral
reasoning           LOW

DECISION:
Claude/Codex
Grok only if needed
```

---

# 19. SUBSCRIPTION-AWARE SCHEDULING

The router should understand both providers and quota pools.

Example configuration:

```yaml
providers:

  claude:
    type: cli
    quota_pool: claude
    roles:
      - architecture
      - reasoning
      - review

  codex:
    type: cli
    quota_pool: openai
    roles:
      - implementation
      - debugging
      - refactor

  mistral:
    type: api
    quota_pool: mistral
    roles:
      - tests
      - qa
      - logs
      - edge_cases

  composer:
    type: cli
    quota_pool: cursor
    roles:
      - advanced_tests
      - code_fallback

  grok:
    type: cli
    quota_pool: cursor
    roles:
      - reasoning_fallback
      - second_opinion
```

Quota layer:

```text
+-------------+-------------------------+
| QUOTA POOL  | AGENTS                  |
+-------------+-------------------------+
| claude      | Claude                  |
| openai      | Codex / GPT             |
| mistral     | Mistral                 |
| cursor      | Composer + Grok          |
+-------------+-------------------------+
```

The quota manager should support:

```text
unknown
healthy
moderate
low
reserved
exhausted
```

Not every provider exposes real numeric remaining quota.

Therefore allow:

* exact quota when available,
* locally estimated quota,
* user-defined budgets,
* session usage counters,
* qualitative state.

Do NOT fake precision when provider limits are unknown.

---

# 20. PERMISSION SYSTEM

Multiple autonomous agents modifying the same repository is dangerous.

Implement a permission engine.

Default conceptual policy:

```text
+-----------------------------+----------+
| ACTION                      | POLICY   |
+-----------------------------+----------+
| read file                   | allow    |
| search repository           | allow    |
| git diff                    | allow    |
| run tests                   | allow    |
| run linter                  | allow    |
| create test files           | allow    |
| modify scoped source files  | allow    |
| install dependency          | ask      |
| delete files                | ask      |
| git commit                  | ask      |
| git push                    | ask      |
| force push                  | deny     |
| deploy production           | deny     |
| drop database               | deny     |
| destructive shell command   | deny/ask |
+-----------------------------+----------+
```

Permissions should be configurable per:

* workspace,
* project,
* agent,
* mode,
* command type.

---

# 21. CONCURRENCY SAFETY

Multiple agents may work simultaneously.

Prevent agents from silently overwriting each other's changes.

Possible strategies:

* file locks,
* task ownership,
* git worktrees,
* branch-per-agent,
* optimistic diff checks,
* change conflict detection.

Recommended concept:

```text
                    PROJECT
                       |
        +--------------+--------------+
        |                             |
        v                             v
   Agent Task A                  Agent Task B
        |                             |
   Worktree A                    Worktree B
        |                             |
        +--------------+--------------+
                       |
                 merge/review
```

Do not allow multiple agents to edit the same file concurrently without conflict detection.

---

# 22. TEST WORKFLOW

Default development cycle:

```text
+--------------------+
| Primary agent work |
+---------+----------+
          |
          v
+--------------------+
| git diff / changes |
+---------+----------+
          |
          v
+--------------------+
|    Mistral QA      |
| tests + edge cases |
+---------+----------+
          |
          v
+--------------------+
| Real test command  |
+---------+----------+
          |
     +----+----+
     |         |
   PASS       FAIL
     |         |
     v         v
  complete  retry Mistral
               |
               v
          second failure
               |
               v
       +----------------+
       | classify issue |
       +-------+--------+
               |
      +--------+--------+
      |                 |
      v                 v
 Composer         Claude/Codex
 code/test        reasoning
 fallback
```

Final QA report should be concise:

```text
QA RESULT

Mistral:
- generated 17 tests
- found 3 edge cases
- repaired 1 fixture

Composer escalation:
- corrected async transaction lifecycle

Final verification:
47 / 47 tests passed

Changed test files:
- tests/auth/login.test.ts
- tests/auth/refresh.test.ts
```

Primary reasoning agents should receive summarized results instead of massive raw logs unless raw logs are necessary.

---

# 23. AGENT FAILURE HANDLING

Agent outputs can fail in several ways.

Classify:

```text
AGENT_FAILURE
|
+-- process_crash
+-- timeout
+-- malformed_output
+-- authentication_failure
+-- quota_failure
+-- tool_failure
+-- incorrect_code
+-- repeated_test_failure
+-- context_insufficient
+-- user_cancelled
```

Each should produce structured events.

Example:

```json
{
  "type": "agent.failure",
  "agent": "mistral",
  "taskId": "task_456",
  "reason": "repeated_test_failure",
  "attempt": 2
}
```

Then route according to escalation policy.

---

# 24. AGENT REGISTRY

Agents must be configurable.

Example:

```yaml
agents:

  architect:
    provider: claude
    role:
      - architecture
      - review
      - reasoning

    can_delegate: true

  coder:
    provider: codex
    role:
      - implementation
      - debugging
      - refactor

    can_delegate: true

  tester:
    provider: mistral
    role:
      - tests
      - qa
      - logs
      - edge_cases

    max_attempts: 2

  advanced_worker:
    provider: composer
    role:
      - advanced_tests
      - code_fallback

    quota_pool: cursor

  reasoning_backup:
    provider: grok
    role:
      - reasoning_fallback
      - second_opinion

    reserve_agent: true
    quota_pool: cursor
```

Users must eventually be able to add custom AI CLIs.

Example:

```yaml
providers:

  custom_ai:
    type: cli
    command: my-ai
    args:
      - "--interactive"

    capabilities:
      - coding
      - reasoning
```

---

# 25. WORKFLOW DEFINITIONS

Allow reusable workflows.

Example feature workflow:

```yaml
workflows:

  feature:
    mode: orchestra
    lead: architect

    stages:
      - name: plan
        agent: architect

      - name: implementation
        agent: coder

      - name: qa
        agent: tester

      - name: final_review
        agent: architect
```

QA escalation:

```yaml
qa_policy:

  primary: tester

  retries:
    max_attempts: 2

  escalation:
    test_or_code_failure: advanced_worker
    reasoning_failure: architect
```

Council:

```yaml
workflows:

  architecture_review:
    mode: council

    participants:
      - architect
      - coder
      - reasoning_backup

    max_rounds: 4
    require_consensus: false
```

---

# 26. USER INTERFACE

The application should eventually have a visual workspace similar to:

```text
+---------------------------------------------------------------------+
| AI WORKSPACE                                      [Orchestra: ON]  |
+-------------------+-------------------------------------------------+
| PROJECTS          | backend / feature-auth                          |
|                   +------------------+------------------------------+
| > backend         | Claude           | Codex                        |
|   frontend        | Architect        | Coder                        |
|   contracts       |                  |                              |
|                   | >                | > implementing AuthService   |
|                   +------------------+------------------------------+
|                   | Mistral QA       | Composer                     |
|                   |                  |                              |
|                   | > testing...     | > idle                       |
+-------------------+------------------+------------------------------+
| TASKS                                                                |
| #42 OAuth backend              Codex       RUNNING                  |
| #43 OAuth tests                Mistral     WAITING                  |
| #44 Final review               Claude      BLOCKED                  |
+----------------------------------------------------------------------+
| QUOTA / RESOURCE POOLS                                               |
| Claude    [ healthy ]                                                 |
| OpenAI    [ healthy ]                                                 |
| Mistral   [ healthy ]                                                 |
| Cursor    [ moderate ] Grok reserve protected                         |
+----------------------------------------------------------------------+
```

Council UI:

```text
+--------------------------------------------------------------+
| Architecture Council                     Round 2 / 4         |
+--------------------------------------------------------------+
| Claude                                                       |
| Move transaction boundaries into PaymentService.            |
|                                                              |
| Codex                                                        |
| This requires changes in six call sites.                    |
|                                                              |
| Grok                                                         |
| Consider idempotency before changing the boundary.          |
|                                                              |
| Mistral                                                      |
| Existing tests do not cover duplicate callbacks.           |
+--------------------------------------------------------------+
| [Stop] [Ask User] [Continue] [Summarize Decision]           |
+--------------------------------------------------------------+
```

---

# 27. TASK VIEW

Each task should expose:

```text
Task ID
Title
Project
Parent task
Assigned agent
Status
Priority
Mode
Files involved
Dependencies
Attempts
Escalation history
Messages
Test status
Git changes
Start/end timestamps
Resource usage
```

Task state:

```text
queued
running
waiting
blocked
review
testing
failed
completed
cancelled
```

---

# 28. EVENT MODEL

Important events may include:

```text
workspace.created
project.opened

agent.started
agent.stopped
agent.message
agent.failure

task.created
task.assigned
task.started
task.completed
task.failed
task.escalated

test.started
test.completed
test.failed

file.changed
git.diff.updated
git.conflict

quota.updated
quota.low
quota.reserved
quota.exhausted

council.started
council.round
council.completed

permission.requested
permission.approved
permission.denied
```

Use events internally so UI and orchestration are not tightly coupled.

---

# 29. PERSISTENCE

Persist enough state to restore a workspace.

Potential entities:

```text
Workspace
Project
ProjectRelation
AgentDefinition
AgentSession
TerminalSession
Task
TaskAttempt
Message
CouncilThread
Workflow
PermissionRule
QuotaPool
UsageRecord
GitSnapshot
Event
```

Do not store secrets in plain text.

API keys should use secure OS credential storage or environment-based secret handling.

---

# 30. OBSERVABILITY

Every agent action should be inspectable.

Track:

```text
who
did what
for which task
in which project
which files changed
which command executed
which agent delegated it
why it escalated
test result
quota pool impact
```

UI should make it possible to understand:

> Why did the router choose Composer instead of Mistral?

Example explanation:

```text
ROUTING DECISION

Task:
Fix failing async integration test

Mistral:
2 failed attempts

Composer:
role match: high
available: yes
Cursor reserve after call: acceptable

Grok:
not selected
reason: protected reasoning reserve

Decision:
Composer
```

---

# 31. ROUTING MUST BE EXPLAINABLE

Never make agent selection a mysterious black box.

Each automatic route should optionally produce a compact explanation.

Example:

```text
Selected: Mistral

Reasons:
+ QA task
+ cheapest suitable worker
+ no previous failures
+ preserves Claude/OpenAI reasoning capacity
+ preserves Cursor/Grok reserve
```

---

# 32. LIMIT / BUDGET PROTECTION

The orchestrator must prevent runaway multi-agent usage.

Per task/workflow support:

```text
max_agent_calls
max_retries
max_council_rounds
max_runtime
max_estimated_cost
max_cursor_usage
max_reasoning_agents
```

Global kill switch:

```text
STOP ALL AGENTS
```

Per-agent stop:

```text
STOP MISTRAL
STOP COUNCIL
STOP TASK #123
```

---

# 33. USER OVERRIDES

Automatic routing is useful, but the user remains in control.

User must be able to force:

```text
Use Claude
Use Codex
Use Mistral
Use Composer
Use Grok

Do not escalate
Skip QA
Run Council
Ask Claude only
Ask Grok for second opinion
```

Manual selection overrides automatic routing unless blocked by safety constraints.

---

# 34. IMPORTANT DESIGN PRINCIPLES

Follow these principles:

```text
1. Local-first where practical.

2. Provider-agnostic architecture.

3. CLI/API adapters rather than provider logic spread throughout code.

4. Real test runners are the source of truth.

5. Mistral is first-line QA.

6. Composer is Mistral's advanced code/test fallback.

7. Grok is a protected reasoning reserve.

8. Composer and Grok share one Cursor quota pool.

9. Claude/Codex remain primary intelligence.

10. Minimal context should be sent to workers.

11. Avoid full repository/context dumps.

12. All agent-to-agent communication goes through normalized orchestration.

13. Multi-agent loops require hard limits.

14. Every automatic decision should be explainable.

15. Destructive actions require explicit permission.

16. Concurrent file editing requires conflict protection.

17. New agents/providers should be pluggable.

18. User remains final authority.
```

---

# 35. NON-GOALS FOR INITIAL VERSION

Do NOT over-engineer the first version.

Initial version does NOT need:

```text
- distributed cloud workers
- enterprise multi-user collaboration
- billing platform
- custom model training
- autonomous production deployment
- complex vector database infrastructure
- dozens of providers
- fully autonomous software development
```

Focus first on local developer productivity.

---

# 36. MVP

Build the MVP in stages.

PHASE 1

```text
Workspace manager
Project manager
Multiple PTY terminals
CLI provider detection
Claude adapter
Codex adapter
Cursor adapter
Mistral adapter
Shell terminal
Basic UI
```

PHASE 2

```text
Task system
Message bus
Agent registry
Agent-to-agent messaging
Ask Agent
```

PHASE 3

```text
Orchestra mode
Mistral QA workflow
Mistral retry policy
Composer escalation
real test runner integration
```

PHASE 4

```text
Quota pools
Cursor shared quota awareness
Grok reserve rules
routing explanations
```

PHASE 5

```text
Council mode
round limits
consensus/summarization
multi-agent discussion UI
```

PHASE 6

```text
project relationship graph
cross-project context
worktrees
conflict management
workflow editor
advanced policies
```

---

# 37. INITIAL TECHNICAL ARCHITECTURE

Choose an implementation stack suitable for:

* desktop/local application,
* multiple PTYs,
* process management,
* streaming terminal output,
* structured background orchestration,
* persistent local database,
* responsive UI.

A reasonable shape would be:

```text
Desktop UI
   |
   v
Application Core
   |
   +-- Workspace Service
   +-- Project Service
   +-- Terminal Service
   +-- Agent Service
   +-- Task Service
   +-- Router
   +-- Quota Manager
   +-- Permission Engine
   +-- Context Builder
   +-- Event Bus
   +-- Test Service
   +-- Git Service
   |
   v
Provider Adapters
```

Do not choose technologies blindly.

Before implementing, evaluate practical tradeoffs between appropriate desktop/backend stacks.

Prefer a modular monorepo architecture.

---

# 38. POSSIBLE MODULE STRUCTURE

Conceptually:

```text
apps/
  desktop/

packages/
  core/
  orchestration/
  agents/
  terminal/
  projects/
  tasks/
  events/
  routing/
  quota/
  permissions/
  context/
  git/
  testing/
  persistence/
  shared/

providers/
  claude/
  codex/
  cursor/
  mistral/
  shell/
```

Exact structure may change if a better architecture is justified.

---

# 39. CORE INTERFACES

Design clean interfaces approximately around:

```text
AgentAdapter
TerminalAdapter
TaskRouter
QuotaProvider
ContextProvider
ProjectProvider
TestRunner
PermissionEvaluator
EventBus
WorkflowEngine
```

Do not couple UI components directly to provider subprocesses.

---

# 40. FIRST IMPLEMENTATION TARGET

The first usable demonstration should prove this exact scenario:

```text
1. User opens one repository.

2. User starts:
   - Codex
   - Mistral
   - normal shell

3. Codex modifies a small feature.

4. Orchestrator detects completion/change.

5. QA task is generated.

6. Mistral receives:
   - git diff
   - changed files
   - nearby tests

7. Mistral creates/repairs tests.

8. Actual test command executes.

9. If test fails:
   Mistral receives failure output.

10. If Mistral fails twice:
    Composer receives a compact escalation package.

11. Grok is NOT automatically called.

12. Final result appears in the task UI.

13. User can inspect:
    - agent messages
    - changed files
    - test result
    - routing decisions
    - escalation history.
```

This scenario must work before expanding into more ambitious autonomous behavior.

---

# 41. SECOND DEMO TARGET

Demonstrate Orchestra mode:

```text
User:
"Implement feature X."

Claude = lead/architect
Codex = implementation
Mistral = QA

Flow:

Claude
  |
  v
Plan
  |
  v
Codex
  |
  v
Implementation
  |
  v
Mistral
  |
  v
Tests
  |
  +---- PASS ----> Claude final review
  |
  +---- FAIL
           |
           v
       Mistral retry
           |
           +---- FAIL ----> Composer
```

---

# 42. THIRD DEMO TARGET

Demonstrate Council mode:

```text
Topic:
"Should authentication state use approach A or B?"

Participants:

Claude
Codex
Grok

Mistral joins only when QA/test implications are useful.

Maximum:
3-4 rounds

Output:

Decision
Reasoning summary
Disagreements
Risks
Implementation recommendation
Testing implications
```

---

# 43. BEHAVIORAL RULE FOR THE IMPLEMENTING AI

When building this project:

1. First inspect the repository if one already exists.

2. Do not rewrite working infrastructure unnecessarily.

3. Create a clear architecture before large implementation.

4. Build vertical slices rather than dozens of empty abstractions.

5. Keep provider-specific code inside adapters.

6. Add tests for orchestration logic.

7. Simulate providers when real CLIs are unavailable during tests.

8. Never require real paid-model calls for unit tests.

9. Add fixtures/mocks for provider interactions.

10. Keep the orchestration core deterministic where possible.

11. Separate AI decisions from safety enforcement.

12. Safety/permission rules must not depend solely on an LLM deciding correctly.

13. Real subprocess state is authoritative for CLI execution.

14. Real test runner results are authoritative for QA.

15. Explain major architectural tradeoffs as they are introduced.

---

# 44. EXPECTED DELIVERABLES

Start by producing:

```text
1. architecture proposal
2. technology recommendation
3. module/repository structure
4. core domain model
5. AgentAdapter interface
6. event/message definitions
7. task state machine
8. routing policy design
9. quota pool design
10. Mistral -> Composer escalation design
11. Grok reserve policy
12. PTY/process architecture
13. persistence schema
14. security/permission model
15. MVP implementation plan
```

Then begin implementing the MVP.

Do not stop at a conceptual description if repository access and implementation tools are available.

Create working code incrementally.

---

# 45. FINAL PRODUCT VISION

The final application should NOT merely be:

> "an app that opens multiple AI terminals."

It should become:

> A local AI development operating system that connects projects, AI CLIs, APIs, terminals and development tools; lets agents collaborate as a controlled software team; intelligently routes work according to capability, cost and quota; reserves expensive reasoning capacity for difficult problems; delegates QA to cheaper workers; and gives the developer full visibility and control over every action.

The defining workflow is:

```text
                    HUMAN DEVELOPER
                           |
                           v
                  +------------------+
                  | AI WORKSPACE OS  |
                  +--------+---------+
                           |
              +------------+-------------+
              |                          |
              v                          v
       PRIMARY INTELLIGENCE         COLLABORATION
       Claude / Codex              Orchestra/Council
              |
              v
       implementation
              |
              v
        +-----------+
        |  Mistral  |
        | QA worker |
        +-----+-----+
              |
        real test runner
              |
        +-----+-----+
        |           |
      PASS         FAIL x2
        |           |
        v           v
      DONE     +----------+
               | Composer |
               +----------+

                  Separate fallback path:

             Claude/Codex unavailable
                       |
                       v
                  +---------+
                  |  Grok   |
                  | reserve |
                  +---------+

Composer + Grok
      |
      v
SHARED CURSOR QUOTA
```

Treat this architecture and routing philosophy as a core product requirement, not an implementation detail.
