import type {
  AgentFailure,
  CouncilSummary,
  Escalation,
  FailureClass,
  PermissionAction,
  PermissionPolicy,
  QuotaPoolStatus,
  RoutingDecision,
  SessionInfo,
  Task,
  TaskStatus,
  TestRunResult,
} from './domain.ts';

export interface AgentMessage {
  from: string;
  to: string;
  project: string;
  thread?: string;
  message: string;
  taskId?: string;
}

export type EventPayloads = {
  'workspace.created': { workspaceId: string };
  'project.opened': { projectId: string; path: string };

  'agent.started': { agentId: string; sessionId: string; projectId: string };
  'agent.stopped': { agentId: string; sessionId: string; exitCode: number | null };
  'agent.message': AgentMessage;
  'agent.failure': { agentId: string; taskId: string; reason: AgentFailure['reason']; attempt: number; message?: string };

  'task.created': { task: Task };
  'task.assigned': { taskId: string; agentId: string };
  'task.started': { taskId: string; agentId: string; attempt: number };
  'task.status': { taskId: string; from: TaskStatus; to: TaskStatus };
  'task.completed': { taskId: string; summary: string; changedFiles: string[] };
  'task.failed': { taskId: string; reason: string };
  'task.escalated': { taskId: string; escalation: Escalation; failureClass: FailureClass };
  'task.cancelled': { taskId: string };
  'task.updated': { task: Task };

  'test.started': { taskId: string; projectId: string; command: string };
  'test.completed': { taskId: string; projectId: string; result: TestRunResult };
  'test.failed': { taskId: string; projectId: string; result: TestRunResult };

  'file.changed': { projectId: string; path: string; byTaskId?: string };
  'git.diff.updated': { projectId: string; changedFiles: string[] };
  'git.conflict': { projectId: string; path: string; taskIds: string[] };

  /** Edit guard: who may write to a project right now, who waits, and overlapping writes. */
  'edit.turn': { projectId: string; active: string[] };
  'edit.queued': { projectId: string; id: string; kind: 'session' | 'task'; label: string; waitingFor: string[] };
  'edit.released': { projectId: string; id: string; kind: 'session' | 'task'; label: string; reason: 'turn' | 'manual' | 'mode' };
  'edit.cancelled': { projectId: string; id: string; kind: 'session' | 'task'; label: string };
  'edit.conflict': { projectId: string; path: string; writers: string[] };
  'edit.mode': { mode: 'queue' | 'warn' | 'off' };

  'quota.updated': { pool: QuotaPoolStatus };
  'quota.low': { poolId: string };
  'quota.reserved': { poolId: string };
  'quota.exhausted': { poolId: string };

  'council.started': { councilId: string; topic: string; participants: string[] };
  'council.round': { councilId: string; round: number; messages: { agentId: string; content: string }[] };
  'council.completed': { councilId: string; status: string; summary?: CouncilSummary; stopReason?: string };

  'permission.requested': { requestId: string; taskId?: string; agentId: string; action: PermissionAction; detail: string };
  'permission.approved': { requestId: string };
  'permission.denied': { requestId: string; policy: PermissionPolicy };

  'routing.decided': { decision: RoutingDecision };

  'terminal.started': { session: SessionInfo };
  'terminal.data': { sessionId: string; data: string };
  'terminal.exit': { sessionId: string; exitCode: number | null };
  'terminal.conversation': { sessionId: string; conversationId: string };

  'orchestra.log': { level: 'info' | 'warn' | 'error'; message: string; taskId?: string };
  'kill.all': { reason: string };
};

export type EventType = keyof EventPayloads;

export interface OrchestraEvent<T extends EventType = EventType> {
  id: string;
  type: T;
  ts: number;
  payload: EventPayloads[T];
}
