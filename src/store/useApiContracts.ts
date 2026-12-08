import { useEffect, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { listContracts, type ContractItem } from '../lib/apiCall'
import type { AppNode } from '../types'
import { useDocStore } from './useDocStore'
import { useFiles } from './useFiles'

/** Every API contract in the project: the open file from the editor, the others from the file cache (loaded on demand). */
export function useApiContracts(): { items: ContractItem[]; loading: boolean } {
  const paths = useFiles(useShallow((s) => s.tree.filter((e) => e.kind === 'canvas').map((e) => e.path)))
  const canvases = useFiles((s) => s.canvases)
  const openId = useDocStore((s) => (s.status === 'ready' ? s.currentId : null))
  const openNodes = useDocStore((s) => s.nodes)
  useEffect(() => {
    for (const p of paths) if (p !== openId && !canvases[p]) void useFiles.getState().loadCanvas(p)
  }, [paths, openId, canvases])
  return useMemo(() => {
    const files: { path: string; nodes: AppNode[] }[] = []
    let loading = false
    for (const path of paths) {
      if (path === openId) { files.push({ path, nodes: openNodes }); continue }
      const c = canvases[path]
      if (!c) loading = true
      else if (!('error' in c)) files.push({ path, nodes: c.nodes })
    }
    return { items: listContracts(files), loading }
  }, [paths, canvases, openId, openNodes])
}
