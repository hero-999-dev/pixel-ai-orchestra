import type { ParsedOutput } from '@orchestra/core';
import { HeadlessCliAdapter, jsonLines, lastLines } from '../base/headlessCli.ts';

/**
 * OpenAI Codex CLI: `codex exec --json "<prompt>"` emits JSONL events such as
 * {"type":"item.completed","item":{"type":"agent_message","text":"..."}} and
 * {"type":"turn.completed","usage":{...}} / {"type":"error","message":"..."}.
 */
export class CodexAdapter extends HeadlessCliAdapter {
  parseOutput(raw: string): ParsedOutput {
    const events = jsonLines(raw);
    if (!events.length) return super.parseOutput(raw);
    const messages: string[] = [];
    const changed = new Set<string>();
    let usage = 0;
    let error: string | undefined;
    for (const e of events) {
      const item = e.item ?? e;
      const t = e.type ?? '';
      if (t === 'item.completed' && item?.type === 'agent_message' && item.text) messages.push(item.text);
      if (t === 'item.completed' && item?.type === 'file_change' && Array.isArray(item.changes)) for (const c of item.changes) if (c.path) changed.add(String(c.path).replace(/\\/g, '/'));
      if (t === 'turn.completed' && e.usage) usage = (e.usage.input_tokens ?? 0) + (e.usage.output_tokens ?? 0);
      if (t === 'error' || t === 'turn.failed') error = e.message ?? e.error?.message ?? 'codex error';
      if (e.msg?.type === 'agent_message' && e.msg.message) messages.push(e.msg.message); // legacy event shape
    }
    const text = messages.join('\n').trim() || lastLines(raw, 3);
    const m = text.match(/SUMMARY:\s*(.+)$/m);
    return {
      summary: m?.[1]?.trim() || lastLines(text, 3),
      answer: text,
      changedFiles: [...changed],
      usageUnits: usage ? Math.max(1, Math.round(usage / 10000)) : 1,
      failure: error ? { reason: /limit|quota|429/i.test(error) ? 'quota_failure' : /auth|login|401/i.test(error) ? 'authentication_failure' : 'tool_failure', message: error } : undefined,
    };
  }
}
