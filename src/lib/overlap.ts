/**
 * Nodes a file places on top of each other (hand-written positions). Containers (frames, swimlanes) hold other nodes
 * by design, and arrows/comments float over things, so only the remaining node types are compared.
 * Text nodes size to their content in the browser; their box is estimated from the text and font size.
 */
import type { AppNode } from '../types'
import { nodeSize } from './nodeFactory'

const SKIP: ReadonlySet<string> = new Set(['frame', 'swimlane', 'arrow', 'comment', 'anchor', 'border'])

function box(n: AppNode): { x1: number; y1: number; x2: number; y2: number } {
  let { width, height } = nodeSize(n)
  if (n.type === 'text' && n.width === undefined) {
    const lines = n.data.text.split('\n')
    width = Math.max(...lines.map((l) => l.length)) * n.data.fontSize * 0.55
    height = lines.length * n.data.fontSize * 1.4
  }
  return { x1: n.position.x, y1: n.position.y, x2: n.position.x + width, y2: n.position.y + height }
}

/** Pairs [a, b] of positioned nodes whose boxes overlap. `unplaced`: ids without a position in the file (laid out later). */
export function findOverlaps(nodes: AppNode[], unplaced: Iterable<string> = []): [string, string][] {
  const skip = new Set(unplaced)
  const items = nodes.filter((n) => !SKIP.has(n.type) && !skip.has(n.id)).map((n) => ({ id: n.id, b: box(n) }))
  const out: [string, string][] = []
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].b, b = items[j].b
    if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) out.push([items[i].id, items[j].id])
  }
  return out
}
