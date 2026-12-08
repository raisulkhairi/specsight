import { useEffect, useRef, useState } from 'react'
import { BaseEdge, EdgeLabelRenderer, Position, useInternalNode, useReactFlow, type EdgeProps, type InternalNode } from '@xyflow/react'
import { create } from 'zustand'
import { nodeAtPoint, portFromHandle, reconnectEdge, sidePoint, type End } from '../lib/reconnect'
import { nodeSize } from '../lib/nodeFactory'
import { toast } from '../components/Toast'
import { useDocStore } from '../store/useDocStore'
import { EditableText } from './EditableText'
import { useEdgeRoute } from '../components/EdgeRoutes'
import { edgeStyleOf, type AppEdge } from '../types'
import { ArrowMarker, freePositions, linePath, strokeProps } from '../lib/linePath'
import { usePresentation } from '../store/usePresentation'
import { relationEnds, sideDir } from '../lib/crowfoot'
import { moveSegment, segmentHandles } from '../lib/edgeBend'
import type { Pt } from '../lib/router'

type Side = { x: number; y: number; pos: Position }

/** Save manual bend points (undefined = back to the automatic route). The caller takes the undo snapshot. */
function setWaypoints(id: string, waypoints: Pt[] | undefined) {
  useDocStore.setState((s) => ({
    edges: s.edges.map((e) => {
      if (e.id !== id) return e
      const data = { ...e.data }
      if (waypoints?.length) data.waypoints = waypoints
      else delete data.waypoints
      return { ...e, data }
    }),
  }))
}

/**
 * Endpoint knobs sit on a node's edge, on top of its handle, so they must stay above every node: selected nodes are
 * raised by 1000. Underneath, dragging an end would start a new arrow from the handle.
 */
const KNOB_Z = 2001
/** Same height as the lines Canvas lifts above images (labels paint later, so they win the tie), below borders, anchors and comments. */
const LABEL_Z = 1001

/** Arrow whose label is being edited (opened by double-clicking the arrow). */
export const useEdgeLabelEdit = create<{ id: string | null }>(() => ({ id: null }))

export function anchors(a: InternalNode, b: InternalNode): [Side, Side] {
  const aw = a.measured.width ?? 0, ah = a.measured.height ?? 0
  const bw = b.measured.width ?? 0, bh = b.measured.height ?? 0
  const ap = a.internals.positionAbsolute, bp = b.internals.positionAbsolute
  const ac = { x: ap.x + aw / 2, y: ap.y + ah / 2 }
  const bc = { x: bp.x + bw / 2, y: bp.y + bh / 2 }
  const dx = bc.x - ac.x, dy = bc.y - ac.y
  // Pick sides by the dominant axis (normalized by node size) — suits flowcharts
  const vertical = Math.abs(dy) / (ah + bh) >= (Math.abs(dx) / (aw + bw)) * 0.9
  if (vertical) {
    const down = dy >= 0
    return [
      { x: ac.x, y: down ? ap.y + ah : ap.y, pos: down ? Position.Bottom : Position.Top },
      { x: bc.x, y: down ? bp.y : bp.y + bh, pos: down ? Position.Top : Position.Bottom },
    ]
  }
  const right = dx >= 0
  return [
    { x: right ? ap.x + aw : ap.x, y: ac.y, pos: right ? Position.Right : Position.Left },
    { x: right ? bp.x : bp.x + bw, y: bc.y, pos: right ? Position.Left : Position.Right },
  ]
}

