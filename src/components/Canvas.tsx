import { useCallback, useEffect, useMemo, useRef } from 'react'
import { focusViewport } from '../lib/focusView'
import { ApiCallNode } from '../nodes/ApiCallNode'
import {
  Background, BackgroundVariant, ConnectionMode, Controls, MarkerType, MiniMap, ReactFlow, useNodesInitialized, useReactFlow,
  type EdgeTypes, type NodeTypes,
} from '@xyflow/react'
import { CLIPBOARD_MARKER, useDocStore } from '../store/useDocStore'
import { ShapeNode } from '../nodes/ShapeNode'
import { CodeNode } from '../nodes/CodeNode'
import { StickyNode, TextNode } from '../nodes/TextNode'
import { FloatingEdge, useEdgeLabelEdit } from '../nodes/FloatingEdge'
import { ImageNode } from '../nodes/ImageNode'
import { AnchorNode } from '../nodes/AnchorNode'
import { BorderNode } from '../nodes/BorderNode'
import { isPinnable, isPinned } from '../lib/pins'
import { ArrowNode } from '../nodes/ArrowNode'
import { SequenceNode } from '../nodes/SequenceNode'
import { FrameNode } from '../nodes/FrameNode'
import { SwimlaneNode } from '../nodes/SwimlaneNode'
import { TableNode } from '../nodes/TableNode'
import { TreeNode } from '../nodes/TreeNode'
import { ApiNode } from '../nodes/ApiNode'
import { CommentNode } from '../nodes/CommentNode'
import { looksLikeTree } from '../lib/fileTree'
import { descendants, frameFirst, isContainer, isFrame, reassignDropped } from '../lib/frames'
import { usePresentation } from '../store/usePresentation'
import { SelectionToolbar } from './SelectionToolbar'
import type { ArrangeOp } from '../lib/align'
import { addImagesToCanvas, fetchImageUrl, imageFiles, IMAGE_URL_RE } from '../lib/insertImages'
import { dataUrlToFile, extractSvgMarkup, svgMarkupToFile } from '../lib/pasteSvg'
import { toast } from './Toast'
import { EdgeToolbar } from './EdgeToolbar'
import { EdgeRoutesComputer } from './EdgeRoutes'
import { makeNode, nodeSize, type NewNodeSpec } from '../lib/nodeFactory'
import { detectMermaid } from '../../shared/mermaid'
import { looksLikeSql } from '../../shared/erd'
import { useMermaidImport } from '../lib/useMermaidImport'
import { useFocusRequest } from '../lib/embedContext'
import type { AppNode } from '../types'

const nodeTypes: NodeTypes = { shape: ShapeNode, code: CodeNode, text: TextNode, sticky: StickyNode, image: ImageNode, arrow: ArrowNode, sequence: SequenceNode, frame: FrameNode, swimlane: SwimlaneNode, table: TableNode, tree: TreeNode, api: ApiNode, comment: CommentNode, anchor: AnchorNode, border: BorderNode, apicall: ApiCallNode }
const edgeTypes: EdgeTypes = { floating: FloatingEdge }
const defaultEdgeOptions = { type: 'floating', markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: '#8b93a7' } }

export const DND_MIME = 'application/x-specsight'
/** Figma-style align shortcuts: Alt+A/H/D, Alt+W/V/S, Alt+Shift+H/V. */
const ARRANGE_KEYS: Record<string, ArrangeOp> = { KeyA: 'left', KeyH: 'hcenter', KeyD: 'right', KeyW: 'top', KeyV: 'vcenter', KeyS: 'bottom' }
const ARRANGE_KEYS_SHIFT: Record<string, ArrangeOp> = { KeyH: 'distribute-h', KeyV: 'distribute-v' }

/** Images from the clipboard: `files`, plus `items` (Chromium/Wayland sometimes only fills `items`). */
function clipboardImages(cd: DataTransfer): File[] {
  const files = imageFiles(cd.files)
  if (files.length) return files
  return imageFiles([...cd.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f))
}

/** Fingerprint of the last pasted image: detects a clipboard that has not been updated (a second identical paste still goes through). */
let lastPasteHash = ''
async function isRepeatPaste(files: File[]): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-1', await new Blob(files).arrayBuffer())
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  if (hash === lastPasteHash) { lastPasteHash = ''; return true }
  lastPasteHash = hash
  return false
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || !!t.closest('.cm-editor'))

