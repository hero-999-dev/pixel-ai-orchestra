import type { AgentAdapter, Capability, ContextBundle, HealthStatus, ParsedOutput, ProposedEdit, ProviderDefinition, TaskRequest, TaskResult } from '@orchestra/core';
import { renderContext, type SecretResolver } from '@orchestra/runtime';

export interface MistralOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const SYSTEM_PROMPT = `You are a QA/test engineer working through an orchestrator. You cannot run commands or edit files directly.
Respond with ONE fenced JSON block and nothing else:
\`\`\`json
{"summary": "<one line>", "edits": [{"path": "tests/example.test.ts", "action": "create|update|delete", "content": "<full file content>"}], "notes": ["<edge case considered>", "..."]}
\`\`\`
Rules: paths are relative to the project root; provide FULL file contents for create/update; prefer editing test files; keep edits minimal; never claim tests passed.`;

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

  async healthCheck(): Promise<HealthStatus> {
    const key = await this.secrets.resolve(this.def.apiKeyName ?? 'MISTRAL_API_KEY');
    return { installed: true, authenticated: !!key, detail: key ? 'API key available' : `set ${this.def.apiKeyName ?? 'MISTRAL_API_KEY'}` };
  }

  async sendTask(req: TaskRequest, ctx: ContextBundle, signal: AbortSignal): Promise<TaskResult> {
    const key = await this.secrets.resolve(this.def.apiKeyName ?? 'MISTRAL_API_KEY');
    if (!key) return { status: 'failed', summary: 'Mistral API key missing', changedFiles: [], failure: { reason: 'authentication_failure', message: `missing ${this.def.apiKeyName ?? 'MISTRAL_API_KEY'}` } };
    const controller = new AbortController();
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 5 * 60 * 1000);
    this.running.set(req.taskId, controller);
    const scope = req.writeScope.length ? `Allowed write paths: ${req.writeScope.join(', ')}` : 'Do not propose edits; answer only.';
    const user = [`# ${req.title}`, req.description, scope, renderContext(ctx)].join('\n\n');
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
