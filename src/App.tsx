import { useCallback, useEffect, useState } from 'react'
import { Workspace } from './pages/Workspace'
import { Toaster } from './components/Toast'
import { DialogHost } from './components/Dialog'
import { splitHash } from './lib/elementLink'
import { useFocusRequest } from './lib/embedContext'
import { filePathToHash, hashToFilePath } from '../shared/refs'
import { useFiles } from './store/useFiles'

/** `#/f/<path>[?node=<id>]`; empty = the most recent file in the project */
const parseHash = (): string | null => {
  // element link `…?node=<id>`: ask the Editor to highlight the element, then drop the query from the URL
  const { path, node } = splitHash(location.hash)
  const file = hashToFilePath(path)
  if (node) {
    useFocusRequest.setState({ nodeId: node, doc: file })
    history.replaceState(null, '', path || '#')
  }
  return file
}

export default function App() {
  const [path, setPath] = useState<string | null>(parseHash)

  useEffect(() => { void useFiles.getState().load() }, [])
  useEffect(() => {
    const onHash = () => setPath(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const open = useCallback((next: string | null, replace = false) => {
    const hash = next ? filePathToHash(next) : '#'
    // automatic selection does not add to the back history
    if (replace) { history.replaceState(null, '', hash); setPath(next) }
    else location.hash = hash
  }, [])

  return (
    <>
      <Workspace path={path} onOpen={open} />
      <Toaster />
      <DialogHost />
    </>
  )
}
