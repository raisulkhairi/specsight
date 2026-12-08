import { create } from 'zustand'
import { linkApiCall, type ApiPick, type LinkTarget } from '../lib/apiCall'
import { addEdge, applyEdgeChanges, applyNodeChanges, type Connection, type EdgeChange, type NodeChange } from '@xyflow/react'
import type { AppEdge, AppNode, EdgeStyle, TreeData, ApiData } from '../types'
import { DEFAULT_EDGE_STYLE } from '../types'
import { uid } from '../lib/id'
import { sequenceSize, type SequenceData } from '../../shared/sequence'
import { groupNodes, isFrame, remapMembers, ungroup } from '../lib/frames'
import { arrange, type ArrangeOp } from '../lib/align'
import { tableSize, type TableData } from '../../shared/erd'
import { RELATION_STYLE } from '../lib/erdCanvas'
import { nodeSize } from '../lib/nodeFactory'
import { treeSize } from '../lib/fileTree'
import { apiSize, responseFromHandle } from '../lib/apiContract'
import { pruneRefs, removeNodes } from '../lib/integrity'
import { followTargets } from '../lib/comments'
import { pinToImages } from '../lib/pins'
import { normalizeCanvas, parseCanvasText, serializeCanvas } from '../lib/canvasFile'
import { readFile, writeFile } from '../lib/api'
import { decideOnExternalChange } from '../lib/sync'
import { reportConflict } from './useConflict'
import { displayName } from '../../shared/fileApi'
import { toast } from '../components/Toast'

/**
 * React Flow calls onNodesChange & onEdgesChange in sequence for a single Delete;
 * snapshot only once per task so one deletion = one undo step.
 */
let snapshotTaken = false
function snapshotOnce(snapshot: () => void) {
  if (snapshotTaken) return
  snapshot()
  snapshotTaken = true
  queueMicrotask(() => { snapshotTaken = false })
}

type Snap = { nodes: AppNode[]; edges: AppEdge[] }
const MAX_HISTORY = 100
export const CLIPBOARD_MARKER = 'specsight:nodes'

export const edgeDefaults = { type: 'floating' } as const

export type CanvasStatus = 'idle' | 'loading' | 'ready' | 'invalid' | 'missing'

