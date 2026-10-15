import { withBypass, type AgentAdapter, type Capability, type ContextBundle, type HealthStatus, type ParsedOutput, type ProposedEdit, type ProviderDefinition, type TaskRequest, type TaskResult } from '@orchestra/core';
import { detectVersion, exec, GitService, renderContext, which, type SecretResolver } from '@orchestra/runtime';
import { classifyText, lastLines } from '../base/headlessCli.ts';

export interface MistralOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Agent mode (bypass permissions): assistant turns Vibe may take. */
  maxAgentTurns?: number;
  git?: GitService;
}

const SYSTEM_PROMPT = `You are a QA/test engineer working through an orchestrator. You cannot run commands or edit files directly.
Respond with ONE fenced JSON block and nothing else:
\`\`\`json
{"summary": "<one line>", "edits": [{"path": "tests/example.test.ts", "action": "create|update|delete", "content": "<full file content>"}], "notes": ["<edge case considered>", "..."]}
\`\`\`
Rules: paths are relative to the project root; provide FULL file contents for create/update; prefer editing test files; keep edits minimal; never claim tests passed.`;

const AGENT_PROMPT = `You are a QA/test engineer working inside the project folder through an orchestrator, with tools: you can read files, edit files and run commands.
Do the test task below yourself: read the code, write or fix tests, run the test command and read its output.
Change production code only for a clear one-line bug a test exposes, and say so.
Finish with your test report (what you tested, the commands you ran and their results, failures and their cause, what you could not test), then one line starting with "SUMMARY:".
The orchestrator re-runs the real test command afterwards, so report results exactly as you saw them.`;

/**
 * Mistral via HTTP chat completions. API-only providers cannot touch the
 * filesystem, so the model returns proposed edits that the orchestrator applies
 * under permission control. Usage units ≈ tokens/1000.
 */
export class MistralAdapter implements AgentAdapter {
  readonly providerId: string;
  readonly type = 'api' as const;
  private running = new Map<string, AbortController>();

  constructor(
    private readonly def: ProviderDefinition,
    private readonly secrets: SecretResolver,
    private readonly opts: MistralOptions = {},
  ) {
    this.providerId = def.id;
  }

  capabilities(): Capability[] {
    return this.def.capabilities;
  }

  /** The Mistral Vibe CLI keeps its own login, so a missing MISTRAL_API_KEY is not "unauthenticated" when it is installed. */
  private async vibePath(): Promise<string | null> {
    return this.def.command ? which(this.def.command) : null;
  }

  async healthCheck(): Promise<HealthStatus> {
    const key = await this.secrets.resolve(this.def.apiKeyName ?? 'MISTRAL_API_KEY');
    if (key) return { installed: true, authenticated: true, detail: 'API key available' };
    const vibe = await this.vibePath();
    if (vibe) return { installed: true, authenticated: true, version: await detectVersion(this.def.command!), detail: `Mistral Vibe CLI (${vibe})` };
    return { installed: true, authenticated: false, detail: `set ${this.def.apiKeyName ?? 'MISTRAL_API_KEY'} or install the Mistral Vibe CLI` };
  }

