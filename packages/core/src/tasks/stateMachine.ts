import type { TaskStatus } from '../types/domain.ts';

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  queued: ['running', 'blocked', 'waiting', 'cancelled'],
  running: ['testing', 'waiting', 'blocked', 'review', 'completed', 'failed', 'cancelled'],
  waiting: ['running', 'blocked', 'cancelled', 'failed'],
  blocked: ['running', 'queued', 'cancelled', 'failed'],
  review: ['running', 'completed', 'failed', 'cancelled'],
  testing: ['running', 'completed', 'failed', 'cancelled', 'review'],
  failed: ['queued'], // re-queue on escalation / retry
  completed: [],
  cancelled: [],
};

export const TERMINAL_STATES: ReadonlySet<TaskStatus> = new Set(['completed', 'cancelled']);

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal task transition ${from} -> ${to}`);
  }
}

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL_STATES.has(status);
}
