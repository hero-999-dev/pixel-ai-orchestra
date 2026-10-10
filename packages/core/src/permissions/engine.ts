import type { ExecutionMode, PermissionAction, PermissionPolicy, PermissionRule } from '../types/domain.ts';

export interface PermissionScope {
  workspaceId?: string;
  projectId?: string;
  agentId?: string;
  mode?: ExecutionMode;
}

export const DEFAULT_PERMISSION_RULES: PermissionRule[] = [
  { action: 'read_file', policy: 'allow' },
  { action: 'search_repo', policy: 'allow' },
  { action: 'git_diff', policy: 'allow' },
  { action: 'run_tests', policy: 'allow' },
  { action: 'run_lint', policy: 'allow' },
  { action: 'create_test_file', policy: 'allow' },
  { action: 'modify_scoped_source', policy: 'allow' },
  { action: 'modify_unscoped_source', policy: 'ask' },
  { action: 'shell_command', policy: 'allow' },
  { action: 'install_dependency', policy: 'ask' },
  { action: 'delete_file', policy: 'ask' },
  { action: 'git_commit', policy: 'ask' },
  { action: 'git_push', policy: 'ask' },
  { action: 'git_force_push', policy: 'deny' },
  { action: 'deploy_production', policy: 'deny' },
  { action: 'drop_database', policy: 'deny' },
  { action: 'destructive_shell', policy: 'deny' },
];

const DESTRUCTIVE_PATTERNS: { re: RegExp; action: PermissionAction }[] = [
  { re: /\bgit\s+push\b[^\n]*(--force|-f\b|\+[\w/]+)/i, action: 'git_force_push' },
  { re: /\bgit\s+push\b/i, action: 'git_push' },
  { re: /\bgit\s+commit\b/i, action: 'git_commit' },
  { re: /\bdrop\s+(database|table|schema)\b/i, action: 'drop_database' },
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i, action: 'destructive_shell' },
  { re: /\bRemove-Item\b[^\n]*-Recurse/i, action: 'destructive_shell' },
  { re: /\b(rd|rmdir)\s+\/s\b/i, action: 'destructive_shell' },
  { re: /\bdel\s+\/[fsq]/i, action: 'destructive_shell' },
  { re: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s+\.)/i, action: 'destructive_shell' },
  { re: /\bmkfs\b|\bdd\s+if=|:\(\)\{\s*:\|:&\s*\};:/i, action: 'destructive_shell' },
  { re: /\b(kubectl|helm)\s+(apply|delete|rollout)\b|\bterraform\s+(apply|destroy)\b|\bvercel\s+--prod\b/i, action: 'deploy_production' },
  { re: /\b(npm|pnpm|yarn)\s+(i|install|add)\s+\S|\bpip\s+install\b|\bcargo\s+add\b|\bgo\s+get\b/i, action: 'install_dependency' },
  { re: /\b(rm|del|Remove-Item)\s+\S/i, action: 'delete_file' },
];

/** Map a raw shell command to the most severe permission action it implies. Deterministic; no LLM involved. */
export function classifyShellCommand(command: string): PermissionAction {
  for (const { re, action } of DESTRUCTIVE_PATTERNS) if (re.test(command)) return action;
  return 'shell_command';
}

const POLICY_SEVERITY: Record<PermissionPolicy, number> = { allow: 0, ask: 1, deny: 2 };

/**
 * Layered rule evaluation: workspace -> project -> agent -> mode. The most
 * specific rule wins, except that `deny` is never relaxed by a less-specific allow.
 */
export class PermissionEngine {
  constructor(private rules: PermissionRule[] = DEFAULT_PERMISSION_RULES) {}

  addRule(rule: PermissionRule) {
    this.rules = [...this.rules, rule];
  }

  evaluate(action: PermissionAction, scope: PermissionScope = {}): PermissionPolicy {
    let best: { specificity: number; policy: PermissionPolicy } | undefined;
    let denied = false;
    for (const rule of this.rules) {
      if (rule.action !== action) continue;
      const s = this.specificity(rule, scope);
      if (s < 0) continue;
      if (rule.policy === 'deny' && s === 0) denied = true;
      if (!best || s > best.specificity || (s === best.specificity && POLICY_SEVERITY[rule.policy] > POLICY_SEVERITY[best.policy])) {
        best = { specificity: s, policy: rule.policy };
      }
    }
    if (denied) return 'deny';
    return best?.policy ?? 'ask';
  }

  evaluateShell(command: string, scope: PermissionScope = {}): { action: PermissionAction; policy: PermissionPolicy } {
    const action = classifyShellCommand(command);
    return { action, policy: this.evaluate(action, scope) };
  }

  /** Returns -1 if the rule's scope does not match; otherwise a specificity score. */
  private specificity(rule: PermissionRule, scope: PermissionScope): number {
    const rs = rule.scope;
    if (!rs) return 0;
    let score = 0;
    const check = (key: keyof PermissionScope, weight: number) => {
      if (rs[key] === undefined) return true;
      if (rs[key] !== scope[key]) return false;
      score += weight;
      return true;
    };
    if (!check('workspaceId', 1)) return -1;
    if (!check('projectId', 2)) return -1;
    if (!check('agentId', 4)) return -1;
    if (!check('mode', 8)) return -1;
    return score;
  }
}
