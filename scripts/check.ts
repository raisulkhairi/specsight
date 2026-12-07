/**
 * `npm run check -- --dir <project>/.specsight`: check all Specsight files the way the app opens them.
 * Errors (exit 1): broken JSON, embeds of files/elements that do not exist, Doc content that would be lost if the developer edits the Doc.
 * Warnings: normalization fixes, positioned nodes drawn on top of each other, gaps in drawn flows and crowded flows (flowGaps.ts). The resulting file state is recorded as already read by Claude (see feedback.ts).
 */
import { fileURLToPath } from 'node:url'
import { createFileStore } from '../server/files.ts'
import { parseArgs } from '../server/boot.ts'
import { normalizeCanvas, parseCanvasText } from '../src/lib/canvasFile.ts'
import { findOverlaps } from '../src/lib/overlap.ts'
import { findCrowding, findFlowGaps, MAX_EDGE_LABEL, MAX_FAN_OUT } from '../src/lib/flowGaps.ts'
import { detectUnsupported } from '../src/lib/docMarkdown.ts'
import { findEmbeds } from '../src/lib/embed.ts'
import { displayName } from '../shared/fileApi.ts'
import { markSeen } from './feedback.ts'

const GAP_MESSAGE = {
  decision: (id: string, l: string) => `Decision "${id}" (${l}) has fewer than two outgoing edges: a branch is missing.`,
  'dead-end': (id: string, l: string) => `Flow stops at "${id}" (${l}): connect it to the next step, a terminal (end), or an offpage shape naming the canvas where it continues. If the code really stops here, that is a finding: end it with a red terminal labelled "⚠ …" and record it.`,
  unreachable: (id: string, l: string) => `Nothing leads to "${id}" (${l}): connect the step that leads here. If no code path reaches it, that is a finding: mark the node red with a "⚠" label and record it.`,
} as const

export type Finding = { path: string; level: 'error' | 'warning'; message: string }

export async function checkDir(dir: string): Promise<Finding[]> {
  const store = createFileStore(dir)
  const files = (await store.tree()).filter((e) => e.kind !== 'folder')
  const out: Finding[] = []
  const nodeIds = new Map<string, Set<string> | null>()
  for (const f of files.filter((x) => x.kind === 'canvas')) {
    const text = (await store.readText(f.path)) ?? ''
    const p = parseCanvasText(text)
    if (!p.ok) { out.push({ path: f.path, level: 'error', message: `Invalid JSON (line ${p.line}, column ${p.column}): ${p.error}` }); nodeIds.set(f.path, null); continue }
    const c = normalizeCanvas(p.raw, displayName(f.path))
    for (const w of c.warnings) out.push({ path: f.path, level: 'warning', message: w })
    for (const [x, y] of findOverlaps(c.nodes, c.needsLayout)) out.push({ path: f.path, level: 'warning', message: `Node "${x}" overlaps "${y}": move one of them, or leave their positions out so they are laid out automatically.` })
    for (const g of findFlowGaps(c.nodes, c.edges)) out.push({ path: f.path, level: 'warning', message: GAP_MESSAGE[g.kind](g.id, g.label) })
    for (const x of findCrowding(c.nodes, c.edges)) out.push({ path: f.path, level: 'warning', message: x.kind === 'long-label'
      ? `Edge "${x.id}" label "${x.label}" is longer than ${MAX_EDGE_LABEL} characters: shorten it (~3 words) and move the details into the target node or a comment.`
      : `Node "${x.id}" has ${x.count} outgoing edges (more than ${MAX_FAN_OUT}): branch through a decision, or move some paths to their own canvas.` })
    nodeIds.set(f.path, new Set(c.nodes.map((n) => n.id)))
  }
  for (const f of files.filter((x) => x.kind === 'doc')) {
    const md = (await store.readText(f.path)) ?? ''
    for (const e of findEmbeds(md)) {
      if (!nodeIds.has(e.doc)) out.push({ path: f.path, level: 'error', message: `Embed of a file that does not exist: ${e.doc}` })
      else if (e.node && nodeIds.get(e.doc) && !nodeIds.get(e.doc)!.has(e.node)) out.push({ path: f.path, level: 'error', message: `Embed of element "${e.node}" that does not exist in ${e.doc}` })
    }
    for (const u of detectUnsupported(md)) out.push({ path: f.path, level: 'error', message: `line ${u.line}: ${u.kind} is not supported by the editor and will be lost if the developer edits this Doc (${u.snippet})` })
  }
  return out
}

async function main() {
  const { dir } = parseArgs(process.argv.slice(2), process.env, process.cwd())
  const findings = await checkDir(dir)
  const files = (await createFileStore(dir).tree()).filter((e) => e.kind !== 'folder')
  for (const f of files) {
    const mine = findings.filter((x) => x.path === f.path)
    if (!mine.length) console.log(`✓ ${f.path}`)
    for (const x of mine) console.log(`${x.level === 'error' ? '✗' : '⚠'} ${f.path}: ${x.message}`)
  }
  const errors = findings.filter((x) => x.level === 'error').length
  console.log(`\n${files.length} files checked · ${errors} errors · ${findings.length - errors} warnings`)
  await markSeen(dir)
  process.exit(errors ? 1 : 0)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main()
