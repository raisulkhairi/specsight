import { useEffect, useState } from 'react'
import { Crosshair, X } from 'lucide-react'
import { putSelection } from '../lib/api'
import { cropImage } from '../lib/cropImage'
import { focusOf, type FocusBorder } from '../lib/focus'
import { useDocStore } from '../store/useDocStore'
import { usePresentation } from '../store/usePresentation'

/** Reports the canvas selection for Claude's prompt hook and shows what it will be told about. */
export function FocusChip() {
  const file = useDocStore((s) => s.currentId)
  const presenting = usePresentation((s) => s.active)
  // strings, so moving or editing an element does not report again
  const key = useDocStore((s) => JSON.stringify(focusOf(s.nodes, s.edges).ids))
  const bordersKey = useDocStore((s) => JSON.stringify(focusOf(s.nodes, s.edges).borders ?? []))
  const label = useDocStore((s) => focusOf(s.nodes, s.edges).label)
  /** the selection the developer switched off with × */
  const [dismissed, setDismissed] = useState<string | null>(null)
  if (dismissed !== null && dismissed !== key) setDismissed(null)
  const active = !presenting && key !== '[]' && dismissed !== key

  useEffect(() => {
    let stale = false
    const send = async () => {
      if (!active) return putSelection(null, [])
      const borders = JSON.parse(bordersKey) as FocusBorder[]
      const crops = await Promise.all(borders.map(async (b) => ({ id: b.id, png: await cropImage(b.imageId, b.border) })))
      // a newer selection was made while cropping
      if (!stale) await putSelection(file, JSON.parse(key) as string[], crops.length ? crops : undefined)
    }
    const t = setTimeout(() => void send(), 150)
    return () => { stale = true; clearTimeout(t) }
  }, [file, key, bordersKey, active])
  useEffect(() => () => void putSelection(null, []), [])

  if (!active) return null
  return (
    <div className="absolute right-3 top-3 z-10 flex max-w-[min(320px,60%)] items-center gap-2 rounded-lg border border-line bg-card/95 py-1 pl-2.5 pr-1 text-[12.5px] shadow-lg backdrop-blur" title="Added to your next message to Claude in the terminal">
      <Crosshair size={13} className="shrink-0 text-muted" />
      <span className="truncate"><span className="text-muted">Claude focus:</span> {label}</span>
      <button onClick={() => setDismissed(key)} aria-label="Stop focusing" className="grid h-5 w-5 shrink-0 place-items-center rounded text-muted hover:bg-card-hi hover:text-ink"><X size={13} /></button>
    </div>
  )
}
