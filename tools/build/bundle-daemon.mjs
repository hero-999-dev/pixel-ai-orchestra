// Bundles the daemon (apps/server/src/main.ts) into build/daemon/daemon.mjs for the packaged app.
// The packaged app runs it with Electron as Node (ELECTRON_RUN_AS_NODE=1). node-pty stays external
// (native module, shipped in the app's node_modules); the banner gives the ESM bundle a `require`
// so bundled CommonJS dependencies can load Node built-ins.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outfile = path.join(root, 'build', 'daemon', 'daemon.mjs');

await build({
  entryPoints: [path.join(root, 'apps', 'server', 'src', 'main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['node-pty'],
  banner: { js: "import { createRequire as __orchestraCreateRequire } from 'node:module'; const require = __orchestraCreateRequire(import.meta.url);" },
  logLevel: 'info',
});
