import type { ParsedOutput } from '@orchestra/core';
import { HeadlessCliAdapter, jsonLines, lastJson, lastLines } from '../base/headlessCli.ts';

/**
 * Cursor CLI (`agent` / `cursor-agent`). Both Composer and Grok use this adapter
 * with different `--model` values; they are separate ProviderDefinitions that
 * share the `cursor` quota pool. `agent -p --output-format json` prints a
 * result object; stream-json prints JSONL with assistant messages.
 */
export class CursorAdapter extends HeadlessCliAdapter {
  parseOutput(raw: string): ParsedOutput {
    const events = jsonLines(raw);
    const j = events.length > 1 ? undefined : lastJson(raw);
    let text = '';
    let isError = false;
    if (j && typeof j === 'object' && 'result' in j) {
      text = typeof j.result === 'string' ? j.result : JSON.stringify(j.result);
      isError = !!j.is_error;
    } else {
      const parts: string[] = [];
      for (const e of events) {
        if (e.type === 'assistant' && e.message?.content) {
          for (const c of e.message.content) if (c.type === 'text' && c.text) parts.push(c.text);
        }
        if (e.type === 'result' && typeof e.result === 'string') parts.push(e.result);
        if (e.type === 'error') isError = true;
      }
      text = parts.join('\n');
    }
    if (!text) return super.parseOutput(raw);
    const m = text.match(/SUMMARY:\s*(.+)$/m);
    return {
      summary: m?.[1]?.trim() || lastLines(text, 3),
      answer: text,
      changedFiles: [],
      usageUnits: 1,
      failure: isError ? { reason: /limit|quota|usage/i.test(text) ? 'quota_failure' : /login|auth/i.test(text) ? 'authentication_failure' : 'tool_failure', message: lastLines(text, 2) } : undefined,
    };
  }
}
