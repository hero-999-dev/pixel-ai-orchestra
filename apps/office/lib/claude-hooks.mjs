// docs/karar-PAO-77A.md rule 3. A reading call at Ultracode relies on its own
// WorktreeCreate hook. Hooks of all settings files run together, so the guard
// holds only where hooks are on and nobody else creates worktrees.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function settings(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    // A missing file says nothing; one that cannot be read is not a yes.
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? {} : null
  }
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, ''))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

// True when the guard of a reading call would really be the only one asked.
export function worktreeGuard(root, home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) {
  if (!root) return false
  // The CLI's own order: the first file that names a switch decides.
  const all = [
    path.join(root, '.claude', 'settings.local.json'),
    path.join(root, '.claude', 'settings.json'),
    path.join(home, 'settings.json'),
  ].map(settings)
  if (all.includes(null)) return false
  if (all.find((s) => s.disableAllHooks !== undefined)?.disableAllHooks) return false
  return !all.some((s) => s.hooks?.WorktreeCreate !== undefined)
}
