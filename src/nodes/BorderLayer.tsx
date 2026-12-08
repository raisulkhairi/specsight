import { useState, type PointerEvent } from 'react'
import { borderFromDrag, borderInBox, type Border } from '../lib/focusBorder'

type Size = { width: number; height: number }
type Props = { box: Size; image: Size; border: Border | null; drawing: boolean; onDraw: (border: Border) => void }

/** The focus border on an image, and drawing a new one by dragging. Dims what Claude will not see. */
export function BorderLayer({ box, image, border, drawing, onDraw }: Props) {
  const [drag, setDrag] = useState<{ from: { x: number; y: number }; border: Border | null } | null>(null)
  if (drag && !drawing) setDrag(null)
  const shownBorder = drag ? drag.border : border

  // screen pixels throughout, so the canvas zoom cancels out
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { point: { x: e.clientX - r.left, y: e.clientY - r.top }, box: { width: r.width, height: r.height } }
  }
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ from: at(e).point, border: null })
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    const now = at(e)
    setDrag({ ...drag, border: borderFromDrag(drag.from, now.point, now.box, image) })
  }
  const end = () => {
    if (drag?.border) onDraw(drag.border)
    setDrag(null)
  }

  const r = shownBorder && borderInBox(shownBorder, box, image)
  return (
    <div
      className={`absolute inset-0 ${drawing ? 'nodrag nopan cursor-crosshair touch-none' : 'pointer-events-none'}`}
      {...(drawing ? { onPointerDown: start, onPointerMove: move, onPointerUp: end, onPointerCancel: () => setDrag(null) } : {})}
    >
      {r && (
        <div
          className="pointer-events-none absolute border-2 border-violet-soft"
          style={{ left: `${r.left}%`, top: `${r.top}%`, width: `${r.width}%`, height: `${r.height}%`, boxShadow: '0 0 0 100vmax #0008' }}
        />
      )}
      {drawing && !drag && <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-[10.5px] text-white/90">Drag to draw a border · Esc to cancel</div>}
    </div>
  )
}
