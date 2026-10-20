import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@orchestra/runtime';
import { App } from './app.ts';
import { createHttpServer } from './http.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.ORCHESTRA_PORT ?? 7777);
const simulate = process.env.ORCHESTRA_SIMULATE === '1';

// ORCHESTRA_HOME: where config + state live. Dev: repo cwd. Packaged app: Electron userData.
const home = process.env.ORCHESTRA_HOME ? path.resolve(process.env.ORCHESTRA_HOME) : process.cwd();
mkdirSync(home, { recursive: true });
let configFile = process.env.ORCHESTRA_CONFIG ?? path.join(home, 'orchestra.config.yaml');
if (!existsSync(configFile)) {
  // Seed a commented default config so users can discover the knobs.
  const seed = process.env.ORCHESTRA_SEED_CONFIG ?? path.resolve(here, '../../../orchestra.config.yaml');
  if (existsSync(seed) && path.resolve(seed) !== path.resolve(configFile)) copyFileSync(seed, configFile);
}
const { config, secretSources, file } = await loadConfig(existsSync(configFile) ? configFile : undefined);
if (process.env.ORCHESTRA_HOME) {
  // In a packaged install the repo's sample project does not exist; drop projects whose folder is missing.
  config.projects = config.projects.filter((p) => existsSync(p.path));
}
const app = new App({ config, secretSources, simulate, dbFile: path.join(home, '.orchestra', 'orchestra.sqlite'), watchIntervalMs: 5000, conversationScanMs: 4000, autoQa: process.env.ORCHESTRA_AUTO_QA === '1' });
const webDist = process.env.ORCHESTRA_WEB_DIST ?? path.resolve(here, '../../web/dist');
const server = createHttpServer(app, existsSync(webDist) ? webDist : undefined);

// Local-first: never expose the daemon (which can spawn shells) beyond loopback.
server.listen(port, process.env.ORCHESTRA_HOST ?? '127.0.0.1', () => {
  console.log(`[orchestra] daemon on http://localhost:${port}  (home: ${home}, config: ${file ?? 'defaults'}, simulate=${simulate}, terminals=${app.sessions.backend}, flavor=${process.env.ORCHESTRA_FLAVOR ?? 'normal'})`);
  console.log(`[orchestra] projects: ${app.projects.map((p) => `${p.name} -> ${p.path}`).join(', ') || 'none (add via UI or orchestra.config.yaml)'}`);
  if (!existsSync(webDist)) console.log('[orchestra] UI: run `npm run dev:web` (Vite proxies /api and /ws to this daemon)');
  app.startHealthLoop();
});

const shutdown = () => {
  console.log('\n[orchestra] shutting down');
  app.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
// The daemon owns every CLI box: exiting on one stray error closes all of them. Log and keep running.
process.on('uncaughtException', (err) => console.error('[orchestra] uncaught exception (daemon kept running):', err));
process.on('unhandledRejection', (err) => console.error('[orchestra] unhandled rejection (daemon kept running):', err));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
