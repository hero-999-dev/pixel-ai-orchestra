import type { ProviderDefinition } from '../types/domain.ts';

/**
 * How each known CLI reopens one of its own earlier conversations, checked against --help:
 *   claude  --resume <id>
 *   codex   resume <id> (a subcommand, so it goes first)
 *   vibe    --resume <id>
 *   agent   --resume <chatId>
 */
const KNOWN_RESUME: Record<string, (id: string) => { before?: string[]; after?: string[] }> = {
  claude: (id) => ({ after: ['--resume', id] }),
  codex: (id) => ({ before: ['resume', id] }),
  vibe: (id) => ({ after: ['--resume', id] }),
  agent: (id) => ({ after: ['--resume', id] }),
  'cursor-agent': (id) => ({ after: ['--resume', id] }),
};

/** The CLI's executable name without folder or extension: `C:\x\codex.cmd` -> `codex`. */
export function cliName(def: Pick<ProviderDefinition, 'command'>): string {
  return (def.command ?? '').replace(/\\/g, '/').split('/').pop()!.replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();
}

export function canResume(def: Pick<ProviderDefinition, 'command'>): boolean {
  return cliName(def) in KNOWN_RESUME;
}

/**
 * Returns `args` with the flags that make the CLI reopen conversation `id`.
 * The id ends up in a cmd.exe command line, so only plain id characters are accepted.
 */
export function withResume(args: string[], def: Pick<ProviderDefinition, 'command'>, id: string): string[] {
  const spec = KNOWN_RESUME[cliName(def)];
  if (!spec) throw new Error(`${def.command} has no known way to resume a conversation`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new Error(`invalid conversation id: ${id}`);
  const { before = [], after = [] } = spec(id);
  return [...before, ...args, ...after];
}
