// Orchestra desktop shell.
//   dev:      runs the daemon with the system Node + tsx from the repo (no Electron ABI rebuild needed)
//   packaged: runs the bundled daemon (build/daemon/daemon.mjs) with Electron as Node; state lives in userData
// Exposes a native folder picker, menu commands and app info to the UI through preload.cjs.
const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const { spawn, execSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');

const packaged = app.isPackaged;
const root = packaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const flavor = process.env.ORCHESTRA_FLAVOR || pkg.orchestraFlavor || (process.argv.includes('--test-flavor') ? 'test' : 'normal');
const productName = flavor === 'test' ? 'Test Orchestra' : 'Orchestra';
const simulate = process.argv.includes('--simulate') || process.env.ORCHESTRA_SIMULATE === '1';
const iconFile = flavor === 'test' ? 'orchestra-test' : 'orchestra';

// Separate identity + data folder per flavour so both can be installed/run side by side.
app.setName(productName);
app.setPath('userData', path.join(app.getPath('appData'), productName));
const home = app.getPath('userData');

let daemon = null;
let win = null;
let quitting = false;
let restarts = []; // times of automatic restarts, to give up on a crash loop
let port = Number(process.env.ORCHESTRA_PORT || 0);

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function isUp(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function ensureBuilt() {
  if (packaged) return;
  if (!fs.existsSync(path.join(root, 'apps', 'web', 'dist', 'index.html'))) execSync('npm run build:web', { cwd: root, stdio: 'inherit', shell: true });
  if (!fs.existsSync(path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'))) throw new Error('dependencies missing: run `npm run setup`');
}

function daemonSpec() {
  const env = {
    ...process.env,
    ORCHESTRA_PORT: String(port),
    ORCHESTRA_SIMULATE: simulate ? '1' : '',
    ORCHESTRA_FLAVOR: flavor,
    ORCHESTRA_VERSION: app.getVersion(),
    ORCHESTRA_HOME: packaged ? home : '',
  };
  if (packaged) {
    env.ELECTRON_RUN_AS_NODE = '1';
    env.ORCHESTRA_WEB_DIST = path.join(root, 'apps', 'web', 'dist');
    env.ORCHESTRA_SEED_CONFIG = path.join(root, 'orchestra.config.yaml');
    env.ORCHESTRA_HOME = home;
    return { cmd: process.execPath, args: [path.join(root, 'build', 'daemon', 'daemon.mjs')], env, cwd: home };
  }
  delete env.ELECTRON_RUN_AS_NODE;
  return { cmd: process.platform === 'win32' ? 'node.exe' : 'node', args: [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'apps', 'server', 'src', 'main.ts')], env, cwd: root };
}

async function startDaemon() {
  if (!port) port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  if (await isUp(url + 'api/state')) return url; // already running (e.g. dev:server)
  const spec = daemonSpec();
  const log = fs.createWriteStream(path.join(home, 'daemon.log'), { flags: 'a' });
  const child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  daemon = child;
  daemon.stdout.on('data', (d) => {
    log.write(d);
    process.stdout.write(`[daemon] ${d}`);
  });
  daemon.stderr.on('data', (d) => {
    log.write(d);
    process.stderr.write(`[daemon] ${d}`);
  });
  child.on('exit', (code) => {
    if (daemon !== child) return; // stopped on purpose
    daemon = null;
    log.write(`[desktop] daemon exited with code ${code}\n`);
    const now = Date.now();
    restarts = restarts.filter((t) => now - t < 120_000);
    const restart = !quitting && restarts.length < 5;
    if (win && !win.isDestroyed()) win.webContents.send('daemon-exit', { code, restarting: restart });
    if (!restart) return;
    restarts.push(now);
    // Same port: the UI's WebSocket reconnects on its own. The CLI boxes died with the old daemon.
    setTimeout(() => {
      startDaemon()
        .then(() => win && !win.isDestroyed() && win.webContents.send('daemon-restarted'))
        .catch((err) => log.write(`[desktop] daemon restart failed: ${err && err.message ? err.message : err}\n`));
    }, 1000);
  });
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isUp(url + 'api/state')) return url;
    if (!daemon) break;
  }
  throw new Error(`daemon did not start; see ${path.join(home, 'daemon.log')}`);
}

function stopDaemon() {
  if (!daemon) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(daemon.pid), '/T', '/F'], { windowsHide: true });
    else daemon.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  daemon = null;
}

