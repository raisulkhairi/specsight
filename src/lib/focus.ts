/** What the developer has selected on the canvas, as reported to Claude (see server/selection.ts). */
import type { AppEdge, AppNode } from '../types'
import { mentionLabel } from './mentions'

export function focusOf(nodes: AppNode[], edges: AppEdge[]): { ids: string[]; label: string } {
  const n = nodes.filter((x) => x.selected)
  const e = edges.filter((x) => x.selected)
  const ids = [...n, ...e].map((x) => x.id)
  if (!ids.length) return { ids, label: '' }
  if (ids.length > 1) return { ids, label: `${ids.length} elements` }
  if (n.length) return { ids, label: mentionLabel(n[0]) }
  return { ids, label: typeof e[0].label === 'string' && e[0].label ? e[0].label : `${e[0].source} → ${e[0].target}` }
}
