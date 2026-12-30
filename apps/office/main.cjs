const local = (value) => lib?.tx?.(value) ?? value
const {
  app,
  protocol,
  session,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Notification,
  safeStorage,
  powerMonitor,
  clipboard,
} = require('electron')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs'),
  path = require('node:path')
const { randomUUID } = require('node:crypto')
const appURL = 'pomo://office/index.html'
const smoke = process.argv.includes('--office-self-test')
const preview = !app.isPackaged && process.argv.includes('--office-preview')
const isolated = smoke || preview
const { dataFolder, profileMessage } = require('./profile.cjs')
// The self-test and the preview never look at the user's folders.
let appFolder = null
if (!isolated)
  try {
    appFolder = dataFolder({
      appData: app.getPath('appData'),
      resources: app.isPackaged ? process.resourcesPath : null,
    })
  } catch (e) {
    console.error('profile', e.code, e.message)
    dialog.showErrorBox('Pixel AI Orchestra', profileMessage(e, Intl.DateTimeFormat().resolvedOptions().locale))
    process.exit(1)
  }
const localData = process.env.LOCALAPPDATA || app.getPath('appData')
const usage = {
  file: path.join(localData, 'ClaWus', 'office-usage-v1.json'),
  bridge: path.join(__dirname, 'clawus_runtime.py'),
}
const webFiles = {
  'index.html': 'text/html; charset=utf-8',
  'brand.svg': 'image/svg+xml',
  'app.css': 'text/css',
  'app.js': 'text/javascript',
  'pomo.js': 'text/javascript',
  'pdf.min.mjs': 'text/javascript',
  'pdf.worker.min.mjs': 'text/javascript',
}
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pomo',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
app.setName('Pixel AI Orchestra')
// Electron leaves an "Electron" Start menu shortcut for the ID of an unpackaged run, and
// Windows then shows that name and icon for every window with the same ID.
app.setAppUserModelId('local.orchestra.test.pixeloffice' + (app.isPackaged ? '' : '.dev'))
const profile = isolated
  ? fs.mkdtempSync(path.join(app.getPath('temp'), 'pomo-self-'))
  : path.join(appFolder, 'profile')
fs.mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
let shell,
  office,
  timer,
  ending = false,
  lib,
  ready = false,
  timeout,
  micUntil = 0,
  painted = false
