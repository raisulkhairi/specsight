import { memo } from 'react'
import type { NodeProps } from '@xyflow/react'
import type { AnchorNodeT } from '../types'
import { Handles } from './Handles'
import { FloatingToolbar } from '../components/FloatingToolbar'

/** A point to hang arrows on; drop it on an image to pin it to that spot (see lib/pins.ts). */
function AnchorNodeImpl({ id, data, selected }: NodeProps<AnchorNodeT>) {
  return (
    <>
      <FloatingToolbar id={id} selected={selected} color={data.color} embed={false} />
      <Handles />
      <div className={`h-full w-full rounded-full ${selected ? 'outline-2 outline-offset-2 outline-violet' : ''}`} style={{ background: data.color }} />
    </>
  )
}
export const AnchorNode = memo(AnchorNodeImpl)
