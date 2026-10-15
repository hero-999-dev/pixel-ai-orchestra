import { readFile } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import { defaultWorkspaceConfig, type AgentDefinition, type ProviderDefinition, type QuotaPoolDefinition, type WorkspaceConfig, type Project } from '@orchestra/core';

/**
 * Loads orchestra.config.yaml and merges it over defaults. Keys mirror the
 * brief: providers, agents, quota_pools, projects, workflows, qa_policy,
 * permissions, limits. Everything is optional.
 */
export async function loadConfig(file?: string): Promise<{ config: WorkspaceConfig; secretSources: Record<string, { command?: string }>; file?: string }> {
  const candidates = file ? [file] : [path.join(process.cwd(), 'orchestra.config.yaml'), path.join(process.cwd(), 'orchestra.config.yml')];
  for (const f of candidates) {
    let raw: string;
    try {
      raw = await readFile(f, 'utf8');
    } catch {
      continue;
    }
    const y = YAML.parse(raw) ?? {};
    return { config: fromYaml(y), secretSources: y.secrets ?? {}, file: f };
  }
  return { config: defaultWorkspaceConfig(), secretSources: {} };
}

export function fromYaml(y: any): WorkspaceConfig {
  const providers: Record<string, ProviderDefinition> = {};
  for (const [id, p] of Object.entries<any>(y.providers ?? {})) {
    providers[id] = {
      id,
      name: p.name ?? id,
      type: p.type ?? 'cli',
      command: p.command,
      args: p.args,
      interactiveArgs: p.interactive_args ?? p.interactiveArgs,
      bypassArgs: p.bypass_args ?? p.bypassArgs,
      env: p.env,
      capabilities: p.capabilities ?? p.roles ?? [],
      quotaPool: p.quota_pool ?? p.quotaPool ?? id,
      priority: p.priority,
      cost: p.cost,
      latency: p.latency,
      model: p.model,
      apiKeyName: p.api_key_name ?? p.apiKeyName,
      headless: p.headless ? { args: p.headless.args, promptVia: p.headless.prompt_via ?? p.headless.promptVia ?? 'arg', outputFormat: p.headless.output_format ?? p.headless.outputFormat } : undefined,
    };
  }
  const agents: Record<string, AgentDefinition> = {};
  for (const [id, a] of Object.entries<any>(y.agents ?? {})) {
    agents[id] = {
      id,
      provider: a.provider,
      roles: a.role ?? a.roles ?? [],
      canDelegate: a.can_delegate ?? a.canDelegate,
      maxAttempts: a.max_attempts ?? a.maxAttempts,
      reserveAgent: a.reserve_agent ?? a.reserveAgent,
      automaticInvocation: a.automatic_invocation ?? a.automaticInvocation,
      quotaPool: a.quota_pool ?? a.quotaPool,
      model: a.model,
      displayName: a.display_name ?? a.displayName,
    };
  }
  const quotaPools: Record<string, QuotaPoolDefinition> = {};
  for (const [id, q] of Object.entries<any>(y.quota_pools ?? y.quotaPools ?? {})) {
    quotaPools[id] = { id, agents: q.agents ?? [], reasoningReserve: q.reasoning_reserve ?? q.reasoningReserve, budgetUnits: q.budget_units ?? q.budgetUnits, initialState: q.state };
  }
  const projects: Project[] = (y.projects ?? []).map((p: any) => ({
    id: p.id ?? p.name,
    name: p.name ?? p.id,
    path: path.resolve(p.path),
    repository: p.repository,
    branch: p.branch,
    language: p.language,
    framework: p.framework,
    env: p.env,
    dependencies: p.dependencies,
    relatedProjects: (p.related_projects ?? p.relatedProjects ?? []).map((r: any) => (typeof r === 'string' ? { projectId: r, relation: 'related' } : { projectId: r.project ?? r.projectId, relation: r.relation ?? 'related' })),
    commands: { test: p.test ?? p.commands?.test, build: p.build ?? p.commands?.build, lint: p.lint ?? p.commands?.lint },
  }));
  const workflows: Record<string, any> = {};
  for (const [id, w] of Object.entries<any>(y.workflows ?? {})) {
    workflows[id] = { id, mode: w.mode ?? 'orchestra', lead: w.lead, stages: w.stages?.map((s: any) => ({ name: s.name, agent: s.agent ?? 'auto', kind: s.kind ?? kindForStage(s.name) })), participants: w.participants, maxRounds: w.max_rounds ?? w.maxRounds, requireConsensus: w.require_consensus ?? w.requireConsensus, builder: w.builder, tester: w.tester, observer: w.observer };
  }
  const qp = y.qa_policy ?? y.qaPolicy;
  const qaPolicy = qp
    ? { primary: qp.primary, maxAttempts: qp.retries?.max_attempts ?? qp.max_attempts ?? qp.maxAttempts ?? 2, escalation: { testOrCodeFailure: qp.escalation?.test_or_code_failure ?? qp.escalation?.testOrCodeFailure, testOrCodeFallback: qp.escalation?.test_or_code_fallback ?? qp.escalation?.testOrCodeFallback, reasoningFailure: qp.escalation?.reasoning_failure ?? qp.escalation?.reasoningFailure } }
    : undefined;
  const permissions = y.permissions ? Object.entries<any>(y.permissions).map(([action, policy]) => (typeof policy === 'string' ? { action: action as any, policy: policy as any } : { action: action as any, policy: policy.policy, scope: policy.scope })) : undefined;
  const limits = y.limits ? { maxAgentCalls: y.limits.max_agent_calls, maxRetries: y.limits.max_retries, maxCouncilRounds: y.limits.max_council_rounds, maxRuntimeMs: y.limits.max_runtime_ms, maxEstimatedCost: y.limits.max_estimated_cost, maxCursorUsage: y.limits.max_cursor_usage, maxReasoningAgents: y.limits.max_reasoning_agents } : undefined;
  const cleanLimits = limits ? (Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== undefined)) as any) : undefined;

  return defaultWorkspaceConfig({
    id: y.workspace?.id,
    name: y.workspace?.name,
    providers: Object.keys(providers).length ? providers : undefined,
    agents: Object.keys(agents).length ? agents : undefined,
    quotaPools: Object.keys(quotaPools).length ? quotaPools : undefined,
    projects,
    workflows: Object.keys(workflows).length ? workflows : undefined,
    qaPolicy,
    permissions: permissions as any,
    limits: cleanLimits,
  });
}

function kindForStage(name: string) {
  const n = name.toLowerCase();
  if (n.includes('plan')) return 'plan';
  if (n.includes('review')) return 'review';
  if (n.includes('qa') || n.includes('test')) return 'generate_tests';
  return 'implement_feature';
}