type State = {
  /** path of the open canvas file (relative to `.specsight/`) */
  currentId: string | null
  /** canvas name (the `name` field in the file) */
  name: string
  /** disk version the edits are based on; sent when saving (409 if the disk has changed) */
  baseVersion: string | null
  /** file text of the last state that matched the disk; different = there are unsaved edits */
  savedText: string
  status: CanvasStatus
  invalid: { error: string; line: number; column: number } | null
  /** fixes made by normalization when the file was opened */
  warnings: string[]
  /** nodes without a position in the file → auto-laid out after being measured */
  needsLayout: string[]
  nodes: AppNode[]
  edges: AppEdge[]
  past: Snap[]
  future: Snap[]
  clipboard: Snap | null
  /** arrow style for new connections (picked from the "Lines & arrows" tile) */
  connectorStyle: EdgeStyle
  setConnectorStyle: (s: Partial<EdgeStyle>) => void
  updateEdgeData: (id: string, patch: Partial<EdgeStyle>) => void
  /** turn a free arrow into an edge between two nodes (the caller takes the undo snapshot) */
  convertArrowToEdge: (arrowId: string, source: string, target: string) => void

  /** load the canvas file from the server; opening without edits writes nothing */
  openDoc: (path: string) => Promise<void>
  /** write to disk if there are edits; 409 → disk version wins, local edits are copied to the clipboard */
  saveCurrent: () => Promise<void>
  /** the open file changed on disk (SSE event) */
  applyExternal: (diskVersion: string | null) => Promise<void>
  closeDoc: () => Promise<void>
  renameCanvas: (name: string) => void
  clearLayout: () => void
  /** there are unsaved edits */
  isDirty: () => boolean

  snapshot: () => void
  undo: () => void
  redo: () => void

  onNodesChange: (changes: NodeChange<AppNode>[]) => void
  onEdgesChange: (changes: EdgeChange<AppEdge>[]) => void
  onConnect: (c: Connection) => void
  setGraph: (nodes: AppNode[], edges: AppEdge[]) => void
  addNodes: (nodes: AppNode[]) => void
  updateNodeData: (id: string, patch: Record<string, unknown>) => void
  /** replace the sequence diagram contents (1 undo step) + adjust the node size */
  updateSequence: (id: string, data: SequenceData, snapshot?: boolean) => void
  /** replace the ERD table contents; node height follows the column count */
  updateTable: (id: string, data: TableData, snapshot?: boolean) => void
  /** change folder structure data; node height follows the row count */
  /** change the API contract; node height follows its contents */
  updateApi: (id: string, patch: Partial<ApiData>, snapshot?: boolean) => void
  /** link a border (or nothing) to an API contract response: API call card + code block + arrows (1 undo step) */
  linkApi: (pick: ApiPick, target: LinkTarget) => void
  updateTree: (id: string, patch: Partial<TreeData>, snapshot?: boolean) => void
  /** delete a table column along with the relations attached to it (1 undo step) */
  removeTableColumn: (id: string, columnId: string) => void
  updateEdgeLabel: (id: string, label: string) => void
  /** wrap the selected nodes in a new frame (Ctrl+G); returns the frame id */
  groupSelected: () => string | null
  /** delete frames without deleting their contents (Ctrl+Shift+G) */
  ungroupFrames: (ids: string[]) => void
  /** align / distribute the selected nodes (1 undo step) */
  arrangeSelected: (op: ArrangeOp) => void
  deleteSelected: () => void
  copySelected: () => void
  paste: () => void
  duplicateNode: (id: string) => void
  bringToFront: (id: string) => void
}

const clone = <T,>(v: T): T => structuredClone(v)

let openToken = 0
let saving: Promise<void> = Promise.resolve()

const currentText = (s: Pick<State, 'name' | 'nodes' | 'edges'>) => serializeCanvas({ name: s.name, nodes: s.nodes, edges: s.edges })

