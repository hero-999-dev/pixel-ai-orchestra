import { exec } from '../process/exec.ts';

export interface GitStatusEntry {
  path: string;
  status: string; // e.g. ' M', '??', 'A '
}

export class GitService {
  async isRepo(cwd: string): Promise<boolean> {
    const r = await exec({ command: 'git', args: ['rev-parse', '--is-inside-work-tree'], cwd, timeoutMs: 10000 });
    return r.exitCode === 0 && r.stdout.trim() === 'true';
  }

  async branch(cwd: string): Promise<string | undefined> {
    const r = await exec({ command: 'git', args: ['rev-parse', '--abbrev-ref', 'HEAD'], cwd, timeoutMs: 10000 });
    return r.exitCode === 0 ? r.stdout.trim() : undefined;
  }

  /** Path of `cwd` relative to the repo root (e.g. "apps/api/"), '' at the root. */
  async prefix(cwd: string): Promise<string> {
    const r = await exec({ command: 'git', args: ['rev-parse', '--show-prefix'], cwd, timeoutMs: 10000 });
    return r.exitCode === 0 ? r.stdout.trim().replace(/\\/g, '/') : '';
  }

  /** Status entries scoped to `cwd` (porcelain paths are repo-root relative; we re-base them onto cwd). */
  async status(cwd: string): Promise<GitStatusEntry[]> {
    const [r, prefix] = await Promise.all([exec({ command: 'git', args: ['status', '--porcelain=v1', '--untracked-files=all', '--', '.'], cwd, timeoutMs: 20000 }), this.prefix(cwd)]);
    if (r.exitCode !== 0) return [];
    const rebase = (p: string) => (prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p);
    return r.stdout
      .split(/\r?\n/)
      .filter((l) => l.length > 3)
      .map((l) => {
        const raw = l.slice(3).trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
        const path = raw.includes(' -> ') ? raw.split(' -> ').map(rebase).join(' -> ') : rebase(raw);
        return { status: l.slice(0, 2), path };
      })
      .filter((e) => !prefix || !e.path.startsWith('../'));
  }

  /** Working-tree changes (staged + unstaged + untracked), paths relative to repo root. */
  async changedFiles(cwd: string): Promise<string[]> {
    const entries = await this.status(cwd);
    return [...new Set(entries.map((e) => (e.path.includes(' -> ') ? e.path.split(' -> ')[1] : e.path)))];
  }

  /** Unified diff of working tree vs HEAD, plus untracked files shown as new-file diffs. */
  async diff(cwd: string, opts: { maxChars?: number; paths?: string[] } = {}): Promise<string> {
    const max = opts.maxChars ?? 60_000;
    const scope = opts.paths?.length ? opts.paths : ['.'];
    const args = ['diff', 'HEAD', '--no-color', '--relative', '--', ...scope];
    let r = await exec({ command: 'git', args, cwd, timeoutMs: 30000 });
    let out = r.exitCode === 0 ? r.stdout : '';
    if (r.exitCode !== 0) {
      // No HEAD yet (fresh repo): diff against the index
      r = await exec({ command: 'git', args: ['diff', '--no-color', '--relative', '--cached', '--', ...scope], cwd, timeoutMs: 30000 });
      out = r.stdout;
    }
    const untracked = (await this.status(cwd)).filter((e) => e.status === '??').map((e) => e.path);
    for (const p of untracked) {
      if (opts.paths && !opts.paths.includes(p)) continue;
      const d = await exec({ command: 'git', args: ['diff', '--no-color', '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', p], cwd, timeoutMs: 15000 });
      if (d.stdout) out += `\n${d.stdout}`;
      if (out.length > max) break;
    }
    return out.length > max ? out.slice(0, max) + `\n...[diff truncated ${out.length - max} chars]` : out;
  }

  async headCommit(cwd: string): Promise<string | undefined> {
    const r = await exec({ command: 'git', args: ['rev-parse', 'HEAD'], cwd, timeoutMs: 10000 });
    return r.exitCode === 0 ? r.stdout.trim() : undefined;
  }
}
