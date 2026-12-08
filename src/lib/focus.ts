/** What the developer has selected on the canvas, as reported to Claude (see server/selection.ts). */
import type { AppEdge, AppNode } from '../types'
import { cleanBorder, type Border } from './focusBorder'
import { mentionLabel } from './mentions'

export type FocusBorder = { id: string; imageId: string; border: Border }

export function focusOf(nodes: AppNode[], edges: AppEdge[]): { ids: string[]; label: string; borders?: FocusBorder[] } {
  const n = nodes.filter((x) => x.selected)
  const e = edges.filter((x) => x.selected)
  // a border drawn on a selected image, or a selected border element pinned to one
  const borders = n.flatMap((x) => {
    const host = x.type === 'border' ? nodes.find((i) => i.id === x.data.on) : x
    if (host?.type !== 'image') return []
    const border = cleanBorder(x.type === 'border' ? x.data.at : host.data.border)
    return border ? [{ id: x.id, imageId: host.data.imageId, border }] : []
  })
  // a border narrows the focus: nothing else that is selected is reported
  if (borders.length) {
    const label = borders.length > 1 ? `${borders.length} borders` : mentionLabel(n.find((x) => x.id === borders[0].id)!)
    return { ids: borders.map((b) => b.id), label: `${label}, inside border only`, borders }
  }
  const ids = [...n, ...e].map((x) => x.id)
  if (!ids.length) return { ids, label: '' }
  if (ids.length > 1) return { ids, label: `${ids.length} elements` }
  if (n.length) return { ids, label: mentionLabel(n[0]) }
  return { ids, label: typeof e[0].label === 'string' && e[0].label ? e[0].label : `${e[0].source} → ${e[0].target}` }
}