export const useDocStore = create<State>()(
    (set, get) => ({
      currentId: null,
      name: '',
      baseVersion: null,
      savedText: '',
      status: 'idle',
      invalid: null,
      warnings: [],
      needsLayout: [],
      nodes: [],
      edges: [],
      past: [],
      future: [],
      clipboard: null,
      connectorStyle: DEFAULT_EDGE_STYLE,
      setConnectorStyle: (patch) => set((s) => ({ connectorStyle: { ...s.connectorStyle, ...patch } })),
      updateEdgeData: (id, patch) => set((s) => ({ edges: s.edges.map((e) => (e.id === id ? { ...e, data: { ...DEFAULT_EDGE_STYLE, ...e.data, ...patch } } : e)) })),
      convertArrowToEdge: (arrowId, source, target) => set((s) => {
        const arrow = s.nodes.find((n) => n.id === arrowId)
        if (!arrow || arrow.type !== 'arrow') return {}
        const { x1: _a, y1: _b, x2: _c, y2: _d, ...style } = arrow.data
        return {
          nodes: s.nodes.filter((n) => n.id !== arrowId),
          edges: [...s.edges, { id: uid('e'), source, target, type: 'floating', data: style, selected: true }],
        }
      }),

      openDoc: async (path) => {
        const token = ++openToken
        set({ currentId: path, name: displayName(path), status: 'loading', nodes: [], edges: [], past: [], future: [], baseVersion: null, savedText: '', invalid: null, warnings: [], needsLayout: [] })
        await loadFromDisk(path, token)
      },
      saveCurrent: () => {
        // save sequentially: the next save waits for the running one (its baseVersion depends on it)
        saving = saving.then(saveNow, saveNow)
        return saving
      },
      applyExternal: async (diskVersion) => {
        const path = get().currentId
        // token taken before waiting: if another file is opened meanwhile, this event no longer applies
        const token = openToken
        if (!path) return
        await saving
        if (token !== openToken || get().currentId !== path) return
        const decision = decideOnExternalChange({ dirty: get().isDirty(), baseVersion: get().baseVersion }, diskVersion)
        if (decision === 'ignore') return
        if (decision === 'reload-discard') await discardLocal()
        await loadFromDisk(path, token, true)
      },
      closeDoc: async () => {
        await get().saveCurrent()
        // save failed (server unreachable): keep the edits in the conflict banner instead of dropping them
        const s = get()
        if (s.currentId && s.isDirty()) await keepUnsaved(s.currentId, 'canvas', currentText(s))
        openToken++
        set({ currentId: null, nodes: [], edges: [], past: [], future: [], status: 'idle', baseVersion: null, savedText: '', invalid: null, warnings: [], needsLayout: [] })
      },
      renameCanvas: (name) => set({ name }),
      clearLayout: () => set({ needsLayout: [] }),
      isDirty: () => {
        const s = get()
        return s.status === 'ready' && currentText(s) !== s.savedText
      },

      snapshot: () => set((s) => ({ past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }], future: [] })),
      undo: () => set((s) => {
        const prev = s.past.at(-1)
        if (!prev) return {}
        return { past: s.past.slice(0, -1), future: [{ nodes: s.nodes, edges: s.edges }, ...s.future], nodes: prev.nodes, edges: prev.edges }
      }),
      redo: () => set((s) => {
        const next = s.future[0]
        if (!next) return {}
        return { future: s.future.slice(1), past: [...s.past, { nodes: s.nodes, edges: s.edges }], nodes: next.nodes, edges: next.edges }
      }),

      onNodesChange: (changes) => {
        const removed = changes.flatMap((c) => (c.type === 'remove' ? [c.id] : []))
        if (removed.length) {
          // Delete/Backspace: delete via removeNodes so the ids are also removed from lanes/frames/comments/edges
          snapshotOnce(get().snapshot)
          const rest = changes.filter((c) => c.type !== 'remove')
          set((s) => removeNodes(applyNodeChanges(rest, s.nodes), s.edges, removed))
          return
        }
        // comments move along with the commented element & cannot be dragged far from it
        set((s) => ({ nodes: followTargets(s.nodes, pinToImages(s.nodes, applyNodeChanges(changes, s.nodes))) }))
      },
      onEdgesChange: (changes) => {
        // edges already deleted along with their node need no further snapshot
        const ids = new Set(get().edges.map((e) => e.id))
        if (changes.some((c) => c.type === 'remove' && ids.has(c.id))) snapshotOnce(get().snapshot)
        set((s) => ({ edges: applyEdgeChanges(changes, s.edges) }))
      },
      onConnect: (c) => {
        get().snapshot()
        const nodes = get().nodes
        const src = nodes.find((n) => n.id === c.source), tgt = nodes.find((n) => n.id === c.target)
        if (src?.type === 'table' && tgt?.type === 'table') {
          // ERD relation: handle on a column row → column; dragged from a PK to a regular column → flipped to FK → PK
          const col = (h?: string | null) => h?.match(/^col:(.+):[lr]$/)?.[1]
          let [s, t, sc, tc] = [src, tgt, col(c.sourceHandle), col(c.targetHandle)]
          const isPk = (n: typeof src, id?: string) => !!id && n.data.columns.some((x) => x.id === id && x.pk)
          if (isPk(s, sc) && !isPk(t, tc) && tc) [s, t, sc, tc] = [t, s, tc, sc]
          const edge: AppEdge = {
            id: uid('e'), source: s.id, target: t.id, ...edgeDefaults,
            data: { ...RELATION_STYLE, relation: 'n-1', ...(sc ? { sourceColumn: sc } : {}), ...(tc ? { targetColumn: tc } : {}) },
          }
          set((st) => ({
            edges: [...st.edges, edge],
            // the relation's source column is automatically marked FK
            nodes: sc ? st.nodes.map((n) => (n.id === s.id && n.type === 'table' ? ({ ...n, data: { ...n.data, columns: n.data.columns.map((x) => (x.id === sc && !x.pk ? { ...x, fk: true } : x)) } } as AppNode) : n)) : st.nodes,
          }))
          return
        }
        // per-response handle on an API contract → the arrow attaches to that response row
        const sr = src?.type === 'api' ? responseFromHandle(c.sourceHandle) : undefined
        const tr = tgt?.type === 'api' ? responseFromHandle(c.targetHandle) : undefined
        set((s) => ({ edges: addEdge({ ...c, ...edgeDefaults, id: uid('e'), data: { ...s.connectorStyle, ...(sr ? { sourceResponse: sr } : {}), ...(tr ? { targetResponse: tr } : {}) } }, s.edges) }))
      },
      // all graph changes go through here → references to missing nodes are cleaned up
      setGraph: (nodes, edges) => set((s) => { const r = pruneRefs(nodes, edges); return { edges: r.edges, nodes: followTargets(s.nodes, pinToImages(s.nodes, r.nodes)) } }),
      addNodes: (nodes) => {
        get().snapshot()
        set((s) => ({
          nodes: pinToImages(s.nodes, [...s.nodes.map((n) => ({ ...n, selected: false })), ...nodes.map((n) => ({ ...n, selected: true }))]),
        }))
      },
      updateNodeData: (id, patch) => set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? ({ ...n, data: { ...n.data, ...patch } } as AppNode) : n)),
      })),
      updateSequence: (id, data, snap = true) => {
        if (snap) get().snapshot()
        set((s) => ({
          nodes: s.nodes.map((n) => (n.id === id && n.type === 'sequence' ? { ...n, ...sequenceSize(data), data } : n)),
        }))
      },
      groupSelected: () => {
        const { nodes } = get()
        const ids = nodes.filter((n) => n.selected).map((n) => n.id)
        if (!ids.length) return null
        const r = groupNodes(nodes, ids)
        if (!r) return null
        get().snapshot()
        set({ nodes: r.nodes.map((n) => ({ ...n, selected: n.id === r.frame.id }) as AppNode) })
        return r.frame.id
      },
      arrangeSelected: (op) => {
        const { nodes } = get()
        const next = arrange(nodes, nodes.filter((n) => n.selected).map((n) => n.id), op)
        if (next === nodes) return
        get().snapshot()
        set({ nodes: pinToImages(nodes, next) })
      },
      ungroupFrames: (ids) => {
        if (!ids.length) return
        get().snapshot()
        set((s) => ({ nodes: ungroup(s.nodes, ids) }))
      },
      linkApi: (pick, target) => {
        get().snapshot()
        const s = get()
        const r = linkApiCall(s.nodes, s.edges, pick, target, s.connectorStyle)
        get().setGraph(r.nodes.map((n) => ({ ...n, selected: n.id === r.callId })), r.edges)
      },
      updateApi: (id, patch, snap = true) => {
        if (snap) get().snapshot()
        set((s) => ({
          nodes: s.nodes.map((n) => {
            if (n.id !== id || n.type !== 'api') return n
            const data = { ...n.data, ...patch }
            return { ...n, ...apiSize(data, nodeSize(n).width), data }
          }),
          // response deleted → arrows attached to it are deleted too
          edges: patch.responses ? s.edges.filter((e) => {
            const ids = new Set(patch.responses!.map((r) => r.id))
            return !((e.source === id && e.data?.sourceResponse && !ids.has(e.data.sourceResponse)) || (e.target === id && e.data?.targetResponse && !ids.has(e.data.targetResponse)))
          }) : s.edges,
        }))
      },
      updateTree: (id, patch, snap = true) => {
        if (snap) get().snapshot()
        set((s) => ({
          nodes: s.nodes.map((n) => {
            if (n.id !== id || n.type !== 'tree') return n
            const data = { ...n.data, ...patch }
            return { ...n, ...treeSize(data.source, nodeSize(n).width), data }
          }),
        }))
      },
      updateTable: (id, data, snap = true) => {
        if (snap) get().snapshot()
        set((s) => ({
          nodes: s.nodes.map((n) => (n.id === id && n.type === 'table' ? ({ ...n, ...tableSize(data, nodeSize(n).width), data } as AppNode) : n)),
        }))
      },
      removeTableColumn: (id, columnId) => {
        const n = get().nodes.find((x) => x.id === id)
        if (!n || n.type !== 'table') return
        get().snapshot()
        const data = { ...n.data, columns: n.data.columns.filter((c) => c.id !== columnId) }
        set((s) => ({
          nodes: s.nodes.map((x) => (x.id === id ? ({ ...x, ...tableSize(data, nodeSize(x).width), data } as AppNode) : x)),
          edges: s.edges.filter((e) => !((e.source === id && e.data?.sourceColumn === columnId) || (e.target === id && e.data?.targetColumn === columnId))),
        }))
      },
      updateEdgeLabel: (id, label) => set((s) => ({ edges: s.edges.map((e) => (e.id === id ? { ...e, label } : e)) })),
      deleteSelected: () => {
        const { nodes, edges } = get()
        const ids = new Set(nodes.filter((n) => n.selected).map((n) => n.id))
        if (!ids.size && !edges.some((e) => e.selected)) return
        get().snapshot()
        set(removeNodes(nodes, edges.filter((e) => !e.selected), ids))
      },
      copySelected: () => {
        const { nodes, edges } = get()
        const sel = nodes.filter((n) => n.selected)
        if (!sel.length) return
        const ids = new Set(sel.map((n) => n.id))
        set({ clipboard: clone({ nodes: sel, edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)) }) })
        // mark the system clipboard so Ctrl+V does not paste an old image from the OS
        navigator.clipboard?.writeText(`${CLIPBOARD_MARKER}:${Date.now()}`).catch(() => {})
      },
      paste: () => {
        const cb = get().clipboard
        if (!cb) return
        get().snapshot()
        const map = new Map(cb.nodes.map((n) => [n.id, uid()]))
        const nodes = remapMembers(cb.nodes.map((n) => ({ ...clone(n), id: map.get(n.id)!, position: { x: n.position.x + 40, y: n.position.y + 40 }, selected: true }) as AppNode), map)
        // manual waypoints move along with their nodes
        const shift = (e: AppEdge): AppEdge => (e.data?.waypoints ? { ...e, data: { ...e.data, waypoints: e.data.waypoints.map((p) => ({ x: p.x + 40, y: p.y + 40 })) } } : e)
        const edges = cb.edges.map((e) => shift({ ...clone(e), id: uid('e'), source: map.get(e.source)!, target: map.get(e.target)!, selected: false }))
        set((s) => ({
          nodes: pinToImages(s.nodes, [...s.nodes.map((n) => ({ ...n, selected: false })), ...nodes]),
          edges: [...s.edges, ...edges],
          clipboard: { nodes: nodes.map((n) => ({ ...n, selected: false })), edges }, // the next paste shifts again
        }))
      },
      duplicateNode: (id) => {
        const n = get().nodes.find((x) => x.id === id)
        if (!n) return
        const copy = { ...clone(n), id: uid(), position: { x: n.position.x + 40, y: n.position.y + 40 } } as AppNode
        // duplicating a frame/swimlane = empty container (members stay with the original)
        get().addNodes([isFrame(copy) ? { ...copy, data: { ...copy.data, members: [] } } : copy.type === 'swimlane' ? { ...copy, data: { ...copy.data, lanes: copy.data.lanes.map((l) => ({ ...l, members: [] })) } } : copy])
      },
      bringToFront: (id) => set((s) => {
        const n = s.nodes.find((x) => x.id === id)
        return n ? { nodes: [...s.nodes.filter((x) => x.id !== id), n] } : {}
      }),
    }),
)

