import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import type { EventBus, SessionInfo, TerminalHandle } from '@orchestra/core';
import { resolveCommand } from '../detect/cli.ts';

const require = createRequire(import.meta.url);

type NodePty = typeof import('node-pty');
let ptyModule: NodePty | null | undefined;
function loadPty(): NodePty | null {
  if (ptyModule !== undefined) return ptyModule;
  try {
    ptyModule = require('node-pty') as NodePty;
  } catch {
    ptyModule = null;
  }
  return ptyModule;
}

export interface StartSessionInput {
  projectId: string;
  agentId: string;
  providerId: string;
  command: string;
  args?: string[];
  cwd: string;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
}

export interface SessionStore {
  saveSession(info: SessionInfo): void;
}

interface LiveSession {
  info: SessionInfo;
  handle: TerminalHandle;
  buffer: string[];
}

const MAX_BUFFER_CHARS = 200_000;

/**
 * Owns interactive terminal sessions. Uses node-pty (ConPTY on Windows) when
 * available and falls back to piped child processes otherwise. The real
 * process state is authoritative: status flips to 'exited' only on the OS exit.
 */
export class SessionManager {
  private sessions = new Map<string, LiveSession>();

  constructor(
    private readonly bus: EventBus,
    private readonly ids: () => string,
    private readonly store?: SessionStore,
  ) {}

  get backend(): 'pty' | 'pipe' {
    return loadPty() ? 'pty' : 'pipe';
  }

  list(): SessionInfo[] {
    return [...this.sessions.values()].map((s) => s.info);
  }

  get(id: string): LiveSession | undefined {
    return this.sessions.get(id);
  }

  /** Replay buffer for late-joining UI clients. */
  scrollback(id: string): string {
    return this.sessions.get(id)?.buffer.join('') ?? '';
  }

  async start(input: StartSessionInput): Promise<SessionInfo> {
    const id = this.ids();
    const cols = input.cols ?? 120;
    const rows = input.rows ?? 32;
    const env = { ...process.env, ...(input.env ?? {}), TERM: 'xterm-256color', COLORTERM: 'truecolor' } as Record<string, string>;
    const resolved = await resolveCommand(input.command, input.args ?? []);
    const info: SessionInfo = {
      id,
      projectId: input.projectId,
      agentId: input.agentId,
      providerId: input.providerId,
      status: 'starting',
      cols,
      rows,
      startedAt: Date.now(),
      backend: this.backend,
    };
    const live: LiveSession = { info, handle: undefined as any, buffer: [] };
    this.sessions.set(id, live);

    const onData = (data: string) => {
      live.buffer.push(data);
      let total = live.buffer.reduce((n, s) => n + s.length, 0);
      while (total > MAX_BUFFER_CHARS && live.buffer.length > 1) total -= live.buffer.shift()!.length;
      this.bus.emit('terminal.data', { sessionId: id, data });
    };
    const onExit = (exitCode: number | null) => {
      info.status = 'exited';
      info.exitCode = exitCode;
      info.endedAt = Date.now();
      try {
        this.store?.saveSession(info);
      } catch {
        // on shutdown the boxes exit after the database closed; losing that last status is fine
      }
      this.bus.emit('terminal.exit', { sessionId: id, exitCode });
      this.bus.emit('agent.stopped', { agentId: input.agentId, sessionId: id, exitCode });
    };

    const pty = loadPty();
    try {
      if (pty) {
        const file = resolved.shell ? (process.platform === 'win32' ? 'cmd.exe' : '/bin/sh') : resolved.command;
        // On Windows node-pty re-quotes array args, which turns `"C:\x\claude.cmd"` into `\"C:\x\claude.cmd\"`
        // and cmd.exe then reports "is not recognized". A string is passed through verbatim; /s strips the outer quotes.
        const args: string[] | string = resolved.shell
          ? process.platform === 'win32'
            ? `/d /s /c "${[resolved.command, ...resolved.args].join(' ')}"`
            : ['-c', [resolved.command, ...resolved.args].join(' ')]
          : resolved.args;
        const p = pty.spawn(file, args, { name: 'xterm-256color', cols, rows, cwd: input.cwd, env, useConpty: true } as any);
        info.pid = p.pid;
        live.handle = {
          pid: p.pid,
          backend: 'pty',
          write: (d) => p.write(d),
          resize: (c, r) => {
            info.cols = c;
            info.rows = r;
            try {
              p.resize(Math.max(2, c), Math.max(2, r));
            } catch {
              /* ignore resize races */
            }
          },
          kill: () => {
            try {
              // node-pty's Windows kill() forks a console-list helper that fails under some hosts; taskkill is reliable.
              if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
              else p.kill();
            } catch {
              /* ignore */
            }
          },
          onData: (fn) => {
            const d = p.onData(fn);
            return () => d.dispose();
          },
          onExit: (fn) => {
            const d = p.onExit((e) => fn(e.exitCode));
            return () => d.dispose();
          },
        };
      } else {
        const child: ChildProcess = spawn(resolved.command, resolved.args, { cwd: input.cwd, env, shell: resolved.shell, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        info.pid = child.pid;
        const dataFns = new Set<(d: string) => void>();
        const exitFns = new Set<(c: number | null) => void>();
        child.stdout?.on('data', (c) => dataFns.forEach((f) => f(c.toString())));
        child.stderr?.on('data', (c) => dataFns.forEach((f) => f(c.toString())));
        child.on('close', (code) => exitFns.forEach((f) => f(code)));
        child.on('error', (err) => {
          dataFns.forEach((f) => f(`\r\n[spawn error] ${err.message}\r\n`));
          exitFns.forEach((f) => f(null));
        });
        live.handle = {
          pid: child.pid,
          backend: 'pipe',
          write: (d) => child.stdin?.write(d),
          resize: (c, r) => {
            info.cols = c;
            info.rows = r;
          },
          kill: () => child.kill(),
          onData: (fn) => {
            dataFns.add(fn);
            return () => dataFns.delete(fn);
          },
          onExit: (fn) => {
            exitFns.add(fn);
            return () => exitFns.delete(fn);
          },
        };
      }
    } catch (err) {
      info.status = 'failed';
      info.endedAt = Date.now();
      this.store?.saveSession(info);
      throw err;
    }

    live.handle.onData(onData);
    live.handle.onExit(onExit);
    info.status = 'running';
    this.store?.saveSession(info);
    this.bus.emit('terminal.started', { session: info });
    this.bus.emit('agent.started', { agentId: input.agentId, sessionId: id, projectId: input.projectId });
    return info;
  }

  write(id: string, data: string) {
    this.sessions.get(id)?.handle.write(data);
  }

  resize(id: string, cols: number, rows: number) {
    this.sessions.get(id)?.handle.resize(cols, rows);
  }

  stop(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    if (s.info.status === 'running' || s.info.status === 'starting') s.handle.kill();
  }

  remove(id: string) {
    this.stop(id);
    this.sessions.delete(id);
  }

  stopAll() {
    for (const id of this.sessions.keys()) this.stop(id);
  }
}
