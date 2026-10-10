export interface Clock {
  now(): number;
}

export type IdGen = () => string;

export const systemClock: Clock = { now: () => Date.now() };

let counter = 0;
export const uuidGen: IdGen = () => {
  const g = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  counter += 1;
  return `id_${Date.now().toString(36)}_${counter}`;
};

/** Deterministic helpers for tests. */
export class FakeClock implements Clock {
  constructor(private t = 1_000_000) {}
  now() {
    return this.t;
  }
  advance(ms: number) {
    this.t += ms;
  }
}

export function sequentialIds(prefix = 'id'): IdGen {
  let n = 0;
  return () => `${prefix}_${++n}`;
}
