import { useEffect, useState } from 'react'
import { ReactFlowProvider, useNodesInitialized, useReactFlow } from '@xyflow/react'
import { AlertTriangle, ChevronDown, FileWarning, Loader2 } from 'lucide-react'
import { useDocStore } from '../store/useDocStore'
import { registerFlush } from '../store/useFiles'
import { Canvas } from '../components/Canvas'
import { FocusChip } from '../components/FocusChip'
import { Sidebar } from '../components/Sidebar'
import { TopBar } from '../components/TopBar'
import { usePresentation } from '../store/usePresentation'
import { PresentationBar } from '../components/PresentationBar'
import { placeUnpositioned } from '../lib/layout'
import { TEMPLATES, type TemplateId } from '../templates'

/** Nodes without a position in the file are laid out once after React Flow measures them; the result is saved via autosave. */
function AutoLayout() {
  const initialized = useNodesInitialized()
  const pending = useDocStore((s) => s.needsLayout.length > 0)
  const { fitView } = useReactFlow()
  useEffect(() => {
    if (!initialized || !pending) return
    const st = useDocStore.getState()
    st.setGraph(placeUnpositioned(st.nodes, st.edges, st.needsLayout), st.edges)
    st.clearLayout()
    requestAnimationFrame(() => void fitView({ padding: 0.2, duration: 300 }))
  }, [initialized, pending, fitView])
  return null
}

function Warnings() {
  const warnings = useDocStore((s) => s.warnings)
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  if (!warnings.length || hidden) return null
  return (
    <div className="absolute left-1/2 top-3 z-20 w-[min(560px,90%)] -translate-x-1/2 rounded-xl border border-amber-400/40 bg-card/95 text-[13px] shadow-xl backdrop-blur" role="status">
      <div className="flex items-center gap-2 px-3 py-2">
        <AlertTriangle size={15} className="shrink-0 text-amber-300" />
        <button onClick={() => setOpen(!open)} className="flex flex-1 items-center gap-1 text-left">
          {warnings.length} automatic fix(es) when opening the file <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
        </button>
        <button onClick={() => setHidden(true)} className="rounded px-1.5 text-muted hover:bg-card-hi hover:text-ink" aria-label="Close">×</button>
      </div>
      {open && <ul className="max-h-48 list-disc overflow-y-auto border-t border-line py-2 pl-8 pr-3 text-muted scroll-thin">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </div>
  )
}

function StatusPanel() {
  const status = useDocStore((s) => s.status)
  const invalid = useDocStore((s) => s.invalid)
  const path = useDocStore((s) => s.currentId)
  if (status === 'loading') return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted" /></div>
  if (status === 'invalid' && invalid) return (
    <div className="grid h-full place-items-center p-6">
      <div className="max-w-lg rounded-xl border border-bad/40 bg-bad/5 p-5">
        <p className="flex items-center gap-2 font-semibold text-bad"><FileWarning size={17} /> Invalid file</p>
        <p className="mt-2 font-mono text-[12.5px] text-ink/85">{path}: line {invalid.line}, column {invalid.column}</p>
        <p className="mt-1 font-mono text-[12.5px] text-muted">{invalid.error}</p>
        <p className="mt-3 text-[13px] text-muted">Fix the file; the view updates automatically. This file will not be overwritten.</p>
      </div>
    </div>
  )
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div><p className="text-lg font-semibold text-ink/80">File not found</p><p className="mt-1 text-sm text-muted">{path} was deleted or moved outside Specsight.</p></div>
    </div>
  )
}

function EmptyCanvas() {
  const use = (t: TemplateId) => {
    const st = useDocStore.getState()
    st.snapshot()
    st.setGraph(structuredClone(TEMPLATES[t].nodes), structuredClone(TEMPLATES[t].edges))
  }
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      <div className="text-center">
        <p className="text-lg font-semibold text-ink/80">The canvas is empty</p>
        <p className="mt-1 text-sm text-muted">Drag elements from the left, paste an image (Ctrl+V), or paste Mermaid / SQL text</p>
        <div className="pointer-events-auto mt-4 flex flex-wrap justify-center gap-2">
          {(Object.keys(TEMPLATES) as TemplateId[]).filter((t) => t !== 'blank').map((t) => (
            <button key={t} onClick={() => use(t)} title={TEMPLATES[t].desc} className="rounded-lg border border-line bg-card/60 px-3 py-1.5 text-[12.5px] hover:bg-card">{TEMPLATES[t].title}</button>
          ))}
        </div>
      </div>
    </div>
  )
}

function EditorInner({ onOpen }: { onOpen: (path: string) => void }) {
  const [tool, setTool] = useState<'select' | 'hand'>('select')
  const nodes = useDocStore((s) => s.nodes)
  const edges = useDocStore((s) => s.edges)
  const status = useDocStore((s) => s.status)
  const presenting = usePresentation((s) => s.active)

  // the presentation ends when the editor closes
  useEffect(() => () => usePresentation.getState().stop(), [])
  useEffect(() => registerFlush(() => useDocStore.getState().saveCurrent()), [])

  // autosave (debounced) to the file
  useEffect(() => {
    const t = setTimeout(() => void useDocStore.getState().saveCurrent(), 400)
    return () => clearTimeout(t)
  }, [nodes, edges])

  if (status !== 'ready') return <StatusPanel />

  return (
    <div className="flex h-full flex-col">
      {!presenting && <TopBar tool={tool} setTool={setTool} onImported={onOpen} />}
      <div className="flex min-h-0 flex-1">
        {!presenting && <Sidebar />}
        <main className="relative min-h-0 min-w-0 flex-1">
          <Canvas tool={tool} />
          <AutoLayout />
          <Warnings />
          <FocusChip />
          <PresentationBar />
          {nodes.length === 0 && <EmptyCanvas />}
        </main>
      </div>
    </div>
  )
}

export function Editor(props: { onOpen: (path: string) => void }) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  )
}
