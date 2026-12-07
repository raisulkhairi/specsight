/** The elements selected in the editor, kept in `.history/` for the Claude prompt hook (skills/specsight/scripts/focus.mjs). */
import { rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { HISTORY_DIR } from './files.ts'

export type Selection = { file: string; ids: string[] }

const fileIn = (dir: string) => join(dir, HISTORY_DIR, 'selection.json')

export function clearSelection(dir: string): void {
  rmSync(fileIn(dir), { force: true })
}

export async function writeSelection(dir: string, selection: Selection | null): Promise<void> {
  if (!selection?.ids.length) { clearSelection(dir); return }
  await mkdir(dirname(fileIn(dir)), { recursive: true })
  await writeFile(fileIn(dir), JSON.stringify(selection))
}