/**
 * Show canvas `path` in the editor (null = none): close the open one (saving it), then open the new one.
 * Switches run one at a time and always head for the latest request, so fast clicks (A → B → doc, A → B → A)
 * never leave a stale canvas open or the editor empty.
 */
let wanted: string | null = null
let switching: Promise<void> = Promise.resolve()
export function showCanvas(path: string | null): Promise<void> {
  wanted = path
  switching = switching.then(async () => {
    const target = wanted
    const st = useDocStore.getState()
    if (st.currentId === target) return
    if (st.currentId) await st.closeDoc()
    if (target !== null && wanted === target) await st.openDoc(target)
  }).catch((err) => { toast((err as Error).message, 'error') })
  return switching
}

/** Load disk contents into the editor. `keepSelection`: keep selected nodes (reload due to an external change). */
async function loadFromDisk(path: string, token: number, keepSelection = false) {
  const set = useDocStore.setState, get = useDocStore.getState
  let file: { content: string; version: string }
  try {
    file = await readFile(path)
  } catch (err) {
    if (token !== openToken) return
    if ((err as { status?: number }).status === 404) set({ status: 'missing', baseVersion: null, nodes: [], edges: [] })
    else { set({ status: 'missing' }); toast((err as Error).message, 'error') }
    return
  }
  if (token !== openToken) return
  const p = parseCanvasText(file.content)
  if (!p.ok) {
    set({ status: 'invalid', invalid: { error: p.error, line: p.line, column: p.column }, baseVersion: file.version, nodes: [], edges: [], past: [], future: [] })
    return
  }
  const c = normalizeCanvas(p.raw, displayName(path))
  const selected = keepSelection ? new Set(get().nodes.filter((n) => n.selected).map((n) => n.id)) : new Set<string>()
  // comments that ended up far from their element are pulled closer; computed before savedText so opening a file does not write
  const nodes = followTargets(c.nodes, c.nodes).map((n) => (selected.has(n.id) ? { ...n, selected: true } : n))
  const savedText = currentText({ name: c.name, nodes, edges: c.edges })
  set({ status: 'ready', name: c.name, nodes, edges: c.edges, baseVersion: file.version, savedText, invalid: null, warnings: c.warnings, needsLayout: c.needsLayout, past: [], future: [] })
}

