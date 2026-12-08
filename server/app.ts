/** HTTP API for the `.specsight/` folder: file tree, file contents (version + 409), Explorer operations, images, and SSE. */
import express, { type NextFunction, type Request, type Response } from 'express'
import { CLIENT_HEADER, kindOf, type FileEvent } from '../shared/fileApi.ts'
import type { FileStore } from './files.ts'
import { isLocalRequest } from './local.ts'
import { writeSelection, type Selection } from './selection.ts'

export type ServerInfo = { dir: string; project: string; version: string }

const pathParam = (req: Request) => (typeof req.query.path === 'string' ? req.query.path : '')
/** the writing tab, so it can ignore the event about its own write */
const writer = (req: Request) => { const by = req.get(CLIENT_HEADER); return by ? { by } : {} }

export function createApp({ store, info }: { store: FileStore; info: ServerInfo }) {
  const app = express()
  const clients = new Set<Response>()
  const emit = (e: FileEvent) => { for (const c of clients) c.write(`data: ${JSON.stringify(e)}\n\n`) }

  app.use('/api', (req, res, next) => { if (isLocalRequest(req)) next(); else res.status(403).json({ error: 'Only accessible from localhost.' }) })

  app.get('/api/info', (_req, res) => { res.json(info) })
  app.get('/api/tree', async (_req, res) => { res.json(await store.tree()) })

  app.get('/api/file', async (req, res) => { res.json(await store.read(pathParam(req))) })
  app.put('/api/file', express.json({ limit: '10mb' }), async (req, res) => {
    const { content, baseVersion } = (req.body ?? {}) as { content?: unknown; baseVersion?: unknown }
    if (typeof content !== 'string' || (baseVersion !== null && typeof baseVersion !== 'string')) {
      res.status(400).json({ error: 'Body must be { content: string, baseVersion: string | null }.' })
      return
    }
    const path = pathParam(req)
    const r = await store.write(path, content, baseVersion)
    if ('conflict' in r) { res.status(409).json(r.conflict); return }
    // the watcher ignores the server's own writes → other tabs learn about it here
    emit({ type: baseVersion === null ? 'added' : 'changed', path, version: r.version, ...writer(req) })
    res.json(r)
  })
  app.delete('/api/file', async (req, res) => {
    const path = pathParam(req)
    const { folder } = await store.remove(path)
    if (!folder) emit({ type: 'removed', path, ...writer(req) })
    res.status(204).end()
  })

  app.post('/api/folder', express.json(), async (req, res) => {
    await store.mkdir(String(req.body?.path ?? ''))
    res.status(201).end()
  })
  app.post('/api/move', express.json(), async (req, res) => {
    const from = String(req.body?.from ?? ''), to = String(req.body?.to ?? '')
    const r = await store.move(from, to)
    emit({ type: 'renamed', from, to, rewritten: r.rewritten })
    res.json(r)
  })

  app.get('/api/assets/:name', async (req, res) => {
    const data = await store.readAsset(req.params.name)
    res.type(req.params.name)
    // svg from the project folder must not run scripts
    res.set({ 'Cache-Control': 'max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" })
    res.send(data)
  })
  app.put('/api/assets/:name', express.raw({ type: () => true, limit: '20mb' }), async (req, res) => {
    await store.putAsset(req.params.name, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))
    res.status(201).end()
  })

  app.put('/api/selection', express.json({ limit: '30mb' }), async (req, res) => {
    const { file, ids, borders } = (req.body ?? {}) as { file?: unknown; ids?: unknown; borders?: unknown }
    const isBorder = (b: unknown) => {
      const { id, png } = (b ?? {}) as { id?: unknown; png?: unknown }
      return typeof id === 'string' && (png === null || typeof png === 'string')
    }
    const inProject = (f: string) => kindOf(f) === 'canvas' && !f.startsWith('/') && !f.split(/[\\/]/).includes('..')
    if (!Array.isArray(ids) || !ids.every((i) => typeof i === 'string') || (file !== null && (typeof file !== 'string' || !inProject(file)))) {
      res.status(400).json({ error: 'Body must be { file: string | null, ids: string[] }, with file a canvas in this project.' })
      return
    }
    if (borders !== undefined && !(Array.isArray(borders) && borders.every(isBorder))) {
      res.status(400).json({ error: 'borders must be { id: string, png: string | null }[].' })
      return
    }
    await writeSelection(info.dir, file === null ? null : { file, ids, borders: borders as Selection['borders'] })
    res.status(204).end()
  })

  app.get('/api/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.write(': connected\n\n')
    clients.add(res)
    const ping = setInterval(() => res.write(': ping\n\n'), 20000)
    req.on('close', () => { clearInterval(ping); clients.delete(res) })
  })

  app.use('/api', (err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status ?? 500
    if (status === 500) console.error('[api]', err)
    res.status(status).json({ error: status === 500 ? 'An error occurred on the server.' : err.message })
  })

  return { app, emit }
}
