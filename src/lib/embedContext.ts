import { createContext } from 'react'
import { create } from 'zustand'

/** Opens an Editor file from an embed in a Doc (provided by ProjectPage). */
export const EmbedNav = createContext<((docId: string, nodeId?: string) => void) | null>(null)

/**
 * Request to focus a node when the Editor opens (embed "Open in Editor", element link, comment, API call ↗).
 * `doc` = the file it belongs to: only that file's canvas may take it, not the one still open while switching.
 */
export const useFocusRequest = create<{ nodeId: string | null; doc: string | null }>(() => ({ nodeId: null, doc: null }))
