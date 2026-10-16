import type { ContextBundle, PermissionAction, Project, ProposedEdit, Task, TaskResult } from '../types/domain.ts';
import type { OrchestrationDeps } from './deps.ts';
import type { BudgetGuard } from './limits.ts';

export interface ExecuteOptions {
  task: Task;
  agentId: string;
  project: Project;
  ctx: ContextBundle;
  description: string;
  writeScope: string[];
  guard?: BudgetGuard;
  signal?: AbortSignal;
}

export interface ExecuteOutcome {
  result: TaskResult;
  appliedFiles: string[];
  rejectedFiles: string[];
}

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(py|go)$/i;

/**
 * Executes one attempt of a task on one agent. Enforces permissions on every
 * proposed edit, records usage against the agent's quota pool, and translates
 * adapter results into TaskAttempt records. Never trusts the model's claims
 * about tests — that is the QA workflow's job via the real TestRunner.
 */
export async function executeAttempt(deps: OrchestrationDeps, opts: ExecuteOptions): Promise<ExecuteOutcome> {
  const { task, agentId, project, ctx } = opts;
  if (opts.signal?.aborted) {
    // the run was stopped before this attempt started: no agent call, no new activity
    return { result: { status: 'failed', summary: 'cancelled before start', changedFiles: [], failure: { reason: 'user_cancelled', message: 'run aborted before attempt started' } }, appliedFiles: [], rejectedFiles: [] };
  }
  const resolved = deps.registry.resolve(agentId);
  const isReasoning = resolved.def.roles.some((r) => r === 'reasoning' || r === 'architecture' || r === 'reasoning_fallback');
  opts.guard?.checkBeforeCall({ agentId, poolId: resolved.quotaPool, isReasoning });

  const attempt = deps.tasks.beginAttempt(task.id, agentId);
  if (task.status === 'queued' || task.status === 'failed' || task.status === 'blocked' || task.status === 'testing') {
    if (task.status === 'failed') deps.tasks.transition(task.id, 'queued');
    deps.tasks.transition(task.id, 'running');
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  let result: TaskResult;
  try {
    result = await resolved.adapter.sendTask(
      {
        taskId: task.id,
        kind: task.kind,
        title: task.title,
        description: opts.description,
        projectPath: project.path,
        projectId: project.id,
        attempt: attempt.n,
        writeScope: opts.writeScope,
        model: resolved.def.model ?? resolved.provider.model,
        bypassPermissions: deps.bypassPermissions?.() ?? false,
      },
      ctx,
      controller.signal,
    );
  } catch (err) {
    result = {
      status: 'failed',
      summary: `adapter error: ${(err as Error).message}`,
      changedFiles: [],
      failure: { reason: controller.signal.aborted ? 'user_cancelled' : 'process_crash', message: (err as Error).message },
    };
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }

  opts.guard?.recordCall({ agentId, poolId: resolved.quotaPool, isReasoning });
  const units = result.usageUnits ?? 1;
  deps.quota.recordUsage(agentId, units, task.id);
  deps.tasks.addUsage(task.id, resolved.quotaPool, units);

  // Apply proposed edits (API-only providers) under permission control.
  let applied: string[] = [];
  let rejected: string[] = [];
  if (result.proposedEdits?.length) {
    const allowed = buildEditPredicate(deps, task, agentId, opts.writeScope);
    const res = await deps.edits.apply(project, result.proposedEdits, allowed);
    applied = res.applied;
    rejected = res.rejected;
    for (const p of applied) deps.bus.emit('file.changed', { projectId: project.id, path: p, byTaskId: task.id });
    if (rejected.length) deps.tasks.note(task.id, `edits rejected by permission engine: ${rejected.join(', ')}`);
  }

  const changedFiles = [...new Set([...result.changedFiles, ...applied])];
  if (result.status === 'completed') {
    deps.tasks.endAttempt(task.id, { outcome: 'success', summary: result.summary, changedFiles });
  } else {
    deps.tasks.endAttempt(task.id, { outcome: 'failure', summary: result.summary, failure: result.failure, changedFiles });
    deps.bus.emit('agent.failure', {
      agentId,
      taskId: task.id,
      reason: result.failure?.reason ?? 'incorrect_code',
      attempt: attempt.n,
      message: result.failure?.message ?? result.summary,
    });
    if (result.failure?.reason === 'quota_failure') deps.quota.setState(resolved.quotaPool, 'exhausted', 'estimated');
    if (result.failure?.reason === 'authentication_failure') deps.registry.setAvailable(agentId, false);
  }

  deps.bus.emit('agent.message', {
    from: agentId,
    to: 'orchestrator',
    project: project.id,
    thread: task.thread,
    taskId: task.id,
    message: result.summary,
  });

  return { result: { ...result, changedFiles }, appliedFiles: applied, rejectedFiles: rejected };
}

/**
 * Permission predicate for proposed edits. Policy is decided by the
 * PermissionEngine (never by the model); `ask` goes to the human prompter and
 * defaults to deny when no prompter is attached. Decisions are cached per action
 * so one approval covers all edits of that class in this attempt.
 */
function buildEditPredicate(deps: OrchestrationDeps, task: Task, agentId: string, writeScope: string[]) {
  const scope = { projectId: task.projectId, agentId, mode: task.mode };
  const decisions = new Map<PermissionAction, Promise<boolean>>();
  const decide = (action: PermissionAction, detail: string): Promise<boolean> => {
    if (decisions.has(action)) return decisions.get(action)!;
    const p = (async () => {
      const policy = deps.permissions.evaluate(action, scope);
      if (policy === 'allow') return true;
      const requestId = deps.ids();
      if (policy === 'deny') {
        deps.bus.emit('permission.denied', { requestId, policy });
        return false;
      }
      deps.bus.emit('permission.requested', { requestId, taskId: task.id, agentId, action, detail });
      const ok = deps.prompter ? await deps.prompter.ask({ requestId, taskId: task.id, agentId, action, detail }) : false;
      if (ok) deps.bus.emit('permission.approved', { requestId });
      else deps.bus.emit('permission.denied', { requestId, policy });
      return ok;
    })();
    decisions.set(action, p);
    return p;
  };
  const inScope = (p: string) => writeScope.some((s) => matchScope(s, p));
  return (edit: ProposedEdit): Promise<boolean> => {
    const norm = edit.path.replace(/\\/g, '/');
    if (norm.includes('..') || norm.startsWith('/') || /^[a-z]:/i.test(norm)) return Promise.resolve(false);
    let action: PermissionAction;
    if (edit.action === 'delete') action = 'delete_file';
    else if (TEST_PATH.test(norm)) action = 'create_test_file';
    else action = inScope(norm) ? 'modify_scoped_source' : 'modify_unscoped_source';
    return decide(action, norm);
  };
}

export function matchScope(pattern: string, path: string): boolean {
  const p = pattern.replace(/\\/g, '/');
  if (p === '**' || p === '*') return true;
  if (p.endsWith('/**')) return path.startsWith(p.slice(0, -3) + '/') || path === p.slice(0, -3);
  if (p.endsWith('/*')) {
    const dir = p.slice(0, -2);
    return path.startsWith(dir + '/') && !path.slice(dir.length + 1).includes('/');
  }
  if (p.includes('*')) {
    const re = new RegExp(
      '^' +
        p
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*\*\//g, '\u0000')
          .replace(/\*\*/g, '\u0001')
          .replace(/\*/g, '[^/]*')
          .replace(/\u0000/g, '(?:.*/)?')
          .replace(/\u0001/g, '.*') +
        '$',
    );
    return re.test(path);
  }
  return path === p || path.startsWith(p.endsWith('/') ? p : p + '/');
}
