import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFileStore } from './files.ts'
import { createApp } from './app.ts'
import { watchDir } from './watch.ts'
import type { FileEvent } from '../shared/fileApi.ts'

let root: string, url: string, server: Server, stopWatch: () => void
beforeEach(async () => {
  root = join(await mkdtemp(join(tmpdir(), 'specsight-app-')), '.specsight')
  await mkdir(root)
  const store = createFileStore(root)
  const { app, emit } = createApp({ store, info: { dir: root, project: 'demo', version: '0.0.0' } })
  stopWatch = await watchDir(store, emit)
  server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)) })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(async () => {
  stopWatch()
  await new Promise((ok) => { server.closeAllConnections(); server.close(ok) })
  await rm(join(root, '..'), { recursive: true, force: true })
})

const put = (path: string, content: string, baseVersion: string | null, client?: string) =>
  fetch(`${url}/api/file?path=${encodeURIComponent(path)}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...(client ? { 'x-specsight-client': client } : {}) }, body: JSON.stringify({ content, baseVersion }) })
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** Simple SSE reader: collects events into an array. */
async function listen() {
  const events: FileEvent[] = []
  const ctrl = new AbortController()
  const res = await fetch(`${url}/api/events`, { signal: ctrl.signal })
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        buf += dec.decode(value, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2)
          const data = chunk.split('\n').find((l) => l.startsWith('data: '))
          if (data) events.push(JSON.parse(data.slice(6)))
        }
      }
    } catch { /* aborted */ }
  })()
  return { events, close: () => ctrl.abort() }
}

/** GET with arbitrary Host/Origin headers (fetch does not allow changing Host). */
const rawGet = (path: string, headers: Record<string, string>) => new Promise<number>((ok, fail) => {
  const u = new URL(url + path)
  request({ host: u.hostname, port: u.port, path: u.pathname, headers }, (res) => { res.resume(); ok(res.statusCode!) }).on('error', fail).end()
})

describe('API file', () => {
  it('info', async () => {
    expect(await (await fetch(`${url}/api/info`)).json()).toEqual({ dir: root, project: 'demo', version: '0.0.0' })
  })
  it('PUT then GET; stale PUT → 409 with the latest content', async () => {
    const r1 = await put('a.md', 'one', null)
    expect(r1.status).toBe(200)
    const { version } = await r1.json() as { version: string }
    expect(await (await fetch(`${url}/api/file?path=a.md`)).json()).toEqual({ content: 'one', version })
    await put('a.md', 'two', version)
    const r3 = await put('a.md', 'three', version)
    expect(r3.status).toBe(409)
    expect(await r3.json()).toMatchObject({ content: 'two' })
  })
  it('GET a missing file → 404', async () => {
    expect((await fetch(`${url}/api/file?path=missing.md`)).status).toBe(404)
  })
  it('non-local host or origin → 403', async () => {
    expect(await rawGet('/api/tree', { host: 'evil.com' })).toBe(403)
    expect(await rawGet('/api/tree', { host: `127.0.0.1:${new URL(url).port}`, origin: 'https://evil.com' })).toBe(403)
    expect(await rawGet('/api/tree', { host: `localhost:${new URL(url).port}` })).toBe(200)
  })
  it('path traversal → 400', async () => {
    expect((await fetch(`${url}/api/file?path=${encodeURIComponent('../outside.md')}`)).status).toBe(400)
    expect((await put('../outside.md', 'x', null)).status).toBe(400)
  })
  it('tree, folder, delete', async () => {
    expect((await fetch(`${url}/api/folder`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 'flows' }) })).status).toBe(201)
    await put('flows/a.canvas.json', '{}', null)
    const tree = await (await fetch(`${url}/api/tree`)).json() as { path: string }[]
    expect(tree.map((e: { path: string }) => e.path)).toEqual(['flows', 'flows/a.canvas.json'])
    expect((await fetch(`${url}/api/file?path=flows`, { method: 'DELETE' })).status).toBe(204)
    expect(await (await fetch(`${url}/api/tree`)).json()).toEqual([])
  })
})

describe('SSE & watcher', () => {
  it('external changes trigger SSE changed + a backup; writes via the API are reported once, tagged with the writing tab', async () => {
    const { version } = await (await put('a.md', 'original', null)).json() as { version: string }
    const sse = await listen()
    await sleep(100)
    const r = await put('a.md', 'via api', version, 'tab-1')
    await sleep(400)
    expect(sse.events).toEqual([{ type: 'changed', path: 'a.md', version: ((await r.json()) as { version: string }).version, by: 'tab-1' }])
    sse.events.length = 0
    await writeFile(join(root, 'a.md'), 'from claude')
    await sleep(500)
    sse.close()
    expect(sse.events).toEqual([{ type: 'changed', path: 'a.md', version: expect.any(String) }])
    const hist = join(root, '.history/a.md')
    const backups = await Promise.all((await readdir(hist)).sort().map((f) => readFile(join(hist, f), 'utf8')))
    expect(backups).toEqual(['original', 'via api'])
  })
  it('file created & deleted via the API → added / removed for other tabs (the watcher ignores the server\'s own writes)', async () => {
    const sse = await listen()
    await sleep(100)
    await put('b.md', 'x', null, 'tab-1')
    await sleep(300)
    await fetch(`${url}/api/file?path=b.md`, { method: 'DELETE', headers: { 'x-specsight-client': 'tab-1' } })
    await sleep(400)
    sse.close()
    expect(sse.events).toEqual([
      { type: 'added', path: 'b.md', version: expect.any(String), by: 'tab-1' },
      { type: 'removed', path: 'b.md', by: 'tab-1' },
    ])
  })
  it('PUT into the top-level assets folder → 400', async () => {
    expect((await put('assets/x.md', 'x', null)).status).toBe(400)
  })
  it('file created & deleted externally → added / removed', async () => {
    const sse = await listen()
    await sleep(100)
    await writeFile(join(root, 'b.canvas.json'), '{}')
    await sleep(400)
    await rm(join(root, 'b.canvas.json'))
    await sleep(400)
    sse.close()
    expect(sse.events.map((e) => [e.type, 'path' in e ? e.path : ''])).toEqual([['added', 'b.canvas.json'], ['removed', 'b.canvas.json']])
  })
  it('new folder with a file created externally (mkdir -p then write) → added for both, then the file change is detected', async () => {
    const sse = await listen()
    await sleep(100)
    await mkdir(join(root, 'flows/auth'), { recursive: true })
    await writeFile(join(root, 'flows/auth/login.canvas.json'), '{}')
    await sleep(500)
    await writeFile(join(root, 'flows/auth/login.canvas.json'), '{"nodes":[]}')
    await sleep(500)
    sse.close()
    const seen = sse.events.map((e) => [e.type, 'path' in e ? e.path : ''])
    expect(seen).toContainEqual(['added', 'flows'])
    expect(seen).toContainEqual(['added', 'flows/auth/login.canvas.json'])
    expect(seen.at(-1)).toEqual(['changed', 'flows/auth/login.canvas.json'])
  })
  it('move emits renamed with the rewritten list', async () => {
    await put('flows/a.canvas.json', '{}', null)
    await put('prd.md', '```embed\ndoc: flows/a.canvas.json\n```\n', null)
    const sse = await listen()
    await sleep(100)
    const r = await fetch(`${url}/api/move`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from: 'flows', to: 'flowsets' }) })
    expect(await r.json()).toEqual({ rewritten: ['prd.md'] })
    await sleep(400)
    sse.close()
    expect(sse.events).toContainEqual({ type: 'renamed', from: 'flows', to: 'flowsets', rewritten: ['prd.md'] })
  })
})

describe('assets', () => {
  it('PUT then GET returns the same bytes; invalid name → 400', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    expect((await fetch(`${url}/api/assets/img_x.png`, { method: 'PUT', body: bytes, headers: { 'content-type': 'image/png' } })).status).toBe(201)
    const got = await fetch(`${url}/api/assets/img_x.png`)
    expect(got.headers.get('content-type')).toContain('image/png')
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes)
    expect((await fetch(`${url}/api/assets/evil.exe`, { method: 'PUT', body: bytes })).status).toBe(400)
  })
})

describe('editor selection', () => {
  const select = (body: unknown) => fetch(`${url}/api/selection`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const saved = () => readFile(join(root, '.history/selection.json'), 'utf8').then(JSON.parse, () => null)

  it('records and clears it', async () => {
    expect((await select({ file: 'flows/a.canvas.json', ids: ['n1'] })).status).toBe(204)
    expect(await saved()).toEqual({ file: 'flows/a.canvas.json', ids: ['n1'] })
    expect((await select({ file: null, ids: [] })).status).toBe(204)
    expect(await saved()).toBeNull()
  })

  it('saves the picture inside each border and removes it afterwards', async () => {
    const png = Buffer.from('crop').toString('base64')
    expect((await select({ file: 'a.canvas.json', ids: ['i', 'j'], borders: [{ id: 'i', png }, { id: 'j', png: null }] })).status).toBe(204)
    const { borders } = await saved()
    expect(borders).toEqual([{ id: 'i', crop: expect.stringMatching(/^[a-f0-9]+\.png$/) }, { id: 'j', crop: null }])
    const crop = join(root, '.history/.crops', borders[0].crop)
    expect(await readFile(crop, 'utf8')).toBe('crop')
    await select({ file: null, ids: [] })
    await expect(readFile(crop)).rejects.toThrow()
  })

  it('refuses malformed borders', async () => {
    expect((await select({ file: 'a.canvas.json', ids: ['i'], borders: [{ id: 'i', png: 3 }] })).status).toBe(400)
    expect((await select({ file: 'a.canvas.json', ids: ['i'], borders: 'x' })).status).toBe(400)
  })

  it.each([
    { file: '../x.canvas.json', ids: ['a'] },
    { file: '/etc/x.canvas.json', ids: ['a'] },
    { file: 'a.md', ids: ['a'] },
    { file: 'a.canvas.json', ids: 'a' },
  ])('refuses %o', async (body) => {
    expect((await select(body)).status).toBe(400)
    expect(await saved()).toBeNull()
  })
})