/** Edge that attaches to the nearest node side, with style (elbow/straight/curved, dashed, arrowhead, color). */
export function FloatingEdge({ id, source, target, label, selected, data }: EdgeProps<AppEdge>) {
  const s = useInternalNode(source)
  const t = useInternalNode(target)
  const route = useEdgeRoute(id)
  const pres = usePresentation((s) => (s.active ? (s.edgeState.get(id) ?? 'future') : null))
  const editingLabel = useEdgeLabelEdit((s) => s.id === id)
  // drag the endpoint of the selected arrow → move the connection to another element
  const [drag, setDrag] = useState<{ end: End; p: { x: number; y: number }; over: string | null } | null>(null)
  const { screenToFlowPosition } = useReactFlow()
  // drag an elbow line segment → shift it perpendicular (vertical/horizontal); bend points are stored on the edge
  const [seg, setSeg] = useState<{ index: number; axis: 'x' | 'y'; start: Pt; pts: Pt[]; mid: Pt; delta: number } | null>(null)
  // endpoints appear when hovering the arrow (no click needed); small delay so you can move onto the point
  const [hover, setHover] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hoverOn = () => { clearTimeout(hideTimer.current); setHover(true) }
  const hoverOff = () => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setHover(false), 200) }
  useEffect(() => () => clearTimeout(hideTimer.current), [])
  // while an end is dragged, the knob captures the pointer so node :hover is inactive → show connection points on all elements
  const flowRoot = useRef<Element | null>(null)
  const dragging = !!drag
  useEffect(() => {
    const root = flowRoot.current
    if (!dragging || !root) return
    root.classList.add('reconnecting')
    return () => root.classList.remove('reconnecting')
  }, [dragging])
  if (!s || !t) return null
  // arrow currently being presented: violet + flow animation. An arrow of the selected element (or the selected arrow)
  // flows too, so where it goes can be followed even where arrows overlap
  const linked = !pres && (selected || !!s.selected || !!t.selected)
  const style = pres === 'current' ? { ...edgeStyleOf(data), color: '#a78bfa', animated: true } : linked ? { ...edgeStyleOf(data), animated: true } : edgeStyleOf(data)
  // route from the router (avoids shapes); falls back to a simple line when not yet available
  let path: string, lx: number, ly: number
  let ends: [{ x: number; y: number }, string, { x: number; y: number }, string]
  if (route) {
    path = route.path; lx = route.label.x; ly = route.label.y
    ends = [route.points[0], route.sourceSide, route.points[route.points.length - 1], route.targetSide]
  } else {
    const [a, b] = anchors(s, t); [path, lx, ly] = linePath(style.line, a, b)
    ends = [a, a.pos, b, b.pos]
  }
  // ERD relation: no arrowhead, ends use crow's foot notation (1 / N, optional = circle)
  const rel = data?.relation
  const crow = rel ? relationEnds(rel, !!data?.optional, ends[0], sideDir(ends[1]), ends[2], sideDir(ends[3])) : null
  const text = typeof label === 'string' ? label : ''
  const tone = /^(ya|yes|true|ok|benar|valid)/i.test(text) ? 'ok' : /^(tidak|no|false|gagal|invalid|salah)/i.test(text) ? 'bad' : 'neutral'
  const toneCls = tone === 'ok' ? 'border-ok/50 text-ok bg-[#0d1f1a]' : tone === 'bad' ? 'border-bad/50 text-bad bg-[#241216]' : 'border-line-hi text-ink/80 bg-card'
  const markerId = `mk-${id}`
  const showKnobs = (selected || hover || !!drag || !!seg) && !pres
  const segs = showKnobs && !drag && style.line === 'step' && route ? segmentHandles(route.points) : []

  const startSeg = (h: { index: number; axis: 'x' | 'y'; mid: Pt }) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !route) return
    e.stopPropagation(); e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    useDocStore.getState().snapshot() // one undo step per drag
    setSeg({ ...h, start: screenToFlowPosition({ x: e.clientX, y: e.clientY }), pts: route.points, delta: 0 })
  }
  const moveSeg = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!seg) return
    const delta = Math.round(screenToFlowPosition({ x: e.clientX, y: e.clientY })[seg.axis] - seg.start[seg.axis])
    if (delta === seg.delta) return
    setSeg({ ...seg, delta })
    setWaypoints(id, moveSegment(seg.pts, seg.index, delta))
  }
  const endSeg = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!seg) return
    e.currentTarget.releasePointerCapture(e.pointerId)
    setSeg(null)
  }
  const resetRoute = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!data?.waypoints) return
    useDocStore.getState().snapshot()
    setWaypoints(id, undefined)
  }

  const toFlow = (e: React.PointerEvent) => screenToFlowPosition({ x: e.clientX, y: e.clientY })
  const fixed = (end: End) => (end === 'source' ? target : source)
  const startDrag = (end: End) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    flowRoot.current = e.currentTarget.closest('.react-flow')
    setDrag({ end, p: toFlow(e), over: null })
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    const p = toFlow(e)
    setDrag({ ...drag, p, over: nodeAtPoint(useDocStore.getState().nodes, p, [fixed(drag.end)])?.id ?? null })
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    e.currentTarget.releasePointerCapture(e.pointerId)
    const st = useDocStore.getState()
    // special connection point (ERD column / API response) under the cursor → arrow attaches to its row
    const handle = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest('.react-flow__handle')).find(Boolean) as HTMLElement | undefined
    const nodeId = handle?.dataset.nodeid ?? nodeAtPoint(st.nodes, toFlow(e), [fixed(drag.end)])?.id
    setDrag(null)
    if (!nodeId) return // dropped on empty space → cancel
    const r = reconnectEdge(st.edges, st.nodes, id, drag.end, nodeId, portFromHandle(handle?.dataset.handleid))
    if ('error' in r) { if (r.error) toast(r.error, 'error'); return }
    st.snapshot()
    st.setGraph(st.nodes, r.edges)
  }
  const overNode = drag?.over ? useDocStore.getState().nodes.find((n) => n.id === drag.over) : undefined
  const overBox = overNode ? { ...overNode.position, ...nodeSize(overNode) } : null
  // preview: the same arrow (style, color, arrowhead) from the fixed end to the cursor — attaches to the target element's side
  let preview: string | null = null
  if (drag) {
    const [fp, fSide] = drag.end === 'source' ? [ends[2], ends[3]] : [ends[0], ends[1]]
    const fixedSide = { x: fp.x, y: fp.y, pos: fSide as Position }
    const moving = overBox ? sidePoint(overBox, fp) : { ...drag.p, pos: freePositions(fp.x, fp.y, drag.p.x, drag.p.y)[1] }
    preview = (drag.end === 'source' ? linePath(style.line, moving, fixedSide) : linePath(style.line, fixedSide, moving))[0]
  }
  const sp = strokeProps(rel ? { ...style, arrow: 'none' } : style, markerId)

  return (
    <>
      <ArrowMarker id={markerId} color={style.color} />
      <g onMouseEnter={hoverOn} onMouseLeave={hoverOff}>
        {/* while an end is dragged, the old arrow is hidden — the preview is shown instead */}
        <BaseEdge id={id} path={path} {...sp} style={{ ...sp.style, ...(drag ? { opacity: 0 } : {}) }} interactionWidth={18} />
      </g>
      {crow?.map((c, i) => (
        <g key={i} pointerEvents="none">
          <path d={c.d} fill="none" stroke={style.color} strokeWidth={2} strokeLinecap="round" />
          {c.circle && <circle {...c.circle} fill="#0b0f19" stroke={style.color} strokeWidth={1.8} />}
        </g>
      ))}
      <EdgeLabelRenderer>
        {/* while dragging: target element highlighted + arrow preview (above nodes) */}
        {drag && (
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1" style={{ zIndex: 4 }}>
            <ArrowMarker id={`${markerId}-pv`} color={style.color} />
            {overBox && <rect x={overBox.x - 3} y={overBox.y - 3} width={overBox.width + 6} height={overBox.height + 6} rx={10} fill="rgba(139,92,246,0.07)" stroke="#a78bfa" strokeWidth={2} />}
            {preview && <path d={preview} fill="none" {...strokeProps(style, `${markerId}-pv`)} />}
          </svg>
        )}
        {/* segment handles: shift the elbow line perpendicular; double-click = back to the automatic route.
            While dragging only the active handle is rendered (stable key) so pointer capture isn't lost. */}
        {(seg ? [{ index: seg.index, axis: seg.axis, mid: { ...seg.mid, [seg.axis]: seg.mid[seg.axis] + seg.delta } }] : segs).map((h) => (
          <div
            key={seg ? 'active' : `seg-${h.index}`}
            title={`Drag to move the line ${h.axis === 'y' ? 'up/down' : 'left/right'} · double-click: restore automatic route`}
            onPointerEnter={hoverOn}
            onPointerLeave={hoverOff}
            onPointerDown={startSeg(h)}
            onPointerMove={moveSeg}
            onPointerUp={endSeg}
            onPointerCancel={() => setSeg(null)}
            onDoubleClick={resetRoute}
            className={`nodrag nopan absolute grid place-items-center ${h.axis === 'y' ? 'h-4 w-6 cursor-ns-resize' : 'h-6 w-4 cursor-ew-resize'}`}
            style={{ transform: `translate(-50%, -50%) translate(${h.mid.x}px, ${h.mid.y}px)`, pointerEvents: 'all', zIndex: 5 }}
          >
            <span className={`rounded-full border-2 border-violet-soft ${seg ? 'bg-violet-soft' : 'bg-[#0b0f19]'} ${h.axis === 'y' ? 'h-2 w-4' : 'h-4 w-2'}`} />
          </div>
        ))}
        {/* endpoints: ring (arrowhead stays visible), larger hit area; above nodes */}
        {showKnobs && ([['source', ends[0]], ['target', ends[2]]] as const).map(([end, pt]) => (
          <div
            key={end}
            title={end === 'source' ? 'Drag to move the arrow start to another element' : 'Drag to move the arrow end to another element'}
            onPointerEnter={hoverOn}
            onPointerLeave={hoverOff}
            onPointerDown={startDrag(end)}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={() => setDrag(null)}
            className="group/knob nodrag nopan absolute grid h-6 w-6 cursor-grab place-items-center active:cursor-grabbing"
            style={{ transform: `translate(-50%, -50%) translate(${(drag?.end === end ? drag.p : pt).x}px, ${(drag?.end === end ? drag.p : pt).y}px)`, pointerEvents: 'all', zIndex: KNOB_Z }}
          >
            <span className={`h-3 w-3 rounded-full border-2 border-violet-soft transition-transform group-hover/knob:scale-125 ${drag?.end === end ? 'scale-125 bg-violet-soft' : 'bg-transparent'}`} />
          </div>
        ))}
        <div
          className="nodrag nopan absolute transition-opacity duration-300"
          data-edge-id={id}
          style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, pointerEvents: 'all', zIndex: LABEL_Z, opacity: pres === 'future' ? 0.15 : pres === 'past' ? 0.6 : 1 }}
        >
          {/* label only shown when it has content, or is being added (double-click the arrow) */}
          {text || editingLabel ? (
            <div className={`rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-medium ${toneCls} ${selected || editingLabel ? 'ring-1 ring-violet' : ''}`}>
              <EditableText
                key={editingLabel ? 'edit' : 'view'}
                value={text}
                placeholder="label"
                startEditing={editingLabel}
                onDone={() => useEdgeLabelEdit.setState({ id: null })}
                onCommit={(v) => useDocStore.getState().updateEdgeLabel(id, v.trim())}
                className="min-w-6 whitespace-nowrap"
              />
            </div>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
