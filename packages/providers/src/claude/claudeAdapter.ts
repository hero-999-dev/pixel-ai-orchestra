import type { ParsedOutput } from '@orchestra/core';
import { HeadlessCliAdapter, lastJson, lastLines } from '../base/headlessCli.ts';

/**
 * Claude Code: `claude -p "<prompt>" --output-format json` prints
 * {"type":"result","subtype":"success","is_error":false,"result":"...","total_cost_usd":..,"usage":{...}}
 */
export class ClaudeAdapter extends HeadlessCliAdapter {
  parseOutput(raw: string): ParsedOutput {
    const j = lastJson(raw);
    if (j && typeof j === 'object' && (j.type === 'result' || 'result' in j)) {
      const text: string = typeof j.result === 'string' ? j.result : JSON.stringify(j.result ?? '');
      const m = text.match(/SUMMARY:\s*(.+)$/m);
      const units = j.usage ? Math.max(1, Math.round(((j.usage.input_tokens ?? 0) + (j.usage.output_tokens ?? 0)) / 10000)) : 1;
      return {
        summary: m?.[1]?.trim() || lastLines(text, 3),
        answer: text,
        changedFiles: [],
        usageUnits: units,
        failure: j.is_error ? { reason: /limit|quota/i.test(text) ? 'quota_failure' : /login|auth/i.test(text) ? 'authentication_failure' : 'tool_failure', message: lastLines(text, 2) } : undefined,
      };
    }
    return super.parseOutput(raw);
  }
}
