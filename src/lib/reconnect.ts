/**
 * Moves an already-connected arrow end to another element (drag the handle at the end of the selected arrow).
 * Pure (no React/store) so it can be tested.
 */
import { Position } from '@xyflow/react'
import type { AppEdge, AppNode } from '../types'
import { nodeSize } from './nodeFactory'
import { isContainer } from './frames'

export type End = 'source' | 'target'
/** specific connection point hit on drop: an ERD table column or an API contract response */
export type Port = { column?: string; response?: string }

/** Elements that can be an arrow end (have connection points). Swimlane = lane container, not an arrow target. */
export const connectable = (n: AppNode) => n.type !== 'arrow' && n.type !== 'comment' && n.type !== 'swimlane'

/**
 * Element at point `p` (canvas coordinates) that an arrow can connect to. Regular elements take priority over frames
 * so dropping inside a frame connects to its element. Swimlanes, free arrows & comments are ignored
 * (dropping on an empty lane area = cancel, not a connection to the pool).
 */
export function nodeAtPoint(nodes: AppNode[], p: { x: number; y: number }, exclude: string[] = []): AppNode | null {
  const hit = (n: AppNode) => {
    const { width, height } = nodeSize(n)
    return p.x >= n.position.x && p.x <= n.position.x + width && p.y >= n.position.y && p.y <= n.position.y + height
  }
  const candidates = nodes.filter((n) => connectable(n) && !exclude.includes(n.id) && hit(n))
  // last node = topmost; anchors and borders (always drawn on top) first, containers last
  const rank = (n: AppNode) => (n.type === 'anchor' ? 0 : n.type === 'border' ? 1 : isContainer(n) ? 3 : 2)
  return [...candidates].reverse().sort((a, b) => rank(a) - rank(b))[0] ?? null
}

/** `col:<id>:l` → { column }, `res:<id>:r` → { response } */
export function portFromHandle(handleId: string | null | undefined): Port {
  const col = handleId?.match(/^col:(.+):[lr]$/)?.[1]
  if (col) return { column: col }
  const res = handleId?.match(/^res:(.+):[lr]$/)?.[1]
  return res ? { response: res } : {}
}

/**
 * Move the `end` of arrow `edgeId` to node `nodeId`. Returns the new edge list,
 * or a rejection reason (onto its own other end, ERD relation to a non-table, missing node, unchanged).
 */
export function reconnectEdge(
  edges: AppEdge[], nodes: AppNode[], edgeId: string, end: End, nodeId: string, port: Port = {},
): { edges: AppEdge[] } | { error: string } {
  const e = edges.find((x) => x.id === edgeId)
  const n = nodes.find((x) => x.id === nodeId)
  if (!e || !n) return { error: 'Element not found' }
  if (!connectable(n)) return { error: 'This element cannot be connected with an arrow' }
  const other = end === 'source' ? e.target : e.source
  if (nodeId === other) return { error: 'An arrow cannot connect to the same element at both ends' }
  if (e.data?.relation && n.type !== 'table') return { error: 'ERD relations can only be connected to tables' }

  const colKey = end === 'source' ? 'sourceColumn' : 'targetColumn'
  const resKey = end === 'source' ? 'sourceResponse' : 'targetResponse'
  const column = n.type === 'table' ? port.column : undefined
  const response = n.type === 'api' ? port.response : undefined
  const data = { ...e.data }
  delete data[colKey]; delete data[resKey]
  delete data.waypoints // manual bend points were made for the old connection
  if (column) data[colKey] = column
  if (response) data[resKey] = response

  const same = e[end] === nodeId && e.data?.[colKey] === data[colKey] && e.data?.[resKey] === data[resKey]
  if (same) return { error: '' }
  // the old handle id no longer applies to the new node
  const handleKey = end === 'source' ? 'sourceHandle' : 'targetHandle'
  const next: AppEdge = { ...e, [end]: nodeId, [handleKey]: null, data }
  return { edges: edges.map((x) => (x.id === edgeId ? next : x)) }
}

type Pt = { x: number; y: number }
/**
 * Preview attach point on the side of `box` facing point `from` (like a floating arrow),
 * plus that side's direction for drawing the correct elbow / curved line.
 */
export function sidePoint(box: { x: number; y: number; width: number; height: number }, from: Pt): Pt & { pos: Position } {
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const dx = from.x - cx, dy = from.y - cy
  // normalized by box size so wide boxes don't always pick the top/bottom side
  if (Math.abs(dx) / Math.max(1, box.width) >= Math.abs(dy) / Math.max(1, box.height)) {
    return dx >= 0 ? { x: box.x + box.width, y: cy, pos: Position.Right } : { x: box.x, y: cy, pos: Position.Left }
  }
  return dy >= 0 ? { x: cx, y: box.y + box.height, pos: Position.Bottom } : { x: cx, y: box.y, pos: Position.Top }
}
