import { withBypass, type AgentAdapter, type Capability, type ContextBundle, type HealthStatus, type ParsedOutput, type ProviderDefinition, type SessionOptions, type TaskRequest, type TaskResult, type TerminalHandle, type AgentFailureReason } from '@orchestra/core';
import { detectVersion, exec, GitService, renderContext, which } from '@orchestra/runtime';

export interface HeadlessCliOptions {
  timeoutMs?: number;
  /** Used by startSession; injected by the server so adapters stay free of PTY code. */
  spawnTerminal?: (spec: { command: string; args: string[]; cwd: string; env?: Record<string, string>; cols?: number; rows?: number }) => Promise<TerminalHandle>;
  git?: GitService;
}

/**
 * Generic adapter for any CLI that supports a non-interactive "print" mode.
 * Subclasses override parseOutput() for provider-specific JSON. Changed files
 * are detected from the real working tree (git status before/after), never
 * from the model's claims.
 */
export class HeadlessCliAdapter implements AgentAdapter {
  readonly providerId: string;
  readonly type: 'cli' | 'api' | 'local';
  protected readonly git: GitService;
  private running = new Map<string, AbortController>();

  constructor(
    protected readonly def: ProviderDefinition,
    protected readonly opts: HeadlessCliOptions = {},
  ) {
    this.providerId = def.id;
    this.type = def.type;
    this.git = opts.git ?? new GitService();
  }

  capabilities(): Capability[] {
    return this.def.capabilities;
  }

  async healthCheck(): Promise<HealthStatus> {
    if (!this.def.command) return { installed: false, detail: 'no command configured' };
    const p = await which(this.def.command);
    if (!p) return { installed: false, detail: `${this.def.command} not found on PATH` };
    const version = await detectVersion(this.def.command);
    return { installed: true, version, detail: p };
  }

  async startSession(o: SessionOptions): Promise<TerminalHandle> {
    if (!this.opts.spawnTerminal) throw new Error('interactive sessions not wired for this adapter');
    if (!this.def.command) throw new Error(`provider ${this.def.id} has no command`);
    return this.opts.spawnTerminal({ command: this.def.command, args: [...(this.def.args ?? []), ...(o.extraArgs ?? [])], cwd: o.cwd, env: { ...(this.def.env ?? {}), ...(o.env ?? {}) }, cols: o.cols, rows: o.rows });
  }

  /** Build the single prompt string sent to the CLI. */
  protected buildPrompt(req: TaskRequest, ctx: ContextBundle): string {
    const scope = req.writeScope.length ? `You may modify only these paths: ${req.writeScope.join(', ')}.` : 'Do NOT modify any files; answer only.';
    return [`# Task: ${req.title}`, req.description, scope, 'When finished, end with a short summary line starting with "SUMMARY:".', renderContext(ctx)].filter(Boolean).join('\n\n');
  }

  protected headlessArgs(req: TaskRequest, prompt: string): { args: string[]; stdin?: string } {
    const h = this.def.headless ?? { promptVia: 'arg' as const };
    const own = [...(this.def.args ?? []), ...(h.args ?? [])];
    const base = req.bypassPermissions ? withBypass(own, this.def, 'headless') : own;
    const model = req.model ?? this.def.model;
    if (model && !base.includes('--model')) base.push('--model', model);
    return h.promptVia === 'stdin' ? { args: base, stdin: prompt } : { args: [...base, prompt] };
  }

  async sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    if (!this.def.command) return { status: 'failed', summary: 'no command', changedFiles: [], failure: { reason: 'tool_failure', message: 'provider has no command' } };
    const controller = new AbortController();
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    this.running.set(req.taskId, controller);
    const isRepo = await this.git.isRepo(req.projectPath);
    const before = isRepo ? new Set(await this.git.changedFiles(req.projectPath)) : new Set<string>();
    const prompt = this.buildPrompt(req, ctx);
    const { args, stdin } = this.headlessArgs(req, prompt);
    try {
      const r = await exec({ command: this.def.command, args, cwd: req.projectPath, env: this.def.env, stdin, timeoutMs: this.opts.timeoutMs ?? 15 * 60 * 1000, signal: controller.signal, maxOutputChars: 1_000_000 });
      const raw = r.stdout || r.stderr;
      const parsed = this.parseOutput(raw);
      const after = isRepo ? await this.git.changedFiles(req.projectPath) : [];
      const changedFiles = [...new Set([...after.filter((f) => !before.has(f)), ...parsed.changedFiles])];
      // A file that was already dirty may also have been touched; include files mentioned by the agent that are dirty now.
      const failure = this.classifyFailure(r.exitCode, r.timedOut, r.aborted, raw + '\n' + r.stderr, parsed);
      if (failure) return { status: 'failed', summary: parsed.summary || failure.message || 'failed', changedFiles, failure, raw: truncate(raw) };
      return { status: 'completed', summary: parsed.summary || 'done', changedFiles, answer: parsed.answer ?? parsed.summary, usageUnits: parsed.usageUnits ?? 1, raw: truncate(raw) };
    } finally {
      this.running.delete(req.taskId);
    }
  }

  async cancelTask(taskId: string) {
    this.running.get(taskId)?.abort();
  }

  parseOutput(raw: string): ParsedOutput {
    const text = raw.trim();
    const m = text.match(/SUMMARY:\s*(.+)$/m);
    return { summary: m?.[1]?.trim() || lastLines(text, 3), changedFiles: [], answer: text };
  }

  protected classifyFailure(exitCode: number | null, timedOut: boolean, aborted: boolean, text: string, parsed: ParsedOutput): TaskResult['failure'] | undefined {
    if (parsed.failure) return parsed.failure;
    if (aborted) return { reason: 'user_cancelled', message: 'cancelled' };
    if (timedOut) return { reason: 'timeout', message: 'CLI timed out' };
    const reason = classifyText(text);
    if (reason) return { reason, message: lastLines(text, 2) };
    if (exitCode !== 0) return { reason: 'process_crash', message: `exit code ${exitCode}: ${lastLines(text, 2)}` };
    return undefined;
  }
}

export function classifyText(text: string): AgentFailureReason | undefined {
  if (/rate.?limit|quota|usage limit|too many requests|\b429\b|insufficient_quota|out of credits/i.test(text)) return 'quota_failure';
  if (/not logged in|unauthori[sz]ed|authentication|invalid api key|\b401\b|please (run )?login|login required/i.test(text)) return 'authentication_failure';
  return undefined;
}

export function lastLines(s: string, n: number) {
  const lines = s.trim().split(/\r?\n/).filter(Boolean);
  return lines.slice(-n).join(' ').slice(0, 400);
}

export function truncate(s: string, n = 20000) {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

/** Extract the last complete JSON object/array from mixed output. */
export function lastJson(raw: string): any | undefined {
  const lines = raw.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l.startsWith('{') && !l.startsWith('[')) continue;
    try {
      return JSON.parse(l);
    } catch {
      /* continue */
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function jsonLines(raw: string): any[] {
  const out: any[] = [];
  for (const l of raw.split(/\r?\n/)) {
    const t = l.trim();
    if (!t.startsWith('{')) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* skip */
    }
  }
  return out;
}
