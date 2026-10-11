// Orchestra desktop shell.
// Starts the local daemon (system Node + tsx, so node-pty / node:sqlite need no Electron ABI rebuild),
// waits for it, and opens the cockpit in a native window. Exposes a native folder picker to the UI.
const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const { spawn, execSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..', '..');
const simulate = process.argv.includes('--simulate') || process.env.ORCHESTRA_SIMULATE === '1';
let daemon = null;
let win = null;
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

async function ensureBuilt() {
  if (!fs.existsSync(path.join(root, 'apps', 'web', 'dist', 'index.html'))) {
    execSync('npm run build:web', { cwd: root, stdio: 'inherit', shell: true });
  }
}

async function startDaemon() {
  if (!port) port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  if (await isUp(url + 'api/state')) return url; // already running (e.g. dev:server)
  const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  daemon = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [tsx, path.join(root, 'apps', 'server', 'src', 'main.ts')], {
    cwd: root,
    env: { ...process.env, ORCHESTRA_PORT: String(port), ORCHESTRA_SIMULATE: simulate ? '1' : '', ELECTRON_RUN_AS_NODE: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  daemon.stdout.on('data', (d) => process.stdout.write(`[daemon] ${d}`));
  daemon.stderr.on('data', (d) => process.stderr.write(`[daemon] ${d}`));
  daemon.on('exit', (code) => {
    daemon = null;
    if (win && !win.isDestroyed()) win.webContents.send('daemon-exit', code);
  });
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isUp(url + 'api/state')) return url;
    if (!daemon) break;
  }
  throw new Error('daemon did not start; see console output');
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
    title: 'Orchestra',
    backgroundColor: '#0b0e14',
    icon: path.join(root, 'assets', process.platform === 'win32' ? 'orchestra.ico' : 'orchestra.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    shell.openExternal(u);
    return { action: 'deny' };
  });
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

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Add project folder…', accelerator: 'CmdOrCtrl+O', click: () => win && win.webContents.send('menu', 'add-project') },
        { label: 'Add CLI session…', accelerator: 'CmdOrCtrl+N', click: () => win && win.webContents.send('menu', 'add-agent') },
        { type: 'separator' },
        { label: 'Stop all agents', accelerator: 'CmdOrCtrl+Shift+S', click: () => win && win.webContents.send('menu', 'stop-all') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'View', submenu: [{ label: 'Canvas', accelerator: 'CmdOrCtrl+1', click: () => win && win.webContents.send('menu', 'view-canvas') }, { label: 'Classic', accelerator: 'CmdOrCtrl+2', click: () => win && win.webContents.send('menu', 'view-classic') }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [{ label: 'Handover (local)', click: () => shell.openPath(path.join(root, 'docs', 'handover.html')) }, { label: 'Architecture (local)', click: () => shell.openPath(path.join(root, 'docs', 'ARCHITECTURE.md')) }, { label: 'Open repository folder', click: () => shell.openPath(root) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a project folder' });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('app-info', () => ({ root, port, simulate, platform: process.platform, version: app.getVersion() }));
ipcMain.handle('open-path', (_e, p) => shell.openPath(p));

if (!app.requestSingleInstanceLock()) {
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
    await ensureBuilt();
    const url = await startDaemon();
    buildMenu();
    await createWindow(url);
  } catch (err) {
    dialog.showErrorBox('Orchestra failed to start', String(err && err.message ? err.message : err));
    app.quit();
  }
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', stopDaemon);
process.on('exit', stopDaemon);
