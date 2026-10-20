// Core domain model. Pure types — no runtime imports.

export type ProviderType = 'cli' | 'api' | 'local';

export type Capability =
  | 'architecture'
  | 'reasoning'
  | 'review'
  | 'planning'
  | 'implementation'
  | 'debugging'
  | 'refactor'
  | 'tests'
  | 'qa'
  | 'logs'
  | 'edge_cases'
  | 'advanced_tests'
  | 'code_fallback'
  | 'reasoning_fallback'
  | 'second_opinion'
  | 'shell';

export type Role = Capability;

export type TaskKind =
  | 'plan'
  | 'implement_feature'
  | 'fix_bug'
  | 'refactor'
  | 'review'
  | 'generate_tests'
  | 'fix_tests'
  | 'analyze_logs'
  | 'qa'
  | 'reasoning'
  | 'question'
  | 'lint'
  | 'format'
  | 'shell';

export type ExecutionMode = 'solo' | 'orchestra' | 'council' | 'ask' | 'relay';

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'waiting'
  | 'blocked'
  | 'review'
  | 'testing'
  | 'failed'
  | 'completed'
  | 'cancelled';

export type QuotaState = 'unknown' | 'healthy' | 'moderate' | 'low' | 'reserved' | 'exhausted';

export type AgentFailureReason =
  | 'process_crash'
  | 'timeout'
  | 'malformed_output'
  | 'authentication_failure'
  | 'quota_failure'
  | 'tool_failure'
  | 'incorrect_code'
  | 'repeated_test_failure'
  | 'context_insufficient'
  | 'permission_denied'
  | 'user_cancelled';

export type FailureClass = 'code_or_test' | 'infrastructure' | 'reasoning' | 'unknown';

export type AutomaticInvocation = 'allowed' | 'restricted' | 'manual';

export interface ProjectCommands {
  test?: string;
  build?: string;
  lint?: string;
}

export interface ProjectRelation {
  projectId: string;
  relation: 'depends_on' | 'uses' | 'shares_contracts' | 'related';
}

export interface Project {
  id: string;
  name: string;
  path: string;
  repository?: string;
  branch?: string;
  language?: string;
  framework?: string;
  env?: Record<string, string>;
  dependencies?: string[];
  relatedProjects?: ProjectRelation[];
  commands: ProjectCommands;
  testGlobs?: string[];
}

export interface HeadlessSpec {
  /** Extra args appended to command for non-interactive execution. */
  args?: string[];
  /** How the prompt is delivered. */
  promptVia: 'arg' | 'stdin';
  /** Output format hint used by adapter.parseOutput. */
  outputFormat?: 'text' | 'json' | 'stream-json';
}

export interface ProviderDefinition {
  id: string;
  name: string;
  type: ProviderType;
  command?: string;
  args?: string[];
  /** Extra args for interactive terminal sessions only (not headless tasks). */
  interactiveArgs?: string[];
  env?: Record<string, string>;
  capabilities: Capability[];
  quotaPool: string;
  priority?: number;
  /** Relative monetary cost 0..1 (1 = most expensive). Used only for scoring. */
  cost?: number;
  /** Relative latency 0..1. */
  latency?: number;
  headless?: HeadlessSpec;
  model?: string;
  apiKeyName?: string;
  /** Flags used when "bypass permissions" is on; known CLIs have built-in defaults. */
  bypassArgs?: BypassArgs;
}

export interface BypassArgs {
  /** Appended to interactive terminal sessions. */
  interactive?: string[];
  /** Appended to headless (print-mode) task runs. */
  headless?: string[];
  /** Flags removed first (with their value) because they conflict with the bypass. */
  strip?: string[];
}

export interface AgentDefinition {
  id: string;
  provider: string;
  roles: Role[];
  canDelegate?: boolean;
  maxAttempts?: number;
  reserveAgent?: boolean;
  automaticInvocation?: AutomaticInvocation;
  quotaPool?: string;
  model?: string;
  displayName?: string;
}

