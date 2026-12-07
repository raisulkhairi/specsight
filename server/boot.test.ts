import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureDir, listenFree, parseArgs } from './boot.ts'

describe('parseArgs', () => {
  it('dir order: --dir, then SPECSIGHT_DIR, then <cwd>/.specsight; relative to cwd', () => {
    expect(parseArgs(['--dir', 'proj/.specsight'], { SPECSIGHT_DIR: '/x' }, '/home/a')).toEqual({ dir: '/home/a/proj/.specsight' })
    expect(parseArgs([], { SPECSIGHT_DIR: 'y/.specsight' }, '/home/a').dir).toBe('/home/a/y/.specsight')
    expect(parseArgs([], {}, '/home/a').dir).toBe('/home/a/.specsight')
    expect(parseArgs(['--dir=/abs/.specsight'], {}, '/home/a').dir).toBe('/abs/.specsight')
  })
})

describe('ensureDir', () => {
  let base: string
  afterEach(async () => { await rm(base, { recursive: true, force: true }) })
  it('creates the folder and a .gitignore with that ignores the history', async () => {
    base = await mkdtemp(join(tmpdir(), 'specsight-boot-'))
    const dir = join(base, 'proj/.specsight')
    await ensureDir(dir)
    expect(await readFile(join(dir, '.gitignore'), 'utf8')).toBe('.history/\n')
  })
  it('an existing .gitignore is not overwritten', async () => {
    base = await mkdtemp(join(tmpdir(), 'specsight-boot-'))
    await mkdir(join(base, '.specsight'))
    await writeFile(join(base, '.specsight/.gitignore'), 'mine\n')
    await ensureDir(join(base, '.specsight'))
    expect(await readFile(join(base, '.specsight/.gitignore'), 'utf8')).toBe('mine\n')
  })
})

describe('listenFree', () => {
  const servers: Server[] = []
  afterEach(async () => { await Promise.all(servers.splice(0).map((s) => new Promise((ok) => s.close(ok)))) })
  it('first port busy → start+1', async () => {
    const busy = createServer()
    await new Promise<void>((ok) => busy.listen(0, '127.0.0.1', ok))
    servers.push(busy)
    const start = (busy.address() as { port: number }).port
    const r = await listenFree(createServer(), start)
    servers.push(r.server)
    expect(r.port).toBe(start + 1)
    expect((r.server.address() as { address: string }).address).toBe('127.0.0.1')
  })
})
