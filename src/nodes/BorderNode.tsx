import { memo, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { Plug } from 'lucide-react'
import type { BorderNodeT } from '../types'
import { useDocStore } from '../store/useDocStore'
import { Handles } from './Handles'
import { FloatingToolbar, IconBtn } from '../components/FloatingToolbar'
import { ApiCallPicker } from '../components/ApiCallPicker'

/** A rectangle around part of a picture; drop it on an image to pin it there (see lib/pins.ts). */
function BorderNodeImpl({ id, data, selected }: NodeProps<BorderNodeT>) {
  const [picking, setPicking] = useState(false)
  return (
    <>
      <FloatingToolbar id={id} selected={selected} color={data.color} embed={false}>
        <IconBtn title="Link API — say which API and response this part of the UI uses" onClick={() => setPicking(true)}><span className="flex items-center gap-1 text-xs"><Plug size={13} />Link API</span></IconBtn>
      </FloatingToolbar>
      <NodeResizer isVisible={selected} minWidth={16} minHeight={16} onResizeStart={() => useDocStore.getState().snapshot()} />
      <Handles />
      <div className="h-full w-full rounded border-[1.5px]" style={{ borderColor: data.color }} />
      {picking && <ApiCallPicker onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); useDocStore.getState().linkApi(p, { from: id }) }} />}
    </>
  )
}
export const BorderNode = memo(BorderNodeImpl)
