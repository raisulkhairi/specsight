/** The elements selected in the editor, kept in `.history/` for the Claude prompt hook (skills/specsight/scripts/focus.mjs). */
import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { HISTORY_DIR } from './files.ts'

/** `png`: the base64 picture inside the border drawn on that image, null if it could not be made. */
export type Selection = { file: string; ids: string[]; borders?: { id: string; png: string | null }[] }

const fileIn = (dir: string) => join(dir, HISTORY_DIR, 'selection.json')
/** a dot name, so it cannot collide with the history of a project folder */
const cropsIn = (dir: string) => join(dir, HISTORY_DIR, '.crops')

export function clearSelection(dir: string): void {
  rmSync(fileIn(dir), { force: true })
  rmSync(cropsIn(dir), { recursive: true, force: true })
}

async function save(dir: string, selection: Selection | null): Promise<void> {
  clearSelection(dir)
  if (!selection?.ids.length) return
  const { file, ids } = selection
  await mkdir(dirname(fileIn(dir)), { recursive: true })
  const borders: { id: string; crop: string | null }[] = []
  for (const { id, png } of selection.borders ?? []) {
    if (!png) { borders.push({ id, crop: null }); continue }
    const data = Buffer.from(png, 'base64')
    // named after the content: a new border gets a new path, so Claude does not reuse what it read before
    const crop = `${createHash('sha1').update(data).digest('hex').slice(0, 12)}.png`
    await mkdir(cropsIn(dir), { recursive: true })
    await writeFile(join(cropsIn(dir), crop), data)
    borders.push({ id, crop })
  }
  await writeFile(fileIn(dir), JSON.stringify(borders.length ? { file, ids, borders } : { file, ids }))
}

/** one write at a time, so a slow one cannot delete the crops of the next */
let queue: Promise<unknown> = Promise.resolve()

export function writeSelection(dir: string, selection: Selection | null): Promise<void> {
  const next = queue.then(() => save(dir, selection))
  queue = next.catch(() => {})
  return next
}
