import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  AgentRegistry,
  BudgetGuard,
  EventBus,
  PermissionEngine,
  QuotaManager,
  TaskRouter,
  TaskService,
  askAgent,
  runCouncil,
  runOrchestra,
  runQaWorkflow,
  runRelay,
  uuidGen,
  canResume,
  cliName,
  withBypass,
  withResume,
  type OrchestrationDeps,
  type PermissionPrompter,
  type Project,
  type ReserveJustification,
  type RoutingOverride,
  type SessionInfo,
  type WorkspaceConfig,
} from '@orchestra/core';
import { ContextBuilder, Database, EditGuard, FsEditApplier, GitService, SecretResolver, SessionManager, ShellTestRunner, detectClis, exec, listConversations, type EditGuardMode } from '@orchestra/runtime';
import { createAdapters } from '@orchestra/providers';
import { ProfileStore, layoutKey, mindmapKey } from './profiles.ts';

export interface AppOptions {
  config: WorkspaceConfig;
  dbFile?: string;
  simulate?: boolean;
  secretSources?: Record<string, { command?: string }>;
  /** Poll interval for working-tree change detection (ms). 0 disables. */
  watchIntervalMs?: number;
  autoQa?: boolean;
  /** How often to look for the CLI conversation a new box created (ms). 0 disables. */
  conversationScanMs?: number;
  /** Home folder the CLIs keep their conversations in (default: the user's home; tests use a temp folder). */
  conversationHome?: string;
}

/** Pending human approvals; resolved through the API/UI. Default: deny after timeout. */
class PendingPermissions implements PermissionPrompter {
  private pending = new Map<string, { resolve: (ok: boolean) => void; detail: any; timer: NodeJS.Timeout }>();
  constructor(private readonly timeoutMs = 10 * 60 * 1000) {}
  ask(req: { requestId: string; taskId?: string; agentId: string; action: string; detail: string }): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.resolve(req.requestId, false), this.timeoutMs);
      this.pending.set(req.requestId, { resolve, detail: req, timer });
    });
  }
  resolve(requestId: string, ok: boolean) {
    const p = this.pending.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(requestId);
    p.resolve(ok);
    return true;
  }
  list() {
    return [...this.pending.values()].map((p) => p.detail);
  }
}

/**
 * Composition root. Wires core + runtime + providers into one process and
 * exposes the operations the HTTP/WS layer and the demo script call.
 */
export class App {
  readonly bus: EventBus;
  readonly db: Database;
  readonly registry: AgentRegistry;
  readonly quota: QuotaManager;
  readonly tasks: TaskService;
  readonly router: TaskRouter;
  readonly permissions: PermissionEngine;
  readonly sessions: SessionManager;
  /** Keeps CLIs / tasks sharing a project folder from writing at the same time. */
  readonly editGuard: EditGuard;
  readonly git = new GitService();
  readonly secrets: SecretResolver;
  readonly prompter = new PendingPermissions();
  readonly deps: OrchestrationDeps;
  readonly config: WorkspaceConfig;
  projects: Project[];
  private runs = new Map<string, { controller: AbortController; guard: BudgetGuard; kind: string; rootTaskId?: string }>();
  private watcher?: NodeJS.Timeout;
  private lastChanged = new Map<string, string>();
  private quiet = new Map<string, number>();
  private polling = false;
  private conversationTimer?: NodeJS.Timeout;
  private scanning = false;
  /** When each box last got an Enter: a CLI writes its new conversation file right after the first prompt. */
  private lastSubmit = new Map<string, number>();
  readonly simulate: boolean;
  readonly autoQa: boolean;
  /** CLIs start (interactive) and run (headless) with their own permission prompts off. Persisted per profile. */
  bypassPermissions: boolean;
  /** Separate workspaces: each has its own projects, layout, mind map, edit-guard mode and bypass setting. */
  readonly profiles: ProfileStore;

