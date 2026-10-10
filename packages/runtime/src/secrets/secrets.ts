import { exec } from '../process/exec.ts';

export interface SecretSource {
  /** Shell command that prints the secret, e.g. `op read op://dev/mistral/key`. */
  command?: string;
}

/**
 * Secrets are never persisted by Orchestra. Resolution order:
 *   1. environment variable with the configured name
 *   2. user-configured secret command (1Password CLI, pass, Windows Credential
 *      Manager via `cmdkey`/PowerShell, etc.)
 * Values are cached in memory for the daemon lifetime only.
 */
export class SecretResolver {
  private cache = new Map<string, string>();
  constructor(private readonly sources: Record<string, SecretSource> = {}) {}

  async resolve(name: string): Promise<string | undefined> {
    if (this.cache.has(name)) return this.cache.get(name);
    const fromEnv = process.env[name];
    if (fromEnv) {
      this.cache.set(name, fromEnv);
      return fromEnv;
    }
    const src = this.sources[name];
    if (src?.command) {
      const r = await exec({ command: src.command, cwd: process.cwd(), shell: true, timeoutMs: 15000 });
      const v = r.stdout.trim();
      if (r.exitCode === 0 && v) {
        this.cache.set(name, v);
        return v;
      }
    }
    return undefined;
  }

  has(name: string) {
    return this.cache.has(name) || !!process.env[name] || !!this.sources[name]?.command;
  }
}
