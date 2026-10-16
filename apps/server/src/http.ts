import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { App } from './app.ts';

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.map': 'application/json' };

export function createHttpServer(app: App, staticDir?: string) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('access-control-allow-methods', 'GET,POST,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.end();
    try {
      if (url.pathname.startsWith('/api/')) {
        const body = req.method === 'POST' ? await readJson(req) : {};
        const result = await route(app, req.method ?? 'GET', url, body);
        if (result === undefined) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: 'not found' }));
        }
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify(result));
      }
      if (staticDir) return serveStatic(staticDir, url.pathname, res);
      res.statusCode = 404;
      res.end('Orchestra daemon. UI not built: run `npm run build:web` or `npm run dev:web`.');
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<WebSocket>();
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'hello', payload: app.state(), ts: Date.now(), id: 'hello' }));
    ws.on('message', (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (m.type === 'terminal.input') app.input(m.sessionId, m.data);
        if (m.type === 'terminal.resize') app.sessions.resize(m.sessionId, m.cols, m.rows);
      } catch {
        /* ignore */
      }
    });
    ws.on('close', () => clients.delete(ws));
  });
  app.bus.on('*', (e) => {
    const msg = JSON.stringify(e);
    for (const c of clients) if (c.readyState === c.OPEN) c.send(msg);
  });
  return server;
}

async function route(app: App, method: string, url: URL, body: any): Promise<unknown> {
  const p = url.pathname.replace(/^\/api/, '');
  const seg = p.split('/').filter(Boolean);
  const q = url.searchParams;

  if (method === 'GET' && p === '/state') return app.state();
  if (method === 'GET' && p === '/health') return app.providerHealth;
  if (method === 'POST' && p === '/health/refresh') return app.refreshHealth();
  if (method === 'GET' && p === '/events') return app.db.recentEvents(Number(q.get('limit') ?? 300), q.get('types')?.split(',').filter(Boolean));
  if (method === 'GET' && p === '/layout') return app.layout(q.get('profile') ?? undefined);
  if (method === 'POST' && p === '/layout') return (app.saveLayout(q.get('profile') ?? undefined, body), { ok: true });
  if (method === 'GET' && p === '/mindmap') return app.mindmap(q.get('profile') ?? undefined);
  if (method === 'POST' && p === '/mindmap') return (app.saveMindmap(q.get('profile') ?? undefined, body), { ok: true });
  if (method === 'POST' && p === '/mindmap/send') return app.sendMindmapNode(body);
  if (seg[0] === 'profiles') {
    if (method === 'GET' && seg.length === 1) return app.profilesState();
    if (method === 'POST' && seg.length === 1) return app.createProfile(body?.name);
    if (method === 'POST' && seg[1] && seg[2] === 'activate') return app.activateProfile(seg[1]);
    if (method === 'POST' && seg[1] && seg[2] === 'rename') return app.renameProfile(seg[1], body?.name);
    if (method === 'DELETE' && seg[1]) return app.deleteProfile(seg[1]);
  }
  if (method === 'GET' && p === '/edit-guard') return app.editGuard.snapshot();
  if (method === 'POST' && p === '/edit-guard') return (app.setEditGuardMode(body?.mode), app.editGuard.snapshot());
  if (method === 'GET' && p === '/bypass') return { on: app.bypassPermissions };
  if (method === 'POST' && p === '/bypass') return app.setBypassPermissions(body?.on);
  if (method === 'GET' && p === '/fs/exists') return { exists: await pathExists(q.get('path') ?? '') };

  if (seg[0] === 'projects') {
    if (method === 'POST' && seg.length === 1) return app.addProject(body);
    if (method === 'POST' && seg[1] && seg[2] === 'commands') return app.setTestCommand(seg[1], String(body?.test ?? ''));
    if (method === 'DELETE' && seg[1]) return (app.removeProject(seg[1]), { ok: true });
    if (method === 'GET' && seg[1] && seg[2] === 'changes') {
      const project = app.project(seg[1]);
      return { changedFiles: await app.git.changedFiles(project.path), diff: await app.git.diff(project.path, { maxChars: 20000 }) };
    }
  }
  if (seg[0] === 'sessions') {
    if (method === 'POST' && seg.length === 1) return app.startSession(body);
    if (method === 'DELETE' && seg[1]) return (app.sessions.remove(seg[1]), { ok: true });
    if (method === 'GET' && seg[1] && seg[2] === 'scrollback') return { data: app.sessions.scrollback(seg[1]) };
    if (method === 'POST' && seg[1] && seg[2] === 'resize') return (app.sessions.resize(seg[1], body.cols, body.rows), { ok: true });
    if (method === 'POST' && seg[1] && seg[2] === 'input') return (app.input(seg[1], body.data), { ok: true });
    if (method === 'POST' && seg[1] && seg[2] === 'release') return { released: app.editGuard.release(seg[1]) };
    if (method === 'POST' && seg[1] && seg[2] === 'cancel-queued') return { cancelled: app.editGuard.cancel(seg[1]) };
  }
  if (seg[0] === 'tasks') {
    if (method === 'GET' && seg.length === 1) return app.tasks.list(q.get('projectId') ? { projectId: q.get('projectId')! } : undefined);
    if (method === 'GET' && seg[1]) return app.tasks.get(seg[1]);
    if (method === 'POST' && seg[1] && seg[2] === 'cancel') return app.stopTask(seg[1]);
  }
  if (method === 'POST' && p === '/qa') return fire(app.qa(body));
  if (method === 'POST' && p === '/orchestra') return fire(app.orchestra(body));
  if (method === 'POST' && p === '/council') return fire(app.council(body));
  if (method === 'POST' && p === '/ask') return app.ask(body);
  if (method === 'POST' && p === '/solo') return fire(app.solo(body));
  if (method === 'POST' && p === '/shell') return app.shell(body);
  if (method === 'POST' && seg[0] === 'quota' && seg[1]) return (app.quota.setState(seg[1], body.state, 'user'), app.quota.status(seg[1]));
  if (method === 'POST' && seg[0] === 'permissions' && seg[1]) return { resolved: app.prompter.resolve(seg[1], !!body.approve) };
  if (method === 'POST' && seg[0] === 'agents' && seg[1] && seg[2] === 'availability') return (app.registry.setAvailable(seg[1], !!body.available), { ok: true });
  if (method === 'POST' && p === '/stop-all') return (app.stopAll(body.reason), { ok: true });
  return undefined;
}

async function pathExists(p: string) {
  try {
    return p.length > 0 && statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Long-running workflows return immediately; progress streams over WS. */
function fire(promise: Promise<any>) {
  promise.catch(() => {});
  return { started: true };
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(dir: string, pathname: string, res: http.ServerResponse) {
  let file = path.join(dir, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(dir, 'index.html');
  res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream');
  createReadStream(file).pipe(res);
}