export function Canvas({ tool = 'select' }: { tool?: 'select' | 'hand' }) {
  const nodes = useDocStore((s) => s.nodes)
  const edges = useDocStore((s) => s.edges)
  const onNodesChange = useDocStore((s) => s.onNodesChange)
  const onEdgesChange = useDocStore((s) => s.onEdgesChange)
  const onConnect = useDocStore((s) => s.onConnect)
  const { screenToFlowPosition, setViewport } = useReactFlow()
  // opened from an embed in a Doc → select the element & move the camera to it
  const focusId = useFocusRequest((s) => s.nodeId)
  const focusDoc = useFocusRequest((s) => s.doc)
  const currentId = useDocStore((s) => s.currentId)
  const initialized = useNodesInitialized()
  useEffect(() => {
    // a request for another file waits for that file's canvas (this one is about to close)
    if (!focusId || !initialized || (focusDoc && focusDoc !== currentId)) return
    useFocusRequest.setState({ nodeId: null, doc: null })
    const st = useDocStore.getState()
    const target = st.nodes.find((n) => n.id === focusId)
    if (!target) return
    useDocStore.setState({ nodes: st.nodes.map((n) => ({ ...n, selected: n.id === focusId }) as AppNode) })
    // wait for the canvas's initial fitView to finish. No cleanup: clearing nodeId above re-runs this effect,
    // and cancelling the timer then would leave the camera where it was
    setTimeout(() => {
      const box = document.querySelector('.react-flow')?.getBoundingClientRect()
      if (!box) return
      void setViewport(focusViewport({ ...target.position, ...nodeSize(target) }, box), { duration: 400 })
    }, 60)
  }, [focusId, focusDoc, currentId, initialized, setViewport])
  const pointer = useRef<{ x: number; y: number } | null>(null) // last cursor position on the canvas (screen)
  const importMermaidText = useMermaidImport()
  // frames render first with a low zIndex → always behind their contents, even when selected
  const presenting = usePresentation((s) => s.active)
  const presSteps = usePresentation((s) => s.steps)
  const nodeState = usePresentation((s) => s.nodeState)
  const edgeState = usePresentation((s) => s.edgeState)
  const ordered = useMemo(() => {
    const inSteps = new Set(presSteps.map((s) => s.nodeId))
    return frameFirst(nodes).map((n) => {
      // React Flow raises the zIndex of selected nodes by +1000 (elevateNodesOnSelect); without compensation a selected
      // container rises to 0 and covers every arrow inside it, so the arrows cannot be clicked
      const base = isContainer(n) ? { ...n, zIndex: n.selected ? -2000 : -1000 }
        // comment: pin above all elements so its thread card floats; size follows the pin
        // (old comments were saved with width 300 → dropped)
        : n.type === 'comment' ? { ...n, width: undefined, height: undefined, zIndex: 1004 }
        // above a selected image and the arrows pinned there (React Flow adds 1000 to a selected node);
        // anchors above borders, so one inside a border can still be picked
        : n.type === 'border' ? { ...n, zIndex: n.selected ? 2 : 1002 }
        : n.type === 'anchor' ? { ...n, zIndex: n.selected ? 3 : 1003 }
        : n
      if (!presenting) return base
      // current / past / future for nodes in the flow; frames & other nodes (code, notes) as context
      const cls = nodeState.get(n.id) ?? (isContainer(n) && !inSteps.has(n.id) ? 'frame' : inSteps.has(n.id) ? 'future' : 'context')
      return { ...base, className: `pres-${cls}` }
    })
  }, [nodes, presenting, presSteps, nodeState])
  // arrows of an anchor or border on an image are lifted above the image, or it would hide them;
  // arrows of the selected elements too, so their flow is not hidden under other arrows and nodes
  const pinnedKey = nodes.filter(isPinned).map((n) => n.id).join(' ')
  const selectedKey = nodes.filter((n) => n.selected).map((n) => n.id).join(' ')
  const shownEdges = useMemo(() => {
    const lift = new Set([...pinnedKey.split(' '), ...selectedKey.split(' ')].filter(Boolean))
    const lifted = edges.map((e) => (lift.has(e.source) || lift.has(e.target) ? { ...e, zIndex: 1001 } : e))
    return presenting ? lifted.map((e) => ({ ...e, className: `pres-${edgeState.get(e.id) ?? 'future'}` })) : lifted
  }, [edges, presenting, edgeState, pinnedKey, selectedKey])
  // anchors and borders have to land exactly on a part of a picture: no 8px grid while they are the selection
  const freeSnap = nodes.some((n) => n.selected) && nodes.every((n) => !n.selected || isPinnable(n))
  /** start position of dragged frames & their members (members move as far as their frame) */
  const groupDrag = useRef<{ frames: Map<string, { x: number; y: number }>; members: Map<string, { x: number; y: number; frame: string }> } | null>(null)

  const onDragStart = useCallback((dragged: AppNode[]) => {
    const st = useDocStore.getState()
    st.snapshot()
    const ids = new Set(dragged.map((n) => n.id))
    const frames = dragged.filter(isContainer)
    if (!frames.length) { groupDrag.current = null; return }
    const byId = new Map(st.nodes.map((n) => [n.id, n]))
    const members = new Map<string, { x: number; y: number; frame: string }>()
    for (const f of frames)
      for (const m of descendants(f.id, st.nodes)) {
        const n = byId.get(m)
        if (n && !ids.has(m) && !members.has(m)) members.set(m, { ...n.position, frame: f.id })
      }
    groupDrag.current = { frames: new Map(frames.map((f) => [f.id, { ...f.position }])), members }
  }, [])
  const onDrag = useCallback((dragged: AppNode[]) => {
    const g = groupDrag.current
    if (!g?.members.size) return
    const cur = new Map(dragged.map((n) => [n.id, n.position]))
    const st = useDocStore.getState()
    st.setGraph(st.nodes.map((n) => {
      const m = g.members.get(n.id)
      if (!m) return n
      const s0 = g.frames.get(m.frame)!, p = cur.get(m.frame) ?? s0
      return { ...n, position: { x: m.x + p.x - s0.x, y: m.y + p.y - s0.y } } as AppNode
    }), st.edges)
  }, [])
  // drop: nodes landing inside a frame become its members, those moved out are released
  const onDragStop = useCallback((dragged: AppNode[]) => {
    groupDrag.current = null
    const st = useDocStore.getState()
    const next = reassignDropped(st.nodes, dragged.map((n) => n.id))
    if (next !== st.nodes) st.setGraph(next, st.edges)
  }, [])

  /** Paste point: last cursor position on the canvas, or the viewport center. */
  const pastePoint = useCallback(() => {
    if (pointer.current) return screenToFlowPosition(pointer.current)
    const el = document.querySelector('.react-flow')?.getBoundingClientRect()
    return el ? screenToFlowPosition({ x: el.x + el.width / 2, y: el.y + el.height / 2 }) : { x: 0, y: 0 }
  }, [screenToFlowPosition])

  // Paste: image from the clipboard → image node; image URL → downloaded; internal marker → paste nodes
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      if (isTyping(e.target) || !e.clipboardData || usePresentation.getState().active) return
      const cd = e.clipboardData
      const files = clipboardImages(cd)
      if (files.length) {
        e.preventDefault()
        if (await isRepeatPaste(files)) {
          toast('This image is identical to the one just pasted — the clipboard has not changed yet. If you just used Copy as PNG in Figma, wait for the "Copied" notification and paste again. (Paste once more to paste it anyway.)', 'info')
          return
        }
        await addImagesToCanvas(files, pastePoint())
        return
      }
      // there is image data but it is unreadable → do not fall through to the internal clipboard (old image)
      const hasImage = [...cd.types].some((t) => t === 'Files' || t.startsWith('image/'))
      const text = e.clipboardData.getData('text/plain').trim()
      if (text.startsWith(CLIPBOARD_MARKER)) { e.preventDefault(); useDocStore.getState().paste(); return }
      // <svg> markup (Figma "Copy as SVG", icon sites) or an image data URL → image
      const svg = extractSvgMarkup(text, e.clipboardData.getData('text/html'))
      const dataFile = svg ? svgMarkupToFile(svg) : dataUrlToFile(text)
      if (dataFile) {
        e.preventDefault()
        await addImagesToCanvas([dataFile], pastePoint())
        return
      }
      // Mermaid text (flowchart/graph/sequenceDiagram/erDiagram) or SQL CREATE TABLE → diagram at the cursor position
      if (detectMermaid(text) || looksLikeSql(text)) {
        e.preventDefault()
        const err = importMermaidText(text, pastePoint())
        if (err) toast(`Could not import — ${err}`, 'error')
        return
      }
      // output of the `tree` command → folder structure element
      if (looksLikeTree(text)) {
        e.preventDefault()
        const n = makeNode({ kind: 'tree', source: text }, pastePoint())
        useDocStore.getState().addNodes([n])
        return
      }
      const html = e.clipboardData.getData('text/html')
      const src = IMAGE_URL_RE.test(text) ? text : html.match(/<img[^>]+src=["'](https?:[^"']+)["']/i)?.[1]
      if (src) {
        e.preventDefault()
        try { await addImagesToCanvas([await fetchImageUrl(src)], pastePoint()) }
        catch { toast('Could not fetch the image from that URL (blocked by CORS). Copy the image itself, not its address.', 'error') }
        return
      }
      if (hasImage) { e.preventDefault(); toast('The browser cannot read the image on the clipboard. Try copying it again from the source.', 'error'); return }
      // system clipboard is empty (the marker failed to write) → paste the nodes copied in the app (if any).
      // Plain text from outside does NOT trigger this, so pasting from another app does not paste old nodes.
      if (!text && !cd.types.length && useDocStore.getState().clipboard) { e.preventDefault(); useDocStore.getState().paste() }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [pastePoint, importMermaidText])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const files = imageFiles(e.dataTransfer.files)
      if (files.length) {
        addImagesToCanvas(files, screenToFlowPosition({ x: e.clientX, y: e.clientY }))
        return
      }
      const raw = e.dataTransfer.getData(DND_MIME)
      if (!raw) return
      const spec = JSON.parse(raw) as NewNodeSpec
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const n = makeNode(spec, p)
      n.position = { x: p.x - (n.width ?? 0) / 2, y: p.y - (n.height ?? 0) / 2 }
      const st = useDocStore.getState()
      st.addNodes([n])
      st.setGraph(reassignDropped(useDocStore.getState().nodes, [n.id]), st.edges)
    },
    [screenToFlowPosition],
  )

  // Keyboard shortcuts: undo/redo, copy/paste, duplicate, select all
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || usePresentation.getState().active) return
      const st = useDocStore.getState()
      const mod = e.ctrlKey || e.metaKey
      // Alt+letter (uses e.code so it still works on Mac, which changes e.key while Option is held)
      if (e.altKey && !mod) {
        const op: ArrangeOp | undefined = (e.shiftKey ? ARRANGE_KEYS_SHIFT : ARRANGE_KEYS)[e.code]
        if (op && st.nodes.filter((n) => n.selected).length > 1) { e.preventDefault(); st.arrangeSelected(op) }
        return
      }
      if (!mod) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); st.undo() }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); st.redo() }
      else if (k === 'c') st.copySelected()
      else if (k === 'd') { e.preventDefault(); st.copySelected(); st.paste() }
      else if (k === 'g' && !e.shiftKey) { e.preventDefault(); st.groupSelected() }
      else if (k === 'g' && e.shiftKey) { e.preventDefault(); st.ungroupFrames(st.nodes.filter((n) => n.selected && isFrame(n)).map((n) => n.id)) }
      else if (k === 'a') { e.preventDefault(); st.setGraph(st.nodes.map((n) => ({ ...n, selected: true }) as AppNode), st.edges) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <ReactFlow<AppNode>
      nodes={ordered}
      edges={shownEdges}
      className={presenting ? 'presenting' : undefined}
      nodesDraggable={!presenting}
      nodesConnectable={!presenting}
      elementsSelectable={!presenting}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      // double-click on an arrow → add / edit its label
      onEdgeDoubleClick={presenting ? undefined : (e, edge) => { e.stopPropagation(); useEdgeLabelEdit.setState({ id: edge.id }) }}
      onNodeDragStart={(_, __, ns) => onDragStart(ns)}
      onNodeDrag={(_, __, ns) => onDrag(ns)}
      onNodeDragStop={(_, __, ns) => onDragStop(ns)}
      onSelectionDragStart={(_, ns) => onDragStart(ns)}
      onSelectionDrag={(_, ns) => onDrag(ns)}
      onSelectionDragStop={(_, ns) => onDragStop(ns)}
      onDrop={presenting ? undefined : onDrop}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move' }}
      onPointerMove={(e) => { pointer.current = { x: e.clientX, y: e.clientY } }}
      onPointerLeave={() => { pointer.current = null }}
      connectionMode={ConnectionMode.Loose}
      connectionLineStyle={{ stroke: '#a78bfa', strokeWidth: 2 }}
      deleteKeyCode={presenting ? null : ['Delete', 'Backspace']}
      multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
      selectionOnDrag={tool === 'select' && !presenting}
      panOnDrag={tool === 'hand' || presenting ? true : [1, 2]}
      panOnScroll
      zoomOnPinch
      snapToGrid={!freeSnap}
      snapGrid={[8, 8]}
      minZoom={0.1}
      maxZoom={3}
      fitView
      fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
      colorMode="dark"
    >
      <EdgeRoutesComputer />
      {!presenting && <EdgeToolbar />}
      {!presenting && <SelectionToolbar />}
      <Background variant={BackgroundVariant.Dots} gap={16} size={1.3} color="#2a3142" />
      {!presenting && <Controls position="bottom-left" showInteractive={false} className="!rounded-xl !border !border-line !overflow-hidden" />}
      {!presenting && <MiniMap
        position="bottom-right"
        pannable
        zoomable
        nodeColor={(n) => (n.type === 'image' ? '#64748b' : n.type === 'arrow' ? 'transparent' : n.type === 'frame' || n.type === 'swimlane' ? `${(n.data as { color: string }).color}33` : ((n.data as { color?: string }).color ?? '#7c3aed'))}
        nodeStrokeWidth={0}
        maskColor="rgba(11,15,25,0.7)"
      />}
    </ReactFlow>
  )
}