  constructor(private readonly opts: AppOptions) {
    this.config = opts.config;
    this.simulate = !!opts.simulate;
    this.autoQa = !!opts.autoQa;
    this.bus = new EventBus();
    this.db = new Database(opts.dbFile ?? path.join(process.cwd(), '.orchestra', 'orchestra.sqlite'));
    this.bus.addSink(this.db);
    this.secrets = new SecretResolver(opts.secretSources ?? {});
    this.registry = new AgentRegistry(this.config.providers, this.config.agents);
    this.permissions = new PermissionEngine(this.config.permissions);
    this.sessions = new SessionManager(this.bus, uuidGen, this.db);
    const savedMode = this.db.getJson<{ mode?: EditGuardMode }>('editGuard')?.mode;
    this.editGuard = new EditGuard({
      bus: this.bus,
      write: (id, data) => this.sessions.write(id, data),
      projectPath: (id) => this.projects?.find((p) => p.id === id)?.path,
      labelFor: (agentId) => {
        try {
          return this.registry.agent(agentId).displayName ?? agentId;
        } catch {
          return agentId;
        }
      },
      mode: savedMode && ['queue', 'warn', 'off'].includes(savedMode) ? savedMode : 'queue',
    });
    this.bypassPermissions = this.db.getJson<{ on?: boolean }>('bypassPermissions')?.on === true;
    const adapters = createAdapters(this.config, {
      secrets: this.secrets,
      simulate: this.simulate,
      authorizeShell: async (command, req) => {
        const { action, policy } = this.permissions.evaluateShell(command, { projectId: req.projectId, agentId: 'shell', mode: 'solo' });
        if (policy === 'allow') return true;
        const requestId = uuidGen();
        if (policy === 'deny') {
          this.bus.emit('permission.denied', { requestId, policy });
          return false;
        }
        this.bus.emit('permission.requested', { requestId, taskId: req.taskId, agentId: 'shell', action, detail: command });
        const ok = await this.prompter.ask({ requestId, taskId: req.taskId, agentId: 'shell', action, detail: command });
        this.bus.emit(ok ? 'permission.approved' : 'permission.denied', ok ? { requestId } : ({ requestId, policy } as any));
        return ok;
      },
    });
    for (const a of Object.values(adapters)) this.registry.registerAdapter(a);
    this.quota = new QuotaManager(this.config.quotaPools, this.bus, this.db);
    this.tasks = new TaskService(this.bus, this.db);
    this.router = new TaskRouter(this.registry, this.quota);
    const persisted = this.db.loadProjects(this.config.id);
    const byId = new Map<string, Project>();
    for (const p of [...this.config.projects, ...persisted]) byId.set(p.id, p);
    this.projects = [...byId.values()];
    for (const p of this.projects) this.db.saveProject(this.config.id, p);
    this.profiles = new ProfileStore(this.db, { name: this.projects[0]?.name ?? 'Default', projectIds: this.projects.map((p) => p.id), editGuard: this.editGuard.mode, bypassPermissions: this.bypassPermissions });
    // projects that no profile shows (e.g. new ones from the config file) appear in the active profile
    for (const p of this.projects) if (this.profiles.profilesOf(p.id).length === 0) this.profiles.addProject(p.id);
    this.applyProfile();

    this.deps = {
      bus: this.bus,
      tasks: this.tasks,
      registry: this.registry,
      quota: this.quota,
      permissions: this.permissions,
      router: this.router,
      testRunner: new ShellTestRunner(this.bus),
      context: new ContextBuilder(this.git),
      edits: new FsEditApplier(),
      projects: { get: (id) => this.project(id), list: () => this.projects },
      prompter: this.prompter,
      qaPolicy: this.config.qaPolicy,
      limits: this.config.limits,
      clock: { now: () => Date.now() },
      ids: uuidGen,
      bypassPermissions: () => this.bypassPermissions,
    };
    if (opts.watchIntervalMs) this.watcher = setInterval(() => void this.pollChanges(), opts.watchIntervalMs);
    if (opts.conversationScanMs) this.conversationTimer = setInterval(() => void this.findConversations(), opts.conversationScanMs);
  }

  project(id: string): Project {
    const p = this.projects.find((x) => x.id === id);
    if (!p) throw new Error(`Unknown project ${id}`);
    return p;
  }

  async addProject(input: { name?: string; path: string; test?: string; build?: string; lint?: string; relatedProjects?: Project['relatedProjects'] }): Promise<Project> {
    const abs = path.resolve(input.path);
    const st = await stat(abs).catch(() => null);
    if (!st?.isDirectory()) throw new Error(`folder not found: ${abs}`);
    const name = input.name ?? path.basename(abs);
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const detected = await detectProjectCommands(abs);
    const project: Project = {
      id,
      name,
      path: abs,
      branch: (await this.git.isRepo(abs)) ? await this.git.branch(abs) : undefined,
      language: detected.language,
      framework: detected.framework,
      commands: { test: input.test ?? detected.test, build: input.build ?? detected.build, lint: input.lint ?? detected.lint },
      relatedProjects: input.relatedProjects,
    };
    this.projects = [...this.projects.filter((p) => p.id !== id), project];
    this.db.saveProject(this.config.id, project);
    this.profiles.addProject(id);
    this.bus.emit('project.opened', { projectId: id, path: abs });
    return project;
  }

