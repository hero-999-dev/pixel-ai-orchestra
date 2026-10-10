import type { Capability, ContextBundle, HealthStatus, ProviderType, TaskRequest, TaskResult } from '../types/domain.ts';

export interface SessionOptions {
  cwd: string;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
  model?: string;
  extraArgs?: string[];
}

/** Handle to an interactive terminal session (PTY or piped process). */
export interface TerminalHandle {
  pid?: number;
  backend: 'pty' | 'pipe';
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(fn: (data: string) => void): () => void;
  onExit(fn: (exitCode: number | null) => void): () => void;
}

export interface ParsedOutput {
  summary: string;
  changedFiles: string[];
  proposedEdits?: TaskResult['proposedEdits'];
  failure?: TaskResult['failure'];
  answer?: string;
  usageUnits?: number;
}

/**
 * The only interface the orchestrator uses to talk to a provider.
 * Provider-specific knowledge (flags, output formats, auth errors) must stay
 * inside implementations in packages/providers.
 */
export interface AgentAdapter {
  readonly providerId: string;
  readonly type: ProviderType;
  capabilities(): Capability[];
  healthCheck(): Promise<HealthStatus>;
  startSession?(opts: SessionOptions): Promise<TerminalHandle>;
  sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult>;
  cancelTask(taskId: string): Promise<void>;
  parseOutput(raw: string): ParsedOutput;
}