async function saveNow() {
  const s = useDocStore.getState()
  const path = s.currentId
  const token = openToken
  if (!path || s.status !== 'ready') return
  const text = currentText(s)
  if (text === s.savedText) return
  let r: Awaited<ReturnType<typeof writeFile>>
  try {
    r = await writeFile(path, text, s.baseVersion)
  } catch (err) {
    // server down / network lost: edits stay in the editor (still dirty) and are retried on the next save
    toastOffline(err)
    return
  }
  if (token !== openToken || useDocStore.getState().currentId !== path) return
  if (r.ok) { useDocStore.setState({ baseVersion: r.version, savedText: text }); return }
  // the latest editor state, not `text`: edits made while the PUT was in flight belong to the developer's edits too
  await discardLocal()
  await loadFromDisk(path, token, true)
}

let lastOfflineToast = 0
/** Notify at most once per 10 seconds that edits are not saved because the server is unreachable. */
export function toastOffline(err: unknown) {
  if (Date.now() - lastOfflineToast < 10_000) return
  lastOfflineToast = Date.now()
  toast(`Edits not saved: the Specsight server is unreachable (${(err as Error).message}).`, 'error')
}

/** A file is closed with edits that could not be saved: keep them in the conflict banner, shown when the file is opened again. */
export async function keepUnsaved(path: string, kind: 'canvas' | 'doc', mine: string) {
  await reportConflict({ path, kind, mine, reason: 'unsaved' })
  toast(`Edits to "${displayName(path)}" could not be saved. They are kept: open the file again to restore them.`, 'error')
}

/** Disk version wins: local edits are kept in the conflict banner (and clipboard) so the developer can reuse them. */
async function discardLocal(text = currentText(useDocStore.getState())) {
  const path = useDocStore.getState().currentId
  if (path) await reportConflict({ path, kind: 'canvas', mine: text })
}
