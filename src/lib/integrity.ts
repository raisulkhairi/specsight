/**
 * Referential integrity between nodes: every id stored in another node's data must point to an existing node.
 * - frame members (`members`) & swimlane lanes (`lanes[].members`): no missing ids, no duplicates, no self-reference
 * - edge: both ends exist
 * - comment: `target` points to an existing node
 * Pure (no React/store); returns the SAME array when nothing changed so it does not trigger a render.
 */
import type { AppEdge, AppNode } from '../types'
import { isContainer, ungroup } from './frames'

/** Clean id list: only ids that exist, unique, and not the container itself. `null` when unchanged. */
function cleanIds(list: string[], ids: Set<string>, self: string): string[] | null {
  const seen = new Set<string>()
  const out = list.filter((m) => m !== self && ids.has(m) && !seen.has(m) && !!seen.add(m))
  return out.length === list.length ? null : out
}

export function pruneRefs(nodes: AppNode[], edges: AppEdge[]): { nodes: AppNode[]; edges: AppEdge[] } {
  const ids = new Set(nodes.map((n) => n.id))
  let nodesChanged = false
  const nextNodes = nodes.map((n) => {
    if (n.type === 'frame') {
      const members = cleanIds(n.data.members, ids, n.id)
      if (!members) return n
      nodesChanged = true
      return { ...n, data: { ...n.data, members } }
    }
    if (n.type === 'swimlane') {
      let changed = false
      // a node may only be in one lane of this pool (the first lane wins)
      const taken = new Set<string>()
      const lanes = n.data.lanes.map((l) => {
        const kept = l.members.filter((m) => m !== n.id && ids.has(m) && !taken.has(m) && !!taken.add(m))
        if (kept.length === l.members.length) return l
        changed = true
        return { ...l, members: kept }
      })
      if (!changed) return n
      nodesChanged = true
      return { ...n, data: { ...n.data, lanes } }
    }
    if (n.type === 'comment' && n.data.target && !ids.has(n.data.target)) {
      nodesChanged = true
      const { target: _gone, ...data } = n.data
      return { ...n, data }
    }
    if ((n.type === 'anchor' || n.type === 'border') && n.data.on && !ids.has(n.data.on)) {
      nodesChanged = true
      const { on: _on, at: _at, ...data } = n.data
      return { ...n, data }
    }
    return n
  })
  const nextEdges = edges.filter((e) => ids.has(e.source) && ids.has(e.target))
  return {
    nodes: nodesChanged ? (nextNodes as AppNode[]) : nodes,
    edges: nextEdges.length === edges.length ? edges : nextEdges,
  }
}

/**
 * Delete nodes along with every reference to them. Containers (frame/swimlane) are deleted without their contents:
 * their members move to the parent container (or become free), like Ctrl+Shift+G.
 */
export function removeNodes(nodes: AppNode[], edges: AppEdge[], removeIds: Iterable<string>): { nodes: AppNode[]; edges: AppEdge[] } {
  const drop = new Set(removeIds)
  const containers = nodes.filter((n) => drop.has(n.id) && isContainer(n)).map((n) => n.id)
  const rehomed = containers.length ? ungroup(nodes, containers) : nodes
  return pruneRefs(rehomed.filter((n) => !drop.has(n.id)), edges)
}
