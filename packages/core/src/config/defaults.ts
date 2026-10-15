import { DEFAULT_PERMISSION_RULES } from '../permissions/engine.ts';
import { DEFAULT_LIMITS } from '../orchestration/limits.ts';
import type { AgentDefinition, ProviderDefinition, QuotaPoolDefinition, WorkflowDefinition, QaPolicy, WorkspaceConfig } from '../types/domain.ts';

export const DEFAULT_PROVIDERS: Record<string, ProviderDefinition> = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    type: 'cli',
    command: 'claude',
    args: [],
    capabilities: ['architecture', 'reasoning', 'review', 'planning', 'debugging', 'implementation'],
    quotaPool: 'claude',
    cost: 0.9,
    latency: 0.6,
    headless: { args: ['-p', '--output-format', 'json', '--permission-mode', 'acceptEdits'], promptVia: 'arg', outputFormat: 'json' },
  },
  codex: {
    id: 'codex',
    name: 'OpenAI Codex',
    type: 'cli',
    command: 'codex',
    args: [],
    // Without it the TUI first installs a background app-server daemon and quits with "Access is denied" when it can't.
    interactiveArgs: ['--no-daemon'],
    capabilities: ['implementation', 'debugging', 'refactor', 'review', 'reasoning'],
    quotaPool: 'openai',
    cost: 0.7,
    latency: 0.5,
    headless: { args: ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write'], promptVia: 'arg', outputFormat: 'stream-json' },
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral (Vibe CLI / API)',
    type: 'api',
    // Mistral Vibe CLI: used for interactive sessions, and for tasks when no MISTRAL_API_KEY is set.
    command: 'vibe',
    capabilities: ['tests', 'qa', 'logs', 'edge_cases'],
    quotaPool: 'mistral',
    cost: 0.2,
    latency: 0.3,
    model: 'devstral-medium-latest',
    apiKeyName: 'MISTRAL_API_KEY',
    // Orchestra's terminal is dark; a light Vibe theme (its own config) prints dark text on it
    env: { VIBE_THEME: 'ansi-dark' },
  },
  composer: {
    id: 'composer',
    name: 'Cursor Composer',
    type: 'cli',
    command: 'agent',
    args: ['--model', 'composer-2.5'],
    capabilities: ['advanced_tests', 'code_fallback', 'implementation', 'debugging', 'tests'],
    quotaPool: 'cursor',
    cost: 0.5,
    latency: 0.4,
    model: 'composer-2.5',
    headless: { args: ['-p', '--output-format', 'json', '--trust', '--force'], promptVia: 'arg', outputFormat: 'json' },
  },
  grok: {
    id: 'grok',
    name: 'Cursor Grok',
    type: 'cli',
    command: 'agent',
    args: ['--model', 'grok-4.7-medium'],
    capabilities: ['reasoning_fallback', 'second_opinion', 'reasoning', 'debugging'],
    quotaPool: 'cursor',
    cost: 0.8,
    latency: 0.6,
    model: 'grok-4.7-medium',
    headless: { args: ['-p', '--output-format', 'json', '--trust'], promptVia: 'arg', outputFormat: 'json' },
  },
  shell: {
    id: 'shell',
    name: 'System shell',
    type: 'local',
    command: process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash',
    args: process.platform === 'win32' ? ['-NoLogo'] : [],
    capabilities: ['shell'],
    quotaPool: 'local',
    cost: 0,
    latency: 0,
  },
};

export const DEFAULT_AGENTS: Record<string, AgentDefinition> = {
  architect: { id: 'architect', displayName: 'Claude · Architect', provider: 'claude', roles: ['architecture', 'review', 'reasoning', 'planning'], canDelegate: true },
  coder: { id: 'coder', displayName: 'Codex · Coder', provider: 'codex', roles: ['implementation', 'debugging', 'refactor'], canDelegate: true },
  tester: { id: 'tester', displayName: 'Mistral · QA', provider: 'mistral', roles: ['tests', 'qa', 'logs', 'edge_cases'], maxAttempts: 2 },
  advanced_worker: { id: 'advanced_worker', displayName: 'Composer · Advanced worker', provider: 'composer', roles: ['advanced_tests', 'code_fallback'], quotaPool: 'cursor', automaticInvocation: 'allowed', reserveAgent: false },
  reasoning_backup: { id: 'reasoning_backup', displayName: 'Grok · Reasoning reserve', provider: 'grok', roles: ['reasoning_fallback', 'second_opinion'], quotaPool: 'cursor', reserveAgent: true, automaticInvocation: 'restricted' },
  shell: { id: 'shell', displayName: 'Shell', provider: 'shell', roles: ['shell'], automaticInvocation: 'manual' },
};

export const DEFAULT_QUOTA_POOLS: Record<string, QuotaPoolDefinition> = {
  claude: { id: 'claude', agents: ['architect'], budgetUnits: 200 },
  openai: { id: 'openai', agents: ['coder'], budgetUnits: 200 },
  mistral: { id: 'mistral', agents: ['tester'], budgetUnits: 1000 },
  cursor: { id: 'cursor', agents: ['advanced_worker', 'reasoning_backup'], reasoningReserve: 0.4, budgetUnits: 100 },
  local: { id: 'local', agents: ['shell'], initialState: 'healthy' },
};

export const DEFAULT_WORKFLOWS: Record<string, WorkflowDefinition> = {
  feature: {
    id: 'feature',
    mode: 'orchestra',
    lead: 'architect',
    stages: [
      { name: 'plan', agent: 'architect', kind: 'plan' },
      { name: 'implementation', agent: 'coder', kind: 'implement_feature' },
      { name: 'qa', agent: 'tester', kind: 'generate_tests' },
      { name: 'final_review', agent: 'architect', kind: 'review' },
    ],
  },
  // Claude builds and briefs, Mistral tests from the brief, Codex watches every step; Claude reports.
  build_test_report: {
    id: 'build_test_report',
    mode: 'relay',
    lead: 'architect',
    builder: 'architect',
    tester: 'tester',
    observer: 'coder',
  },
  architecture_review: {
    id: 'architecture_review',
    mode: 'council',
    participants: ['architect', 'coder', 'reasoning_backup'],
    maxRounds: 4,
    requireConsensus: false,
  },
};

export const DEFAULT_QA_POLICY: QaPolicy = {
  primary: 'tester',
  maxAttempts: 2,
  escalation: {
    testOrCodeFailure: 'advanced_worker',
    testOrCodeFallback: 'coder',
    reasoningFailure: 'architect',
  },
};

export function defaultWorkspaceConfig(partial: Partial<WorkspaceConfig> = {}): WorkspaceConfig {
  return {
    id: partial.id ?? 'default',
    name: partial.name ?? 'Default workspace',
    providers: { ...DEFAULT_PROVIDERS, ...(partial.providers ?? {}) },
    agents: { ...DEFAULT_AGENTS, ...(partial.agents ?? {}) },
    quotaPools: { ...DEFAULT_QUOTA_POOLS, ...(partial.quotaPools ?? {}) },
    projects: partial.projects ?? [],
    workflows: { ...DEFAULT_WORKFLOWS, ...(partial.workflows ?? {}) },
    qaPolicy: partial.qaPolicy ?? DEFAULT_QA_POLICY,
    permissions: partial.permissions ?? DEFAULT_PERMISSION_RULES,
    limits: { ...DEFAULT_LIMITS, ...(partial.limits ?? {}) },
  };
}
