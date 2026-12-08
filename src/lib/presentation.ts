/**
 * Presentation mode — step order builder (pure, no React/store).
 * Flowcharts are traversed depth-first along arrows; sequence diagrams are split per message/note.
 */
import type { AppEdge, AppNode } from '../types'
import { nodeSize } from './nodeFactory'
import { API, apiLayout } from './apiContract'

export type Step = {
  nodeId: string
  /** arrow traversed to reach this step */
  edgeId?: string
  /** step index (message/note) inside a sequence diagram; -1 = diagram overview */
  msg?: number
  /** arrow to a node that was already shown (loop / branches merging) */
  revisit?: boolean
  /** traversed arrow leaving / entering an API contract response → that response is highlighted */
  response?: { nodeId: string; resId: string }
  label: string
}

/** API contract response this arrow passes through (source first), if any. */
function edgeResponse(e: AppEdge, byId: Map<string, AppNode>): { nodeId: string; resId: string; status: number; description: string } | undefined {
  for (const [nodeId, resId] of [[e.source, e.data?.sourceResponse], [e.target, e.data?.targetResponse]] as const) {
    const n = byId.get(nodeId)
    const r = resId && n?.type === 'api' ? n.data.responses.find((x) => x.id === resId) : undefined
    if (r) return { nodeId, resId: r.id, status: r.status, description: r.description }
  }
  return undefined
}

export function nodeLabel(n: AppNode): string {
  switch (n.type) {
    case 'shape': return n.data.label
    case 'code': return n.data.title
    case 'text': case 'sticky': return n.data.text
    case 'image': return n.data.name
    case 'sequence': return n.data.title || 'Sequence diagram'
    case 'frame': return n.data.title || 'Group'
    case 'swimlane': return n.data.title || 'Swimlane'
    case 'table': return n.data.name
    case 'api': return n.data.title || `${n.data.method} ${n.data.url}`
    case 'tree': return n.data.title || 'Folder structure'
    case 'arrow': return 'Arrow'
    case 'anchor': return 'Anchor'
    case 'border': return 'Border'
    case 'apicall': return n.data.title ? `${n.data.method} ${n.data.title}` : 'API call'
    case 'comment': return n.data.thread[0]?.text.split('\n')[0].slice(0, 60) || 'Comment'
  }
}

const YES = /^(ya|yes|true|ok|benar|valid|berhasil|sukses|success)/i
const NO = /^(tidak|no|false|gagal|invalid|salah|error|fail)/i
const rank = (e: AppEdge) => { const l = typeof e.label === 'string' ? e.label.trim() : ''; return YES.test(l) ? 0 : NO.test(l) ? 2 : 1 }
const flat = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()

export function buildSteps(nodes: AppNode[], edges: AppEdge[], startId?: string): Step[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const valid = edges.filter((e) => byId.has(e.source) && byId.has(e.target) && e.source !== e.target)
  const pos = (id: string) => byId.get(id)!.position
  const out = new Map<string, AppEdge[]>()
  const indeg = new Map<string, number>()
  for (const e of valid) {
    out.set(e.source, [...(out.get(e.source) ?? []), e])
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1)
  }
  // branch order: "Yes" first, then unlabeled, then "No"; from API responses: lower status first (2xx success → 4xx/5xx); ties → top-left first
  const status = (e: AppEdge) => edgeResponse(e, byId)?.status ?? 0
  for (const list of out.values()) list.sort((a, b) => rank(a) - rank(b) || status(a) - status(b) || pos(a.target).y - pos(b.target).y || pos(a.target).x - pos(b.target).x)

  const graph = new Set(valid.flatMap((e) => [e.source, e.target]))
  const loneSeq = nodes.filter((n) => n.type === 'sequence' && !graph.has(n.id)).map((n) => n.id)
  const topLeft = (a: string, b: string) => { const p = pos(a), q = pos(b); return p.y - q.y || p.x - q.x }
  const isStart = (id: string) => { const n = byId.get(id)!; return n.type === 'shape' && n.data.shape === 'terminal' ? 0 : 1 }
  // flow start: nodes with no incoming arrows (Start/End first) + standalone sequences, ordered top-left
  const roots = [...[...graph].filter((id) => !indeg.get(id)), ...loneSeq].sort((a, b) => isStart(a) - isStart(b) || topLeft(a, b))
  const order = [...(startId && byId.has(startId) ? [startId] : []), ...roots]
  // nodes not yet reached (e.g. cycles with no start) are started later, ordered by position
  const rest = [...graph].sort(topLeft)

  // step label prefix: the arrow label, or the status of the arrow's source response ("400 Bad Request → …")
  const viaLabel = (e?: AppEdge) => {
    if (!e) return ''
    if (typeof e.label === 'string' && e.label.trim()) return `${flat(e.label)} → `
    const r = edgeResponse(e, byId)
    return r ? `${r.status}${r.description ? ` ${flat(r.description)}` : ''} → ` : ''
  }
  const steps: Step[] = []
  const seen = new Set<string>()
  const visit = (id: string, via?: AppEdge) => {
    seen.add(id)
    const n = byId.get(id)!
    const name = flat(nodeLabel(n))
    const res = via && edgeResponse(via, byId)
    steps.push({ nodeId: id, ...(via ? { edgeId: via.id } : {}), ...(res ? { response: { nodeId: res.nodeId, resId: res.resId } } : {}), ...(n.type === 'sequence' ? { msg: -1 } : {}), label: `${viaLabel(via)}${name}` })
    if (n.type === 'sequence') {
      const label = new Map(n.data.participants.map((p) => [p.id, p.label]))
      n.data.messages.forEach((m, i) => {
        const text = m.kind === 'note'
          ? `Note (${label.get(m.from) ?? m.from}): ${flat(m.label)}`
          : `${label.get(m.from) ?? m.from} ${m.kind === 'reply' ? '⇢' : '→'} ${label.get(m.to) ?? m.to}${m.label ? `: ${flat(m.label)}` : ''}`
        steps.push({ nodeId: id, msg: i, label: text })
      })
    }
    for (const e of out.get(id) ?? []) {
      if (!seen.has(e.target)) visit(e.target, e)
      else {
        const res = edgeResponse(e, byId)
        steps.push({ nodeId: e.target, edgeId: e.id, revisit: true, ...(res ? { response: { nodeId: res.nodeId, resId: res.resId } } : {}), label: `${viaLabel(e)}↪ back to ${flat(nodeLabel(byId.get(e.target)!))}` })
      }
    }
  }
  for (const id of [...order, ...rest]) if (!seen.has(id)) visit(id)
  return steps
}

