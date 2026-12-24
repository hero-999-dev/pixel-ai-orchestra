// Windows installers: `npm run dist:win` (Orchestra) / `npm run dist:win:test` (Test Orchestra).
// Builds the web UI and the daemon bundle, then packs an NSIS installer into release/<flavour>/.
// The app is not packed into asar: the daemon runs from build/daemon/daemon.mjs with Electron as Node.
// appIds must not change - NSIS derives the uninstall GUID from them, so a new installer upgrades
// the installed copy in place only while they stay the same.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, build, Platform } from 'electron-builder';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const test = process.argv.includes('--test');
if (test && !process.argv.includes('--legacy')) {
  await import('./dist-office.mjs');
  process.exit(0);
}
const flavor = test ? 'test' : 'normal';
const productName = test ? 'Test Orchestra' : 'Orchestra';
const icon = test ? 'assets/orchestra-test.ico' : 'assets/orchestra.ico';

const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit', shell: true });
run('npm run build:web');
run('node tools/build/bundle-daemon.mjs');

const extraResources = [{ from: 'examples', to: 'examples' }];
// Test flavour carries every doc: docs/ plus the root *.md (log, test, memory, README).
if (test) extraResources.push({ from: 'docs', to: 'docs' }, { from: '.', to: 'docs', filter: ['*.md'] });

const files = await build({
  projectDir: root,
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  publish: 'never',
  config: {
    appId: test ? 'dev.hero999.orchestra.test' : 'dev.hero999.orchestra',
    productName,
    executableName: productName,
    asar: false,
    // node-pty 1.1.0 is N-API with win32 prebuilds; rebuilding needs a C++ toolchain this machine lacks.
    npmRebuild: false,
    directories: { output: `release/${flavor}`, buildResources: 'assets' },
    extraMetadata: { name: test ? 'test-orchestra' : 'orchestra', orchestraFlavor: flavor },
    files: ['package.json', 'apps/desktop/**', 'apps/web/dist/**', 'build/daemon/**', 'assets/**', 'orchestra.config.yaml'],
    extraResources,
    win: { icon },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      installerIcon: icon,
      uninstallerIcon: icon,
      shortcutName: productName,
      artifactName: `${test ? 'Test-Orchestra' : 'Orchestra'}-Setup-\${version}.\${ext}`,
    },
    publish: { provider: 'github', owner: 'hero-999-dev', repo: 'ai-orchestra' },
  },
});
console.log(files.join('\n'));