export interface QuotaPoolDefinition {
  id: string;
  agents: string[];
  /** Fraction of pool protected for reserve agents (e.g. 0.4). */
  reasoningReserve?: number;
  /** User-defined budget in abstract units (requests/tokens) when provider gives no numbers. */
  budgetUnits?: number;
  initialState?: QuotaState;
}

export interface QuotaPoolStatus {
  id: string;
  state: QuotaState;
  /** 0..1 remaining when known/estimated; undefined when unknown. */
  remainingFraction?: number;
  source: 'provider' | 'estimated' | 'user' | 'unknown';
  usedUnits: number;
  budgetUnits?: number;
  reasoningReserve?: number;
  reserveProtected: boolean;
  updatedAt: number;
}

export interface UsageRecord {
  ts: number;
  agentId: string;
  poolId: string;
  taskId?: string;
  units: number;
  kind: 'request' | 'tokens' | 'estimate';
}

export interface AgentFailure {
  reason: AgentFailureReason;
  message?: string;
  attempt?: number;
  raw?: string;
}

export interface ProposedEdit {
  path: string;
  content: string;
  action: 'create' | 'update' | 'delete';
}

export interface TaskUsage {
  agentCalls: number;
  estimatedUnits: number;
  perPool: Record<string, number>;
}

export interface TaskAttempt {
  n: number;
  agentId: string;
  startedAt: number;
  endedAt?: number;
  outcome: 'running' | 'success' | 'failure' | 'cancelled';
  failure?: AgentFailure;
  summary?: string;
  changedFiles?: string[];
  testResult?: TestRunResult;
}

export interface Escalation {
  ts: number;
  fromAgentId: string;
  toAgentId: string;
  failureClass: FailureClass;
  reason: string;
}

export interface RoutingCandidate {
  agentId: string;
  score: number;
  eligible: boolean;
  reasons: string[];
  rejectedBecause?: string;
}

export interface RoutingDecision {
  ts: number;
  taskId: string;
  taskKind: TaskKind;
  selectedAgentId?: string;
  candidates: RoutingCandidate[];
  override?: string;
  summary: string[];
}

export interface Task {
  id: string;
  title: string;
  projectId: string;
  parentTaskId?: string;
  kind: TaskKind;
  mode: ExecutionMode;
  description?: string;
  assignedAgentId?: string;
  status: TaskStatus;
  priority: 'low' | 'normal' | 'high';
  files: string[];
  dependsOn: string[];
  attempts: TaskAttempt[];
  escalations: Escalation[];
  routing: RoutingDecision[];
  testStatus?: 'pending' | 'passed' | 'failed';
  changedFiles: string[];
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  usage: TaskUsage;
  thread?: string;
  /** Free-form notes for the UI: why blocked, final summary, etc. */
  notes: string[];
}

export interface TestRunResult {
  command: string;
  exitCode: number | null;
  passed: boolean;
  durationMs: number;
  summary: string;
  stdout: string;
  stderr: string;
  counts?: { passed?: number; failed?: number; total?: number };
}

export interface ContextBundle {
  projectId: string;
  gitDiff?: string;
  changedFiles: { path: string; content?: string }[];
  nearbyTests: { path: string; content?: string }[];
  failingOutput?: string;
  relatedContext?: { projectId: string; summary: string }[];
  recentHistory?: string[];
  instructions?: string;
  /** Rough size for budget checks. */
  approxChars: number;
}

export interface TaskRequest {
  taskId: string;
  kind: TaskKind;
  title: string;
  description: string;
  projectPath: string;
  projectId: string;
  attempt: number;
  /** Paths the agent is allowed to modify; enforced by the runtime, not the model. */
  writeScope: string[];
  model?: string;
  /** Run the CLI with its permission prompts switched off (workspace setting). */
  bypassPermissions?: boolean;
}

