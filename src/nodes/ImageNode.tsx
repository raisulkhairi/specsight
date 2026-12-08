import { memo, useEffect, useRef, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { Download, ImageOff, Replace, SquareDashedMousePointer, SquareRoundCorner, SquareX } from 'lucide-react'
import type { ImageNodeT } from '../types'
import { useDocStore } from '../store/useDocStore'
import { saveImage, useImageUrl } from '../lib/imageStore'
import { cleanBorder } from '../lib/focusBorder'
import { BorderLayer } from './BorderLayer'
import { Handles } from './Handles'
import { FloatingToolbar, IconBtn } from '../components/FloatingToolbar'
import { toast } from '../components/Toast'

function ImageNodeImpl({ id, data, selected, width, height }: NodeProps<ImageNodeT>) {
  const src = useImageUrl(data.imageId)
  // image failed to load (file in assets/ missing) → show a placeholder; retried when the id changes
  const [broken, setBroken] = useState<string | null>(null)
  const url = src && broken !== src ? src : null
  const fileRef = useRef<HTMLInputElement>(null)
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
  const [drawing, setDrawing] = useState(false)
  if (drawing && !selected) setDrawing(false)
  const border = cleanBorder(data.border)
  useEffect(() => {
    if (!drawing) return
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawing(false) }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [drawing])
  const set = (patch: Record<string, unknown>) => {
    const st = useDocStore.getState()
    st.snapshot()
    st.updateNodeData(id, patch)
  }

  const replace = async (f: File | undefined) => {
    if (!f) return
    try {
      const meta = await saveImage(f, f.name)
      const st = useDocStore.getState()
      st.snapshot()
      // keep the width, adjust the height to the new image's aspect ratio
      const w = width ?? 300
      st.setGraph(
        st.nodes.map((n) => (n.id === id ? ({ ...n, height: Math.round((w * meta.height) / meta.width), data: { ...n.data, imageId: meta.id, name: meta.name, border: undefined } } as typeof n) : n)),
        st.edges,
      )
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  const download = async () => {
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = data.name
    a.click()
  }

  return (
    <>
      <FloatingToolbar id={id} selected={selected}>
        <IconBtn title="Draw a focus border: Claude only looks at what is inside it" onClick={() => setDrawing((d) => !d)} className={drawing || border ? 'text-violet-soft' : ''}>
          <SquareDashedMousePointer size={14} />
        </IconBtn>
        {border && <IconBtn title="Remove focus border" onClick={() => set({ border: undefined })}><SquareX size={14} /></IconBtn>}
        <IconBtn title={data.radius ? 'Sharp corners' : 'Rounded corners'} onClick={() => set({ radius: data.radius ? 0 : 12 })} className={data.radius ? 'text-violet-soft' : ''}>
          <SquareRoundCorner size={14} />
        </IconBtn>
        <IconBtn title="Replace image" onClick={() => fileRef.current?.click()}><Replace size={14} /></IconBtn>
        <IconBtn title="Download" onClick={download}><Download size={14} /></IconBtn>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { replace(e.target.files?.[0]); e.target.value = '' }} />
      </FloatingToolbar>
      <NodeResizer isVisible={selected} keepAspectRatio minWidth={40} minHeight={40} />
      <Handles />
      <div
        className="relative h-full w-full overflow-hidden bg-card"
        style={{
          borderRadius: data.radius,
          boxShadow: selected ? '0 0 0 2px #8b5cf6, 0 0 28px -6px #7c3aedaa' : '0 14px 30px -12px #000c',
        }}
      >
        {url === null && (
          <div className="grid h-full w-full place-items-center border border-dashed border-line-hi text-center text-xs text-muted">
            <div><ImageOff className="mx-auto mb-1" size={20} />Image not found</div>
          </div>
        )}
        {url && <img src={url} alt={data.name} draggable={false} onError={() => setBroken(url)} onLoad={(e) => setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} className="pointer-events-none h-full w-full select-none object-cover" />}
        {url && natural && (border || drawing) && (
          <BorderLayer box={{ width: width ?? 300, height: height ?? 200 }} image={natural} border={border} drawing={drawing} onDraw={(b) => { set({ border: b }); setDrawing(false) }} />
        )}
        {selected && url && !drawing && (
          <div className="absolute bottom-2 left-2 max-w-[90%] truncate rounded-md bg-black/70 px-2 py-0.5 font-mono text-[10.5px] text-white/90 backdrop-blur">
            {data.name} · {Math.round(width ?? 0)}×{Math.round(height ?? 0)}
          </div>
        )}
      </div>
    </>
  )
}
export const ImageNode = memo(ImageNodeImpl)
