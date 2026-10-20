import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultWorkspaceConfig, DEFAULT_PROVIDERS } from '@orchestra/core';
import { App } from './app.ts';

const waitFor = async (predicate: () => boolean, ms = 8000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};

// A stand-in "vibe" CLI: records its arguments and stays open like an interactive session.
function fakeVibe(dir: string): string {
  writeFileSync(path.join(dir, 'fake.mjs'), `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(path.join(dir, 'args.txt'))}, JSON.stringify(process.argv.slice(2)) + '\\n');\nsetTimeout(() => {}, 8000);\n`);
  if (process.platform === 'win32') {
    writeFileSync(path.join(dir, 'vibe.cmd'), `@node "%~dp0fake.mjs" %*\r\n`);
    return path.join(dir, 'vibe.cmd');
  }
  writeFileSync(path.join(dir, 'vibe'), `#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n`);
  chmodSync(path.join(dir, 'vibe'), 0o755);
  return path.join(dir, 'vibe');
}

function saveVibeConversation(home: string, id: string, cwd: string, start: Date) {
  const dir = path.join(home, '.vibe', 'logs', 'session', 'unified', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ session_id: id, start_time: start.toISOString(), environment: { working_directory: cwd } }));
}

describe('resuming CLI boxes', () => {
  let app: App;
  let tmp: string;
  let home: string;
  let work: string;
  let bin: string;

  beforeAll(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'orchestra-resume-'));
    home = path.join(tmp, 'home');
    work = path.join(tmp, 'work');
    bin = path.join(tmp, 'bin');
    for (const d of [home, work, bin]) mkdirSync(d, { recursive: true });
    const command = fakeVibe(bin);
    app = new App({
      config: defaultWorkspaceConfig({
        id: 'resume-test',
        name: 'resume test',
        projects: [{ id: 'w', name: 'work', path: work, commands: {} }],
        providers: { ...DEFAULT_PROVIDERS, mistral: { ...DEFAULT_PROVIDERS.mistral, command } },
      }),
      dbFile: path.join(tmp, 'orchestra.sqlite'),
      watchIntervalMs: 0,
      conversationHome: home,
    });
  });

  afterAll(async () => {
    app.close();
    // On Windows the fake CLI outlives its killed box until its own timer ends and holds the folder until then.
    for (let i = 0; i < 60; i++) {
      try {
        rmSync(tmp, { recursive: true, force: true });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }, 20_000);

  const args = () => (existsSync(path.join(bin, 'args.txt')) ? readFileSync(path.join(bin, 'args.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []);

  it('links a new box to the conversation its CLI saves, and only that box', async () => {
    saveVibeConversation(home, 'old-one', work, new Date(Date.now() - 3600_000)); // from before the boxes started
    const a = await app.startSession({ projectId: 'w', agentId: 'tester' });
    const b = await app.startSession({ projectId: 'w', agentId: 'tester' });
    // the second box gets the first prompt, so the first conversation saved belongs to it
    app.input(b.id, 'hello\r');
    saveVibeConversation(home, 'conv-b', work, new Date());
    await app.findConversations();
    expect(app.sessions.list().find((s) => s.id === b.id)?.conversationId).toBe('conv-b');
    expect(app.sessions.list().find((s) => s.id === a.id)?.conversationId).toBeUndefined();
    app.input(a.id, 'hi\r');
    saveVibeConversation(home, 'conv-a', work, new Date(Date.now() + 10));
    await app.findConversations();
    expect(app.sessions.list().find((s) => s.id === a.id)?.conversationId).toBe('conv-a');
    app.sessions.remove(a.id);
    app.sessions.remove(b.id);
  });

  it('resume with an id passes the CLI flag; "latest" skips conversations open in another box', async () => {
    const byId = await app.startSession({ projectId: 'w', agentId: 'tester', resume: 'conv-a' });
    expect(byId.conversationId).toBe('conv-a');
    expect(await waitFor(() => args().some((a) => a.join(' ') === '--resume conv-a'))).toBe(true);
    // conv-a is open now, so the latest one left is conv-b
    const latest = await app.startSession({ projectId: 'w', agentId: 'tester', resume: 'latest' });
    expect(latest.conversationId).toBe('conv-b');
    expect(await waitFor(() => args().some((a) => a.join(' ') === '--resume conv-b'))).toBe(true);
    app.sessions.remove(byId.id);
    app.sessions.remove(latest.id);
  });
});