  /** Takes the project off the active profile; it is forgotten once no profile shows it. */
  removeProject(id: string) {
    if (!this.profiles.removeProject(id)) return;
    this.projects = this.projects.filter((p) => p.id !== id);
    this.db.deleteProject(id);
  }

  // ---- profiles -------------------------------------------------------------------

  private visibleProjectIds() {
    return new Set(this.profiles.active.projectIds);
  }

  private applyProfile() {
    const p = this.profiles.active;
    this.editGuard.setMode(p.editGuard);
    this.bypassPermissions = p.bypassPermissions;
  }

  profilesState() {
    const live = this.sessions.list().filter((s) => s.status !== 'exited');
    return {
      active: this.profiles.active.id,
      list: this.profiles.list().map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, projects: p.projectIds.length, liveSessions: live.filter((s) => p.projectIds.includes(s.projectId)).length })),
    };
  }

  createProfile(name: string) {
    const p = this.profiles.create(name);
    this.bus.emit('orchestra.log', { level: 'info', message: `profile "${p.name}" created` });
    return p;
  }

  /** Switching keeps the other profile's CLI sessions and tasks running; they are only hidden. */
  activateProfile(id: string) {
    const p = this.profiles.activate(id);
    this.applyProfile();
    this.bus.emit('profile.changed' as any, { profileId: p.id, name: p.name } as any);
    return this.profilesState();
  }

  renameProfile(id: string, name: string) {
    const p = this.profiles.rename(id, name);
    this.bus.emit('profile.changed' as any, { profileId: p.id, name: p.name } as any);
    return this.profilesState();
  }

  /** Deletes a non-active profile; its projects that no other profile shows are forgotten and their CLI sessions stopped. */
  deleteProfile(id: string) {
    const name = this.profiles.get(id).name;
    const { orphans } = this.profiles.remove(id);
    for (const pid of orphans) {
      for (const s of this.sessions.list()) if (s.projectId === pid && s.status !== 'exited') this.sessions.stop(s.id);
      this.projects = this.projects.filter((p) => p.id !== pid);
      this.db.deleteProject(pid);
    }
    this.bus.emit('profile.changed' as any, { profileId: id, deleted: true, name } as any);
    return this.profilesState();
  }

  layout(profileId?: string) {
    return this.db.getJson(layoutKey(this.profiles.get(profileId || this.profiles.active.id).id)) ?? { nodes: [], links: [] };
  }
  saveLayout(profileId: string | undefined, layout: unknown) {
    this.db.setJson(layoutKey(this.profiles.get(profileId || this.profiles.active.id).id), layout);
  }
  mindmap(profileId?: string) {
    return this.db.getJson(mindmapKey(this.profiles.get(profileId || this.profiles.active.id).id)) ?? { nodes: [] };
  }
  saveMindmap(profileId: string | undefined, map: unknown) {
    this.db.setJson(mindmapKey(this.profiles.get(profileId || this.profiles.active.id).id), map);
  }

  /** "Send to agent" on a mind-map node: starts Solo or a workflow and links the root task to the node. */
  sendMindmapNode(input: { profileId?: string; nodeId: string; projectId: string; request: string; mode: 'solo' | 'orchestra'; workflow?: string; force?: string }) {
    const profile = this.profiles.get(input.profileId || this.profiles.active.id);
    if (!input.nodeId) throw new Error('nodeId is required');
    if (!String(input.request ?? '').trim()) throw new Error('the request is empty');
    if (!profile.projectIds.includes(input.projectId)) throw new Error(`project ${input.projectId} is not in profile ${profile.name}`);
    if (input.mode === 'orchestra' && !this.config.workflows[input.workflow ?? 'feature']) throw new Error(`Unknown workflow ${input.workflow}`);
    this.profiles.setLink(profile.id, input.nodeId, { projectId: input.projectId, mode: input.mode, workflow: input.workflow, agentId: input.force, startedAt: Date.now() });
    const onRoot = (taskId: string) => {
      this.profiles.patchLink(profile.id, input.nodeId, { taskId });
      this.bus.emit('orchestra.log', { level: 'info', message: `mind map: "${input.request.slice(0, 50)}" is task ${taskId.slice(0, 8)}` });
    };
    const job = input.mode === 'solo'
      ? this.solo({ projectId: input.projectId, request: input.request, force: input.force || undefined, onRoot })
      : this.orchestra({ projectId: input.projectId, request: input.request, workflow: input.workflow, force: input.force || undefined, onRoot });
    job.catch((e) => {
      this.profiles.patchLink(profile.id, input.nodeId, { error: (e as Error).message });
      this.bus.emit('orchestra.log', { level: 'error', message: `mind map send failed: ${(e as Error).message}` });
    });
    return { started: true };
  }

  setTestCommand(id: string, test: string): Project {
    const command = test.trim();
    if (!command) throw new Error('test command is empty');
    const project = this.project(id);
    const next = { ...project, commands: { ...project.commands, test: command } };
    this.projects = this.projects.map((p) => (p.id === id ? next : p));
    this.db.saveProject(this.config.id, next);
    return next;
  }

  /**
   * `resume`: the CLI's own conversation id, reopened with that CLI's resume flags, or `latest` for the
   * conversation in this folder that was used last and is not open in another box.
   */
  async startSession(input: { projectId: string; agentId: string; cols?: number; rows?: number; resume?: string }) {
    const project = this.project(input.projectId);
    const def = this.registry.agent(input.agentId);
    const provider = this.registry.provider(def.provider);
    if (!provider.command) throw new Error(provider.type === 'api' ? `${provider.name} is API-only; it has no interactive terminal` : `provider ${provider.id} has no command`);
    const base = [...(provider.args ?? []), ...(provider.interactiveArgs ?? [])];
    const args = this.bypassPermissions ? withBypass(base, provider, 'interactive') : base;
    const resume = input.resume === 'latest' ? await this.latestConversation(provider, project) : input.resume;
    const info = await this.sessions.start({
      projectId: project.id,
      agentId: input.agentId,
      providerId: provider.id,
      command: provider.command,
      args: resume ? withResume(args, provider, resume) : args,
      cwd: project.path,
      env: { ...(project.env ?? {}), ...(provider.env ?? {}) },
      cols: input.cols,
      rows: input.rows,
    });
    if (resume) this.setConversation(info, resume);
    return info;
  }

  private async latestConversation(provider: Parameters<typeof cliName>[0], project: Project): Promise<string> {
    if (!canResume(provider)) throw new Error(`${provider.command} has no known way to resume a conversation`);
    const open = new Set(this.sessions.list().filter((s) => s.status === 'running' || s.status === 'starting').map((s) => s.conversationId));
    const last = (await listConversations(cliName(provider), project.path, { home: this.opts.conversationHome })).find((c) => !open.has(c.id));
    if (!last) throw new Error(`no saved ${cliName(provider)} conversation in ${project.name} to resume`);
    return last.id;
  }

  private setConversation(info: SessionInfo, conversationId: string) {
    info.conversationId = conversationId;
    this.db.saveSession(info);
    this.bus.emit('terminal.conversation', { sessionId: info.id, conversationId });
  }

  /**
   * Links each new box to the conversation its CLI saved on disk, so the box can be resumed after it closes.
   * A conversation belongs to a box of the same CLI and folder that started before it; with several such boxes,
   * the one whose Enter came last before the conversation appeared wins.
   */
  async findConversations() {
    if (this.scanning) return;
    const all = this.sessions.list();
    const waiting = all.filter((s) => !s.conversationId && (s.status === 'running' || s.status === 'starting'));
    if (!waiting.length) return;
    this.scanning = true;
    try {
      const claimed = new Set(all.map((s) => s.conversationId).filter(Boolean));
      const groups = new Map<string, { cli: string; folder: string; boxes: SessionInfo[] }>();
      for (const s of waiting) {
        const provider = this.registry.listProviders().find((p) => p.id === s.providerId);
        const project = this.projects.find((p) => p.id === s.projectId);
        if (!provider?.command || !project || !canResume(provider)) continue;
        const key = `${cliName(provider)}|${project.path}`;
        const g = groups.get(key) ?? { cli: cliName(provider), folder: project.path, boxes: [] };
        g.boxes.push(s);
        groups.set(key, g);
      }
      for (const g of groups.values()) {
        const since = Math.min(...g.boxes.map((s) => s.startedAt)) - 2000;
        const found = (await listConversations(g.cli, g.folder, { since, home: this.opts.conversationHome })).filter((c) => !claimed.has(c.id) && c.createdAt >= since).sort((a, b) => a.createdAt - b.createdAt);
        for (const c of found) {
          const open = g.boxes.filter((s) => !s.conversationId && s.startedAt <= c.createdAt + 2000);
          if (!open.length) continue;
          const typed = open.filter((s) => (this.lastSubmit.get(s.id) ?? Infinity) <= c.createdAt + 2000).sort((a, b) => this.lastSubmit.get(b.id)! - this.lastSubmit.get(a.id)!);
          const box = typed[0] ?? open.sort((a, b) => a.startedAt - b.startedAt)[0];
          this.setConversation(box, c.id);
          claimed.add(c.id);
        }
      }
    } catch (err) {
      this.bus.emit('orchestra.log', { level: 'warn', message: `conversation scan failed: ${(err as Error).message}` });
    } finally {
      this.scanning = false;
    }
  }

  /** Last known provider health (installed / version / auth). Refreshed at startup and periodically. */
  providerHealth: Record<string, any> = {};
  private healthTimer?: NodeJS.Timeout;

  async health() {
    const clis = await detectClis(this.registry.listProviders().filter((p) => p.command).map((p) => ({ id: p.id, command: p.command! })));
    const out: Record<string, any> = {};
    for (const p of this.registry.listProviders()) {
      const adapter = this.registry.adapter(p.id);
      const h = adapter ? await adapter.healthCheck().catch((e) => ({ installed: false, detail: String(e) })) : { installed: false };
      const cli = clis.find((c) => c.id === p.id);
      out[p.id] = { ...h, ...(cli ?? {}), simulated: this.simulate && p.id !== 'shell', checkedAt: Date.now() };
    }
    return out;
  }

  /**
   * Detect installed CLIs and sync agent availability: a CLI removed from the
   * computer makes its agents unavailable (router skips them, UI shows "missing");
   * re-installing is picked up on the next refresh.
   */
  async refreshHealth() {
    const prev = this.providerHealth;
    this.providerHealth = await this.health();
    for (const a of this.registry.listAgents()) {
      const prov = this.registry.provider(a.provider);
      const h = this.providerHealth[prov.id];
      if (!h) continue;
      // API providers stay "available" even without a key so the UI can explain the failure; CLIs must exist on PATH.
      const available = prov.type === 'api' ? true : !!h.installed || (this.simulate && prov.id !== 'shell');
      const was = this.registry.isAvailable(a.id);
      this.registry.setAvailable(a.id, available);
      if (was !== available || !prev[prov.id]) {
        this.bus.emit('orchestra.log', { level: available ? 'info' : 'warn', message: `${a.displayName ?? a.id}: ${available ? `available (${h.version ?? prov.name})` : `CLI "${prov.command}" not found on this computer`} ` });
      }
    }
    this.bus.emit('agent.availability' as any, { health: this.providerHealth } as any);
    return this.providerHealth;
  }

  startHealthLoop(intervalMs = 60_000) {
    void this.refreshHealth();
    this.healthTimer = setInterval(() => void this.refreshHealth(), intervalMs);
  }

  state() {
    const visible = this.visibleProjectIds();
    return {
      workspace: {
        id: this.config.id,
        name: this.config.name,
        simulate: this.simulate,
        terminalBackend: this.sessions.backend,
        flavor: process.env.ORCHESTRA_FLAVOR === 'test' ? 'test' : 'normal',
        version: process.env.ORCHESTRA_VERSION ?? '0.2.0',
        home: process.env.ORCHESTRA_HOME ?? process.cwd(),
      },
      providerHealth: this.providerHealth,
      projects: this.projects.filter((p) => visible.has(p.id)),
      agents: this.registry.listAgents().map((a) => ({ ...a, available: this.registry.isAvailable(a.id), provider: this.registry.provider(a.provider), resumable: canResume(this.registry.provider(a.provider)) })),
      providers: this.registry.listProviders(),
      sessions: this.sessions.list().filter((s) => visible.has(s.projectId)),
      tasks: this.tasks.list().filter((t) => visible.has(t.projectId)),
      quota: this.quota.all(),
      pendingPermissions: this.prompter.list(),
      workflows: this.config.workflows,
      qaPolicy: this.config.qaPolicy,
      limits: this.config.limits,
      runs: [...this.runs.entries()].map(([, r]) => ({ taskId: r.rootTaskId, kind: r.kind, calls: r.guard.calls })),
      editGuard: this.editGuard.snapshot(),
      bypassPermissions: this.bypassPermissions,
      profiles: this.profilesState(),
      mindmapLinks: this.profiles.links(),
    };
  }

  /** Terminal input from the UI goes through the edit guard (it may hold back an Enter). */
  input(sessionId: string, data: string) {
    if (/[\r\n]/.test(String(data ?? ''))) this.lastSubmit.set(sessionId, Date.now());
    this.editGuard.input(sessionId, String(data ?? ''));
  }

  setEditGuardMode(mode: EditGuardMode) {
    if (!['queue', 'warn', 'off'].includes(mode)) throw new Error(`edit guard mode must be queue, warn or off`);
    this.editGuard.setMode(mode);
    this.profiles.setSettings({ editGuard: mode });
  }

  /** Applies to CLI sessions started from now on and to every headless task. */
  setBypassPermissions(on: boolean) {
    if (typeof on !== 'boolean') throw new Error('bypass permissions: "on" must be true or false');
    this.bypassPermissions = on;
    this.profiles.setSettings({ bypassPermissions: on });
    this.bus.emit('orchestra.log', { level: on ? 'warn' : 'info', message: on ? 'Bypass permissions ON: CLIs run without their own permission prompts (new sessions and all headless tasks)' : 'Bypass permissions off' });
    return { on };
  }

  // ---- orchestration entry points -------------------------------------------------

  private track(kind: string) {
    const controller = new AbortController();
    const guard = new BudgetGuard(this.config.limits);
    const key = uuidGen();
    this.runs.set(key, { controller, guard, kind });
    return {
      key,
      controller,
      guard,
      /** Ties the run to its root task so stopping one task cannot abort another task's run. */
      onRoot: (taskId: string) => {
        const r = this.runs.get(key);
        if (r) r.rootTaskId = taskId;
      },
      done: () => this.runs.delete(key),
    };
  }

  /** Runs a headless task once no CLI session or other task is writing to the project. */
  private async exclusive<T>(projectId: string, label: string, run: { controller: AbortController }, fn: () => Promise<T>): Promise<T> {
    const release = await this.editGuard.acquireTask(projectId, label, run.controller.signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async qa(input: { projectId: string; hintFiles?: string[]; force?: string; noEscalate?: boolean; instructions?: string; title?: string }) {
    const run = this.track('qa');
    try {
      return await this.exclusive(input.projectId, input.title ?? 'QA', run, () => runQaWorkflow(this.deps, {
        projectId: input.projectId,
        hintFiles: input.hintFiles,
        instructions: input.instructions,
        title: input.title,
        noEscalate: input.noEscalate,
        override: input.force ? { forceAgentId: input.force } : undefined,
        guard: run.guard,
        signal: run.controller.signal,
        mode: 'solo',
        onRoot: run.onRoot,
      }));
    } finally {
      run.done();
    }
  }

  async orchestra(input: { projectId: string; request: string; workflow?: string; force?: string; skipQa?: boolean; noEscalate?: boolean; onRoot?: (taskId: string) => void }) {
    const wf = this.config.workflows[input.workflow ?? 'feature'];
    if (!wf) throw new Error(`Unknown workflow ${input.workflow}`);
    const run = this.track('orchestra');
    try {
      if (wf.mode === 'relay') {
        return await this.exclusive(input.projectId, `Relay: ${input.request.slice(0, 40)}`, run, () =>
          runRelay(this.deps, { projectId: input.projectId, request: input.request, builder: wf.builder ?? wf.lead, tester: wf.tester, observer: wf.observer, workflowId: wf.id, guard: run.guard, signal: run.controller.signal, onRoot: (id: string) => { run.onRoot(id); input.onRoot?.(id); } }),
        );
      }
      return await this.exclusive(input.projectId, `Orchestra: ${input.request.slice(0, 40)}`, run, () => runOrchestra(this.deps, { projectId: input.projectId, request: input.request, workflow: wf, override: input.force ? { forceAgentId: input.force } : undefined, skipQa: input.skipQa, noEscalate: input.noEscalate, guard: run.guard, signal: run.controller.signal, onRoot: (id: string) => { run.onRoot(id); input.onRoot?.(id); } }));
    } finally {
      run.done();
    }
  }

  async council(input: { projectId: string; topic: string; participants?: string[]; maxRounds?: number; workflow?: string }) {
    const wf = input.workflow ? this.config.workflows[input.workflow] : undefined;
    const run = this.track('council');
    try {
      return await runCouncil(this.deps, { projectId: input.projectId, topic: input.topic, participants: input.participants ?? wf?.participants ?? ['architect', 'coder'], limits: { maxRounds: input.maxRounds ?? wf?.maxRounds, requireConsensus: wf?.requireConsensus }, guard: run.guard, signal: run.controller.signal, onRoot: run.onRoot });
    } finally {
      run.done();
    }
  }

  async ask(input: { projectId: string; from?: string; to: string; question: string; justification?: ReserveJustification[]; files?: string[] }) {
    const run = this.track('ask');
    try {
      const def = this.registry.agent(input.to);
      const justification = input.justification ?? (def.reserveAgent ? (['user_requested'] as ReserveJustification[]) : undefined);
      return await askAgent(this.deps, { fromAgentId: input.from ?? 'user', toAgentId: input.to, projectId: input.projectId, question: input.question, justification, files: input.files, guard: run.guard, signal: run.controller.signal, onRoot: run.onRoot });
    } finally {
      run.done();
    }
  }

  /** Solo mode: one agent, one task, routed (or forced), no QA chain. */
  async solo(input: { projectId: string; request: string; kind?: any; force?: string; onRoot?: (taskId: string) => void }) {
    const run = this.track('solo');
    try {
      const project = this.project(input.projectId);
      const kind = input.kind ?? 'implement_feature';
      const task = this.tasks.create({ title: input.request.slice(0, 80), projectId: project.id, kind, mode: 'solo', description: input.request });
      run.onRoot(task.id);
      input.onRoot?.(task.id);
      const override: RoutingOverride | undefined = input.force ? { forceAgentId: input.force } : undefined;
      const decision = this.router.route({ taskId: task.id, kind, override, justification: input.force ? ['user_requested'] : undefined });
      this.tasks.recordRouting(task.id, decision);
      if (!decision.selectedAgentId) {
        this.tasks.fail(task.id, decision.summary.join(' | '));
        return { taskId: task.id, status: 'failed', explanation: decision.summary };
      }
      this.tasks.assign(task.id, decision.selectedAgentId);
      const { executeAttempt } = await import('@orchestra/core');
      const agentId = decision.selectedAgentId;
      // Context is read after the turn is granted so it sees what the previous writer left.
      const out = await this.exclusive(project.id, `Solo: ${input.request.slice(0, 40)}`, run, async () => {
        const ctx = await this.deps.context.buildTaskContext(project, { instructions: input.request });
        return executeAttempt(this.deps, { task, agentId, project, ctx, description: input.request, writeScope: ['**'], guard: run.guard, signal: run.controller.signal });
      });
      if (out.result.status === 'completed') this.tasks.complete(task.id, out.result.summary);
      else this.tasks.fail(task.id, out.result.summary);
      return { taskId: task.id, status: out.result.status, summary: out.result.summary, changedFiles: out.result.changedFiles, explanation: decision.summary };
    } finally {
      run.done();
    }
  }

  async shell(input: { projectId: string; command: string }) {
    const project = this.project(input.projectId);
    const { action, policy } = this.permissions.evaluateShell(input.command, { projectId: project.id, agentId: 'shell', mode: 'solo' });
    if (policy === 'deny') return { ok: false, action, policy, output: `denied by permission engine (${action})` };
    const r = await exec({ command: input.command, cwd: project.path, shell: true, timeoutMs: 5 * 60 * 1000 });
    return { ok: r.exitCode === 0, action, policy, exitCode: r.exitCode, output: (r.stdout + '\n' + r.stderr).trim() };
  }

  stopAll(reason = 'user kill switch') {
    for (const r of this.runs.values()) {
      r.guard.kill();
      r.controller.abort();
    }
    for (const t of this.tasks.list()) if (!['completed', 'failed', 'cancelled'].includes(t.status)) this.tasks.cancel(t.id);
    for (const s of this.sessions.list()) if (s.agentId !== 'shell') this.sessions.stop(s.id);
    this.bus.emit('kill.all', { reason });
  }

  stopTask(taskId: string) {
    const task = this.tasks.get(taskId);
    const all = this.tasks.list();
    // the stopped subtree
    const ids = new Set([taskId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of all) {
        if (t.parentTaskId && ids.has(t.parentTaskId) && !ids.has(t.id)) {
          ids.add(t.id);
          grew = true;
        }
      }
    }
    // ancestors: stopping a stage also stops the workflow that owns it
    const byId = new Map(all.map((t) => [t.id, t] as const));
    const owners = new Set<string>();
    for (let p = byId.get(taskId)?.parentTaskId; p && !owners.has(p); p = byId.get(p)?.parentTaskId) owners.add(p);
    const treeOf = (rootId: string) => {
      const set = new Set<string>([rootId]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const t of all) {
          if (t.parentTaskId && set.has(t.parentTaskId) && !set.has(t.id)) {
            set.add(t.id);
            grew = true;
          }
        }
      }
      return set;
    };
    const abortedRoots = new Set<string>();
    for (const r of this.runs.values()) if (r.rootTaskId && (ids.has(r.rootTaskId) || owners.has(r.rootTaskId))) {
      r.controller.abort();
      abortedRoots.add(r.rootTaskId);
    }
    // the aborted run's own tree goes to cancelled too, so no sibling hangs 'running' forever
    for (const rootId of abortedRoots) for (const id of treeOf(rootId)) ids.add(id);
    for (const id of ids) {
      const t = this.tasks.get(id);
      if (!['completed', 'failed', 'cancelled'].includes(t.status)) this.tasks.cancel(id);
      if (t.assignedAgentId) void this.registry.resolve(t.assignedAgentId).adapter.cancelTask(id);
    }
    return task;
  }

  // ---- change detection -----------------------------------------------------------

  // A failed git call (Windows can refuse a spawn with UNKNOWN) must not take the daemon and every CLI box down.
  private async pollChanges() {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const p of this.projects) {
        try {
          await this.pollProject(p);
        } catch (err) {
          console.error(`[orchestra] change poll failed for ${p.name}:`, err);
        }
      }
    } finally {
      this.polling = false;
    }
  }

  private async pollProject(p: Project) {
    if (!(await this.git.isRepo(p.path))) return;
    const changed = await this.git.changedFiles(p.path);
    const key = changed.sort().join('\n');
    const prev = this.lastChanged.get(p.id);
    if (prev === undefined) {
      this.lastChanged.set(p.id, key);
      return;
    }
    if (key !== prev) {
      this.lastChanged.set(p.id, key);
      this.quiet.set(p.id, Date.now());
      this.bus.emit('git.diff.updated', { projectId: p.id, changedFiles: changed });
      this.db.saveGitSnapshot(p.id, await this.git.headCommit(p.path), changed);
    } else if (this.autoQa && changed.length && this.quiet.has(p.id) && Date.now() - this.quiet.get(p.id)! > 20_000) {
      this.quiet.delete(p.id);
      const hasAgentSession = this.sessions.list().some((s) => s.projectId === p.id && s.status === 'running' && s.agentId !== 'shell');
      const busy = this.tasks.list({ projectId: p.id }).some((t) => ['queued', 'running', 'testing'].includes(t.status));
      if (hasAgentSession && !busy) {
        this.bus.emit('orchestra.log', { level: 'info', message: `auto-QA triggered for ${p.name} (${changed.length} changed files)` });
        void this.qa({ projectId: p.id, hintFiles: changed, title: `Auto QA: ${p.name}` });
      }
    }
  }

  close() {
    if (this.watcher) clearInterval(this.watcher);
    if (this.healthTimer) clearInterval(this.healthTimer);
    if (this.conversationTimer) clearInterval(this.conversationTimer);
    this.editGuard.close();
    this.sessions.stopAll();
    this.db.close();
  }
}

