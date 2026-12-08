import { memo, useRef } from 'react'
import { NodeToolbar, Position, useReactFlow, type NodeProps } from '@xyflow/react'
import { Copy } from 'lucide-react'
import type { AppNode, ArrowNodeT, EdgeStyle } from '../types'
import { useDocStore } from '../store/useDocStore'
import { ARROW_PAD, nodeSize } from '../lib/nodeFactory'
import { ArrowMarker, freePositions, linePath, strokeProps } from '../lib/linePath'
import { EdgeStyleControls, Btn } from '../components/EdgeStyleControls'

/** Find the node (not an arrow) under a flow point. */
function nodeAt(p: { x: number; y: number }, exclude: string) {
  // borders then anchors last, as they are drawn on top
  const rank = (t?: string) => (t === 'anchor' ? 2 : t === 'border' ? 1 : 0)
  const nodes = [...useDocStore.getState().nodes].sort((a, b) => rank(a.type) - rank(b.type))
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]
    if (n.id === exclude || n.type === 'arrow') continue
    const { width, height } = nodeSize(n)
    if (p.x >= n.position.x && p.x <= n.position.x + width && p.y >= n.position.y && p.y <= n.position.y + height) return n
  }
  return null
}

/**
 * Free arrow: a line with two draggable ends.
 * If both ends are dropped on two different shapes → it turns into a connection (edge).
 */
function ArrowNodeImpl({ id, data, selected }: NodeProps<ArrowNodeT>) {
  const { screenToFlowPosition } = useReactFlow()
  const dragging = useRef<null | 1 | 2>(null)
  const multi = useDocStore((s) => s.nodes.filter((n) => n.selected).length > 1)
  const style: EdgeStyle = { line: data.line, dashed: data.dashed, arrow: data.arrow, color: data.color, animated: data.animated }
  const { x1, y1, x2, y2 } = data
  const [p1, p2] = freePositions(x1, y1, x2, y2)
  const [path] = linePath(style.line, { x: x1, y: y1, pos: p1 }, { x: x2, y: y2, pos: p2 })
  const markerId = `mk-${id}`
  const sp = strokeProps(style, markerId)
  const w = Math.abs(x2 - x1) + ARROW_PAD * 2
  const h = Math.abs(y2 - y1) + ARROW_PAD * 2

  /** Set the endpoints (absolute flow coordinates), then adjust the node box. */
  const setEnds = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const minX = Math.min(a.x, b.x) - ARROW_PAD, minY = Math.min(a.y, b.y) - ARROW_PAD
    const st = useDocStore.getState()
    st.setGraph(
      st.nodes.map((n) =>
        n.id === id && n.type === 'arrow'
          ? ({
              ...n,
              position: { x: minX, y: minY },
              selected: true, // stays selected while an end is dragged
              width: Math.abs(a.x - b.x) + ARROW_PAD * 2,
              height: Math.abs(a.y - b.y) + ARROW_PAD * 2,
              data: { ...n.data, x1: a.x - minX, y1: a.y - minY, x2: b.x - minX, y2: b.y - minY },
            } as AppNode)
          : n,
      ),
      st.edges,
    )
  }

  const abs = () => {
    const n = useDocStore.getState().nodes.find((x) => x.id === id)
    if (!n || n.type !== 'arrow') return null
    return { a: { x: n.position.x + n.data.x1, y: n.position.y + n.data.y1 }, b: { x: n.position.x + n.data.x2, y: n.position.y + n.data.y2 } }
  }

  const onDown = (which: 1 | 2) => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    useDocStore.getState().snapshot()
    dragging.current = which
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current) return
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const cur = abs()
    if (!cur) return
    if (dragging.current === 1) setEnds(p, cur.b)
    else setEnds(cur.a, p)
  }
  const onUp = (e: React.PointerEvent) => {
    if (!dragging.current) return
    dragging.current = null
    ;(e.target as Element).releasePointerCapture(e.pointerId)
    const cur = abs()
    if (!cur) return
    const s = nodeAt(cur.a, id), t = nodeAt(cur.b, id)
    if (s && t && s.id !== t.id) useDocStore.getState().convertArrowToEdge(id, s.id, t.id)
  }

  const change = (patch: Partial<EdgeStyle>) => {
    const st = useDocStore.getState()
    st.snapshot()
    st.updateNodeData(id, patch)
  }

  const knob = (x: number, y: number, which: 1 | 2) => (
    <circle
      cx={x}
      cy={y}
      r={6}
      className="nodrag nopan cursor-crosshair"
      style={{ pointerEvents: 'all' }}
      fill="#0f131d"
      stroke="#a78bfa"
      strokeWidth={2}
      onPointerDown={onDown(which)}
      onPointerMove={onMove}
      onPointerUp={onUp}
    />
  )

  return (
    <>
      <NodeToolbar isVisible={selected && !multi} position={Position.Top} offset={10}>
        <EdgeStyleControls
          style={style}
          onChange={change}
          onDelete={() => { const st = useDocStore.getState(); st.snapshot(); st.setGraph(st.nodes.filter((n) => n.id !== id), st.edges) }}
        >
          <Btn title="Duplicate" onClick={() => useDocStore.getState().duplicateNode(id)}><Copy size={14} /></Btn>
        </EdgeStyleControls>
      </NodeToolbar>
      <svg width={w} height={h} className="overflow-visible">
        <ArrowMarker id={markerId} color={style.color} />
        {/* wide click area following the line */}
        <path d={path} fill="none" stroke="transparent" strokeWidth={16} className="arrow-hit" />
        <path d={path} fill="none" style={sp.style} className={sp.className} markerEnd={sp.markerEnd} markerStart={sp.markerStart} pointerEvents="none" />
        {selected && (
          <>
            {knob(x1, y1, 1)}
            {knob(x2, y2, 2)}
          </>
        )}
      </svg>
    </>
  )
}
export const ArrowNode = memo(ArrowNodeImpl)
