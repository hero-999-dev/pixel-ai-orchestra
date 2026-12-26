// docs/karar-PAO-67A.md: which folder holds the user's data, and the one-time
// copy from the folder older public versions used. Runs before the app opens
// anything. It never writes to, renames or deletes the old folder.
const fs = require('node:fs')
const path = require('node:path')

const PUBLIC_MARK = 'orchestra-public.json'
const OLD_NAME = 'Test Orchestra'
const NEW_NAME = 'Pixel AI Orchestra'
const COPIED = 'copiedProfile'
// Settings, the key that unlocks saved API keys, and inbox history. Caches are
// left out. So are task files still waiting in the inbox: they must run once.
const KEEP = ['Local State', 'Preferences', 'Local Storage', 'inbox/taken', 'inbox/result']

class ProfileError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
// Only the public package carries the mark. Without it nothing changes.
const isPublic = (resources) => !!resources && fs.existsSync(path.join(resources, PUBLIC_MARK))

// Chromium keeps this file open without write sharing while the app runs and
// Windows removes it with the process, so a leftover copy does not count.
function inUse(folder) {
  const lock = path.join(folder, 'profile', 'lockfile')
  try {
    fs.closeSync(fs.openSync(lock, 'r+'))
    return false
  } catch (e) {
    return e.code !== 'ENOENT'
  }
}
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
// An interrupted copy leaves only its own temporary folder behind.
function sweep(parent, base) {
  for (const name of fs.readdirSync(parent)) {
    const pid = name.startsWith(base + '.copy-') && /^\d+$/.exec(name.slice(base.length + 6))?.[0]
    if (pid && (Number(pid) === process.pid || !alive(Number(pid))))
      fs.rmSync(path.join(parent, name), { recursive: true, force: true })
  }
}
function copyDatabase(from, to) {
  // Page for page, never VACUUM: job order relies on row numbers.
  for (const end of ['', '-wal'])
    if (fs.existsSync(from + end)) fs.copyFileSync(from + end, to + end)
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(to)
  try {
    const state = db.prepare('PRAGMA quick_check').get()
    if (Object.values(state)[0] !== 'ok') throw Error('quick_check')
    // The office pauses waiting jobs once, so that no job runs in both copies.
    db.prepare('INSERT OR REPLACE INTO prefs(key,value) VALUES(?,?)').run(COPIED, 'true')
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    db.close()
  }
}
function copyProfile(old, target, { wait = 4000 } = {}) {
  for (const end = Date.now() + wait; inUse(old); pause(200))
    if (Date.now() >= end) throw new ProfileError('open', 'The previous version is still running.')
  const parent = path.dirname(target)
  fs.mkdirSync(parent, { recursive: true })
  sweep(parent, path.basename(target))
  const temp = target + '.copy-' + process.pid
  try {
    fs.mkdirSync(path.join(temp, 'profile'), { recursive: true })
    copyDatabase(path.join(old, 'office.sqlite'), path.join(temp, 'office.sqlite'))
    for (const name of KEEP) {
      const from = path.join(old, 'profile', name)
      if (fs.existsSync(from)) fs.cpSync(from, path.join(temp, 'profile', name), { recursive: true })
    }
    // Whole or not at all: the new folder appears only when it is complete.
    for (const end = Date.now() + 5000; ; pause(150)) {
      if (inUse(old)) throw new ProfileError('open', 'The previous version was opened during the copy.')
      try {
        fs.renameSync(temp, target)
        break
      } catch (e) {
        // A second start finished first.
        if (fs.existsSync(target)) break
        // A virus scanner may still be reading the new files.
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || Date.now() >= end) throw e
      }
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
function dataFolder({ appData, resources, wait }) {
  const old = path.join(appData, OLD_NAME, 'pixel-office')
  if (!isPublic(resources)) return old
  const target = path.join(appData, NEW_NAME, 'pixel-office')
  if (!fs.existsSync(target) && fs.existsSync(path.join(old, 'office.sqlite'))) {
    try {
      copyProfile(old, target, { wait })
    } catch (e) {
      if (e instanceof ProfileError) throw e
      throw new ProfileError('copy', e.code || e.message)
    }
  }
  return target
}

// Shown before the app's own texts are loaded.
const texts = {
  tr: ['Ayarların yeni klasöre taşınacak, ama eski sürüm hâlâ açık. Onu kapat, sonra uygulamayı yeniden aç.', 'Ayarların yeni klasöre kopyalanamadı. Eski klasöre dokunulmadı. Diskte yer olduğunu kontrol et ve uygulamayı yeniden aç.'],
  en: ['Your settings are moving to a new folder, but the previous version is still open. Close it, then open the app again.', 'Your settings could not be copied to the new folder. The old folder was not changed. Check that the disk has free space, then open the app again.'],
  pl: ['Ustawienia zostaną przeniesione do nowego folderu, ale poprzednia wersja jest nadal otwarta. Zamknij ją i uruchom aplikację ponownie.', 'Nie udało się skopiować ustawień do nowego folderu. Stary folder pozostał bez zmian. Sprawdź wolne miejsce na dysku i uruchom aplikację ponownie.'],
  de: ['Deine Einstellungen ziehen in einen neuen Ordner um, aber die vorige Version ist noch geöffnet. Schließe sie und öffne die App erneut.', 'Deine Einstellungen konnten nicht in den neuen Ordner kopiert werden. Der alte Ordner wurde nicht verändert. Prüfe den freien Speicherplatz und öffne die App erneut.'],
  fr: ['Vos réglages passent dans un nouveau dossier, mais la version précédente est encore ouverte. Fermez-la, puis rouvrez l’application.', 'Impossible de copier vos réglages dans le nouveau dossier. L’ancien dossier n’a pas été modifié. Vérifiez l’espace disque, puis rouvrez l’application.'],
  it: ['Le impostazioni passano a una nuova cartella, ma la versione precedente è ancora aperta. Chiudila, poi riapri l’app.', 'Non è stato possibile copiare le impostazioni nella nuova cartella. La vecchia cartella non è stata modificata. Controlla lo spazio su disco, poi riapri l’app.'],
  es: ['Tus ajustes pasan a una carpeta nueva, pero la versión anterior sigue abierta. Ciérrala y vuelve a abrir la aplicación.', 'No se pudieron copiar tus ajustes a la carpeta nueva. La carpeta antigua no se modificó. Comprueba el espacio en disco y vuelve a abrir la aplicación.'],
  pt: ['As suas definições vão passar para uma nova pasta, mas a versão anterior ainda está aberta. Feche-a e volte a abrir a aplicação.', 'Não foi possível copiar as definições para a nova pasta. A pasta antiga não foi alterada. Verifique o espaço em disco e volte a abrir a aplicação.'],
}
function profileMessage(error, locale = '') {
  const pair = texts[locale.slice(0, 2).toLowerCase()] || texts.en
  return error.code === 'open' ? pair[0] : pair[1] + '\n' + String(error.message).slice(0, 200)
}
module.exports = { PUBLIC_MARK, COPIED, ProfileError, isPublic, inUse, dataFolder, profileMessage }
