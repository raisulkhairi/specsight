import { memo, useContext, useEffect, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { ArrowUpRight, Pencil } from 'lucide-react'
import type { ApiCallNodeT, ApiNodeT } from '../types'
import { useDocStore } from '../store/useDocStore'
import { useCanvasSource } from '../store/useCanvasSource'
import { EmbedNav } from '../lib/embedContext'
import { resolveApiCall } from '../lib/apiCall'
import { METHOD_COLOR } from '../lib/apiContract'
import { Handles } from './Handles'
import { FloatingToolbar, IconBtn } from '../components/FloatingToolbar'
import { ApiCallPicker } from '../components/ApiCallPicker'

/** Which API (and response) a part of the UI calls: method + title of a contract; ↗ opens that contract. */
function ApiCallNodeImpl({ id, data, selected }: NodeProps<ApiCallNodeT>) {
  const [picking, setPicking] = useState(false)
  const open = useContext(EmbedNav)
  const source = useCanvasSource(data.doc || null)
  const contract = source.nodes.find((n): n is ApiNodeT => n.id === data.api && n.type === 'api')
  const known = !source.loading && !(source.exists && source.error)
  const { found, patch } = resolveApiCall(data, contract)
  const missing = known && !found

  // the card mirrors the contract's method/title/status; follow it when the contract changes
  useEffect(() => { if (patch) useDocStore.getState().updateNodeData(id, patch) }, [id, patch])

  return (
    <>
      <FloatingToolbar id={id} selected={selected} color={data.color} embed={false}>
        <IconBtn title="Choose another API or response (double-click)" onClick={() => setPicking(true)}><span className="flex items-center gap-1 text-xs"><Pencil size={13} />Edit</span></IconBtn>
      </FloatingToolbar>
      <Handles />
      <div
        onDoubleClick={() => setPicking(true)}
        className="flex h-full w-full items-center gap-2 rounded-lg border-[1.5px] bg-card px-3"
        style={{ borderColor: selected ? data.color : '#2a3142' }}
      >
        <span className="shrink-0 font-mono text-[11px] font-bold" style={{ color: METHOD_COLOR[data.method] }}>{data.method}</span>
        {missing
          ? <span className="min-w-0 flex-1 truncate text-[12.5px] text-bad">API contract not found</span>
          : <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink" title={data.title}>{data.title || 'API call'}</span>}
        <button
          title="Open API contract"
          aria-label="Open API contract"
          disabled={missing || !open || !data.doc}
          onClick={(e) => { e.stopPropagation(); open?.(data.doc, data.api) }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="nodrag shrink-0 rounded-md p-1 text-muted transition hover:bg-card-hi hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
        ><ArrowUpRight size={14} /></button>
      </div>
      {picking && (
        <ApiCallPicker
          initial={data.doc ? { doc: data.doc, api: data.api, response: data.response, path: data.path } : undefined}
          onClose={() => setPicking(false)}
          onPick={(p) => { setPicking(false); useDocStore.getState().linkApi(p, { call: id }) }}
        />
      )}
    </>
  )
}
export const ApiCallNode = memo(ApiCallNodeImpl)
