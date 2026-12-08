import { useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { Code2, ImagePlus, MessageSquare, Search, StickyNote, Webhook } from 'lucide-react'
import { ApiCallPicker } from './ApiCallPicker'
import { DEFAULT_TREE_COLOR } from '../lib/fileTree'
import { makeNode, type NewNodeSpec } from '../lib/nodeFactory'
import { useDocStore } from '../store/useDocStore'
import { DND_MIME } from './Canvas'
import type { EdgeStyle } from '../types'
import { SHAPES, SHAPE_KINDS } from '../../shared/shapeKinds'
import { ShapeSvg } from '../lib/ShapeSvg'
import { addImagesToCanvas, imageFiles } from '../lib/insertImages'
import { SequencePreview } from '../lib/SequencePreview'

/** `pick`: click-only, the element needs a choice first (API call) */
type Tile = { spec: NewNodeSpec; name: string; preview: React.ReactNode; pick?: boolean }

/** Flowchart shape tiles from the central definition (shared/shapeKinds.ts). Only the basic shapes are shown;
 * advanced shapes can still be rendered (old documents, Mermaid import) but are not offered in the UI. */
const shapeTiles = (group: 'basic'): Tile[] =>
  SHAPE_KINDS.filter((k) => SHAPES[k].group === group).map((k) => {
    const d = SHAPES[k]
    const scale = Math.min(58 / d.width, 34 / d.height)
    return { spec: { kind: 'shape', shape: k }, name: d.label, preview: <ShapeSvg kind={k} color={d.color} width={d.width * scale} height={d.height * scale} strokeWidth={1.6} /> }
  })

const SEQUENCE_TILES: Tile[] = [
  { spec: { kind: 'sequence' }, name: 'Sequence diagram', preview: <SequencePreview cols={3} /> },
  { spec: { kind: 'sequence', source: 'participant A\nparticipant B\nA->>B: message\nB-->>A: response' }, name: 'Empty sequence', preview: <SequencePreview cols={2} /> },
]

const lanePreview = (vertical: boolean) => (
  <svg width="58" height="36" viewBox="0 0 58 36">
    <rect x="1" y="1" width="56" height="34" rx="4" fill="#3b82f61a" stroke="#3b82f6" strokeOpacity=".8" />
    <rect x="1" y="1" width="56" height="7" rx="3" fill="#3b82f64d" />
    {vertical
      ? <><line x1="19.7" x2="19.7" y1="8" y2="35" stroke="#3b82f6" strokeOpacity=".6" /><line x1="38.3" x2="38.3" y1="8" y2="35" stroke="#3b82f6" strokeOpacity=".6" /><rect x="1" y="8" width="56" height="5" fill="#3b82f633" /></>
      : <><line x1="1" x2="57" y1="17" y2="17" stroke="#3b82f6" strokeOpacity=".6" /><line x1="1" x2="57" y1="26" y2="26" stroke="#3b82f6" strokeOpacity=".6" /><rect x="1" y="8" width="7" height="27" fill="#3b82f633" /></>}
  </svg>
)
const TABLE_TILES: Tile[] = [
  {
    spec: { kind: 'table' }, name: 'Table',
    preview: (
      <svg width="58" height="36" viewBox="0 0 58 36">
        <rect x="1" y="1" width="56" height="34" rx="4" fill="#141823" stroke="#06b6d4" strokeOpacity=".8" />
        <rect x="1" y="1" width="56" height="9" rx="3" fill="#06b6d44d" />
        <circle cx="7" cy="16" r="2" fill="none" stroke="#f59e0b" /><rect x="12" y="14.5" width="18" height="3" rx="1.5" fill="#dfe2f1" opacity=".8" /><rect x="40" y="14.5" width="12" height="3" rx="1.5" fill="#958da1" />
        <rect x="12" y="22" width="22" height="3" rx="1.5" fill="#dfe2f1" opacity=".6" /><rect x="40" y="22" width="12" height="3" rx="1.5" fill="#958da1" />
        <rect x="12" y="29" width="15" height="3" rx="1.5" fill="#dfe2f1" opacity=".6" /><rect x="40" y="29" width="12" height="3" rx="1.5" fill="#958da1" />
      </svg>
    ),
  },
]
const SWIMLANE_TILES: Tile[] = [
  { spec: { kind: 'swimlane' }, name: 'Swimlane', preview: lanePreview(false) },
  { spec: { kind: 'swimlane', orientation: 'vertical' }, name: 'Vertical swimlane', preview: lanePreview(true) },
]

const treePreview = (
  <svg width="58" height="36" viewBox="0 0 58 36">
    <rect x="1" y="1" width="56" height="34" rx="4" fill="#141823" stroke={DEFAULT_TREE_COLOR} strokeOpacity=".8" />
    <path d="M9 11V29M9 17H15M9 23H15M9 29H15M19 20V23H25" fill="none" stroke="#4a5164" />
    <rect x="5" y="6" width="7" height="5" rx="1" fill={DEFAULT_TREE_COLOR} />
    <rect x="15" y="15" width="7" height="5" rx="1" fill={DEFAULT_TREE_COLOR} opacity=".85" /><rect x="25" y="16" width="16" height="3" rx="1.5" fill="#dfe2f1" opacity=".7" />
    <rect x="26" y="22" width="18" height="3" rx="1.5" fill="#60a5fa" opacity=".8" />
    <rect x="16" y="28" width="22" height="3" rx="1.5" fill="#dfe2f1" opacity=".55" />
  </svg>
)
const apiPreview = (
  <svg width="58" height="36" viewBox="0 0 58 36">
    <rect x="1" y="1" width="56" height="34" rx="4" fill="#141823" stroke="#3b82f6" strokeOpacity=".8" />
    <rect x="5" y="5" width="13" height="6" rx="1.5" fill="#3b82f6" opacity=".9" /><rect x="21" y="6.5" width="26" height="3" rx="1.5" fill="#dfe2f1" opacity=".75" />
    <rect x="5" y="15" width="48" height="7" rx="1.5" fill="#0f131d" /><rect x="8" y="17" width="10" height="3" rx="1.5" fill="#7aa2f7" /><rect x="21" y="17" width="16" height="3" rx="1.5" fill="#9ece6a" />
    <circle cx="7" cy="27.5" r="1.6" fill="#10b981" /><rect x="11" y="26" width="9" height="3" rx="1.5" fill="#10b981" />
    <circle cx="7" cy="32" r="1.6" fill="#f59e0b" /><rect x="11" y="30.5" width="9" height="3" rx="1.5" fill="#f59e0b" />
  </svg>
)
const OTHER_TILES: Tile[] = [
  { spec: { kind: 'border' }, name: 'Border', preview: <div className="h-6 w-11 rounded-sm border-2 border-rose-500" /> },
  { spec: { kind: 'anchor' }, name: 'Anchor', preview: <div className="h-2.5 w-2.5 rounded-full bg-rose-500" /> },
  { spec: { kind: 'api' }, name: 'API Contract', preview: apiPreview },
  { spec: { kind: 'apicall' }, name: 'API Call', pick: true, preview: <div className="flex items-center gap-1 rounded-md border border-blue-500/70 bg-[#141823] px-2 py-1 font-mono text-[10px]"><span className="font-bold text-emerald-500">GET</span><Webhook size={11} className="text-blue-400" /></div> },
  { spec: { kind: 'tree' }, name: 'Folder structure', preview: treePreview },
  { spec: { kind: 'code' }, name: 'Code Block', preview: <div className="flex items-center gap-1 rounded-md border border-violet/70 bg-[#141823] px-2 py-1 font-mono text-[10px] text-violet-soft"><Code2 size={11} />code</div> },
  { spec: { kind: 'frame' }, name: 'Frame / Group', preview: <div className="relative h-8 w-12 rounded-md border-2 border-dashed border-slate-400/70 bg-slate-400/10"><span className="absolute left-1 top-0.5 h-1.5 w-5 rounded-sm bg-slate-400/60" /></div> },
  { spec: { kind: 'comment' }, name: 'Comment', preview: <div className="grid h-8 w-8 place-items-center rounded-full rounded-bl-sm border border-violet/60 bg-violet/15 text-violet-soft"><MessageSquare size={14} /></div> },
  { spec: { kind: 'sticky' }, name: 'Sticky Note', preview: <div className="grid h-8 w-8 place-items-center rounded-sm bg-amber-200 text-amber-800"><StickyNote size={14} /></div> },
]

type LineTile = { name: string; style: Partial<EdgeStyle> }
const LINE_TILES: LineTile[] = [
  { name: 'Elbow arrow', style: { line: 'step', dashed: false, arrow: 'end' } },
  { name: 'Straight arrow', style: { line: 'straight', dashed: false, arrow: 'end' } },
  { name: 'Curved arrow', style: { line: 'curve', dashed: false, arrow: 'end' } },
  { name: 'Dashed', style: { line: 'straight', dashed: true, arrow: 'end' } },
  { name: 'Two-way', style: { line: 'straight', dashed: false, arrow: 'both' } },
  { name: 'Line', style: { line: 'straight', dashed: false, arrow: 'none' } },
]

function LinePreview({ style }: { style: Partial<EdgeStyle> }) {
  const d = style.line === 'step' ? 'M4 22 H26 V8 H52' : style.line === 'curve' ? 'M4 24 C 24 24, 30 6, 52 8' : 'M4 15 H52'
  const c = 'currentColor'
  return (
    <svg width="60" height="30" viewBox="0 0 60 30" className="overflow-visible">
      <defs>
        <marker id={`lp-${style.line}-${style.arrow}-${style.dashed}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={c} /></marker>
      </defs>
      <path
        d={d} fill="none" stroke={c} strokeWidth={2} strokeLinejoin="round" strokeDasharray={style.dashed ? '5 4' : undefined}
        markerEnd={style.arrow !== 'none' ? `url(#lp-${style.line}-${style.arrow}-${style.dashed})` : undefined}
        markerStart={style.arrow === 'both' ? `url(#lp-${style.line}-${style.arrow}-${style.dashed})` : undefined}
      />
    </svg>
  )
}

export function Sidebar() {
  const [q, setQ] = useState('')
  const { screenToFlowPosition } = useReactFlow()
  const cs = useDocStore((s) => s.connectorStyle)
  const [picking, setPicking] = useState(false)

  const viewCenter = () => {
    const el = document.querySelector('.react-flow')?.getBoundingClientRect()
    return el ? screenToFlowPosition({ x: el.x + el.width / 2, y: el.y + el.height / 2 }) : { x: 0, y: 0 }
  }
  const addAtCenter = (spec: NewNodeSpec) => {
    const c = viewCenter()
    const n = makeNode(spec, c)
    n.position = { x: c.x - (n.width ?? 150) / 2 + Math.random() * 30, y: c.y - (n.height ?? 60) / 2 + Math.random() * 30 }
    useDocStore.getState().addNodes([n])
  }

  return (
    <aside className="flex h-full shrink-0 border-r border-line bg-panel">
      <div className="flex w-[264px] flex-col overflow-y-auto scroll-thin p-4">
        <h2 className="text-[15px] font-semibold">Elements</h2>
        <p className="mb-3 font-mono text-[11px] text-muted">Drag to the canvas or click</p>
        <label className="mb-4 flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-muted focus-within:border-violet">
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search flowchart shapes…" className="w-full bg-transparent text-ink outline-none placeholder:text-dim" />
        </label>
        <UploadButton center={viewCenter} />
        {[
          { title: 'Basic flowchart', tiles: shapeTiles('basic') },
          { title: 'Sequence diagram (UML)', tiles: SEQUENCE_TILES },
          { title: 'Database (ERD)', tiles: TABLE_TILES },
          { title: 'Swimlane (role lanes)', tiles: SWIMLANE_TILES },
          { title: 'Other', tiles: OTHER_TILES },
        ].map((sec) => {
          const tiles = sec.tiles.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()))
          if (!tiles.length) return null
          return (
            <section key={sec.title} className="mb-4">
              <h3 className="mb-2 font-mono text-[10.5px] uppercase tracking-widest text-dim">{sec.title}</h3>
              <div className="grid grid-cols-2 gap-2">
                {tiles.map((t) => (
                  <button
                    key={t.name}
                    draggable={!t.pick}
                    title={t.spec.kind === 'apicall' ? 'Says which API and response a part of the UI uses. Select a border and click Link API, or click here.' : t.spec.kind === 'border' ? 'A rectangle around part of a picture. Drop it on an image to pin it there, connect arrows to it, and select it to focus Claude on that part.' : t.spec.kind === 'anchor' ? 'A point to hang arrows on. Drag it onto an image to pin it to that spot, then drag an arrow from its edge to another element.' : t.spec.kind === 'shape' ? SHAPES[t.spec.shape].hint : t.spec.kind === 'sequence' ? 'Interactions between actors/systems ordered in time. Select it, then click the </> icon to edit as Mermaid text.' : t.spec.kind === 'table' ? 'Database table. Drag from the dot at the edge of a column row to a column in another table to create an FK → PK relation. Paste SQL CREATE TABLE to import a schema.' : t.spec.kind === 'swimlane' ? 'A flow across roles/departments. Drop a node onto a lane band to put it in; drag the line between lanes to resize them.' : t.spec.kind === 'api' ? 'API endpoint contract: method, URL, headers, query, request body, and response per status (200, 400, …). Double-click to edit; copy as cURL or Markdown.' : t.spec.kind === 'tree' ? 'Folder & file tree. Double-click its content to write with indentation (names ending in / = folder, # for comments). Paste the output of the tree command straight onto the canvas.' : t.spec.kind === 'frame' ? 'A titled group box. Nodes dropped into it move together with the frame. Or select several nodes, then press Ctrl+G.' : t.name}
                    onDragStart={(e) => { e.dataTransfer.setData(DND_MIME, JSON.stringify(t.spec)); e.dataTransfer.effectAllowed = 'move' }}
                    onClick={() => (t.pick ? setPicking(true) : addAtCenter(t.spec))}
                    className="group flex h-[80px] cursor-grab flex-col items-center justify-center gap-2 rounded-xl border border-line bg-card/60 px-1 transition hover:border-violet/60 hover:bg-card active:cursor-grabbing"
                  >
                    <div className="flex h-9 items-center">{t.preview}</div>
                    <span className="truncate font-mono text-[10.5px] text-muted group-hover:text-ink">{t.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )
        })}
        {LINE_TILES.some((t) => t.name.toLowerCase().includes(q.toLowerCase())) && (
          <section className="mb-4">
            <h3 className="mb-2 font-mono text-[10.5px] uppercase tracking-widest text-dim">Lines &amp; arrows</h3>
            <div className="grid grid-cols-2 gap-2">
              {LINE_TILES.filter((t) => t.name.toLowerCase().includes(q.toLowerCase())).map((t) => {
                const active = cs.line === t.style.line && cs.dashed === t.style.dashed && cs.arrow === t.style.arrow
                const spec: NewNodeSpec = { kind: 'arrow', style: { ...cs, ...t.style } }
                return (
                  <button
                    key={t.name}
                    draggable
                    title="Click: add an arrow & make it the new connection style · Drag: place an arrow"
                    onDragStart={(e) => { useDocStore.getState().setConnectorStyle(t.style); e.dataTransfer.setData(DND_MIME, JSON.stringify(spec)) }}
                    onClick={() => { useDocStore.getState().setConnectorStyle(t.style); addAtCenter(spec) }}
                    className={`flex h-[72px] cursor-grab flex-col items-center justify-center gap-1.5 rounded-xl border transition active:cursor-grabbing ${active ? 'border-violet bg-violet/15 text-violet-soft' : 'border-line bg-card/60 text-ink/80 hover:border-violet/60 hover:bg-card'}`}
                  >
                    <LinePreview style={t.style} />
                    <span className="font-mono text-[10.5px]">{t.name}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}
      </div>
      {picking && <ApiCallPicker onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); useDocStore.getState().linkApi(p, { at: viewCenter() }) }} />}
    </aside>
  )
}

function UploadButton({ center }: { center: () => { x: number; y: number } }) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addImagesToCanvas(imageFiles(e.target.files), center()); e.target.value = '' }} />
      <button
        onClick={() => fileRef.current?.click()}
        title="PNG, JPG, SVG, WebP, GIF up to 20 MB · you can also paste (Ctrl+V) or drop onto the canvas"
        className="grad mb-4 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-[13px] font-semibold text-white"
      >
        <ImagePlus size={15} /> Upload image
      </button>
    </>
  )
}