/** Display state of each node/edge at step `index`. */
export type PresState = 'current' | 'past' | 'future'
export function presentationState(steps: Step[], index: number) {
  const nodes = new Map<string, PresState>()
  const edges = new Map<string, PresState>()
  for (const s of steps.slice(0, Math.max(0, index))) {
    nodes.set(s.nodeId, 'past')
    if (s.edgeId) edges.set(s.edgeId, 'past')
  }
  const cur = steps[index]
  if (cur) {
    nodes.set(cur.nodeId, 'current')
    if (cur.edgeId) edges.set(cur.edgeId, 'current')
    // the API card whose response is being traversed stays lit (that response is highlighted)
    if (cur.response) nodes.set(cur.response.nodeId, 'current')
  }
  return { nodes, edges }
}

/** Camera area for one step: the active node (+ its arrow's source), or the message row in a sequence. */
export function focusRect(step: Step, nodes: AppNode[], edges: AppEdge[], msgY?: number): { x: number; y: number; width: number; height: number } | null {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const n = byId.get(step.nodeId)
  if (!n) return null
  const box = (m: AppNode) => { const s = nodeSize(m); return { x1: m.position.x, y1: m.position.y, x2: m.position.x + s.width, y2: m.position.y + s.height } }
  // API card with a response being traversed: frame only that response row (+ its body), not the whole card
  const responseBox = (m: AppNode) => {
    if (m.type !== 'api' || step.response?.nodeId !== m.id) return null
    const blocks = apiLayout(m.data).blocks
    const i = blocks.findIndex((b) => b.kind === 'response' && b.res.id === step.response!.resId)
    if (i < 0) return null
    const next = blocks[i + 1]
    const bottom = blocks[i].y + API.RESP + (next?.kind === 'code' ? next.lines.length * API.ROW : 0)
    const b = box(m)
    return { x1: b.x1, y1: m.position.y + blocks[i].y, x2: b.x2, y2: m.position.y + bottom }
  }
  let r = responseBox(n) ?? box(n)
  if (n.type === 'sequence' && msgY !== undefined) r = { x1: r.x1, y1: n.position.y + msgY - 160, x2: r.x2, y2: n.position.y + msgY + 160 }
  const e = step.edgeId ? edges.find((x) => x.id === step.edgeId) : undefined
  const src = e && byId.get(e.source)
  if (src && src.type !== 'sequence' && src.type !== 'frame') {
    const b = responseBox(src) ?? box(src)
    r = { x1: Math.min(r.x1, b.x1), y1: Math.min(r.y1, b.y1), x2: Math.max(r.x2, b.x2), y2: Math.max(r.y2, b.y2) }
  }
  return { x: r.x1, y: r.y1, width: r.x2 - r.x1, height: r.y2 - r.y1 }
}
