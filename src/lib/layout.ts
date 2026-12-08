import { isPinned, pinToImages } from './pins'
import { besideTarget } from './comments'
import dagre from '@dagrejs/dagre'
import type { AppEdge, AppNode } from '../types'
import { nodeSize } from './nodeFactory'
import { descendants, FRAME_PAD, isContainer, isFrame, parentMap } from './frames'
import { applyPoolLayout, isSwimlane } from './swimlane'

type Pos = { x: number; y: number }

/** Shift nodes & all their descendants (containers) by delta. */
function shiftWithDescendants(nodes: AppNode[], moves: Map<string, Pos>): AppNode[] {
  if (!moves.size) return nodes
  const delta = new Map<string, Pos>()
  for (const [id, d] of moves) {
    delta.set(id, d)
    for (const x of descendants(id, nodes)) if (!delta.has(x)) delta.set(x, d)
  }
  return nodes.map((n) => { const d = delta.get(n.id); return d && (d.x || d.y) ? ({ ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } } as AppNode) : n })
}

/** Lay out the contents of each swimlane (lanes locked); containers inside a lane carry their contents along. */
export function layoutPools(nodes: AppNode[], edges: AppEdge[], only?: string[]): AppNode[] {
  let out = nodes
  for (const pool of nodes.filter((n) => isSwimlane(n) && (!only || only.includes(n.id)))) {
    const before = new Map(out.map((n) => [n.id, n.position]))
    out = applyPoolLayout(out, edges, pool.id)
    // layoutPool only moves direct members → contents of frames inside a lane are shifted by their frame's delta
    const kidMoves = new Map<string, Pos>()
    for (const n of out) {
      if (!isContainer(n) || n.id === pool.id) continue
      const b = before.get(n.id)!, d = { x: n.position.x - b.x, y: n.position.y - b.y }
      if (d.x || d.y) for (const k of descendants(n.id, out)) kidMoves.set(k, d)
    }
    out = out.map((n) => { const d = kidMoves.get(n.id); return d ? ({ ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } } as AppNode) : n })
  }
  return out
}

const PACK_GAP = 40

/**
 * Frames with no edge endpoint inside them aren't dagre clusters, so dagre never places their members.
 * Lay those members out in one row (left → right, in `members` order) inside the frame and fit the frame to them.
 * Members are placed relative to the frame's current position, so moving the frame later carries them along.
 */
function packLooseFrames(nodes: AppNode[], edges: AppEdge[]): { nodes: AppNode[]; packed: Set<string> } {
  const parents = parentMap(nodes)
  const cur = new Map(nodes.map((n) => [n.id, n]))
  const endpoints = new Set(edges.flatMap((e) => [e.source, e.target]))
  const inPool = (id: string) => { let p = parents.get(id); while (p) { if (isSwimlane(cur.get(p)!)) return true; p = parents.get(p) } return false }
  const loose = new Set(nodes.filter((n) => isFrame(n) && !inPool(n.id) && ![...descendants(n.id, nodes)].some((d) => endpoints.has(d))).map((n) => n.id))
  // a loose frame inside a cluster frame is laid out by dagre with its cluster
  const packable = [...loose].filter((id) => { let p = parents.get(id); while (p) { if (isFrame(cur.get(p)!) && !loose.has(p)) return false; p = parents.get(p) } return true })
  const packed = new Set<string>()
  if (!packable.length) return { nodes, packed }
  const depth = (id: string) => { let d = 0, p = parents.get(id); while (p) { d++; p = parents.get(p) } return d }
  const move = (id: string, to: Pos) => {
    const n = cur.get(id)!, dx = to.x - n.position.x, dy = to.y - n.position.y
    if (!dx && !dy) return
    for (const x of [id, ...descendants(id, nodes)]) { const m = cur.get(x)!; cur.set(x, { ...m, position: { x: m.position.x + dx, y: m.position.y + dy } } as AppNode) }
  }
  for (const f of packable.sort((a, b) => depth(b) - depth(a))) {
    const fr = cur.get(f) as Extract<AppNode, { type: 'frame' }>
    // a member outside this layout (already positioned) keeps its place → leave the frame alone
    if (fr.data.members.some((m) => !cur.has(m))) continue
    const members = fr.data.members.filter((m) => { const n = cur.get(m)!; return n.type !== 'arrow' && !(n.type === 'comment' && n.data.target) })
    if (!members.length) continue
    const x0 = fr.position.x + FRAME_PAD.side, y0 = fr.position.y + FRAME_PAD.top
    let x = x0, rowH = 0
    for (const m of members) {
      const s = nodeSize(cur.get(m)!)
      move(m, { x, y: y0 })
      x += s.width + PACK_GAP
      rowH = Math.max(rowH, s.height)
    }
    cur.set(f, { ...cur.get(f)!, width: x - PACK_GAP - fr.position.x + FRAME_PAD.side, height: y0 + rowH - fr.position.y + FRAME_PAD.bottom } as AppNode)
    packed.add(f)
  }
  return { nodes: nodes.map((n) => cur.get(n.id)!), packed }
}

