import type { AgentAdapter, ParsedOutput } from '../agents/adapter.ts';
import type { Capability, ContextBundle, HealthStatus, ProviderType, TaskRequest, TaskResult } from '../types/domain.ts';

export type SimulatedStep = TaskResult | ((req: TaskRequest, ctx: ContextBundle) => TaskResult | Promise<TaskResult>);

/**
 * Scriptable adapter used by unit tests and the offline demo. Each call pops the
 * next step; when the script is exhausted the last step repeats. Records every
 * request so tests can assert on prompts/context sizes.
 */
export class SimulatedAdapter implements AgentAdapter {
  readonly type: ProviderType;
  readonly calls: { req: TaskRequest; ctx: ContextBundle }[] = [];
  private script: SimulatedStep[];
  private cancelled = new Set<string>();

  constructor(
    public readonly providerId: string,
    private readonly caps: Capability[],
    script: SimulatedStep[] = [],
    type: ProviderType = 'cli',
    private readonly delayMs = 0,
  ) {
    this.script = [...script];
    this.type = type;
  }

  setScript(script: SimulatedStep[]) {
    this.script = [...script];
  }

  capabilities() {
    return this.caps;
  }

  async healthCheck(): Promise<HealthStatus> {
    return { installed: true, authenticated: true, version: 'simulated' };
  }

  async sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    this.calls.push({ req, ctx });
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (signal.aborted || this.cancelled.has(req.taskId)) {
      return { status: 'failed', summary: 'cancelled', changedFiles: [], failure: { reason: 'user_cancelled' } };
    }
    const step = this.script.length > 1 ? this.script.shift()! : this.script[0];
    if (!step) return { status: 'completed', summary: `${this.providerId} did nothing (empty script)`, changedFiles: [] };
    return typeof step === 'function' ? await step(req, ctx) : { ...step, changedFiles: [...step.changedFiles] };
  }

  async cancelTask(taskId: string) {
    this.cancelled.add(taskId);
  }

  parseOutput(raw: string): ParsedOutput {
    return { summary: raw, changedFiles: [] };
  }
}