const controller = new AbortController()
let micToken = null
let displayPaused = false
const reports = new Map()
let usageReports
let inbox = null
const inboxDir = path.join(profile, 'inbox')
// PAO-21D: the inbox runs only while general.inbox is on, never in the
// self-test or an isolated profile, and its errors never reach the app.
function syncInbox() {
  try {
    if (!office || !lib) return
    office.inboxFolder = isolated ? '' : inboxDir
    const want = !ending && lib.inboxAllowed({ enabled: office.general?.inbox, smoke, isolated })
    if (want && !inbox) {
      inbox = new lib.Inbox({
        dir: inboxDir,
        dispatch: (task) => office.inboxRun(task),
        lookup: (id) => office.inboxJob(id),
        onStatus: (status) => {
          office.inboxWatch = status
          change()
        },
      })
      inbox.start()
    } else if (!want && inbox) {
      inbox.stop()
      inbox = null
      office.inboxWatch = 'off'
    }
    inbox?.refresh()
  } catch (e) {
    console.error('inbox', e?.code || e?.message)
  }
}
function loadAsset(request) {
  const u = new URL(request.url)
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  }
  if (u.host === 'report' && reports.has(u.pathname))
    return new Response(reports.get(u.pathname), {
      headers: {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': lib.staticPolicy + "; frame-ancestors 'none'",
      },
    })
  const name = u.pathname.slice(1)
  if (request.method !== 'GET' || u.host !== 'office' || !Object.hasOwn(webFiles, name))
    return new Response('Missing', { status: 404 })
  return new Response(fs.readFileSync(path.join(__dirname, name)), {
    headers: { ...headers, 'Content-Type': webFiles[name] },
  })
}
function trusted(w) {
  return !!shell && !shell.isDestroyed() && w === shell.webContents && w.getURL() === appURL
}
function isolate() {
  protocol.handle('pomo', loadAsset)
  const ses = session.defaultSession
  ses.setPermissionCheckHandler(
    (w, perm, origin, d) =>
      trusted(w) && perm === 'media' && d?.mediaType === 'audio' && Date.now() < micUntil,
  )
  ses.setPermissionRequestHandler((w, perm, allow, details) => {
    const ok =
      trusted(w) &&
      Date.now() < micUntil &&
      perm === 'media' &&
      details.isMainFrame !== false &&
      !!details.mediaTypes?.length &&
      details.mediaTypes.every((t) => t === 'audio')
    allow(ok)
  })
  ses.on('will-download', (e) => e.preventDefault())
  app.on('web-contents-created', (_, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.on('will-frame-navigate', (e) => {
      if (!['about:srcdoc', 'about:blank'].includes(e.url)) e.preventDefault()
    })
    wc.on('will-attach-webview', (e) => e.preventDefault())
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: local('Düzen'),
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: local('Görünüm'),
        submenu: [
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
    ]),
  )
}
async function pdfBytes(html) {
  const slug = '/' + randomUUID()
  const w = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, javascript: false },
  })
  reports.set(slug, html)
  let timer
  // Keep the worker sandboxed per document. On a busy Windows desktop a cold
  // Chromium process can take longer to launch than the actual print job.
  const bounded = async (start, ms) => {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new lib.OfficeError('file', local('PDF hazırlanırken süre doldu. Biraz sonra tekrar dene.')),
          ),
        ms,
      )
    })
    try {
      return await Promise.race([start(), deadline])
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    await bounded(() => w.loadURL('pomo://report' + slug), 55000)
    const bytes = await bounded(
      () =>
        w.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          preferCSSPageSize: false,
          margins: { top: 0.36, bottom: 0.4, left: 0.2, right: 0.2 },
        }),
      30000,
    )
    if (bytes.length > 24 * 1024 * 1024) throw new lib.OfficeError('file', local('Önizleme en fazla 24 MB.'))
    return bytes
  } finally {
    reports.delete(slug)
    if (!w.isDestroyed()) w.destroy()
  }
}
function change() {
  if (ending || timeout) return
  timeout = setTimeout(() => {
    timeout = null
    syncInbox()
    if (shell && !shell.isDestroyed()) shell.webContents.send('office:changed')
  }, 45)
}
// docs/karar-PAO-61A.md: a run ended while the owner was looking elsewhere.
const notices = new Set()
function showWindow() {
  if (!shell || shell.isDestroyed()) return
  if (shell.isMinimized()) shell.restore()
  shell.show()
  shell.focus()
}
const silent = () =>
  smoke || isolated || ending || !shell || shell.isDestroyed() || !Notification.isSupported()
