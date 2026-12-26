// Finds a neighbour such as Mistral/clawus or Pixel Pomo in the nearest folder above `from` that
// has it, so the repository may sit at any depth of the workspace.
import fs from 'node:fs'
import path from 'node:path'
export function beside(from, ...names) {
  let dir = path.resolve(from)
  for (let step = 0; step < 6; step++) {
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
    const found = path.join(dir, ...names)
    if (fs.existsSync(found)) return found
  }
  // Nothing found: name the usual place, so the caller's own error shows a sensible path.
  return path.resolve(from, '../..', ...names)
}
