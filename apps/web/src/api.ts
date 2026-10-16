import { useEffect, useRef, useState } from 'react';

export type AnyEvent = { id: string; type: string; ts: number; payload: any };

export interface State {
  workspace: { id: string; name: string; simulate: boolean; terminalBackend: string; flavor: 'normal' | 'test'; version: string; home: string };
  providerHealth: Record<string, any>;
  projects: any[];
  agents: any[];
  providers: any[];
  sessions: any[];
  tasks: any[];
  quota: any[];
  pendingPermissions: any[];
  workflows: Record<string, any>;
  qaPolicy: any;
  limits: any;
  runs: any[];
  editGuard?: EditGuardState;
  bypassPermissions?: boolean;
  profiles?: { active: string; list: ProfileInfo[] };
  mindmapLinks?: Record<string, MindmapLink>;
}

export interface ProfileInfo {
  id: string;
  name: string;
  createdAt: number;
  projects: number;
  liveSessions: number;
}
/** A mind-map branch that was sent to an agent: which task carries it. */
export interface MindmapLink {
  projectId: string;
  mode: 'solo' | 'orchestra';
  workflow?: string;
  agentId?: string;
  startedAt: number;
  taskId?: string;
  error?: string;
}

export type EditGuardMode = 'queue' | 'warn' | 'off';
export interface EditGuardState {
  mode: EditGuardMode;
  quietMs: number;
  projects: Record<string, { active: { id: string; kind: string; label: string; since: number }[]; queue: { id: string; kind: string; label: string; since: number }[] }>;
  sessions: Record<string, { busy: boolean; queued: boolean; queuedSince?: number; waitingFor: string[]; turnFiles: string[] }>;
  conflicts: { projectId: string; path: string; writers: string[]; at: number }[];
}

export async function api<T = any>(path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: any): Promise<T> {
  const res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json;
}

/** Single WebSocket: receives all bus events; sends terminal input/resize. */
export function useOrchestra() {
  const [state, setState] = useState<State | null>(null);
  const [events, setEvents] = useState<AnyEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const termListeners = useRef(new Map<string, Set<(d: string) => void>>());
  const refreshTimer = useRef<number | undefined>(undefined);
  const refreshDeadline = useRef<number | undefined>(undefined);

  // Debounced /state fetch. A steady event stream can never postpone it past 400 ms
  // (an unbounded debounce could starve the update indefinitely).
  const flushRefresh = () => {
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = undefined;
    window.clearTimeout(refreshDeadline.current);
    refreshDeadline.current = undefined;
    api<State>('/state').then(setState).catch(() => {});
  };
  const refresh = () => {
    if (refreshDeadline.current === undefined) refreshDeadline.current = window.setTimeout(flushRefresh, 400);
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(flushRefresh, 150);
  };

  useEffect(() => {
    let closed = false;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!closed) setTimeout(connect, 1500);
      };
      ws.onmessage = (m) => {
        const e = JSON.parse(m.data) as AnyEvent;
        if (e.type === 'hello') return setState(e.payload);
        if (e.type === 'terminal.data') {
          termListeners.current.get(e.payload.sessionId)?.forEach((fn) => fn(e.payload.data));
          return;
        }
        setEvents((prev) => [...prev.slice(-1500), e]);
        refresh();
      };
    };
    connect();
    // the events tab hides task.updated noise, so fetch more raw events to keep ~400 visible
    api<AnyEvent[]>('/events?limit=1000').then((past) => setEvents(past.filter((e) => e.type !== 'terminal.data'))).catch(() => {});
    return () => {
      closed = true;
      wsRef.current?.close();
    };
  }, []);

  const sendTerminal = (sessionId: string, data: string) => wsRef.current?.send(JSON.stringify({ type: 'terminal.input', sessionId, data }));
  const resizeTerminal = (sessionId: string, cols: number, rows: number) => wsRef.current?.send(JSON.stringify({ type: 'terminal.resize', sessionId, cols, rows }));
  const onTerminalData = (sessionId: string, fn: (d: string) => void) => {
    const set = termListeners.current.get(sessionId) ?? new Set();
    set.add(fn);
    termListeners.current.set(sessionId, set);
    return () => set.delete(fn);
  };

  return { state, events, connected, refresh, sendTerminal, resizeTerminal, onTerminalData };
}
