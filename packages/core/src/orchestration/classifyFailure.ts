import type { FailureClass, TaskAttempt } from '../types/domain.ts';

export interface FailureClassification {
  failureClass: FailureClass;
  reason: string;
  signals: string[];
}

const INFRA = [
  /fixture/i,
  /\bmock(ed|ing)?\b/i,
  /cannot find module|module not found|ENOENT|not installed/i,
  /timeout|timed out|exceeded.*ms/i,
  /unhandled promise|open handle|did not exit|async.*(lifecycle|teardown|afterAll)/i,
  /ECONNREFUSED|database.*connection|container|docker/i,
  /jest|vitest|pytest|mocha|configuration|config file/i,
];

const REASONING = [
  /architect|contradict|invariant|inconsisten/i,
  /race condition|deadlock|concurren|non-?deterministic|flaky/i,
  /design|boundary|transaction/i,
  /cannot be satisfied|conflicting requirements|impossible/i,
];

const CODE_OR_TEST = [
  /AssertionError|expect\(.*\)\.to|expected .* (to|but) (be|equal|received)/i,
  /TypeError|ReferenceError|SyntaxError|undefined is not|is not a function|NameError|AttributeError/i,
  /\bFAIL\b|failed|assert/i,
];

/**
 * Deterministic heuristic classifier used after repeated QA failures.
 * It decides which escalation path applies; it never selects Grok.
 */
export function classifyFailure(output: string, attempts: TaskAttempt[] = []): FailureClassification {
  const signals: string[] = [];
  const text = output ?? '';
  const hit = (list: RegExp[]) => list.filter((re) => re.test(text)).map((re) => re.source.slice(0, 30));

  const infra = hit(INFRA);
  const reasoning = hit(REASONING);
  const code = hit(CODE_OR_TEST);

  // Same failure signature on every attempt suggests the worker is stuck on a conceptual issue.
  const summaries = attempts.map((a) => a.failure?.message ?? a.summary ?? '').filter(Boolean);
  const identical = summaries.length >= 2 && new Set(summaries).size === 1;
  if (identical) signals.push('identical failure across attempts');

  if (reasoning.length >= 2 || (reasoning.length >= 1 && identical)) {
    return { failureClass: 'reasoning', reason: 'failure output indicates a design/reasoning problem', signals: [...signals, ...reasoning] };
  }
  if (infra.length > 0) {
    return { failureClass: 'infrastructure', reason: 'test infrastructure / fixture / async lifecycle problem', signals: [...signals, ...infra] };
  }
  if (code.length > 0) {
    return { failureClass: 'code_or_test', reason: 'assertion or runtime error in test/code interaction', signals: [...signals, ...code] };
  }
  if (reasoning.length === 1) {
    return { failureClass: 'reasoning', reason: 'weak reasoning signal and no concrete code error', signals: [...signals, ...reasoning] };
  }
  return { failureClass: 'unknown', reason: 'no recognizable signal; treating as code/test problem', signals };
}