/** Box of an edge label (11px mono, ~6.7px per character, measured in the browser) plus padding. */
export const edgeLabelSize = (label: string) => {
  const lines = label.split('\n')
  return { width: Math.ceil(Math.max(...lines.map((l) => l.length)) * 6.8 + 16), height: lines.length * 16 + 8 }
}

/**
 * Tidy edge-connected nodes with dagre. Frames/groups are used as clusters (compound graph)
 * so their members stay together inside the frame; the frame is resized to fit its contents.
 * Swimlanes are laid out internally first (lanes locked), then treated as one rigid block.
 * Loose nodes (no edges, e.g. code blocks) are stacked on the right; loose containers move with their contents
 * With `packFrames` (nodes that had no position yet), a loose frame's members are first packed in one row inside it,
 * and those frames are placed side by side below the other loose nodes.
 */
export function autoLayout(input: AppNode[], edges: AppEdge[], direction: 'TB' | 'LR' = 'TB', opts: { packFrames?: boolean } = {}): AppNode[] {
  const hosts = new Map(input.flatMap((n) => (isPinned(n) && input.some((i) => i.id === n.data.on) ? [[n.id, n.data.on!] as const] : [])))
  if (!hosts.size) return layoutGraph(input, edges, direction, opts)
  // a pinned anchor is part of its image: lay out without it, with its arrows going to the image
  const end = (id: string) => hosts.get(id) ?? id
  const rest = edges.map((e) => ({ ...e, source: end(e.source), target: end(e.target) })).filter((e) => e.source !== e.target)
  const laid = new Map(layoutGraph(input.filter((n) => !hosts.has(n.id)), rest, direction, opts).map((n) => [n.id, n]))
  return pinToImages(input, input.map((n) => laid.get(n.id) ?? n))
}