const attention = () => ({
  enabled: office.general.notifications !== false,
  // Windows keeps a minimized window active, so isFocused() alone stays true.
  focused: shell.isFocused() && !shell.isMinimized(),
})
function settled(j, project) {
  if (silent()) return
  const notice = lib.noticeFor(j, { ...attention(), project })
  if (notice) post(notice)
}
// docs/karar-PAO-65A.md: a subscription fell under 5% and the office needs an answer.
function asked(asks) {
  if (silent()) return
  const notice = lib.restNotice(asks, attention())
  if (notice) post(notice)
}
function post(notice) {
  const n = new Notification({ title: notice.title, body: notice.body, icon: path.join(__dirname, 'office.png') })
  // Without a reference the click handler is collected together with the object.
  notices.add(n)
  if (notices.size > 20) notices.delete(notices.values().next().value)
  n.on('click', () => {
    notices.delete(n)
    if (ending) return
    showWindow()
    if (notice.job && !shell.isDestroyed()) shell.webContents.send('office:reveal', { project: notice.project, job: notice.job })
  })
  n.on('failed', () => notices.delete(n))
  n.show()
}
async function action(op, p) {
  if (op === 'state') {
    const state = await office.dispatch(op, p)
    return { ...state, displayPaused: painted && displayPaused }
  }
  if (op === 'rendered') {
    if (painted && smoke) return
    painted = true
    if (displayPaused) change()
    if (smoke) await selfTest()
    return
  }
  if (op === 'cancelVoice' || op === 'releaseMic') {
    if (micToken === p.token) {
      micUntil = 0
      micToken = null
    }
    if (op === 'cancelVoice') return office.dispatch(op, p)
    return
  }
  if (p.projectId && p.projectId !== office.current)
    throw new lib.OfficeError('state', local('Önceki proje kapandı.'))
  if (op === 'copyText') {
    if (typeof p.text !== 'string' || p.text.length > 120000)
      throw new lib.OfficeError('state', local('Kopyalanacak metin geçersiz.'))
    clipboard.writeText(p.text)
    return true
  }
  if (displayPaused && (op === 'prepareVoice' || op === 'voice'))
    throw new lib.OfficeError('voice', local('Ekran kilitliyken mikrofon açılamaz.'))
  if (op === 'prepareVoice') {
    if (typeof p.token !== 'string' || !/^[a-f0-9-]{36}$/i.test(p.token))
      throw new lib.OfficeError('voice', local('Ses kaydı geçersiz.'))
    micToken = p.token
    micUntil = Date.now() + 15000
    return
  }
  if (op === 'pick') {
    const d = await dialog.showOpenDialog(shell, {
      title: local('Proje klasörünü bağla'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!d.canceled && d.filePaths.length) return office.add(d.filePaths[0], undefined, true)
    return
  }
  if (op === 'preview') return lib.previewFile(await office.dispatch('preview', p))
  if (op === 'usagePreview') {
    const request = { ...p.query, projectId: p.projectId, interactive: false }
    const data = await office.dispatch('analytics', request)
    return usageReports.create(data, request)
  }
  if (op === 'usagePdf' || op === 'saveUsage') {
    const receipt = usageReports.get(p.id)
    const format = op === 'usagePdf' || p.format === 'pdf' ? 'pdf' : 'html'
    const name = receipt.base + '.' + format
    if (op === 'usagePdf')
      return { id: p.id, name, type: 'pdf', bytes: new Uint8Array(await pdfBytes(receipt.text)) }
    const d = await dialog.showSaveDialog(shell, {
      title: local('Kullanım verilerini kaydet'),
      defaultPath: name,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (d.canceled || !d.filePath) return
    return lib.writeCopy(d.filePath, format, format === 'pdf' ? await pdfBytes(receipt.text) : receipt.text)
  }
  if (op === 'proposalPdf' || op === 'saveProposal') {
    const file = office.preview({ kind: 'proposal', id: p.id, file: p.file })
    const output = lib.exportProposal(file, op === 'proposalPdf' ? 'pdf' : p.format)
    if (op === 'proposalPdf')
      return {
        name: output.name,
        id: file.id,
        type: 'pdf',
        bytes: new Uint8Array(await pdfBytes(output.html)),
      }
    const d = await dialog.showSaveDialog(shell, {
      title: local('Kopya kaydet'),
      defaultPath: output.name,
      filters: [{ name: output.extension.toUpperCase(), extensions: [output.extension] }],
    })
    if (d.canceled || !d.filePath) return
    return lib.writeCopy(d.filePath, output.extension, output.bytes ?? (await pdfBytes(output.html)))
  }
  if (op === 'exportUsage') {
    const csv = await office.dispatch('usageCsv', p)
    const d = await dialog.showSaveDialog(shell, {
      title: local('Kullanım verilerini kaydet'),
      defaultPath:
        'Pixel-AI-Orchestra-' +
        (p.mode === 'demo' ? 'demo' : 'live') +
        '-' +
        new Date().toISOString().slice(0, 10) +
        '.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    })
    if (d.canceled || !d.filePath) return
    return lib.writeCopy(d.filePath, 'csv', csv)
  }
  if (op === 'export') {
    const job = office.getJob(p.id)
    const format = p.format === 'pdf' ? 'pdf' : 'html'
    const d = await dialog.showSaveDialog(shell, {
      title: local('Teslim raporunu kaydet'),
      defaultPath: 'Pixel-AI-Orchestra-' + job.id.slice(0, 8) + '.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (d.canceled || !d.filePath) return
    if (!d.filePath.toLowerCase().endsWith('.' + format))
      throw new lib.OfficeError('file', local('Dosya uzantısını kontrol et.'))
    const html = office.report(job)
    const bytes = format === 'pdf' ? await pdfBytes(html) : html
    return lib.writeCopy(d.filePath, format, bytes)
  }
  if (op === 'reportPdf') {
    const job = office.getJob(p.id)
    return {
      name: local('Teslim raporu.pdf'),
      type: 'pdf',
      bytes: new Uint8Array(await pdfBytes(office.report(job))),
    }
  }
  return office.dispatch(op, p)
}
function ipc() {
  ipcMain.handle('office:call', async (e, op, p = {}) => {
    if (!trusted(e.sender) || e.senderFrame !== e.sender.mainFrame || !ready || ending)
      return { ok: false, message: local('Ofis bu pencerede kullanılamıyor.') }
    try {
      return { ok: true, value: await action(op, p) }
    } catch (e) {
      if (smoke) console.error('office', op, e.code, e.message)
      return {
        ok: false,
        message:
          e instanceof lib.OfficeError
            ? e.message
            : local('İşlem tamamlanamadı. Dosyayı ve izinlerini kontrol et.'),
      }
    }
  })
}
// An isolated desktop check includes a real rehearsal and three print jobs.
// Measure a stalled phase separately from a slow but progressing desktop.
let probeTimer, phaseStart, phaseName
const durationsMs = {}
function measureProbe() {
  if (phaseName) durationsMs[phaseName] = Math.round(performance.now() - phaseStart)
}
function watchProbe(phase) {
  clearTimeout(probeTimer)
  measureProbe()
  phaseName = phase
  phaseStart = performance.now()
  probeTimer = setTimeout(
    () => {
      if (!ending) {
        console.error('Desktop check timed out during ' + phase)
        close(3)
      }
    },
    phase.endsWith(' PDF') ? 90000 : phase === 'UI startup' ? 65000 : 35000,
  ).unref()
}
async function selfTest() {
  try {
    watchProbe('rehearsal')
    const id = office.newRun({ request: local('Paket doğrulama') })
    await office.tasks.get(id).done
    const j = office.getJob(id)
    watchProbe('delivery PDF')
    const bytes = await pdfBytes(office.report(j))
    if (j.status !== 'review' || bytes.subarray(0, 5).toString() !== '%PDF-' || bytes.length < 3000)
      throw Error('Desktop probe failed')
    const paper = j.files.find((f) => /\.html?$/i.test(f.name))
    if (!paper) throw Error('Missing rehearsal proposal')
    watchProbe('proposal PDF')
    const pic = await action('proposalPdf', { id: j.id, file: paper.id })
    if (Buffer.from(pic.bytes.subarray(0, 5)).toString() !== '%PDF-' || pic.bytes.length < 2000)
      throw Error('Artifact PDF failed')
    watchProbe('analytics')
    const report = await office.dispatch('analytics', { mode: 'demo', run: id, period: 'all' })
    if (report.total.calls !== j.used || !office.reports?.completed) throw Error('Usage report worker failed')
    const analysis = await action('usagePreview', { query: { mode: 'demo', run: id, period: 'all' } })
    watchProbe('usage PDF')
    const usagePdf = await action('usagePdf', { id: analysis.id })
    if (Buffer.from(usagePdf.bytes.subarray(0, 5)).toString() !== '%PDF-' || usagePdf.bytes.length < 3000)
      throw Error('Usage PDF failed')
    measureProbe()
    console.log(
      JSON.stringify({
        durationsMs,
        reportCalls: report.total.calls,
        usagePdf: usagePdf.bytes.length,
        proposalPdf: pic.bytes.length,
        electron: process.versions.electron,
        node: process.versions.node,
        rendered: painted,
        stage: j.status,
        events: j.events.length,
        calls: j.used,
        pdf: bytes.length,
        engine: office.options.engine.engine,
      }),
    )
    await close(0)
  } catch (e) {
    console.error('Desktop check failed during ' + phaseName, e.message)
    await close(2)
  }
}
async function close(code = 0) {
  if (ending) return
  ending = true
  clearTimeout(probeTimer)
  clearTimeout(timeout)
  timeout = null
  clearInterval(timer)
  syncInbox()
  try {
    if (office) await office.close()
  } catch (e) {
    if (code || isolated || !shell || shell.isDestroyed() || !office?.unsaved.size) throw e
    const { response } = await dialog.showMessageBox(shell, {
      type: 'warning',
      title: 'Pixel AI Orchestra',
      message: local('Bazı yanıtlar yalnızca bellekte.'),
      detail: local(
        'Yerel kayıt başarısız oldu. Diskte yer açıp yeniden kaydet. Şimdi kapatırsan kaydedilemeyen son adımlar silinecek.',
      ),
      buttons: [local('Ofise dön'), local('Kaydetmeden kapat')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (response !== 1) {
      ending = false
      timer = setInterval(() => office.refresh(false).catch(() => {}), 60000)
      change()
      return
    }
    await office.close(true)
  }
  controller.abort()
  app.exit(code)
}
async function start() {
  lib = await import(pathToFileURL(path.join(__dirname, 'core.mjs')).href)
  usageReports = new lib.UsageReports()
  isolate()
  const engine = require('./engine.json')
  const speechFile = path.join(__dirname, 'speech.py')
  const modern = typeof safeStorage.isAsyncEncryptionAvailable === 'function'
  const supported = modern
    ? await safeStorage.isAsyncEncryptionAvailable().catch(() => false)
    : safeStorage.isEncryptionAvailable()
  const secure = () => supported && process.platform === 'win32' && !isolated
  const encrypt = async (value) =>
    modern ? safeStorage.encryptStringAsync(value) : safeStorage.encryptString(value)
  const decrypt = async (bytes) =>
    modern ? safeStorage.decryptStringAsync(bytes) : { result: safeStorage.decryptString(bytes) }
  if (smoke && supported && process.platform === 'win32') {
    const probe = randomUUID()
    if ((await decrypt(await encrypt(probe))).result !== probe) throw Error('Windows storage mismatch')
  }
  const hasSecret = (k) =>
    !isolated && !!(office?.repo.get('vault/' + k, null) || process.env[lib.providers[k]?.key])
  const secret = async (k) => {
    if (isolated) return null
    const saved = office?.repo.get('vault/' + k, null)
    if (saved)
      try {
        const data = await decrypt(Buffer.from(saved, 'base64'))
        if (data.shouldReEncrypt && data.result) {
          const fresh = (await encrypt(data.result)).toString('base64')
          if (!ending && office.repo.get('vault/' + k, null) === saved) office.repo.set('vault/' + k, fresh)
        }
        return data.result
      } catch {
        return null
      }
    return process.env[lib.providers[k]?.key] || null
  }
  const setSecret = async (k, value) => {
    if (!secure() || isolated)
      throw new lib.OfficeError('vault', local('Windows anahtar koruması hazır değil.'))
    office.repo.set('vault/' + k, value ? (await encrypt(value)).toString('base64') : null)
  }
  const snapshot = smoke ? null : lib.cachedUsage(usage.file)
  office = new lib.OfficeController({
    usage,
    secret,
    hasSecret,
    setSecret,
    secure,
    changed: change,
    settled,
    asked,
    speech: speechFile,
    signal: controller.signal,
    folder: smoke ? path.join(profile, 'probe') : isolated ? null : appFolder,
    legacy: isolated
      ? null
      : path.join(app.getPath('appData'), 'Test Orchestra', '.orchestra', 'orchestra.sqlite'),
    fast: smoke,
    // A first start follows the Windows language when Orchestra speaks it.
    locale: isolated || smoke || preview ? null : app.getLocale().slice(0, 2).toLowerCase(),
    noLive: isolated,
    engine,
    snapshot: snapshot ? { ...snapshot, via: 'tray' } : undefined,
  })
  if (preview) {
    if (app.commandLine.hasSwitch('use-file-for-fake-audio-capture')) {
      if (!app.commandLine.hasSwitch('use-fake-device-for-media-stream'))
        throw Error('Missing fake capture device')
      office.settings({ ui: 'en', language: 'en' })
    }
    office.add(null, local('Tasarım stüdyosu'))
    office.add(null, 'Pixel Pomo')
  }
  // Publish vault availability only after the repository is open.
  if (!smoke) {
    office.refresh(false).catch(() => {})
    timer = setInterval(() => office.refresh(false).catch(() => {}), 60000)
    lib
      .speech(speechFile, Buffer.alloc(0), 'check', controller.signal)
      .then((result) => {
        office.options.voice = result.model
        change()
      })
      .catch(() => {
        office.options.voice = 'unavailable'
        change()
      })
  }
  ipc()
  shell = new BrowserWindow({
    title: 'Pixel AI Orchestra',
    width: 1540,
    height: 974,
    minWidth: 940,
    minHeight: 660,
    icon: path.join(__dirname, 'office.png'),
    ...(process.platform === 'win32'
      ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#151823', symbolColor: '#c7ccdf', height: 59 } }
      : {}),
    backgroundColor: '#11131e',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      sandbox: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      devTools: false,
      backgroundThrottling: true,
      spellcheck: false,
    },
  })
  shell.setMenuBarVisibility(false)
  shell.once('ready-to-show', () => {
    if (!smoke) shell.show()
  })
  shell.on('close', (e) => {
    if (!ending) {
      e.preventDefault()
      close().catch(() => app.exit(1))
    }
  })
  shell.webContents.on('render-process-gone', (_, info) => {
    if (!ending) {
      console.error(info.reason)
      close(1)
    }
  })
  if (smoke) {
    shell.webContents.on('console-message', (e) => {
      if (e.level === 'error' || e.level === 3) console.error(e.message)
    })
    watchProbe('UI startup')
  }
  if (!smoke) {
    const stopDisplay = lib.watchDisplay(powerMonitor, (paused) => {
      displayPaused = paused
      if (paused) {
        micUntil = 0
        micToken = null
        // A rapid unlock can coalesce state notifications. Never lose a cancellation.
        if (ready && !ending && !shell.isDestroyed()) shell.webContents.send('office:interrupt-voice')
      }
      if (ready && painted && !ending) change()
    })
    controller.signal.addEventListener('abort', stopDisplay, { once: true })
  }
  syncInbox()
  ready = true
  await shell.loadURL(appURL)
}
app.on('second-instance', showWindow)
app.on('before-quit', (e) => {
  if (!ending) {
    e.preventDefault()
    close().catch(() => app.exit(1))
  }
})
app.on('window-all-closed', () => close())
if (!isolated && !app.requestSingleInstanceLock()) app.exit(0)
else
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      console.error('Pixel AI Orchestra could not start', e.message)
      if (!smoke)
        dialog.showErrorBox(
          'Pixel AI Orchestra',
          local('Ofis açılamadı. uygulama klasörünü ve yerel veri erişimini kontrol et.\n') +
            e.message.slice(0, 200),
        )
      close(1)
    })
