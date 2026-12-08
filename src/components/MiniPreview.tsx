import type { AppEdge, AppNode } from '../types'
import { nodeSize } from '../lib/nodeFactory'
import { SHAPES } from '../../shared/shapeKinds'
import { parseTree } from '../lib/fileTree'
import { METHOD_COLOR, statusColor } from '../lib/apiContract'

/** Static SVG thumbnail of the document content for cards on Home. */
export function MiniPreview({ nodes, edges }: { nodes: AppNode[]; edges: AppEdge[] }) {
  if (!nodes.length) return <div className="grid h-full place-items-center font-mono text-xs text-dim">empty canvas</div>
  // frames are drawn first so they sit behind their contents
  const boxes = [...nodes].sort((a, b) => Number(b.type === 'frame' || b.type === 'swimlane') - Number(a.type === 'frame' || a.type === 'swimlane')).map((n) => ({ n, ...nodeSize(n), x: n.position.x, y: n.position.y }))
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y))
  const maxX = Math.max(...boxes.map((b) => b.x + b.width)), maxY = Math.max(...boxes.map((b) => b.y + b.height))
  const pad = 30
  const byId = new Map(boxes.map((b) => [b.n.id, b]))
  return (
    <svg viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet">
      {edges.map((e) => {
        const a = byId.get(e.source), b = byId.get(e.target)
        if (!a || !b) return null
        return <line key={e.id} x1={a.x + a.width / 2} y1={a.y + a.height / 2} x2={b.x + b.width / 2} y2={b.y + b.height / 2} stroke={e.data?.color ?? '#4a5164'} strokeWidth={3} strokeDasharray={e.data?.dashed ? '8 6' : undefined} />
      })}
      {boxes.map(({ n, x, y, width, height }) => {
        const color = (n.data as { color?: string }).color ?? '#7c3aed'
        if (n.type === 'arrow')
          return <line key={n.id} x1={x + n.data.x1} y1={y + n.data.y1} x2={x + n.data.x2} y2={y + n.data.y2} stroke={n.data.color} strokeWidth={3} strokeDasharray={n.data.dashed ? '8 6' : undefined} />
        if (n.type === 'shape')
          return (
            <g key={n.id} transform={`translate(${x} ${y})`}>
              {(SHAPES[n.data.shape] ?? SHAPES.process).paths(width, height).map((p, i) => (
                <path key={i} d={p.d} fill={p.fill ? '#171b26' : 'none'} stroke={color} strokeWidth={3} />
              ))}
            </g>
          )
        if (n.type === 'code')
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={12} fill="#141823" stroke="#2a3142" strokeWidth={3} />
              {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={x + 20} y={y + 40 + i * 26} width={(width - 40) * [0.7, 0.5, 0.85, 0.4, 0.6, 0.3][i]} height={10} rx={5} fill={['#bb9af7', '#7aa2f7', '#9ece6a', '#7dcfff', '#e0af68', '#bb9af7'][i]} opacity={0.7} />)}
            </g>
          )
        if (n.type === 'frame')
          return <rect key={n.id} x={x} y={y} width={width} height={height} rx={16} fill={`${n.data.color}1f`} stroke={n.data.color} strokeOpacity={0.6} strokeWidth={3} strokeDasharray="10 8" />
        if (n.type === 'table')
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={10} fill="#141823" stroke={n.data.color} strokeOpacity={0.7} strokeWidth={3} />
              <rect x={x} y={y} width={width} height={38} rx={10} fill={`${n.data.color}40`} />
              {n.data.columns.slice(0, 12).map((c, i) => <rect key={c.id} x={x + 14} y={y + 50 + i * 28} width={(width - 28) * (c.pk ? 0.55 : 0.75)} height={9} rx={4} fill={c.pk ? '#f59e0b' : '#64748b'} opacity={0.7} />)}
            </g>
          )
        if (n.type === 'api')
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={10} fill="#141823" stroke={n.data.color} strokeOpacity={0.7} strokeWidth={3} />
              <rect x={x + 12} y={y + 46} width={56} height={18} rx={4} fill={METHOD_COLOR[n.data.method] ?? '#64748b'} opacity={0.8} />
              <rect x={x + 78} y={y + 50} width={Math.min(width - 96, n.data.url.length * 8)} height={10} rx={5} fill="#dfe2f1" opacity={0.7} />
              {n.data.responses.slice(0, 6).map((r, i) => <rect key={r.id} x={x + 12} y={y + height - 30 - i * 28} width={60} height={10} rx={5} fill={statusColor(r.status)} opacity={0.75} />)}
            </g>
          )
        if (n.type === 'tree')
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={10} fill="#141823" stroke={n.data.color} strokeOpacity={0.7} strokeWidth={3} />
              <rect x={x} y={y} width={width} height={38} rx={10} fill={`${n.data.color}33`} />
              {parseTree(n.data.source).slice(0, 14).map((r, i) => <rect key={i} x={x + 14 + r.depth * 18} y={y + 50 + i * 24} width={Math.min(width - 28 - r.depth * 18, r.name.length * 8)} height={9} rx={4} fill={r.folder ? n.data.color : '#64748b'} opacity={0.75} />)}
            </g>
          )
        if (n.type === 'swimlane') {
          const horiz = n.data.orientation === 'horizontal', k = n.data.lanes.length
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={12} fill={`${n.data.color}14`} stroke={n.data.color} strokeOpacity={0.7} strokeWidth={3} />
              <rect x={x} y={y} width={width} height={36} rx={12} fill={`${n.data.color}40`} />
              {Array.from({ length: k - 1 }, (_, i) => horiz
                ? <line key={i} x1={x} x2={x + width} y1={y + 36 + ((height - 36) / k) * (i + 1)} y2={y + 36 + ((height - 36) / k) * (i + 1)} stroke={n.data.color} strokeOpacity={0.5} strokeWidth={3} />
                : <line key={i} y1={y} y2={y + height} x1={x + (width / k) * (i + 1)} x2={x + (width / k) * (i + 1)} stroke={n.data.color} strokeOpacity={0.5} strokeWidth={3} />)}
            </g>
          )
        }
        if (n.type === 'sequence') {
          const ps = n.data.participants, k = Math.max(1, ps.length)
          const cw = width / k
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={14} fill="#0f131d" stroke="#2a3142" strokeWidth={3} />
              {ps.map((p, i) => {
                const cx = x + cw * (i + 0.5)
                return (
                  <g key={p.id}>
                    <line x1={cx} x2={cx} y1={y + 70} y2={y + height - 70} stroke="#4a5164" strokeWidth={3} strokeDasharray="8 6" />
                    <rect x={cx - cw * 0.35} y={y + 24} width={cw * 0.7} height={44} rx={8} fill="#171b26" stroke={n.data.color} strokeWidth={3} />
                    <rect x={cx - cw * 0.35} y={y + height - 68} width={cw * 0.7} height={44} rx={8} fill="#171b26" stroke={n.data.color} strokeWidth={3} />
                  </g>
                )
              })}
              {n.data.messages.filter((m) => m.kind !== 'note').slice(0, 14).map((m, i) => {
                const a = ps.findIndex((p) => p.id === m.from), b = ps.findIndex((p) => p.id === m.to)
                const yy = y + 100 + i * ((height - 200) / Math.max(1, Math.min(14, n.data.messages.length)))
                return <line key={m.id} x1={x + cw * (a + 0.5)} x2={x + cw * (b + 0.5) + (a === b ? 30 : 0)} y1={yy} y2={yy} stroke="#9aa3b8" strokeWidth={3} strokeDasharray={m.kind === 'reply' ? '8 6' : undefined} />
              })}
            </g>
          )
        }
        if (n.type === 'text') return <rect key={n.id} x={x} y={y + 8} width={width * 0.9} height={14} rx={7} fill="#dfe2f1" opacity={0.7} />
        if (n.type === 'anchor') return <circle key={n.id} cx={x + width / 2} cy={y + height / 2} r={width / 2} fill={n.data.color} />
        if (n.type === 'apicall') return <rect key={n.id} x={x} y={y} width={width} height={height} rx={8} fill="#141823" stroke={n.data.color} strokeWidth={4} />
        if (n.type === 'border') return <rect key={n.id} x={x} y={y} width={width} height={height} rx={4} fill="none" stroke={n.data.color} strokeWidth={4} />
        if (n.type === 'image')
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={width} height={height} rx={10} fill="#262a35" stroke="#3a4152" strokeWidth={3} />
              <path d={`M${x + width * 0.15} ${y + height * 0.8} L${x + width * 0.4} ${y + height * 0.45} L${x + width * 0.6} ${y + height * 0.65} L${x + width * 0.72} ${y + height * 0.52} L${x + width * 0.88} ${y + height * 0.8} Z`} fill="#4a5164" />
              <circle cx={x + width * 0.72} cy={y + height * 0.28} r={Math.min(width, height) * 0.08} fill="#4a5164" />
            </g>
          )
        return <rect key={n.id} x={x} y={y} width={width} height={height} rx={6} fill={color} />
      })}
    </svg>
  )
}