async function createWindow(url) {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 650,
    title: productName,
    backgroundColor: '#0b0e14',
    icon: path.join(root, 'assets', process.platform === 'win32' ? `${iconFile}.ico` : `${iconFile}.png`),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    shell.openExternal(u);
    return { action: 'deny' };
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  await win.loadURL(url);
  // Dev hook: ORCHESTRA_SCREENSHOT=<file.png> captures the window content after load (used by docs/tests).
  if (process.env.ORCHESTRA_SCREENSHOT) {
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.ORCHESTRA_SCREENSHOT, img.toPNG());
      if (process.env.ORCHESTRA_SCREENSHOT_QUIT === '1') app.quit();
    }, 5000);
  }
}

function docsDir() {
  if (packaged) return path.join(process.resourcesPath, 'docs');
  return path.join(root, 'docs');
}

function buildMenu() {
  const send = (cmd) => win && win.webContents.send('menu', cmd);
  const docs = docsDir();
  const helpItems = [
    { label: 'AI Orchestra Web (handover)', click: () => (fs.existsSync(path.join(docs, 'handover.html')) ? shell.openPath(path.join(docs, 'handover.html')) : shell.openExternal('https://hero-999-dev.github.io/ai-orchestra/handover.html')) },
    { label: 'Download page / releases', click: () => shell.openExternal('https://hero-999-dev.github.io/ai-orchestra/') },
    { type: 'separator' },
    { label: 'Open data folder', click: () => shell.openPath(home) },
    { label: 'Open daemon log', click: () => shell.openPath(path.join(home, 'daemon.log')) },
  ];
  if (fs.existsSync(docs)) helpItems.push({ label: 'Open bundled docs folder', click: () => shell.openPath(docs) });
  if (!packaged) helpItems.push({ label: 'Open repository folder', click: () => shell.openPath(root) });
  helpItems.push({ type: 'separator' }, { label: `${productName} ${app.getVersion()} · Electron ${process.versions.electron} · Node ${process.versions.node}`, enabled: false });
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Add project folder…', accelerator: 'CmdOrCtrl+O', click: () => send('add-project') },
        { label: 'Add CLI session…', accelerator: 'CmdOrCtrl+N', click: () => send('add-agent') },
        { label: 'Re-detect installed CLIs', accelerator: 'F5', click: () => send('refresh-health') },
        { type: 'separator' },
        { label: 'Stop all agents', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('stop-all') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'View', submenu: [{ label: 'Canvas', accelerator: 'CmdOrCtrl+1', click: () => send('view-canvas') }, { label: 'Classic', accelerator: 'CmdOrCtrl+2', click: () => send('view-classic') }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: helpItems },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a project folder' });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('app-info', () => ({ root, home, port, simulate, flavor, productName, packaged, platform: process.platform, version: app.getVersion(), electron: process.versions.electron, node: process.versions.node }));
ipcMain.handle('open-path', (_e, p) => shell.openPath(p));

if (!app.requestSingleInstanceLock({ flavor })) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(home, { recursive: true });
    ensureBuilt();
    const url = await startDaemon();
    buildMenu();
    await createWindow(url);
  } catch (err) {
    dialog.showErrorBox(`${productName} failed to start`, String(err && err.message ? err.message : err));
    app.quit();
  }
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  quitting = true;
  stopDaemon();
});
process.on('exit', stopDaemon);
