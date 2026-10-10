import { describe, expect, it } from 'vitest';
import { DEFAULT_PROVIDERS } from '@orchestra/core';
import { SecretResolver } from '@orchestra/runtime';
import { ClaudeAdapter } from './claude/claudeAdapter.ts';
import { CodexAdapter } from './codex/codexAdapter.ts';
import { CursorAdapter } from './cursor/cursorAdapter.ts';
import { MistralAdapter } from './mistral/mistralAdapter.ts';
import { classifyText } from './base/headlessCli.ts';

describe('provider output parsing (fixtures, no real calls)', () => {
  it('claude json result', () => {
    const a = new ClaudeAdapter(DEFAULT_PROVIDERS.claude);
    const p = a.parseOutput('{"type":"result","subtype":"success","is_error":false,"result":"Added tests.\\nSUMMARY: wrote 3 tests","usage":{"input_tokens":20000,"output_tokens":5000}}');
    expect(p.summary).toBe('wrote 3 tests');
    expect(p.usageUnits).toBe(3);
    expect(p.failure).toBeUndefined();
  });

  it('codex jsonl events incl. file changes and errors', () => {
    const a = new CodexAdapter(DEFAULT_PROVIDERS.codex);
    const raw = [
      '{"type":"thread.started","thread_id":"x"}',
      '{"type":"item.completed","item":{"type":"file_change","changes":[{"path":"src\\\\a.ts","kind":"update"}]}}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"Done.\\nSUMMARY: implemented a"}}',
      '{"type":"turn.completed","usage":{"input_tokens":1000,"output_tokens":100}}',
    ].join('\n');
    const p = a.parseOutput(raw);
    expect(p.summary).toBe('implemented a');
    expect(p.changedFiles).toEqual(['src/a.ts']);
    const e = a.parseOutput('{"type":"error","message":"Rate limit exceeded (429)"}');
    expect(e.failure?.reason).toBe('quota_failure');
  });

  it('cursor agent json + stream-json', () => {
    const a = new CursorAdapter(DEFAULT_PROVIDERS.composer);
    expect(a.parseOutput('{"type":"result","is_error":false,"result":"SUMMARY: fixed fixture"}').summary).toBe('fixed fixture');
    const s = a.parseOutput('{"type":"assistant","message":{"content":[{"type":"text","text":"Looking..."}]}}\n{"type":"result","result":"SUMMARY: ok"}');
    expect(s.summary).toBe('ok');
    expect(s.answer).toContain('Looking');
  });

  it('mistral returns proposed edits and rejects malformed output', async () => {
    const a = new MistralAdapter(DEFAULT_PROVIDERS.mistral, new SecretResolver());
    const p = a.parseOutput('Here you go:\n```json\n{"summary":"2 tests","edits":[{"path":"tests/x.test.ts","action":"create","content":"it()"}],"notes":["empty input"]}\n```');
    expect(p.proposedEdits).toHaveLength(1);
    expect(p.summary).toContain('2 tests');
    expect(a.parseOutput('```json\n{oops\n```').failure?.reason).toBe('malformed_output');
  });

  it('mistral HTTP: 429 -> quota_failure, 200 -> edits (mocked fetch)', async () => {
    process.env.MISTRAL_API_KEY = 'test';
    const mk = (status: number, body: any) => new MistralAdapter(DEFAULT_PROVIDERS.mistral, new SecretResolver(), { fetchImpl: (async () => new Response(JSON.stringify(body), { status })) as any });
    const req = { taskId: 't', kind: 'generate_tests' as const, title: 'x', description: 'd', projectPath: '.', projectId: 'p', attempt: 1, writeScope: ['tests/**'] };
    const ctx = { projectId: 'p', changedFiles: [], nearbyTests: [], approxChars: 0 };
    const r429 = await mk(429, { message: 'slow down' }).sendTask(req, ctx, new AbortController().signal);
    expect(r429.failure?.reason).toBe('quota_failure');
    const ok = await mk(200, { choices: [{ message: { content: '```json\n{"summary":"s","edits":[{"path":"tests/a.test.ts","action":"create","content":"x"}]}\n```' } }], usage: { prompt_tokens: 1500, completion_tokens: 500 } }).sendTask(req, ctx, new AbortController().signal);
    expect(ok.status).toBe('completed');
    expect(ok.proposedEdits?.[0].path).toBe('tests/a.test.ts');
    expect(ok.usageUnits).toBe(2);
    delete process.env.MISTRAL_API_KEY;
  });

  it('classifies auth/quota text', () => {
    expect(classifyText('Error: You are not logged in. Run `claude login`')).toBe('authentication_failure');
    expect(classifyText('usage limit reached, resets at 5pm')).toBe('quota_failure');
    expect(classifyText('all good')).toBeUndefined();
  });
});
