import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listConversations } from './conversations.ts';

// Fixtures copy the on-disk layout each CLI used on 2026-10-20 (claude 2.1, codex 0.157, vibe).
async function fakeHome() {
  const home = await mkdtemp(path.join(os.tmpdir(), 'orch-conv-'));
  const work = path.join(home, 'My Work', 'Nebula');
  const other = path.join(home, 'Other');
  return { home, work, other };
}
const at = (iso: string) => new Date(iso);

describe('listConversations', () => {
  it('claude: reads the folder named after the cwd, newest first', async () => {
    const { home, work } = await fakeHome();
    const dir = path.join(home, '.claude', 'projects', path.resolve(work).replace(/[^A-Za-z0-9]/g, '-'));
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'aaa-old.jsonl'), '{}\n');
    await writeFile(path.join(dir, 'bbb-new.jsonl'), '{}\n');
    await writeFile(path.join(dir, 'notes.txt'), 'x');
    await utimes(path.join(dir, 'aaa-old.jsonl'), at('2026-10-01'), at('2026-10-01'));
    const list = await listConversations('claude', work, { home });
    expect(list.map((c) => c.id)).toEqual(['bbb-new', 'aaa-old']);
  });

  it('codex: matches the cwd in session_meta and skips other folders', async () => {
    const { home, work, other } = await fakeHome();
    const dir = path.join(home, '.codex', 'sessions', '2026', '10', '20');
    await mkdir(dir, { recursive: true });
    const meta = (id: string, cwd: string) => JSON.stringify({ timestamp: '2026-10-20T09:49:52.693Z', type: 'session_meta', payload: { creator_user_id: 'user-x', session_id: id, id, timestamp: '2026-10-20T09:04:58.890Z', cwd, base_instructions: 'x'.repeat(40_000) } }) + '\n{"type":"event"}\n';
    await writeFile(path.join(dir, 'rollout-2026-10-20T11-04-58-01a1.jsonl'), meta('55555555-890a', work));
    await writeFile(path.join(dir, 'rollout-2026-10-20T12-00-00-02b2.jsonl'), meta('02b2', other));
    const list = await listConversations('codex', work, { home });
    expect(list.map((c) => c.id)).toEqual(['55555555-890a']);
    expect(list[0].createdAt).toBe(Date.parse('2026-10-20T09:04:58.890Z'));
  });

  it('vibe: matches environment.working_directory in meta.json', async () => {
    const { home, work, other } = await fakeHome();
    const root = path.join(home, '.vibe', 'logs', 'session', 'unified');
    for (const [id, wd] of [['11111111', work], ['22222222', other]] as const) {
      await mkdir(path.join(root, id), { recursive: true });
      await writeFile(path.join(root, id, 'meta.json'), JSON.stringify({ session_id: id, start_time: '2026-10-15T16:00:12.074000+00:00', environment: { working_directory: wd } }));
    }
    const list = await listConversations('vibe', work, { home });
    expect(list.map((c) => c.id)).toEqual(['11111111']);
  });

  it('since drops older conversations; unknown CLIs return nothing', async () => {
    const { home, work } = await fakeHome();
    const dir = path.join(home, '.claude', 'projects', path.resolve(work).replace(/[^A-Za-z0-9]/g, '-'));
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'old.jsonl'), '{}\n');
    await utimes(path.join(dir, 'old.jsonl'), at('2026-10-01'), at('2026-10-01'));
    expect(await listConversations('claude', work, { home, since: Date.parse('2026-10-10') })).toEqual([]);
    expect(await listConversations('agent', work, { home })).toEqual([]);
  });
});
