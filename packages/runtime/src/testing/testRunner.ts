import type { EventBus, Project, TestRunner, TestRunResult } from '@orchestra/core';
import { exec } from '../process/exec.ts';

/** Parse common runner summaries into counts. Best-effort; exit code is the verdict. */
export function parseTestSummary(output: string): { summary: string; counts?: TestRunResult['counts'] } {
  const lines = output.split(/\r?\n/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim());
  // vitest / jest
  let m = lines.map((l) => l.match(/^Tests?:?\s+(?:(\d+) failed\s*[|,]?\s*)?(?:(\d+) passed\s*[|,]?\s*)?(?:(\d+) skipped\s*[|,]?\s*)?\(?(\d+)\)?/i)).find(Boolean);
  if (m) {
    const failed = Number(m[1] ?? 0);
    const passed = Number(m[2] ?? 0);
    const total = Number(m[4] ?? passed + failed);
    return { summary: `${passed} / ${total} tests passed${failed ? `, ${failed} failed` : ''}`, counts: { passed, failed, total } };
  }
  // pytest: "3 passed, 1 failed in 0.12s"
  m = lines.map((l) => l.match(/(?:(\d+) failed, )?(\d+) passed(?:, (\d+) skipped)?.* in [\d.]+s/)).find(Boolean) ?? lines.map((l) => l.match(/(\d+) failed.* in [\d.]+s/)).find(Boolean);
  if (m) {
    const failed = Number(m[1] ?? 0);
    const passed = Number(m[2] ?? 0);
    return { summary: `${passed} / ${passed + failed} tests passed${failed ? `, ${failed} failed` : ''}`, counts: { passed, failed, total: passed + failed } };
  }
  // node:test / tap
  const pass = lines.map((l) => l.match(/^[#ℹ]?\s*pass\s+(\d+)/i)).find(Boolean);
  const fail = lines.map((l) => l.match(/^[#ℹ]?\s*fail\s+(\d+)/i)).find(Boolean);
  if (pass || fail) {
    const p = Number(pass?.[1] ?? 0);
    const f = Number(fail?.[1] ?? 0);
    return { summary: `${p} / ${p + f} tests passed${f ? `, ${f} failed` : ''}`, counts: { passed: p, failed: f, total: p + f } };
  }
  // go test / cargo
  m = lines.map((l) => l.match(/test result: (ok|FAILED)\. (\d+) passed; (\d+) failed/)).find(Boolean);
  if (m) {
    const p = Number(m[2]);
    const f = Number(m[3]);
    return { summary: `${p} / ${p + f} tests passed${f ? `, ${f} failed` : ''}`, counts: { passed: p, failed: f, total: p + f } };
  }
  return { summary: '' };
}

/** Executes the project's configured test command. Exit code is the source of truth. */
export class ShellTestRunner implements TestRunner {
  constructor(
    private readonly bus?: EventBus,
    private readonly timeoutMs = 10 * 60 * 1000,
  ) {}

  async run(project: Project, opts: { taskId?: string; signal?: AbortSignal } = {}): Promise<TestRunResult> {
    const command = project.commands.test;
    if (!command) {
      return { command: '', exitCode: null, passed: false, durationMs: 0, summary: 'no test command configured', stdout: '', stderr: 'Project has no test command configured' };
    }
    const r = await exec({ command, cwd: project.path, env: { ...(project.env ?? {}), CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' }, shell: true, timeoutMs: this.timeoutMs, signal: opts.signal, maxOutputChars: 400_000 });
    const parsed = parseTestSummary(r.stdout + '\n' + r.stderr);
    const passed = r.exitCode === 0 && !r.timedOut && !r.aborted;
    const summary = parsed.summary || (passed ? 'tests passed (exit 0)' : r.timedOut ? 'tests timed out' : `tests failed (exit ${r.exitCode})`);
    return { command, exitCode: r.exitCode, passed, durationMs: r.durationMs, summary, stdout: r.stdout, stderr: r.stderr, counts: parsed.counts };
  }
}
