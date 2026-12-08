/** Specsight server API client (see server/app.ts). All paths are relative to `.specsight/`. */
import { CLIENT_HEADER, type FileEvent, type TreeEntry } from '../../shared/fileApi'

export type ServerInfo = { dir: string; project: string; version: string }

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

const q = (path: string) => `?path=${encodeURIComponent(path)}`
/** id of this browser tab: sent with writes so the server's event about them can be recognized and skipped here */
export const CLIENT_ID = crypto.randomUUID()
const JSON_HEADERS = { 'content-type': 'application/json' }
const WRITE_HEADERS = { ...JSON_HEADERS, [CLIENT_HEADER]: CLIENT_ID }

async function ok(res: Response): Promise<Response> {
  if (res.ok) return res
  let msg = `Request failed (${res.status})`
  try { msg = ((await res.json()) as { error?: string }).error ?? msg } catch { /* not JSON */ }
  throw new ApiError(msg, res.status)
}
const json = async <T,>(p: Promise<Response>): Promise<T> => (await ok(await p)).json() as Promise<T>

export const getInfo = () => json<ServerInfo>(fetch('/api/info'))
export const getTree = () => json<TreeEntry[]>(fetch('/api/tree'))
export const readFile = (path: string) => json<{ content: string; version: string }>(fetch(`/api/file${q(path)}`))

export async function writeFile(path: string, content: string, baseVersion: string | null): Promise<{ ok: true; version: string } | { ok: false; content: string | null; version: string | null }> {
  const res = await fetch(`/api/file${q(path)}`, { method: 'PUT', headers: WRITE_HEADERS, body: JSON.stringify({ content, baseVersion }) })
  if (res.status === 409) return { ok: false, ...((await res.json()) as { content: string | null; version: string | null }) }
  return { ok: true, ...((await (await ok(res)).json()) as { version: string }) }
}

export const removePath = async (path: string) => { await ok(await fetch(`/api/file${q(path)}`, { method: 'DELETE', headers: { [CLIENT_HEADER]: CLIENT_ID } })) }
export const makeFolder = async (path: string) => { await ok(await fetch('/api/folder', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path }) })) }
export const movePath = (from: string, to: string) => json<{ rewritten: string[] }>(fetch('/api/move', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ from, to }) }))

export const assetUrl = (name: string) => `/api/assets/${encodeURIComponent(name)}`
export const putAsset = async (name: string, blob: Blob) => { await ok(await fetch(assetUrl(name), { method: 'PUT', body: blob, headers: { 'content-type': blob.type || 'application/octet-stream' } })) }

/** The canvas selection, for Claude's prompt hook. Losing one is harmless, so errors are ignored. */
export const putSelection = async (file: string | null, ids: string[], borders?: { id: string; png: string | null }[]) => {
  await fetch('/api/selection', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ file, ids, borders }) }).catch(() => {})
}

/** File change events (SSE). `onReconnect` is called when the connection recovers, so the caller can resync its state. */
export function subscribe(onEvent: (e: FileEvent) => void, onReconnect?: () => void): () => void {
  const es = new EventSource('/api/events')
  let lost = false
  es.onmessage = (m) => {
    let e: FileEvent
    try { e = JSON.parse(m.data) as FileEvent } catch { return /* ignore malformed events */ }
    // this tab's own write/delete: its state is already up to date
    if ('by' in e && e.by === CLIENT_ID) return
    onEvent(e)
  }
  es.onerror = () => { lost = true }
  es.onopen = () => { if (lost) { lost = false; onReconnect?.() } }
  return () => es.close()
}
