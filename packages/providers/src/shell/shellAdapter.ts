import type { AgentAdapter, Capability, ContextBundle, HealthStatus, ParsedOutput, ProviderDefinition, SessionOptions, TaskRequest, TaskResult, TerminalHandle } from '@orchestra/core';
import { exec, lastLines as _unused } from './util.ts';

export interface ShellAdapterOptions {
  spawnTerminal?: (spec: { command: string; args: string[]; cwd: string; env?: Record<string, string>; cols?: number; rows?: number }) => Promise<TerminalHandle>;
  /** Called before running a command; return false to refuse. Wired to the PermissionEngine by the server. */
  authorize?: (command: string, req: TaskRequest) => Promise<boolean>;
}

/** Local shell: interactive terminal + headless command execution (task description = command). */
export class ShellAdapter implements AgentAdapter {
  readonly providerId: string;
  readonly type = 'local' as const;
  constructor(
    private readonly def: ProviderDefinition,
    private readonly opts: ShellAdapterOptions = {},
  ) {
    this.providerId = def.id;
  }
  capabilities(): Capability[] {
    return ['shell'];
  }
  async healthCheck(): Promise<HealthStatus> {
    return { installed: true, version: this.def.command };
  }
  async startSession(o: SessionOptions): Promise<TerminalHandle> {
    if (!this.opts.spawnTerminal) throw new Error('terminal spawner not wired');
    return this.opts.spawnTerminal({ command: this.def.command!, args: this.def.args ?? [], cwd: o.cwd, env: o.env, cols: o.cols, rows: o.rows });
  }
  async sendTask(req: TaskRequest, _ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    const command = req.description.trim();
    if (this.opts.authorize && !(await this.opts.authorize(command, req))) {
      return { status: 'failed', summary: `command refused by permission engine: ${command}`, changedFiles: [], failure: { reason: 'permission_denied', message: command } };
    }
    const r = await exec({ command, cwd: req.projectPath, shell: true, signal, timeoutMs: 10 * 60 * 1000 });
    const out = (r.stdout + '\n' + r.stderr).trim();
    return r.exitCode === 0
      ? { status: 'completed', summary: `exit 0: ${_unused(out, 2)}`, changedFiles: [], answer: out, usageUnits: 0 }
      : { status: 'failed', summary: `exit ${r.exitCode}: ${_unused(out, 2)}`, changedFiles: [], answer: out, failure: { reason: 'tool_failure', message: _unused(out, 3) }, usageUnits: 0 };
  }
  async cancelTask() {}
  parseOutput(raw: string): ParsedOutput {
    return { summary: raw.slice(0, 200), changedFiles: [] };
  }
}