function layoutGraph(input: AppNode[], edges: AppEdge[], direction: 'TB' | 'LR', opts: { packFrames?: boolean }): AppNode[] {
  const pooled = layoutPools(input, edges)
  const { nodes, packed } = opts.packFrames ? packLooseFrames(pooled, edges) : { nodes: pooled, packed: new Set<string>() }
  const g = new dagre.graphlib.Graph({ compound: true })
  g.setGraph({ rankdir: direction, nodesep: 60, ranksep: 70, marginx: 20, marginy: 20 })
  g.setDefaultEdgeLabel(() => ({}))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const parents = parentMap(nodes)
  /** node representing the id in the outer graph: the nearest swimlane containing it, or itself */
  const rep = (id: string) => {
    let r = id, p = parents.get(id)
    const seen = new Set<string>()
    while (p && !seen.has(p)) { seen.add(p); if (isSwimlane(byId.get(p)!)) r = p; p = parents.get(p) }
    return r
  }

  // nodes in the graph: edge endpoints (not frames) + all contents of frames containing any of them
  const inGraph = new Set<string>()
  for (const e of edges) for (const raw of [e.source, e.target]) {
    if (!byId.has(raw)) continue
    const id = rep(raw), n = byId.get(id)!
    if (!isFrame(n) && n.type !== 'arrow') inGraph.add(id)
  }
  const frames = new Set<string>()
  for (const id of [...inGraph]) {
    let p = parents.get(id)
    while (p && !frames.has(p) && isFrame(byId.get(p)!)) { frames.add(p); p = parents.get(p) }
  }
  for (const f of [...frames]) for (const d of descendants(f, nodes)) {
    if (rep(d) !== d) continue // swimlane contents move with their swimlane
    const n = byId.get(d)!
    if (isFrame(n)) frames.add(d)
    else if (n.type !== 'arrow') inGraph.add(d)
  }

  for (const id of inGraph) g.setNode(id, nodeSize(byId.get(id)!))
  // a frame with no contents in the graph can't be a dagre cluster
  const clusters = [...frames].filter((f) => [...descendants(f, nodes)].some((d) => inGraph.has(d)))
  for (const f of clusters) g.setNode(f, {})
  for (const id of [...inGraph, ...clusters]) { const p = parents.get(id); if (p && clusters.includes(p)) g.setParent(id, p) }
  // dagre doesn't support edges to clusters → edges touching frames are skipped; edges within one swimlane are already handled
  const seenEdge = new Set<string>()
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue
    const s = rep(e.source), t = rep(e.target)
    if (s === t || !inGraph.has(s) || !inGraph.has(t) || seenEdge.has(`${s}>${t}`)) continue
    seenEdge.add(`${s}>${t}`)
    // a labelled edge gets room for its label, so labels don't land on other edges or nodes
    const label = typeof e.label === 'string' ? e.label.trim() : ''
    g.setEdge(s, t, label ? { ...edgeLabelSize(label), labelpos: 'c' } : {})
  }
  if (inGraph.size) dagre.layout(g)

  const placed = new Map<string, Pos & { width?: number; height?: number }>()
  let maxX = 0, minY = Infinity
  for (const id of inGraph) {
    const p = g.node(id)
    const { width, height } = nodeSize(byId.get(id)!)
    const pos = { x: p.x - width / 2, y: p.y - height / 2 }
    placed.set(id, pos)
    maxX = Math.max(maxX, pos.x + width)
    minY = Math.min(minY, pos.y)
  }
  // frame: dagre cluster box is expanded to fit title & padding (inner → outer)
  const depth = (id: string) => { let d = 0, p = parents.get(id); while (p) { d++; p = parents.get(p) } return d }
  for (const f of [...clusters].sort((a, b) => depth(b) - depth(a))) {
    const fn = byId.get(f)
    const kids = fn && isFrame(fn) ? fn.data.members.filter((m) => placed.has(m)) : []
    if (!kids.length) continue
    const boxes = kids.map((m) => { const p = placed.get(m)!; const s = p.width !== undefined ? { width: p.width, height: p.height! } : nodeSize(byId.get(m)!); return { x1: p.x, y1: p.y, x2: p.x + s.width, y2: p.y + s.height } })
    const x1 = Math.min(...boxes.map((b) => b.x1)) - FRAME_PAD.side, y1 = Math.min(...boxes.map((b) => b.y1)) - FRAME_PAD.top
    const x2 = Math.max(...boxes.map((b) => b.x2)) + FRAME_PAD.side, y2 = Math.max(...boxes.map((b) => b.y2)) + FRAME_PAD.bottom
    placed.set(f, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 })
    maxX = Math.max(maxX, x2)
    minY = Math.min(minY, y1)
  }
  if (!isFinite(minY)) minY = 0

  // loose nodes/containers are stacked vertically on the right
  let y = minY
  // free arrows aren't moved; comments attached to a node are placed beside it after layout
  const pinned = (n: AppNode) => n.type === 'comment' && !!n.data.target && byId.has(n.data.target)
  const loose = nodes.filter((n) => !placed.has(n.id) && n.type !== 'arrow' && !parents.has(n.id) && !pinned(n))
  const x0 = maxX + (inGraph.size ? 80 : 0)
  for (const n of loose.filter((n) => !packed.has(n.id))) {
    placed.set(n.id, { x: x0, y })
    y += nodeSize(n).height + 40
  }
  // frames packed by packLooseFrames sit side by side in one row below the stacked loose nodes
  let x = x0
  for (const n of loose.filter((n) => packed.has(n.id))) {
    placed.set(n.id, { x, y })
    x += nodeSize(n).width + 80
  }

  // swimlanes & loose containers: rigid blocks — their contents shift by the block's delta
  const rigid = new Map<string, Pos>()
  for (const [id, p] of placed) {
    const n = byId.get(id)!
    if (isSwimlane(n) || (isContainer(n) && !clusters.includes(id))) rigid.set(id, { x: p.x - n.position.x, y: p.y - n.position.y })
  }
  const laid = nodes.map((n) => {
    const p = placed.get(n.id)
    if (!p || rigid.has(n.id)) return n
    return { ...n, position: { x: p.x, y: p.y }, ...(p.width !== undefined ? { width: p.width, height: p.height } : {}) } as AppNode
  })
  return placeComments(shiftWithDescendants(laid, rigid))
}

