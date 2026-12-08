import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, Loader2, Search, Webhook, X } from 'lucide-react'
import type { ApiNodeT, ApiResponse } from '../types'
import { jsonParts, type JsonPart } from '../lib/jsonPath'
import type { ApiPick, ContractItem } from '../lib/apiCall'
import { METHOD_COLOR, statusColor } from '../lib/apiContract'
import { useApiContracts } from '../store/useApiContracts'

type Props = { initial?: { doc: string; api: string; response?: string; path?: string }; onPick: (p: ApiPick) => void; onClose: () => void }

const fileName = (path: string) => path.split('/').pop()!.replace(/\.canvas\.json$/, '')
const preview = (body: string) => body.trim().split('\n').slice(0, 3)
/** Objects and arrays of a response body; [] when it is not JSON (then there is nothing to choose). */
const partsOf = (r: ApiResponse): JsonPart[] => { try { return jsonParts(JSON.parse(r.body)) } catch { return [] } }

/** Three steps: choose an API contract, one of its responses, then the part of that response the UI uses. */
export function ApiCallPicker({ initial, onPick, onClose }: Props) {
  const { items, loading } = useApiContracts()
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<{ doc: string; api: string } | null>(initial ? { doc: initial.doc, api: initial.api } : null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [resId, setResId] = useState<string | null>(null)
  const contract: ContractItem | undefined = chosen ? items.find((i) => i.doc === chosen.doc && i.node.id === chosen.api) : undefined
  const response = resId ? contract?.node.data.responses.find((r) => r.id === resId) : undefined
  const parts = useMemo(() => (response ? partsOf(response) : []), [response])
  const pick = (r: ApiResponse, path?: string) => { if (contract) onPick({ doc: contract.doc, api: contract.node, response: r, ...(path ? { path } : {}) }) }
  // a response with nothing inside to choose from is used whole
  const chooseResponse = (r: ApiResponse) => { if (partsOf(r).length) setResId(r.id); else pick(r) }
  const back = () => { if (response) setResId(null); else setChosen(null) }

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase()
    const hit = (n: ApiNodeT) => !s || `${n.data.method} ${n.data.title} ${n.data.url}`.toLowerCase().includes(s)
    const out = new Map<string, ContractItem[]>()
    for (const i of items) if (hit(i.node)) out.set(i.doc, [...(out.get(i.doc) ?? []), i])
    return [...out]
  }, [items, q])

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    searchRef.current?.focus()
    return () => prev?.focus?.()
  }, [])
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const row = (on = false) => `flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] ${on ? 'bg-violet/20 text-ink' : 'text-ink/85 hover:bg-card-hi'}`
  const method = (n: ApiNodeT) => <span className="w-14 shrink-0 font-mono text-[11px] font-bold" style={{ color: METHOD_COLOR[n.data.method] }}>{n.data.method}</span>

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="apicall-title" className="flex h-[min(560px,90vh)] w-full max-w-[560px] flex-col rounded-2xl border border-line bg-panel shadow-2xl shadow-black/60">
        <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
          {chosen ? (
            <button onClick={back} aria-label={response ? 'Back to responses' : 'Back to APIs'} className="rounded-md p-1.5 text-muted hover:bg-card-hi hover:text-ink"><ChevronLeft size={16} /></button>
          ) : (
            <div className="grid h-8 w-8 place-items-center rounded-full bg-violet/15 text-violet-soft"><Webhook size={16} /></div>
          )}
          <div className="min-w-0 flex-1">
            <h2 id="apicall-title" className="truncate text-[15px] font-semibold">
              {contract ? <>{method(contract.node)}{contract.node.data.title}</> : chosen ? 'API contract not found' : 'Choose an API'}
            </h2>
            <p className="text-[12px] text-muted">{response ? `${response.status} ${response.description} · choose the part this UI shows` : chosen ? 'Choose the response this part of the UI uses' : 'Which API does this part of the UI call?'}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-card-hi hover:text-ink"><X size={16} /></button>
        </header>

        {!chosen ? (
          <>
            <label className="m-3 mb-1 flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-muted focus-within:border-violet/70">
              <Search size={13} />
              <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search APIs…" aria-label="Search APIs" className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-dim" />
            </label>
            <div role="listbox" aria-label="APIs" className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scroll-thin">
              {groups.map(([doc, list]) => (
                <section key={doc}>
                  <h3 className="px-2 pb-1 pt-3 font-mono text-[10.5px] uppercase tracking-widest text-dim" title={doc}>{fileName(doc)}</h3>
                  {list.map((i) => (
                    <button key={i.node.id} role="option" aria-selected={false} onClick={() => setChosen({ doc, api: i.node.id })} className={row()}>
                      {method(i.node)}<span className="min-w-0 flex-1 truncate">{i.node.data.title || i.node.data.url}</span>
                    </button>
                  ))}
                </section>
              ))}
              {loading && <p className="flex items-center gap-2 px-2.5 py-3 text-[12.5px] text-dim"><Loader2 size={13} className="animate-spin" />Loading…</p>}
              {!loading && !groups.length && <p className="px-2.5 py-3 text-[12.5px] text-dim">{q ? 'No matching APIs.' : 'No API contracts in this project yet. Add an API Contract element first.'}</p>}
            </div>
          </>
        ) : response ? (
          <div role="listbox" aria-label="Parts of the response" className="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-[12.5px] scroll-thin">
            <button role="option" aria-selected={!initial?.path && initial?.response === response.id} onClick={(e) => { if (e.detail <= 1) pick(response) }} className={row(!initial?.path && initial?.response === response.id)}>
              <span className="w-8 shrink-0 text-center text-dim">{'{}'}</span><span className="flex-1 font-sans">Whole response</span>
            </button>
            {parts.map((p) => {
              const on = initial?.response === response.id && initial.path === p.path
              return (
                <button key={p.path} role="option" aria-selected={on} title={p.path} onClick={(e) => { if (e.detail <= 1) pick(response, p.path) }} className={row(on)} style={{ paddingLeft: 10 + p.depth * 16 }}>
                  <span className={`w-8 shrink-0 text-center ${p.kind === 'array' ? 'text-[#ff9e64]' : 'text-[#7aa2f7]'}`}>{p.kind === 'array' ? '[ ]' : '{ }'}</span>
                  <span className="min-w-0 flex-1 truncate">{p.key}</span>
                  <span className="shrink-0 text-[11px] text-dim">{p.kind === 'array' ? `${p.size} item${p.size === 1 ? '' : 's'}` : `${p.size} key${p.size === 1 ? '' : 's'}`}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div role="listbox" aria-label="Responses" className="min-h-0 flex-1 overflow-y-auto p-3 scroll-thin">
            {contract?.node.data.responses.map((r) => (
              <button key={r.id} role="option" aria-selected={r.id === initial?.response} onClick={(e) => { if (e.detail <= 1) chooseResponse(r) }} className={`${row(r.id === initial?.response)} mb-1 flex-col !items-stretch`}>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-[12px] font-bold" style={{ color: statusColor(r.status) }}>{r.status}</span>
                  <span className="truncate">{r.description}</span>
                </span>
                {r.body.trim() && <pre className="overflow-hidden rounded-md bg-bg px-2 py-1 font-mono text-[11px] leading-[1.45] text-muted">{preview(r.body).join('\n')}</pre>}
              </button>
            ))}
            {contract && !contract.node.data.responses.length && <p className="px-2.5 py-3 text-[12.5px] text-dim">This API has no responses.</p>}
            {!contract && (loading ? <p className="flex items-center gap-2 px-2.5 py-3 text-[12.5px] text-dim"><Loader2 size={13} className="animate-spin" />Loading…</p> : <p className="px-2.5 py-3 text-[12.5px] text-dim">This API contract no longer exists. Go back and choose another.</p>)}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
