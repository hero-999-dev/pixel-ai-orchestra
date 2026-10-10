import type { EventPayloads, EventType, OrchestraEvent } from '../types/events.ts';
import type { Clock, IdGen } from '../util/clock.ts';
import { systemClock, uuidGen } from '../util/clock.ts';

export type Listener<T extends EventType = EventType> = (event: OrchestraEvent<T>) => void;

export interface EventSink {
  persist(event: OrchestraEvent): void;
}

/**
 * In-process typed event bus. Every orchestration component communicates
 * through it; UI/persistence subscribe to '*'. Listener errors are isolated.
 */
export class EventBus {
  private listeners = new Map<string, Set<Listener<any>>>();
  private history: OrchestraEvent[] = [];
  private sinks: EventSink[] = [];

  constructor(
    private readonly clock: Clock = systemClock,
    private readonly ids: IdGen = uuidGen,
    private readonly maxHistory = 5000,
  ) {}

  addSink(sink: EventSink) {
    this.sinks.push(sink);
  }

  on<T extends EventType>(type: T | '*', fn: Listener<T>): () => void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
    return () => set.delete(fn);
  }

  emit<T extends EventType>(type: T, payload: EventPayloads[T]): OrchestraEvent<T> {
    const event: OrchestraEvent<T> = { id: this.ids(), type, ts: this.clock.now(), payload };
    this.history.push(event);
    if (this.history.length > this.maxHistory) this.history.shift();
    for (const sink of this.sinks) {
      try {
        sink.persist(event);
      } catch {
        /* persistence failures must not break orchestration */
      }
    }
    for (const key of [type, '*']) {
      const set = this.listeners.get(key);
      if (!set) continue;
      for (const fn of [...set]) {
        try {
          fn(event);
        } catch (err) {
          // isolate listener errors
          if (type !== 'orchestra.log') {
            this.emit('orchestra.log', { level: 'error', message: `listener error on ${type}: ${(err as Error).message}` });
          }
        }
      }
    }
    return event;
  }

  recent(filter?: (e: OrchestraEvent) => boolean, limit = 200): OrchestraEvent[] {
    const list = filter ? this.history.filter(filter) : this.history;
    return list.slice(-limit);
  }
}
