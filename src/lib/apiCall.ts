/**
 * "API call" element: a part of the UI (a border on a screenshot) calls an API contract and uses one of its responses.
 * Linking creates border → API call card → code block (a copy of the response body). Pure, so it can be tested.
 */
import type { ApiCallData, ApiCallNodeT, ApiNodeT, ApiResponse, AppEdge, AppNode, EdgeStyle } from '../types'
import { APICALL_SIZE, makeNode, nodeSize } from './nodeFactory'
import { prettyJson, statusColor } from './apiContract'
import { uid } from './id'
import { valueAt } from './jsonPath'

export type ContractItem = { doc: string; node: ApiNodeT }
/** `path` = the part of the response body to show (see lib/jsonPath); none = the whole body */
export type ApiPick = { doc: string; api: ApiNodeT; response: ApiResponse; path?: string }
export type LinkTarget = { from?: string; call?: string; at?: { x: number; y: number } }

const GAP_CALL = 80
const GAP_CODE = 60

/** Every API contract in the given files: files in the given order, contracts by title. */
export function listContracts(files: { path: string; nodes: AppNode[] }[]): ContractItem[] {
  return files.flatMap((f) => f.nodes
    .filter((n): n is ApiNodeT => n.type === 'api')
    .sort((a, b) => (a.data.title || a.data.url).localeCompare(b.data.title || b.data.url))
    .map((node) => ({ doc: f.path, node })))
}

const callData = (p: ApiPick): Omit<ApiCallData, 'color'> => ({
  doc: p.doc, api: p.api.id, response: p.response.id, path: p.path || undefined, method: p.api.data.method, title: p.api.data.title, status: p.response.status,
})
function partOf(body: string, path: string): string {
  try {
    const v = valueAt(JSON.parse(body), path)
    if (v !== undefined) return JSON.stringify(v, null, 2)
  } catch { /* not JSON: show it all */ }
  return prettyJson(body)
}
const codeData = (r: ApiResponse, path?: string) => ({
  title: [r.status, r.description].filter(Boolean).join(' ') + (path ? ` · ${path}` : ''),
  code: path ? partOf(r.body, path) : prettyJson(r.body), language: 'json' as const, color: statusColor(r.status),
})
const edge = (source: string, target: string, style?: Partial<EdgeStyle>): AppEdge =>
  ({ id: uid('e'), source, target, sourceHandle: 'r', targetHandle: 'l', type: 'floating', ...(style ? { data: style } : {}) })

/** Where a new card goes: right of the border's image (or the border itself), centred on the border. */
function placeFrom(nodes: AppNode[], fromId: string) {
  const from = nodes.find((n) => n.id === fromId)
  if (!from) return { x: 0, y: 0 }
  const on = from.type === 'border' && from.data.on ? nodes.find((n) => n.id === from.data.on) : undefined
  const host = on ?? from
  const f = nodeSize(from)
  return { x: host.position.x + nodeSize(host).width + GAP_CALL, y: from.position.y + f.height / 2 - APICALL_SIZE.height / 2 }
}

/**
 * Link (or re-link) an API call. `from` = border: new card + code block + edges border → card → code.
 * `call` = existing card: its data and its code block are replaced (a missing code block is recreated).
 * `at` = no border: card at that point.
 */
export function linkApiCall(nodes: AppNode[], edges: AppEdge[], pick: ApiPick, target: LinkTarget, style?: Partial<EdgeStyle>): { nodes: AppNode[]; edges: AppEdge[]; callId: string } {
  const existing = target.call ? nodes.find((n): n is ApiCallNodeT => n.id === target.call && n.type === 'apicall') : undefined
  if (existing) {
    const codeId = edges.find((e) => e.source === existing.id && nodes.some((n) => n.id === e.target && n.type === 'code'))?.target
    const next = nodes.map((n) => {
      if (n.id === existing.id) return { ...n, data: { ...n.data, ...callData(pick) } } as AppNode
      if (n.id === codeId) return { ...n, data: { ...n.data, ...codeData(pick.response, pick.path) } } as AppNode
      return n
    })
    if (codeId) return { nodes: next, edges, callId: existing.id }
    const code = makeNode({ kind: 'code', ...codeData(pick.response, pick.path) }, { x: existing.position.x + nodeSize(existing).width + GAP_CODE, y: existing.position.y })
    return { nodes: [...next, code], edges: [...edges, edge(existing.id, code.id, style)], callId: existing.id }
  }
  const at = target.from ? placeFrom(nodes, target.from) : target.at ?? { x: 0, y: 0 }
  const card = makeNode({ kind: 'apicall', data: callData(pick) }, at)
  const code = makeNode({ kind: 'code', ...codeData(pick.response, pick.path) }, { x: at.x + APICALL_SIZE.width + GAP_CODE, y: at.y })
  const added = [...(target.from && nodes.some((n) => n.id === target.from) ? [edge(target.from, card.id, style)] : []), edge(card.id, code.id, style)]
  return { nodes: [...nodes, card, code], edges: [...edges, ...added], callId: card.id }
}

/** The card's cached method/title/status against the live contract; `patch` = what changed (null when current). */
export function resolveApiCall(data: ApiCallData, contract: ApiNodeT | undefined): { found: boolean; patch: Partial<ApiCallData> | null } {
  if (!contract) return { found: false, patch: null }
  const res = contract.data.responses.find((r) => r.id === data.response)
  const live: Partial<ApiCallData> = { method: contract.data.method, title: contract.data.title, ...(res ? { status: res.status } : {}) }
  const patch = Object.fromEntries(Object.entries(live).filter(([k, v]) => data[k as keyof ApiCallData] !== v))
  return { found: true, patch: Object.keys(patch).length ? patch : null }
}