export async function detectProjectCommands(dir: string): Promise<{ test?: string; build?: string; lint?: string; language?: string; framework?: string }> {
  try {
    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
    const s = pkg.scripts ?? {};
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const framework = deps.next ? 'next' : deps.react ? 'react' : deps.vue ? 'vue' : deps.express ? 'express' : deps.fastify ? 'fastify' : undefined;
    return { test: s.test ? 'npm test' : undefined, build: s.build ? 'npm run build' : undefined, lint: s.lint ? 'npm run lint' : undefined, language: 'typescript' in deps || pkg.types ? 'typescript' : 'javascript', framework };
  } catch {
    /* not node */
  }
  for (const f of ['pyproject.toml', 'pytest.ini', 'setup.py', 'requirements.txt']) {
    try {
      await readFile(path.join(dir, f));
      return { test: 'python -m pytest -q', language: 'python' };
    } catch {
      /* continue */
    }
  }
  try {
    await readFile(path.join(dir, 'Cargo.toml'));
    return { test: 'cargo test', build: 'cargo build', language: 'rust' };
  } catch {
    /* continue */
  }
  try {
    await readFile(path.join(dir, 'go.mod'));
    return { test: 'go test ./...', build: 'go build ./...', language: 'go' };
  } catch {
    /* continue */
  }
  return {};
}