/** Comments attached to a node are moved beside that node (stacked when one node has several). */
function placeComments(nodes: AppNode[]): AppNode[] {
  const out = [...nodes]
  for (let i = 0; i < out.length; i++) {
    const c = out[i]
    if (c.type !== 'comment' || !c.data.target) continue
    const t = out.find((n) => n.id === c.data.target)
    if (!t) continue
    // only earlier, already-repositioned comments are used as the stacking reference
    out[i] = { ...c, position: besideTarget(t, out.slice(0, i), c.id) }
  }
  return out
}

const NEW_GAP = 120

/**
 * Lay out only nodes `ids` (nodes without a position in the file). Other nodes aren't moved: the layout result is placed
 * to the right of the positioned nodes' bounding box, or starting at (0,0) when all nodes are new.
 * New comments attached to a positioned node are placed beside that node.
 */
export function placeUnpositioned(nodes: AppNode[], edges: AppEdge[], ids: string[], direction: 'TB' | 'LR' = 'TB'): AppNode[] {
  if (!ids.length) return nodes
  const fresh = new Set(ids)
  const fixed = nodes.filter((n) => !fresh.has(n.id))
  const fixedIds = new Set(fixed.map((n) => n.id))
  const pinnedToFixed = (n: AppNode) => n.type === 'comment' && !!n.data.target && fixedIds.has(n.data.target)
  const group = nodes.filter((n) => fresh.has(n.id) && !pinnedToFixed(n))
  const groupIds = new Set(group.map((n) => n.id))
  const laid = group.length ? autoLayout(group, edges.filter((e) => groupIds.has(e.source) && groupIds.has(e.target)), direction, { packFrames: true }) : []

  let dx = 0, dy = 0
  if (laid.length) {
    const minX = Math.min(...laid.map((n) => n.position.x)), minY = Math.min(...laid.map((n) => n.position.y))
    if (fixed.length) {
      dx = Math.max(...fixed.map((n) => n.position.x + nodeSize(n).width)) + NEW_GAP - minX
      dy = Math.min(...fixed.map((n) => n.position.y)) - minY
    } else { dx = -minX; dy = -minY }
  }
  const pos = new Map(laid.map((n) => [n.id, { x: Math.round(n.position.x + dx), y: Math.round(n.position.y + dy) }]))
  const sized = new Map(laid.map((n) => [n.id, n]))
  const out = nodes.map((n) => {
    const p = pos.get(n.id)
    if (!p) return n
    const l = sized.get(n.id)!
    return { ...n, position: p, ...(l.width !== n.width || l.height !== n.height ? { width: l.width, height: l.height } : {}) } as AppNode
  })
  // new comments → beside their positioned target (stacked)
  for (let i = 0; i < out.length; i++) {
    const c = out[i]
    if (!fresh.has(c.id) || !pinnedToFixed(c) || c.type !== 'comment') continue
    const t = out.find((n) => n.id === c.data.target)!
    out[i] = { ...c, position: besideTarget(t, out.slice(0, i), c.id) }
  }
  return pinToImages(nodes, out)
}
