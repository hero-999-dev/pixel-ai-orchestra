import { spawn, type ChildProcess } from 'node:child_process';
import { resolveCommand, type ResolvedCommand } from '../detect/cli.ts';

export interface ExecOptions {
  command: string;
  args?: string[];
  cwd: string;
  env?: Record<string, string>;
  stdin?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Run through the platform shell (for compound commands like `npm test -- --run`). */
  shell?: boolean;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  maxOutputChars?: number;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
  pid?: number;
}

/**
 * Spawn a process with timeout + abort support and bounded output capture.
 * Resolves .ps1/.cmd shims on Windows so CLIs installed as scripts work.
 */
export async function exec(opts: ExecOptions): Promise<ExecResult> {
  const started = Date.now();
  const max = opts.maxOutputChars ?? 2_000_000;
  let resolved: ResolvedCommand;
  if (opts.shell) {
    resolved = { command: opts.command, args: opts.args ?? [], shell: true };
  } else {
    resolved = await resolveCommand(opts.command, opts.args ?? []);
  }
  let child: ChildProcess;
  try {
    child = spawn(resolved.command, resolved.args, {
      cwd: opts.cwd,
      env: { ...process.env, ...(opts.env ?? {}) },
      shell: resolved.shell,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    // Windows can throw synchronously (spawn UNKNOWN, errno -4094); report it like an 'error' event.
    const message = err instanceof Error ? err.message : String(err);
    return { stdout: '', stderr: `[spawn error] ${message}`, exitCode: null, signal: null, timedOut: false, aborted: false, durationMs: Date.now() - started };
  }

  let stdout = '';
  let stderr = '';
  let timedOut = false;
  let aborted = false;
  const push = (which: 'out' | 'err', chunk: Buffer) => {
    const s = chunk.toString('utf8');
    if (which === 'out') {
      if (stdout.length < max) stdout += s;
      opts.onStdout?.(s);
    } else {
      if (stderr.length < max) stderr += s;
      opts.onStderr?.(s);
    }
  };
  child.stdout?.on('data', (c) => push('out', c));
  child.stderr?.on('data', (c) => push('err', c));

  const kill = () => {
    try {
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2000).unref();
      }
    } catch {
      /* ignore */
    }
  };
  const timer = opts.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        kill();
      }, opts.timeoutMs)
    : undefined;
  const onAbort = () => {
    aborted = true;
    kill();
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  if (opts.stdin !== undefined) {
    child.stdin?.write(opts.stdin);
  }
  child.stdin?.end();

  return new Promise<ExecResult>((resolve) => {
    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ stdout, stderr, exitCode, signal, timedOut, aborted, durationMs: Date.now() - started, pid: child.pid });
    };
    child.on('error', (err) => {
      stderr += `\n[spawn error] ${err.message}`;
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}