  async sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    // Bypass on: Vibe works in the folder with its tools and approves them itself.
    if (req.bypassPermissions && (await this.vibePath())) return this.sendViaVibeAgent(req, ctx, signal);
    const key = await this.secrets.resolve(this.def.apiKeyName ?? 'MISTRAL_API_KEY');
    const scope = req.writeScope.length ? `Allowed write paths: ${req.writeScope.join(', ')}` : 'Do not propose edits; answer only.';
    const user = [`# ${req.title}`, req.description, scope, renderContext(ctx)].join('\n\n');
    if (!key) {
      if (await this.vibePath()) return this.sendViaVibe(req, user, signal);
      return { status: 'failed', summary: 'Mistral API key missing', changedFiles: [], failure: { reason: 'authentication_failure', message: `missing ${this.def.apiKeyName ?? 'MISTRAL_API_KEY'} and no Mistral Vibe CLI (${this.def.command ?? 'vibe'}) on PATH` } };
    }
    const controller = new AbortController();
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 5 * 60 * 1000);
    this.running.set(req.taskId, controller);
    try {
      const f = this.opts.fetchImpl ?? fetch;
      const res = await f(`${this.opts.baseUrl ?? 'https://api.mistral.ai'}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: req.model ?? this.def.model ?? 'devstral-medium-latest', temperature: 0.2, messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: user }] }),
        signal: controller.signal,
      });
      const bodyText = await res.text();
      if (res.status === 401 || res.status === 403) return { status: 'failed', summary: 'Mistral auth failed', changedFiles: [], failure: { reason: 'authentication_failure', message: bodyText.slice(0, 300) } };
      if (res.status === 429 || res.status === 402) return { status: 'failed', summary: 'Mistral quota/rate limit', changedFiles: [], failure: { reason: 'quota_failure', message: bodyText.slice(0, 300) } };
      if (!res.ok) return { status: 'failed', summary: `Mistral HTTP ${res.status}`, changedFiles: [], failure: { reason: 'tool_failure', message: bodyText.slice(0, 300) } };
      const j = JSON.parse(bodyText);
      const content: string = j.choices?.[0]?.message?.content ?? '';
      const parsed = this.parseOutput(content);
      const units = Math.max(1, Math.round(((j.usage?.prompt_tokens ?? 0) + (j.usage?.completion_tokens ?? 0)) / 1000));
      if (parsed.failure) return { status: 'failed', summary: parsed.summary, changedFiles: [], failure: parsed.failure, raw: content };
      return { status: 'completed', summary: parsed.summary, changedFiles: [], proposedEdits: parsed.proposedEdits, answer: parsed.answer, usageUnits: units, raw: content };
    } catch (err) {
      const aborted = controller.signal.aborted;
      return { status: 'failed', summary: aborted ? 'cancelled/timeout' : (err as Error).message, changedFiles: [], failure: { reason: aborted ? (signal.aborted ? 'user_cancelled' : 'timeout') : 'tool_failure', message: (err as Error).message } };
    } finally {
      clearTimeout(timer);
      this.running.delete(req.taskId);
    }
  }

  /**
   * Headless Vibe run with every tool disabled, so the model still only proposes
   * edits and the orchestrator applies them under permission control.
   */
  private async sendViaVibe(req: TaskRequest, user: string, signal: AbortSignal): Promise<TaskResult> {
    const controller = new AbortController();
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    this.running.set(req.taskId, controller);
    try {
      const r = await exec({
        command: this.def.command!,
        args: ['-p', '--output', 'text', '--max-turns', '1', '--enabled-tools', '__none__'],
        cwd: req.projectPath,
        env: this.def.env,
        stdin: `${SYSTEM_PROMPT}\n\n${user}`,
        timeoutMs: this.opts.timeoutMs ?? 5 * 60 * 1000,
        signal: controller.signal,
        maxOutputChars: 1_000_000,
      });
      const content = r.stdout.trim();
      if (r.aborted) return { status: 'failed', summary: 'cancelled', changedFiles: [], failure: { reason: 'user_cancelled', message: 'cancelled' } };
      if (r.timedOut) return { status: 'failed', summary: 'Mistral Vibe timed out', changedFiles: [], failure: { reason: 'timeout', message: 'Vibe CLI timed out' } };
      const errText = `${r.stderr}\n${r.exitCode !== 0 ? content : ''}`;
      const textFailure = classifyText(errText);
      if (textFailure) return { status: 'failed', summary: `Mistral Vibe: ${lastLines(errText, 2)}`, changedFiles: [], failure: { reason: textFailure, message: lastLines(errText, 2) }, raw: content };
      if (r.exitCode !== 0 || !content) return { status: 'failed', summary: `Mistral Vibe exit code ${r.exitCode}`, changedFiles: [], failure: { reason: 'process_crash', message: lastLines(errText || content, 2) }, raw: content };
      const parsed = this.parseOutput(content);
      if (parsed.failure) return { status: 'failed', summary: parsed.summary, changedFiles: [], failure: parsed.failure, raw: content };
      return { status: 'completed', summary: parsed.summary, changedFiles: [], proposedEdits: parsed.proposedEdits, answer: parsed.answer, usageUnits: Math.max(1, Math.round(content.length / 4000)), raw: content };
    } finally {
      this.running.delete(req.taskId);
    }
  }

  /**
   * Headless Vibe with its tools on and every tool call auto-approved: it edits
   * and runs tests itself. Changed files come from git, like the other CLIs.
   */
  private async sendViaVibeAgent(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    const controller = new AbortController();
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    this.running.set(req.taskId, controller);
    const git = this.opts.git ?? new GitService();
    const isRepo = await git.isRepo(req.projectPath);
    const before = isRepo ? new Set(await git.changedFiles(req.projectPath)) : new Set<string>();
    const scope = req.writeScope.length ? `Keep your edits to these paths where you can: ${req.writeScope.join(', ')}.` : 'Do NOT modify any files; answer only.';
    const prompt = [AGENT_PROMPT, `# ${req.title}`, req.description, scope, renderContext(ctx)].join('\n\n');
    try {
      const r = await exec({
        command: this.def.command!,
        args: withBypass(['-p', '--output', 'text', '--max-turns', String(this.opts.maxAgentTurns ?? 60)], this.def, 'headless'),
        cwd: req.projectPath,
        env: this.def.env,
        stdin: prompt,
        timeoutMs: this.opts.timeoutMs ?? 30 * 60 * 1000,
        signal: controller.signal,
        maxOutputChars: 1_000_000,
      });
      const content = r.stdout.trim();
      const after = isRepo ? await git.changedFiles(req.projectPath) : [];
      const changedFiles = after.filter((f) => !before.has(f));
      if (r.aborted) return { status: 'failed', summary: 'cancelled', changedFiles, failure: { reason: 'user_cancelled', message: 'cancelled' } };
      if (r.timedOut) return { status: 'failed', summary: 'Mistral Vibe timed out', changedFiles, failure: { reason: 'timeout', message: 'Vibe CLI timed out' }, raw: content };
      const errText = `${r.stderr}\n${r.exitCode !== 0 ? content : ''}`;
      const textFailure = classifyText(errText);
      if (textFailure) return { status: 'failed', summary: `Mistral Vibe: ${lastLines(errText, 2)}`, changedFiles, failure: { reason: textFailure, message: lastLines(errText, 2) }, raw: content };
      if (r.exitCode !== 0 || !content) return { status: 'failed', summary: `Mistral Vibe exit code ${r.exitCode}`, changedFiles, failure: { reason: 'process_crash', message: lastLines(errText || content, 2) }, raw: content };
      const m = content.match(/SUMMARY:\s*(.+)$/m);
      return { status: 'completed', summary: m?.[1]?.trim() || lastLines(content, 3), changedFiles, answer: content, usageUnits: Math.max(1, Math.round(content.length / 4000)), raw: content };
    } finally {
      this.running.delete(req.taskId);
    }
  }

  async cancelTask(taskId: string) {
    this.running.get(taskId)?.abort();
  }

  parseOutput(raw: string): ParsedOutput {
    const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    const candidate = fence?.[1] ?? raw.match(/\{[\s\S]*\}/)?.[0];
    if (!candidate) return { summary: raw.slice(0, 300), changedFiles: [], answer: raw };
    try {
      const j = JSON.parse(candidate);
      const edits: ProposedEdit[] = Array.isArray(j.edits)
        ? j.edits.filter((e: any) => e && typeof e.path === 'string').map((e: any) => ({ path: e.path, action: e.action === 'delete' ? 'delete' : e.action === 'update' ? 'update' : 'create', content: String(e.content ?? '') }))
        : [];
      const notes = Array.isArray(j.notes) ? j.notes.map(String) : [];
      return { summary: String(j.summary ?? 'no summary') + (notes.length ? ` (${notes.length} notes)` : ''), changedFiles: [], proposedEdits: edits, answer: j.answer ?? j.summary ?? raw };
    } catch {
      return { summary: 'malformed JSON from Mistral', changedFiles: [], answer: raw, failure: { reason: 'malformed_output', message: raw.slice(0, 200) } };
    }
  }
}
