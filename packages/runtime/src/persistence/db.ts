import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EventSink, OrchestraEvent, Project, SessionInfo, Task, TaskStore, UsageRecord, UsageStore } from '@orchestra/core';
import type { SessionStore } from '../terminal/sessionManager.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, config_json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_relations (project_id TEXT NOT NULL, related_id TEXT NOT NULL, relation TEXT NOT NULL, PRIMARY KEY (project_id, related_id));
CREATE TABLE IF NOT EXISTS agent_definitions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, agent_id TEXT NOT NULL, provider_id TEXT NOT NULL, pid INTEGER, status TEXT NOT NULL, exit_code INTEGER, started_at INTEGER NOT NULL, ended_at INTEGER, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, status TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project_id, created_at);
CREATE TABLE IF NOT EXISTS task_attempts (task_id TEXT NOT NULL, n INTEGER NOT NULL, agent_id TEXT NOT NULL, outcome TEXT, json TEXT NOT NULL, PRIMARY KEY (task_id, n));
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, from_agent TEXT, to_agent TEXT, project_id TEXT, thread TEXT, task_id TEXT, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS council_threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, topic TEXT NOT NULL, status TEXT NOT NULL, json TEXT NOT NULL, started_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS permission_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quota_pools (id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage_records (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, agent_id TEXT NOT NULL, pool_id TEXT NOT NULL, task_id TEXT, units REAL NOT NULL, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS git_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, task_id TEXT, head TEXT, changed_json TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
`;

/** SQLite persistence (node:sqlite, no native build). Secrets are never written here. */
export class Database implements TaskStore, UsageStore, EventSink, SessionStore {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  // ---- tasks
  save(task: Task) {
    this.db
      .prepare('INSERT INTO tasks (id, project_id, parent_id, status, kind, created_at, json) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, json = excluded.json')
      .run(task.id, task.projectId, task.parentTaskId ?? null, task.status, task.kind, task.createdAt, JSON.stringify(task));
    for (const a of task.attempts) {
      this.db
        .prepare('INSERT INTO task_attempts (task_id, n, agent_id, outcome, json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(task_id, n) DO UPDATE SET outcome = excluded.outcome, json = excluded.json')
        .run(task.id, a.n, a.agentId, a.outcome, JSON.stringify(a));
    }
  }
  load(): Task[] {
    return (this.db.prepare('SELECT json FROM tasks ORDER BY created_at').all() as { json: string }[]).map((r) => JSON.parse(r.json));
  }

  // ---- usage
  append(rec: UsageRecord) {
    this.db.prepare('INSERT INTO usage_records (ts, agent_id, pool_id, task_id, units, kind) VALUES (?, ?, ?, ?, ?, ?)').run(rec.ts, rec.agentId, rec.poolId, rec.taskId ?? null, rec.units, rec.kind);
  }
  loadUsage(): UsageRecord[] {
    return (this.db.prepare('SELECT ts, agent_id as agentId, pool_id as poolId, task_id as taskId, units, kind FROM usage_records ORDER BY ts').all() as any[]).map((r) => ({ ...r, taskId: r.taskId ?? undefined }));
  }

  // ---- events
  persist(event: OrchestraEvent) {
    if (event.type === 'terminal.data') return; // high volume; kept in session scrollback only
    this.db.prepare('INSERT OR IGNORE INTO events (id, ts, type, payload) VALUES (?, ?, ?, ?)').run(event.id, event.ts, event.type, JSON.stringify(event.payload));
    if (event.type === 'agent.message') {
      const p = event.payload as any;
      this.db.prepare('INSERT OR IGNORE INTO messages (id, ts, from_agent, to_agent, project_id, thread, task_id, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(event.id, event.ts, p.from, p.to, p.project, p.thread ?? null, p.taskId ?? null, p.message);
    }
    if (event.type === 'council.completed') {
      const p = event.payload as any;
      this.db.prepare('INSERT OR REPLACE INTO council_threads (id, project_id, topic, status, json, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(p.councilId, '', '', p.status, JSON.stringify(p), event.ts);
    }
  }
  recentEvents(limit = 500, types?: string[]): OrchestraEvent[] {
    const rows = types?.length
      ? (this.db.prepare(`SELECT id, ts, type, payload FROM events WHERE type IN (${types.map(() => '?').join(',')}) ORDER BY ts DESC LIMIT ?`).all(...types, limit) as any[])
      : (this.db.prepare('SELECT id, ts, type, payload FROM events ORDER BY ts DESC LIMIT ?').all(limit) as any[]);
    return rows.reverse().map((r) => ({ id: r.id, ts: r.ts, type: r.type, payload: JSON.parse(r.payload) }));
  }

  // ---- sessions
  saveSession(info: SessionInfo) {
    this.db
      .prepare('INSERT INTO sessions (id, project_id, agent_id, provider_id, pid, status, exit_code, started_at, ended_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, exit_code = excluded.exit_code, ended_at = excluded.ended_at, json = excluded.json')
      .run(info.id, info.projectId, info.agentId, info.providerId, info.pid ?? null, info.status, info.exitCode ?? null, info.startedAt, info.endedAt ?? null, JSON.stringify(info));
  }

  // ---- projects / workspace
  saveProject(workspaceId: string, p: Project) {
    this.db.prepare('INSERT INTO projects (id, workspace_id, name, path, json, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, path = excluded.path, json = excluded.json, updated_at = excluded.updated_at').run(p.id, workspaceId, p.name, p.path, JSON.stringify(p), Date.now());
    this.db.prepare('DELETE FROM project_relations WHERE project_id = ?').run(p.id);
    for (const r of p.relatedProjects ?? []) this.db.prepare('INSERT OR REPLACE INTO project_relations (project_id, related_id, relation) VALUES (?, ?, ?)').run(p.id, r.projectId, r.relation);
  }
  loadProjects(workspaceId: string): Project[] {
    return (this.db.prepare('SELECT json FROM projects WHERE workspace_id = ? ORDER BY name').all(workspaceId) as { json: string }[]).map((r) => JSON.parse(r.json));
  }
  deleteProject(id: string) {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }
  saveGitSnapshot(projectId: string, head: string | undefined, changed: string[], taskId?: string) {
    this.db.prepare('INSERT INTO git_snapshots (project_id, task_id, head, changed_json, ts) VALUES (?, ?, ?, ?, ?)').run(projectId, taskId ?? null, head ?? null, JSON.stringify(changed), Date.now());
  }

  // ---- generic JSON key/value (UI layout, preferences)
  getJson<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT json FROM kv WHERE key = ?').get(key) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as T) : undefined;
  }
  setJson(key: string, value: unknown) {
    this.db.prepare('INSERT INTO kv (key, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(key, JSON.stringify(value), Date.now());
  }

  close() {
    this.db.close();
  }
}
