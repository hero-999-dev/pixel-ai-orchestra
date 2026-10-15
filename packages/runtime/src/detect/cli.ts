import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';

export interface ResolvedCommand {
  command: string;
  args: string[];
  shell: boolean;
  path?: string;
}

export interface DetectedCli {
  id: string;
  command: string;
  installed: boolean;
  path?: string;
  version?: string;
}

const cache = new Map<string, string | null>();

/** Locate an executable on PATH (`where` on Windows, `which` elsewhere). */
export async function which(command: string): Promise<string | null> {
  if (cache.has(command)) return cache.get(command)!;
  if (path.isAbsolute(command)) {
    try {
      await access(command);
      cache.set(command, command);
      return command;
    } catch {
      cache.set(command, null);
      return null;
    }
  }
  const result = await new Promise<string | null>((resolve) => {
    const isWin = process.platform === 'win32';
    const child = spawn(isWin ? 'where.exe' : 'which', [command], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (c) => (out += c.toString()));
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      if (code !== 0) return resolve(null);
      const lines = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      // Keep PATH order like a shell would: an unrelated agent.exe later on PATH (e.g. ~/.grok/bin)
      // must not win over the Cursor agent.cmd that comes first. Extensionless entries are POSIX shims.
      const runnable = isWin ? lines.filter((l) => /\.(exe|cmd|bat|com|ps1)$/i.test(l)) : lines;
      const first = runnable[0] ?? lines[0];
      // A .exe sitting next to the chosen .cmd/.bat shim is the same tool without the shell hop.
      const sibling = first && /\.(cmd|bat)$/i.test(first) ? lines.find((l) => l.toLowerCase() === first.replace(/\.(cmd|bat)$/i, '.exe').toLowerCase()) : undefined;
      resolve(sibling ?? first ?? null);
    });
  });
  cache.set(command, result);
  return result;
}

/**
 * Figure out how to spawn a command without a shell where possible.
 * .ps1 -> powershell -File; .cmd/.bat -> shell; .exe/plain -> direct.
 */
export async function resolveCommand(command: string, args: string[]): Promise<ResolvedCommand> {
  const found = await which(command);
  if (!found) return { command, args, shell: process.platform === 'win32' };
  const ext = path.extname(found).toLowerCase();
  if (ext === '.ps1') {
    return { command: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', found, ...args], shell: false, path: found };
  }
  if (ext === '.cmd' || ext === '.bat') {
    return { command: `"${found}"`, args: args.map(quoteForCmd), shell: true, path: found };
  }
  return { command: found, args, shell: false, path: found };
}

function quoteForCmd(a: string) {
  return /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a;
}

export async function detectVersion(command: string, versionArgs = ['--version'], timeoutMs = 8000): Promise<string | undefined> {
  // Windows PowerShell 5.1 has no --version; it prints a parse error ("At line:1 char:3") instead.
  if (/^powershell(\.exe)?$/i.test(path.basename(command)) && versionArgs[0] === '--version') {
    versionArgs = ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'];
  }
  const resolved = await resolveCommand(command, versionArgs);
  return new Promise((resolve) => {
    const child = spawn(resolved.command, resolved.args, { shell: resolved.shell, windowsHide: true });
    let out = '';
    const t = setTimeout(() => {
      child.kill();
      resolve(undefined);
    }, timeoutMs);
    child.stdout.on('data', (c) => (out += c.toString()));
    child.stderr.on('data', (c) => (out += c.toString()));
    child.on('error', () => {
      clearTimeout(t);
      resolve(undefined);
    });
    child.on('close', () => {
      clearTimeout(t);
      resolve(out.trim().split(/\r?\n/)[0] || undefined);
    });
  });
}

export async function detectClis(entries: { id: string; command: string }[]): Promise<DetectedCli[]> {
  return Promise.all(
    entries.map(async ({ id, command }) => {
      const p = await which(command);
      if (!p) return { id, command, installed: false };
      const version = await detectVersion(command);
      return { id, command, installed: true, path: p, version };
    }),
  );
}
