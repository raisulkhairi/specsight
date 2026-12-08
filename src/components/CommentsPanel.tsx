import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, MessageSquare } from 'lucide-react'
import { useDocStore } from '../store/useDocStore'
import { useFiles } from '../store/useFiles'
import { useFocusRequest } from '../lib/embedContext'
import { openComments, type OpenComment } from '../lib/feedback'
import { displayName } from '../../shared/fileApi'

const plain = (t: string) => t.replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1')

/**
 * Bottom part of the Explorer: all unresolved comments across all canvases. Click → open the canvas and
 * highlight the comment. This is also the list Claude reads via `specsight.sh feedback`.
 */
export function CommentsPanel({ onOpen }: { onOpen: (path: string) => void }) {
  const tree = useFiles((s) => s.tree)
  const canvases = useFiles((s) => s.canvases)
  const openPath = useDocStore((s) => s.currentId)
  const liveNodes = useDocStore((s) => s.nodes)
  const [open, setOpen] = useState(true)

  const paths = useMemo(() => tree.filter((e) => e.kind === 'canvas').map((e) => e.path), [tree])
  useEffect(() => { for (const p of paths) void useFiles.getState().loadCanvas(p) }, [paths, canvases])

  const groups = useMemo(() => {
    const out: { path: string; items: OpenComment[] }[] = []
    for (const p of paths) {
      const c = p === openPath ? { nodes: liveNodes } : canvases[p]
      if (!c || 'error' in c) continue
      const items = openComments(c.nodes)
      if (items.length) out.push({ path: p, items })
    }
    return out
  }, [paths, canvases, openPath, liveNodes])
  const total = groups.reduce((n, g) => n + g.items.length, 0)

  const go = (path: string, id: string) => { useFocusRequest.setState({ nodeId: id, doc: path }); onOpen(path) }

  return (
    <section className="flex max-h-[45%] shrink-0 flex-col border-t border-line" aria-label="Open comments">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex h-9 shrink-0 items-center gap-1.5 px-3 text-left text-[12px] font-semibold uppercase tracking-wide text-muted hover:text-ink">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="flex-1">Open comments</span>
        <span className={`rounded-full px-1.5 text-[11px] ${total ? 'bg-violet/20 text-violet' : 'text-dim'}`}>{total}</span>
      </button>
      {open && (
        <div className="scroll-thin min-h-0 overflow-y-auto pb-2">
          {total === 0 ? (
            <p className="px-4 pb-2 text-[12.5px] text-dim">None yet. Add a comment on the canvas, then ask Claude to “check my comments in Specsight”.</p>
          ) : groups.map((g) => (
            <div key={g.path} className="mt-1">
              <div className="truncate px-3 font-mono text-[11px] text-dim" title={g.path}>{displayName(g.path)}</div>
              {g.items.map((it) => (
                <button key={it.id} onClick={() => go(g.path, it.id)} className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-card">
                  <MessageSquare size={13} className="mt-0.5 shrink-0 text-violet" />
                  <span className="min-w-0 flex-1">
                    {it.targetLabel && <span className="block truncate text-[11.5px] text-muted">on {it.targetLabel}</span>}
                    <span className="line-clamp-2 text-[12.5px] text-ink/90">{plain(it.thread[0].text)}</span>
                    {it.thread.length > 1 && (
                      <span className="text-[11px] text-dim">
                        {it.thread.length - 1} {it.thread.length === 2 ? 'reply' : 'replies'}
                        {it.thread[it.thread.length - 1].author === 'claude' && <span className="text-violet-soft"> · Claude replied</span>}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
