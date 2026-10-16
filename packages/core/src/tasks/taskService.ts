import type { EventBus } from '../events/bus.ts';
import type { Escalation, RoutingDecision, Task, TaskAttempt, TaskKind, TaskStatus, ExecutionMode } from '../types/domain.ts';
import type { Clock, IdGen } from '../util/clock.ts';
import { systemClock, uuidGen } from '../util/clock.ts';
import { assertTransition, isTerminal } from './stateMachine.ts';

export interface TaskStore {
  save(task: Task): void;
  load(): Task[];
}

export interface CreateTaskInput {
  title: string;
  projectId: string;
  kind: TaskKind;
  mode?: ExecutionMode;
  description?: string;
  parentTaskId?: string;
  priority?: Task['priority'];
  files?: string[];
  dependsOn?: string[];
  thread?: string;
  assignedAgentId?: string;
}

/** Owns Task lifecycle. All mutations go through here so events + persistence stay consistent. */
export class TaskService {
  private tasks = new Map<string, Task>();

  constructor(
    private readonly bus: EventBus,
    private readonly store?: TaskStore,
    private readonly clock: Clock = systemClock,
    private readonly ids: IdGen = uuidGen,
  ) {
    for (const t of store?.load() ?? []) this.tasks.set(t.id, t);
  }

  create(input: CreateTaskInput): Task {
    const task: Task = {
      id: this.ids(),
      title: input.title,
      projectId: input.projectId,
      parentTaskId: input.parentTaskId,
      kind: input.kind,
      mode: input.mode ?? 'solo',
      description: input.description,
      assignedAgentId: input.assignedAgentId,
      status: 'queued',
      priority: input.priority ?? 'normal',
      files: input.files ?? [],
      dependsOn: input.dependsOn ?? [],
      attempts: [],
      escalations: [],
      routing: [],
      changedFiles: [],
      createdAt: this.clock.now(),
      usage: { agentCalls: 0, estimatedUnits: 0, perPool: {} },
      thread: input.thread,
      notes: [],
    };
    this.tasks.set(task.id, task);
    this.persist(task);
    this.bus.emit('task.created', { task });
    return task;
  }

  get(id: string): Task {
    const t = this.tasks.get(id);
    if (!t) throw new Error(`Unknown task ${id}`);
    return t;
  }

  list(filter?: Partial<Pick<Task, 'projectId' | 'status' | 'parentTaskId'>>): Task[] {
    let all = [...this.tasks.values()];
    if (filter?.projectId) all = all.filter((t) => t.projectId === filter.projectId);
    if (filter?.status) all = all.filter((t) => t.status === filter.status);
    if (filter?.parentTaskId) all = all.filter((t) => t.parentTaskId === filter.parentTaskId);
    return all.sort((a, b) => a.createdAt - b.createdAt);
  }

  transition(id: string, to: TaskStatus, note?: string): Task {
    const task = this.get(id);
    if (task.status === to) return task;
    assertTransition(task.status, to);
    const from = task.status;
    task.status = to;
    if (to === 'running' && !task.startedAt) task.startedAt = this.clock.now();
    if (isTerminal(to) || to === 'failed') task.endedAt = this.clock.now();
    if (note) task.notes.push(note);
    this.bus.emit('task.status', { taskId: id, from, to });
    if (to === 'cancelled') this.bus.emit('task.cancelled', { taskId: id });
    this.touch(task);
    return task;
  }

  assign(id: string, agentId: string): Task {
    const task = this.get(id);
    task.assignedAgentId = agentId;
    this.bus.emit('task.assigned', { taskId: id, agentId });
    this.touch(task);
    return task;
  }

  recordRouting(id: string, decision: RoutingDecision) {
    const task = this.get(id);
    task.routing.push(decision);
    this.bus.emit('routing.decided', { decision });
    this.touch(task);
  }

  beginAttempt(id: string, agentId: string): TaskAttempt {
    const task = this.get(id);
    const attempt: TaskAttempt = {
      n: task.attempts.length + 1,
      agentId,
      startedAt: this.clock.now(),
      outcome: 'running',
    };
    task.attempts.push(attempt);
    task.usage.agentCalls += 1;
    this.bus.emit('task.started', { taskId: id, agentId, attempt: attempt.n });
    this.touch(task);
    return attempt;
  }

  endAttempt(id: string, patch: Partial<TaskAttempt> & { outcome: TaskAttempt['outcome'] }) {
    const task = this.get(id);
    const attempt = task.attempts[task.attempts.length - 1];
    if (!attempt) throw new Error('No attempt to end');
    Object.assign(attempt, patch, { endedAt: this.clock.now() });
    if (patch.changedFiles) {
      for (const f of patch.changedFiles) if (!task.changedFiles.includes(f)) task.changedFiles.push(f);
    }
    this.touch(task);
    return attempt;
  }

  addUsage(id: string, poolId: string, units: number) {
    const task = this.get(id);
    task.usage.estimatedUnits += units;
    task.usage.perPool[poolId] = (task.usage.perPool[poolId] ?? 0) + units;
    this.touch(task);
  }

  escalate(id: string, escalation: Escalation) {
    const task = this.get(id);
    task.escalations.push(escalation);
    task.assignedAgentId = escalation.toAgentId;
    this.bus.emit('task.escalated', { taskId: id, escalation, failureClass: escalation.failureClass });
    this.touch(task);
  }

  setTestStatus(id: string, status: Task['testStatus']) {
    const task = this.get(id);
    task.testStatus = status;
    this.touch(task);
  }

  note(id: string, text: string) {
    const task = this.get(id);
    task.notes.push(text);
    this.touch(task);
  }

  complete(id: string, summary: string) {
    const task = this.get(id);
    if (task.status === 'cancelled') {
      task.notes.push(`ignored (task cancelled): ${summary}`);
      this.touch(task);
      return;
    }
    if (task.status !== 'completed') {
      if (task.status === 'queued') this.transition(id, 'running');
      this.transition(id, 'completed');
    }
    task.notes.push(summary);
    this.bus.emit('task.completed', { taskId: id, summary, changedFiles: task.changedFiles });
    this.touch(task);
  }

  fail(id: string, reason: string) {
    const task = this.get(id);
    if (task.status === 'cancelled') {
      // a stopped task stays stopped: a workflow aborted mid-flight must not resurrect it
      task.notes.push(`ignored (task cancelled): ${reason}`);
      this.touch(task);
      return task;
    }
    if (task.status !== 'failed') {
      if (task.status === 'queued') this.transition(id, 'running');
      this.transition(id, 'failed');
    }
    task.notes.push(reason);
    this.bus.emit('task.failed', { taskId: id, reason });
    this.touch(task);
  }

  cancel(id: string) {
    const task = this.get(id);
    if (isTerminal(task.status)) return task;
    return this.transition(id, 'cancelled', 'cancelled by user');
  }

  private touch(task: Task) {
    this.persist(task);
    this.bus.emit('task.updated', { task });
  }

  private persist(task: Task) {
    try {
      this.store?.save(task);
    } catch {
      /* ignore */
    }
  }
}
