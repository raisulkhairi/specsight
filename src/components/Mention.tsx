import { ArrowRightLeft, CircleDot, SquareDashed, Code2, FolderTree, Frame, Image, MessageSquare, Rows3, Shapes, StickyNote, Table2, Type, Webhook, type LucideIcon } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { useDocStore } from '../store/useDocStore'
import type { AppNode } from '../types'
import type { Mention } from '../lib/mentions'
import { elementLink } from '../lib/elementLink'
import { toast } from './Toast'
import { TYPE_LABEL } from '../lib/embed'

export const TYPE_ICON: Record<AppNode['type'], LucideIcon> = {
  shape: Shapes, code: Code2, text: Type, sticky: StickyNote, image: Image, arrow: ArrowRightLeft, sequence: ArrowRightLeft,
  frame: Frame, swimlane: Rows3, table: Table2, tree: FolderTree, api: Webhook, comment: MessageSquare, anchor: CircleDot, border: SquareDashed, apicall: Webhook,
}

/** Select an element on the canvas and pan the camera to it. */
export function useFocusNode() {
  const { fitView } = useReactFlow()
  return (id: string) => {
    const st = useDocStore.getState()
    if (!st.nodes.some((n) => n.id === id)) return
    st.setGraph(st.nodes.map((n) => ({ ...n, selected: n.id === id }) as AppNode), st.edges.map((e) => (e.selected ? { ...e, selected: false } : e)))
    void fitView({ nodes: [{ id }], padding: 0.6, maxZoom: 1.2, duration: 450 })
  }
}

/** `@Label` chip in chat history: click → select & show the element. Deleted elements are struck through. */
export function MentionChip({ mention }: { mention: Mention }) {
  const node = useDocStore((s) => s.nodes.find((n) => n.id === mention.id))
  const focus = useFocusNode()
  const Icon = node ? TYPE_ICON[node.type] : Shapes
  return (
    <button
      type="button"
      onClick={() => focus(mention.id)}
      disabled={!node}
      title={node ? `Show ${TYPE_LABEL[node.type].toLowerCase()} "${mention.label}" on the canvas` : 'This element has been deleted'}
      className="mx-[1px] inline-flex max-w-full items-center gap-1 rounded-md border border-violet/40 bg-violet/15 px-1.5 py-[1px] align-baseline font-medium leading-tight text-violet-soft transition hover:border-violet hover:bg-violet/25 disabled:cursor-default disabled:border-line disabled:bg-card disabled:text-dim disabled:line-through"
    >
      <Icon size={12} className="shrink-0 self-center" />
      <span className="truncate">{mention.label}</span>
    </button>
  )
}

/** Copy element links (possibly several, one per line) — paste into a comment to reference them. */
export function copyElementLinks(ids: string[]) {
  const st = useDocStore.getState()
  const doc = st.currentId
  if (!doc || !ids.length) return
  const base = location.origin + location.pathname
  const text = ids.map((node) => elementLink(base, { doc, node })).join('\n')
  navigator.clipboard.writeText(text).then(
    () => toast(ids.length > 1 ? `${ids.length} element links copied — paste into a comment` : 'Element link copied — paste into a comment', 'success'),
    () => toast('Copy failed', 'error'),
  )
}
