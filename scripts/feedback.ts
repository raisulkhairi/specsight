/**
 * `npm run feedback -- --dir <project>/.specsight [--peek]`: what the developer did in the app since
 * Claude last read — unresolved comments + diffs of changed files. After printing, the current state
 * is recorded as "read" (unless `--peek`). `check` records it too, so Claude's own writes
 * don't show up as changes.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFileStore, HISTORY_DIR } from '../server/files.ts'
import { parseArgs } from '../server/boot.ts'
import { normalizeCanvas, parseCanvasText } from '../src/lib/canvasFile.ts'
import { lineDiff, openComments, type OpenComment } from '../src/lib/feedback.ts'
import { displayName } from '../shared/fileApi.ts'

/** copy of file contents as Claude last read them (in the .history folder, gitignored & ignored by the watcher) */
export const SEEN_FILE = `${HISTORY_DIR}/claude-seen.json`

export type Change = { path: string; status: 'changed' | 'added' | 'removed'; diff: string }
export type Feedback = { comments: { path: string; items: OpenComment[] }[]; changes: Change[]; firstRun: boolean }

async function snapshot(dir: string): Promise<Map<string, string>> {
  const store = createFileStore(dir)
  const out = new Map<string, string>()
  for (const e of await store.tree()) {
    if (e.kind === 'folder') continue
    const text = await store.readText(e.path)
    if (text !== null) out.set(e.path, text)
  }
  return out
}

export async function markSeen(dir: string): Promise<void> {
  const file = join(dir, SEEN_FILE)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(Object.fromEntries(await snapshot(dir))))
}

async function readSeen(dir: string): Promise<Map<string, string> | null> {
  try { return new Map(Object.entries(JSON.parse(await readFile(join(dir, SEEN_FILE), 'utf8')) as Record<string, string>)) } catch { return null }
}

export async function collectFeedback(dir: string): Promise<Feedback> {
  const now = await snapshot(dir)
  const comments: Feedback['comments'] = []
  for (const [path, text] of now) {
    if (!path.endsWith('.canvas.json')) continue
    const p = parseCanvasText(text)
    if (!p.ok) continue
    const items = openComments(normalizeCanvas(p.raw, displayName(path)).nodes)
    if (items.length) comments.push({ path, items })
  }
  const seen = await readSeen(dir)
  const changes: Change[] = []
  if (seen) {
    for (const [path, text] of now) {
      if (!seen.has(path)) changes.push({ path, status: 'added', diff: lineDiff('', text) })
      else if (seen.get(path) !== text) changes.push({ path, status: 'changed', diff: lineDiff(seen.get(path)!, text) })
    }
    for (const path of seen.keys()) if (!now.has(path)) changes.push({ path, status: 'removed', diff: '' })
    const order = { added: 0, changed: 1, removed: 2 }
    changes.sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path))
  }
  return { comments, changes, firstRun: !seen }
}

const indent = (s: string, pad = '    ') => s.split('\n').map((l) => pad + l).join('\n')

export function formatFeedback(r: Feedback): string {
  const out: string[] = []
  const total = r.comments.reduce((n, c) => n + c.items.length, 0)
  if (total) {
    out.push(`Open comments (${total}):`)
    for (const c of r.comments) {
      out.push(`\n${c.path}`)
      for (const it of c.items) {
        const on = it.target ? (it.targetLabel ? ` on "${it.targetLabel}" (${it.target})` : ` on ${it.target} (element no longer exists)`) : ' (general)'
        out.push(`  • [${it.id}]${on}`)
        // each message is labeled with its author so Claude can tell its own earlier replies from the developer's
        for (const m of it.thread) out.push(indent(`${m.author === 'claude' ? 'Claude' : 'Developer'}: ${m.text.replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1')}`, '      '))
      }
    }
  } else out.push('No open comments.')
  out.push('')
  if (r.firstRun) out.push('Changes: never recorded yet — run `check` or `feedback` once, then later changes will show up here.')
  else if (!r.changes.length) out.push('No files changed since last read.')
  else {
    out.push(`Files changed since last read (${r.changes.length}):`)
    const label = { added: 'new', changed: 'changed', removed: 'deleted' }
    for (const c of r.changes) {
      out.push(`\n${label[c.status]}: ${c.path}`)
      if (c.diff) out.push(indent(c.diff))
    }
  }
  return out.join('\n')
}

async function main() {
  const argv = process.argv.slice(2)
  const { dir } = parseArgs(argv, process.env, process.cwd())
  console.log(formatFeedback(await collectFeedback(dir)))
  if (!argv.includes('--peek')) await markSeen(dir)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main()
