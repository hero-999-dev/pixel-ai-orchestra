import type { AgentAdapter, ProviderDefinition, TerminalHandle, TaskRequest, WorkspaceConfig } from '@orchestra/core';
import { SimulatedAdapter } from '@orchestra/core';
import type { SecretResolver } from '@orchestra/runtime';
import { HeadlessCliAdapter } from './base/headlessCli.ts';
import { ClaudeAdapter } from './claude/claudeAdapter.ts';
import { CodexAdapter } from './codex/codexAdapter.ts';
import { CursorAdapter } from './cursor/cursorAdapter.ts';
import { MistralAdapter } from './mistral/mistralAdapter.ts';
import { ShellAdapter } from './shell/shellAdapter.ts';

export { HeadlessCliAdapter, ClaudeAdapter, CodexAdapter, CursorAdapter, MistralAdapter, ShellAdapter };

export interface AdapterFactoryDeps {
  secrets: SecretResolver;
  spawnTerminal?: (spec: { command: string; args: string[]; cwd: string; env?: Record<string, string>; cols?: number; rows?: number }) => Promise<TerminalHandle>;
  authorizeShell?: (command: string, req: TaskRequest) => Promise<boolean>;
  /** Force simulated adapters (tests / offline demo). */
  simulate?: boolean;
  timeoutMs?: number;
}

/** Map provider definitions to adapters. Unknown CLI providers get the generic headless adapter (pluggable custom CLIs). */
export function createAdapter(def: ProviderDefinition, deps: AdapterFactoryDeps): AgentAdapter {
  if (deps.simulate && def.id !== 'shell') return new SimulatedAdapter(def.id, def.capabilities, [], def.type);
  const cliOpts = { spawnTerminal: deps.spawnTerminal, timeoutMs: deps.timeoutMs };
  if (def.type === 'local' || def.id === 'shell') return new ShellAdapter(def, { spawnTerminal: deps.spawnTerminal, authorize: deps.authorizeShell });
  if (def.type === 'api') {
    if (def.id === 'mistral' || /mistral/i.test(def.name)) return new MistralAdapter(def, deps.secrets);
    throw new Error(`No API adapter for provider ${def.id}`);
  }
  const cmd = (def.command ?? '').toLowerCase();
  if (def.id === 'claude' || cmd === 'claude') return new ClaudeAdapter(def, cliOpts);
  if (def.id === 'codex' || cmd === 'codex') return new CodexAdapter(def, cliOpts);
  if (cmd === 'agent' || cmd === 'cursor-agent' || def.id === 'composer' || def.id === 'grok') return new CursorAdapter(def, cliOpts);
  return new HeadlessCliAdapter(def, cliOpts);
}

export function createAdapters(config: WorkspaceConfig, deps: AdapterFactoryDeps): Record<string, AgentAdapter> {
  const out: Record<string, AgentAdapter> = {};
  for (const def of Object.values(config.providers)) out[def.id] = createAdapter(def, deps);
  return out;
}