export interface TaskResult {
  status: 'completed' | 'failed';
  summary: string;
  changedFiles: string[];
  proposedEdits?: ProposedEdit[];
  failure?: AgentFailure;
  usageUnits?: number;
  raw?: string;
  answer?: string;
}

export interface HealthStatus {
  installed: boolean;
  authenticated?: boolean;
  version?: string;
  detail?: string;
}

export type PermissionPolicy = 'allow' | 'ask' | 'deny';

export type PermissionAction =
  | 'read_file'
  | 'search_repo'
  | 'git_diff'
  | 'run_tests'
  | 'run_lint'
  | 'create_test_file'
  | 'modify_scoped_source'
  | 'modify_unscoped_source'
  | 'install_dependency'
  | 'delete_file'
  | 'git_commit'
  | 'git_push'
  | 'git_force_push'
  | 'deploy_production'
  | 'drop_database'
  | 'destructive_shell'
  | 'shell_command';

export interface PermissionRule {
  action: PermissionAction;
  policy: PermissionPolicy;
  scope?: {
    workspaceId?: string;
    projectId?: string;
    agentId?: string;
    mode?: ExecutionMode;
  };
}

export interface CouncilLimits {
  maxRounds: number;
  maxMessages?: number;
  maxAgentCalls?: number;
  maxCost?: number;
  timeoutMs?: number;
  requireConsensus?: boolean;
}

export interface CouncilMessage {
  round: number;
  agentId: string;
  content: string;
  ts: number;
}

export interface CouncilSummary {
  decision: string;
  reasoning: string;
  disagreements: string[];
  risks: string[];
  implementationRecommendation: string;
  testingImplications: string;
}

export interface CouncilThread {
  id: string;
  topic: string;
  projectId: string;
  participants: string[];
  limits: CouncilLimits;
  rounds: CouncilMessage[][];
  status: 'running' | 'completed' | 'stopped' | 'timeout';
  summary?: CouncilSummary;
  stopReason?: string;
  startedAt: number;
  endedAt?: number;
}

export interface WorkflowStage {
  name: string;
  agent: string;
  kind: TaskKind;
}

export interface WorkflowDefinition {
  id: string;
  mode: ExecutionMode;
  lead?: string;
  stages?: WorkflowStage[];
  participants?: string[];
  maxRounds?: number;
  requireConsensus?: boolean;
  /** Relay mode: builds, briefs the tester and presents the final report. */
  builder?: string;
  /** Relay mode: tests from the builder's brief (default: QA policy primary). */
  tester?: string;
  /** Relay mode: watches every step read-only. */
  observer?: string;
}

export interface QaPolicy {
  primary: string;
  maxAttempts: number;
  escalation: {
    testOrCodeFailure: string;
    testOrCodeFallback?: string;
    reasoningFailure: string;
  };
}

export interface Limits {
  maxAgentCalls: number;
  maxRetries: number;
  maxCouncilRounds: number;
  maxRuntimeMs: number;
  maxEstimatedCost?: number;
  maxCursorUsage?: number;
  maxReasoningAgents: number;
}

export interface WorkspaceConfig {
  id: string;
  name: string;
  providers: Record<string, ProviderDefinition>;
  agents: Record<string, AgentDefinition>;
  quotaPools: Record<string, QuotaPoolDefinition>;
  projects: Project[];
  workflows: Record<string, WorkflowDefinition>;
  qaPolicy: QaPolicy;
  permissions: PermissionRule[];
  limits: Limits;
}

export interface SessionInfo {
  id: string;
  projectId: string;
  agentId: string | 'shell';
  providerId: string;
  pid?: number;
  status: 'starting' | 'running' | 'exited' | 'failed';
  exitCode?: number | null;
  cols: number;
  rows: number;
  startedAt: number;
  endedAt?: number;
  backend: 'pty' | 'pipe';
  /** The CLI's own conversation id (known when resumed, otherwise found on disk after the first prompt). */
  conversationId?: string;
}
