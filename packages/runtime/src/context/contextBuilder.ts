import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ContextBundle, ContextProvider, Project, QaContextOptions } from '@orchestra/core';
import { GitService } from '../git/gitService.ts';

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|(^|[\\/])test_[^\\/]+\.py$|_test\.(py|go)$|Tests?\.cs$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', 'target', '.next', 'coverage']);
const BINARY_OR_NOISE = /\.(sqlite|sqlite-shm|sqlite-wal|db|png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|woff2?|ttf|eot|mp4|mp3|wasm|exe|dll|so|dylib|lock)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|\.orchestra[^/]*)$/i;

export function isContextWorthy(p: string): boolean {
  return !BINARY_OR_NOISE.test(p);
}

export interface ContextBuilderOptions {
  maxFileChars?: number;
  maxDiffChars?: number;
  maxTotalChars?: number;
  maxNearbyTests?: number;
}

/**
 * Builds minimal context bundles: git diff + changed files + nearby tests +
 * failing output. Never the whole repository.
 */
export class ContextBuilder implements ContextProvider {
  private readonly o: Required<ContextBuilderOptions>;
  constructor(
    private readonly git = new GitService(),
    opts: ContextBuilderOptions = {},
  ) {
    this.o = { maxFileChars: 12_000, maxDiffChars: 40_000, maxTotalChars: 120_000, maxNearbyTests: 6, ...opts };
  }

  async changedFiles(project: Project): Promise<string[]> {
    if (!(await this.git.isRepo(project.path))) return [];
    return this.git.changedFiles(project.path);
  }

  async buildQaContext(project: Project, opts: QaContextOptions): Promise<ContextBundle> {
    const isRepo = await this.git.isRepo(project.path);
    let changed = isRepo ? await this.git.changedFiles(project.path) : [];
    if (opts.hintFiles?.length) changed = [...new Set([...opts.hintFiles, ...changed])];
    changed = changed.filter(isContextWorthy);
    const gitDiff = isRepo ? await this.git.diff(project.path, { maxChars: this.o.maxDiffChars, paths: changed.length ? changed : undefined }) : undefined;
    const sourceChanged = changed.filter((p) => !TEST_FILE.test(p));
    const changedFiles = await this.readFiles(project.path, sourceChanged.slice(0, 12));
    const nearby = await this.findNearbyTests(project, sourceChanged);
    const nearbyTests = await this.readFiles(project.path, nearby);
    const bundle: ContextBundle = {
      projectId: project.id,
      gitDiff,
      changedFiles,
      nearbyTests,
      failingOutput: opts.failingOutput,
      instructions: opts.instructions,
      recentHistory: opts.previousSummary ? [opts.previousSummary] : undefined,
      approxChars: 0,
    };
    return this.budget(bundle);
  }

  async buildTaskContext(project: Project, opts: { files?: string[]; instructions?: string; history?: string[] }): Promise<ContextBundle> {
    const changedFiles = await this.readFiles(project.path, (opts.files ?? []).slice(0, 12));
    const bundle: ContextBundle = { projectId: project.id, changedFiles, nearbyTests: [], instructions: opts.instructions, recentHistory: opts.history, approxChars: 0 };
    return this.budget(bundle);
  }

  private async findNearbyTests(project: Project, sourceFiles: string[]): Promise<string[]> {
    const found = new Set<string>();
    const bases = sourceFiles.map((f) => path.basename(f).replace(/\.[^.]+$/, '').toLowerCase());
    const dirs = new Set<string>();
    for (const f of sourceFiles) {
      const d = path.dirname(f);
      dirs.add(d);
      dirs.add(path.join(d, '__tests__'));
      dirs.add(path.join(d, 'tests'));
    }
    for (const root of ['tests', 'test', '__tests__', 'spec', 'src']) dirs.add(root);
    for (const d of dirs) {
      const abs = path.join(project.path, d);
      try {
        if (!(await stat(abs)).isDirectory()) continue;
      } catch {
        continue;
      }
      for (const file of await this.walk(abs, 3)) {
        const rel = path.relative(project.path, file).replace(/\\/g, '/');
        if (!TEST_FILE.test(rel)) continue;
        const base = path.basename(rel).toLowerCase();
        const related = bases.some((b) => b && base.includes(b));
        if (related || found.size < 2) found.add(rel);
        if (found.size >= this.o.maxNearbyTests) return [...found];
      }
    }
    return [...found];
  }

  private async walk(dir: string, depth: number): Promise<string[]> {
    if (depth < 0) return [];
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: string[] = [];
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        out.push(...(await this.walk(path.join(dir, e.name), depth - 1)));
      } else out.push(path.join(dir, e.name));
      if (out.length > 2000) break;
    }
    return out;
  }

  private async readFiles(root: string, rels: string[]): Promise<{ path: string; content?: string }[]> {
    const out: { path: string; content?: string }[] = [];
    for (const rel of rels) {
      try {
        const content = await readFile(path.join(root, rel), 'utf8');
        out.push({ path: rel, content: content.length > this.o.maxFileChars ? content.slice(0, this.o.maxFileChars) + '\n...[truncated]' : content });
      } catch {
        out.push({ path: rel });
      }
    }
    return out;
  }

  private budget(b: ContextBundle): ContextBundle {
    const size = () => (b.gitDiff?.length ?? 0) + b.changedFiles.reduce((n, f) => n + (f.content?.length ?? 0), 0) + b.nearbyTests.reduce((n, f) => n + (f.content?.length ?? 0), 0) + (b.failingOutput?.length ?? 0);
    while (size() > this.o.maxTotalChars && b.nearbyTests.length) b.nearbyTests.pop();
    while (size() > this.o.maxTotalChars && b.changedFiles.some((f) => f.content)) {
      const f = b.changedFiles.find((x) => x.content);
      if (f) delete f.content;
    }
    if (size() > this.o.maxTotalChars && b.gitDiff) b.gitDiff = b.gitDiff.slice(0, Math.max(2000, this.o.maxTotalChars / 2));
    b.approxChars = size();
    return b;
  }
}

/** Render a bundle as prompt text for providers that accept a single prompt string. */
export function renderContext(ctx: ContextBundle): string {
  const parts: string[] = [];
  if (ctx.instructions) parts.push(`## Instructions\n${ctx.instructions}`);
  if (ctx.recentHistory?.length) parts.push(`## Recent history\n${ctx.recentHistory.join('\n')}`);
  if (ctx.gitDiff) parts.push(`## git diff\n\`\`\`diff\n${ctx.gitDiff}\n\`\`\``);
  if (ctx.changedFiles.length) {
    parts.push('## Changed files\n' + ctx.changedFiles.map((f) => (f.content ? `### ${f.path}\n\`\`\`\n${f.content}\n\`\`\`` : `- ${f.path}`)).join('\n'));
  }
  if (ctx.nearbyTests.length) {
    parts.push('## Nearby tests\n' + ctx.nearbyTests.map((f) => (f.content ? `### ${f.path}\n\`\`\`\n${f.content}\n\`\`\`` : `- ${f.path}`)).join('\n'));
  }
  if (ctx.failingOutput) parts.push(`## Failing test output\n\`\`\`\n${ctx.failingOutput}\n\`\`\``);
  return parts.join('\n\n');
}
