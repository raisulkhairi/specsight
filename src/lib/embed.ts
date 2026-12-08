/**
 * Embed a canvas element in a Doc (PRD, spec, …). Stored in markdown as a code block with language `embed`:
 *
 *   ```embed
 *   doc: <canvas file path, e.g. flows/login.canvas.json>
 *   node: <element id>       ← without this line = the whole canvas
 *   ```
 *
 * Content is not copied: the Doc preview always reads the latest element from its Editor file,
 * so changes in the Editor show up in the Doc immediately. Other markdown viewers still show it as a code block.
 */
import type { AppNode } from '../types'
import { nodeLabel } from './presentation'

export const EMBED_LANG = 'embed'
export type EmbedRef = { doc: string; node?: string }

export function embedSnippet(ref: EmbedRef): string {
  return ['```' + EMBED_LANG, `doc: ${ref.doc}`, ...(ref.node ? [`node: ${ref.node}`] : []), '```'].join('\n')
}

export function parseEmbed(body: string): EmbedRef | null {
  // the path may contain spaces → take everything up to the end of the line
  const get = (k: string) => body.match(new RegExp(`^\\s*${k}\\s*[:=][ \\t]*(.+?)[ \\t]*$`, 'm'))?.[1]
  const doc = get('doc')
  return doc ? { doc, ...(get('node') ? { node: get('node') } : {}) } : null
}

export const TYPE_LABEL: Record<AppNode['type'], string> = {
  api: 'API contract', tree: 'Folder structure', table: 'ERD table', sequence: 'Sequence diagram', swimlane: 'Swimlane',
  frame: 'Frame / group', code: 'Code block', shape: 'Shape', text: 'Text', sticky: 'Sticky note', image: 'Image', arrow: 'Arrow', comment: 'Comment', anchor: 'Anchor', border: 'Border', apicall: 'API call',
}
/** display order in the picker: "document" elements first, small shapes last */
const ORDER: AppNode['type'][] = ['api', 'tree', 'table', 'sequence', 'swimlane', 'frame', 'code', 'image', 'sticky', 'text', 'shape']

export type EmbedItem = { node: AppNode; label: string; type: string }
/** Elements of a canvas that can be embedded (free arrows & comments cannot). */
export function embeddable(nodes: AppNode[]): EmbedItem[] {
  return nodes
    .filter((n) => n.type !== 'arrow' && n.type !== 'comment' && n.type !== 'anchor' && n.type !== 'border' && n.type !== 'apicall')
    .map((n) => ({ node: n, label: flat(nodeLabel(n)) || TYPE_LABEL[n.type], type: TYPE_LABEL[n.type] }))
    .sort((a, b) => ORDER.indexOf(a.node.type) - ORDER.indexOf(b.node.type) || a.label.localeCompare(b.label))
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

/** All embeds in a markdown document (to count them / check for broken links). */
export function findEmbeds(markdown: string): EmbedRef[] {
  const out: EmbedRef[] = []
  for (const m of markdown.matchAll(/^```embed[^\n]*\n([\s\S]*?)^```/gm)) {
    const r = parseEmbed(m[1])
    if (r) out.push(r)
  }
  return out
}
