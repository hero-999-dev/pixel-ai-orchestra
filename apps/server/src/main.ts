import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@orchestra/runtime';
import { App } from './app.ts';
import { createHttpServer } from './http.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.ORCHESTRA_PORT ?? 7777);
const simulate = process.env.ORCHESTRA_SIMULATE === '1';

const { config, secretSources, file } = await loadConfig(process.env.ORCHESTRA_CONFIG);
const app = new App({ config, secretSources, simulate, watchIntervalMs: 5000, autoQa: process.env.ORCHESTRA_AUTO_QA === '1' });
const webDist = path.resolve(here, '../../web/dist');
const server = createHttpServer(app, existsSync(webDist) ? webDist : undefined);

// Local-first: never expose the daemon (which can spawn shells) beyond loopback.
server.listen(port, process.env.ORCHESTRA_HOST ?? '127.0.0.1', () => {
  console.log(`[orchestra] daemon on http://localhost:${port}  (config: ${file ?? 'defaults'}, simulate=${simulate}, terminals=${app.sessions.backend})`);
  console.log(`[orchestra] projects: ${app.projects.map((p) => `${p.name} -> ${p.path}`).join(', ') || 'none (add via UI or orchestra.config.yaml)'}`);
  if (!existsSync(webDist)) console.log('[orchestra] UI: run `npm run dev:web` (Vite proxies /api and /ws to this daemon)');
});

const shutdown = () => {
  console.log('\n[orchestra] shutting down');
  app.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
