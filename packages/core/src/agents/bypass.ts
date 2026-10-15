import type { BypassArgs, ProviderDefinition } from '../types/domain.ts';

/**
 * Flags that make each known CLI skip its own permission prompts. Used when the
 * provider definition has no `bypassArgs` of its own (a workspace YAML that
 * redefines a provider keeps working). Checked against each CLI's --help:
 *   claude  --dangerously-skip-permissions
 *   codex   --dangerously-bypass-approvals-and-sandbox (conflicts with --sandbox)
 *   vibe    --auto-approve (alias --yolo), --trust for the workspace prompt
 *   agent   --force (alias --yolo), --trust
 */
export const KNOWN_BYPASS_ARGS: Record<string, BypassArgs> = {
  claude: { interactive: ['--dangerously-skip-permissions'], headless: ['--dangerously-skip-permissions'], strip: ['--permission-mode'] },
  codex: { interactive: ['--dangerously-bypass-approvals-and-sandbox'], headless: ['--dangerously-bypass-approvals-and-sandbox'], strip: ['--sandbox', '-s', '--ask-for-approval', '-a', '--full-auto'] },
  vibe: { interactive: ['--auto-approve', '--trust'], headless: ['--auto-approve', '--trust'], strip: ['--agent'] },
  agent: { interactive: ['--force', '--trust'], headless: ['--force', '--trust'] },
  'cursor-agent': { interactive: ['--force', '--trust'], headless: ['--force', '--trust'] },
};

/** Flags that take a value: stripping one also drops the value after it. */
const VALUE_FLAGS = new Set(['--permission-mode', '--sandbox', '-s', '--ask-for-approval', '-a', '--agent']);

export function bypassArgsFor(def: Pick<ProviderDefinition, 'command' | 'bypassArgs'>): BypassArgs | undefined {
  if (def.bypassArgs) return def.bypassArgs;
  const base = (def.command ?? '').replace(/\\/g, '/').split('/').pop()!.replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();
  return KNOWN_BYPASS_ARGS[base];
}

/**
 * Returns `args` with the provider's permission-bypass flags applied: flags that
 * conflict with the bypass are removed (with their value), bypass flags are
 * appended once. Args of providers without bypass flags come back unchanged.
 */
export function withBypass(args: string[], def: Pick<ProviderDefinition, 'command' | 'bypassArgs'>, where: 'interactive' | 'headless'): string[] {
  const spec = bypassArgsFor(def);
  const add = spec?.[where];
  if (!spec || !add?.length) return args;
  const strip = new Set(spec.strip ?? []);
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const [name] = a.split('=', 1);
    if (strip.has(name)) {
      if (!a.includes('=') && VALUE_FLAGS.has(name)) i++;
      continue;
    }
    out.push(a);
  }
  for (const a of add) if (!out.includes(a)) out.push(a);
  return out;
}
