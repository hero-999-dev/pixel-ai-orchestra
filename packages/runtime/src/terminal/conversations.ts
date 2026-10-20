import { open, readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** One saved conversation of an interactive CLI, as found in that CLI's own store. */
export interface Conversation {
  id: string;
  createdAt: number;
  updatedAt: number;
}

export interface ConversationStoreOptions {
  /** Home folder the CLI stores live under (tests point this at a temp folder). */
  home?: string;
  /** Ignore conversations not touched since this time (keeps the Codex day-folder scan short). */
  since?: number;
}

const samePath = (a: string, b: string) => {
  const norm = (p: string) => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

async function times(file: string): Promise<{ createdAt: number; updatedAt: number } | undefined> {
  try {
    const s = await stat(file);
    return { createdAt: s.birthtimeMs || s.ctimeMs, updatedAt: s.mtimeMs };
  } catch {
    return undefined;
  }
}

async function firstLine(file: string, max = 64 * 1024): Promise<string> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(max);
    const { bytesRead } = await fh.read(buf, 0, max, 0);
    const text = buf.subarray(0, bytesRead).toString('utf8');
    const nl = text.indexOf('\n');
    return nl === -1 ? text : text.slice(0, nl);
  } finally {
    await fh.close();
  }
}

/** Claude Code: ~/.claude/projects/<cwd with every non-alphanumeric char as "-">/<id>.jsonl */
async function claude(cwd: string, home: string): Promise<Conversation[]> {
  const root = process.env.CLAUDE_CONFIG_DIR && home === os.homedir() ? process.env.CLAUDE_CONFIG_DIR : path.join(home, '.claude');
  const dir = path.join(root, 'projects', path.resolve(cwd).replace(/[^A-Za-z0-9]/g, '-'));
  const names = await readdir(dir).catch(() => [] as string[]);
  const out: Conversation[] = [];
  for (const name of names) {
    if (!name.endsWith('.jsonl')) continue;
    const t = await times(path.join(dir, name));
    if (t) out.push({ id: name.slice(0, -'.jsonl'.length), ...t });
  }
  return out;
}

/** Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl; the first line is session_meta with id + cwd. */
async function codex(cwd: string, home: string, since: number): Promise<Conversation[]> {
  const root = path.join(process.env.CODEX_HOME && home === os.homedir() ? process.env.CODEX_HOME : path.join(home, '.codex'), 'sessions');
  const out: Conversation[] = [];
  const ls = (dir: string) => readdir(dir).catch(() => [] as string[]);
  for (const y of await ls(root))
    for (const m of await ls(path.join(root, y)))
      for (const d of await ls(path.join(root, y, m))) {
        const dir = path.join(root, y, m, d);
        for (const name of await ls(dir)) {
          if (!name.startsWith('rollout-') || !name.endsWith('.jsonl')) continue;
          const file = path.join(dir, name);
          const ts = await times(file);
          if (!ts || ts.updatedAt < since) continue;
          // The session_meta line can be long (it may carry instructions); id + cwd come first, so read them by pattern.
          const head = await firstLine(file, 16 * 1024).catch(() => '');
          if (!head.includes('"session_meta"')) continue;
          const id = /"id":"([A-Za-z0-9._-]+)"/.exec(head)?.[1];
          const rawCwd = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(head)?.[1];
          if (!id || rawCwd === undefined) continue;
          let folder: string;
          try {
            folder = JSON.parse(`"${rawCwd}"`);
          } catch {
            continue;
          }
          if (!samePath(folder, cwd)) continue;
          const started = Date.parse(/"timestamp":"([^"]+)"/.exec(head.slice(head.indexOf('"payload"')))?.[1] ?? '');
          out.push({ id, createdAt: Number.isFinite(started) ? started : ts.createdAt, updatedAt: ts.updatedAt });
        }
      }
  return out;
}

/** Mistral Vibe: ~/.vibe/logs/session/unified/<id>/meta.json with environment.working_directory. */
async function vibe(cwd: string, home: string): Promise<Conversation[]> {
  const root = path.join(process.env.VIBE_HOME && home === os.homedir() ? process.env.VIBE_HOME : path.join(home, '.vibe'), 'logs', 'session', 'unified');
  const names = await readdir(root).catch(() => [] as string[]);
  const out: Conversation[] = [];
  for (const name of names) {
    const dir = path.join(root, name);
    try {
      const meta = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8'));
      const wd = meta?.environment?.working_directory ?? meta?.origin_directory;
      if (!wd || !samePath(wd, cwd)) continue;
      const d = await times(dir);
      const m = await times(path.join(dir, 'meta.json'));
      const started = Date.parse(meta.start_time ?? '');
      out.push({
        id: String(meta.session_id ?? name),
        createdAt: Number.isFinite(started) ? started : (d?.createdAt ?? 0),
        updatedAt: Math.max(d?.updatedAt ?? 0, m?.updatedAt ?? 0),
      });
    } catch {
      /* not a session folder */
    }
  }
  return out;
}

/**
 * Conversations a CLI saved for folder `cwd`, newest first. Only CLIs whose store layout is known
 * (claude, codex, vibe) are read; any other CLI returns an empty list.
 */
export async function listConversations(cli: string, cwd: string, opts: ConversationStoreOptions = {}): Promise<Conversation[]> {
  const home = opts.home ?? os.homedir();
  const since = opts.since ?? 0;
  const found = cli === 'claude' ? await claude(cwd, home) : cli === 'codex' ? await codex(cwd, home, since) : cli === 'vibe' ? await vibe(cwd, home) : [];
  return found.filter((c) => c.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt);
}
