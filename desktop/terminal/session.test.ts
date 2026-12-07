import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { pickShell, startSession, type Session } from './session.ts'

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'specsight-term-')))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const base = { cwd: dir, env: { ...process.env, SHELL: '/bin/bash' }, cols: 80, rows: 24, onData: () => {}, onExit: () => {} }
const started = (r: ReturnType<typeof startSession>): Session => { if ('error' in r) throw new Error(r.error); return r.session }

describe('pickShell', () => {
  it('uses bash when SHELL is unset', () => expect(pickShell({})).toBe('/bin/bash'))
  it('uses bash when SHELL does not exist', () => expect(pickShell({ SHELL: '/no/such/shell' })).toBe('/bin/bash'))
  it('uses SHELL when it exists', () => expect(pickShell({ SHELL: '/bin/sh' })).toBe('/bin/sh'))
})

describe('startSession', () => {
  it('reports a node-pty that cannot be loaded', () => {
    const r = startSession({ ...base, load: () => { throw new Error('boom') } })
    expect('error' in r && r.error).toContain('node-pty')
  })
  it('reports a project folder that no longer exists', () => {
    const r = startSession({ ...base, cwd: join(dir, 'gone') })
    expect('error' in r && r.error).toContain(join(dir, 'gone'))
  })
  it('runs a shell in the given folder and reports its exit', async () => {
    let out = ''
    const code = await new Promise<number>((done) => {
      started(startSession({ ...base, onData: (d) => { out += d }, onExit: done })).write('pwd; exit 0\r')
    })
    expect(out).toContain(dir)
    expect(code).toBe(0)
  })
  it('does not pass Electron variables to the shell', async () => {
    let out = ''
    await new Promise<number>((done) => {
      started(startSession({ ...base, env: { ...base.env, ELECTRON_RUN_AS_NODE: '1' }, onData: (d) => { out += d }, onExit: done }))
        .write('echo "[${ELECTRON_RUN_AS_NODE:-unset}]"; exit\r')
    })
    expect(out).toContain('[unset]')
  })
  it('tolerates a zero size and being killed twice', () => {
    const s = started(startSession({ ...base, cols: 0, rows: 0 }))
    expect(() => { s.resize(0, 0); s.kill(); s.kill(); s.write('x'); s.resize(10, 10) }).not.toThrow()
  })
  it('kills a shell that ignores the hang-up signal', async () => {
    let out = ''
    let session!: Session
    const exited = new Promise<number>((done) => {
      session = started(startSession({ ...base, onData: (d) => { out += d }, onExit: done }))
    })
    session.write("trap '' HUP; echo RE''ADY\r")
    while (!out.includes('READY')) await new Promise((r) => setTimeout(r, 50))
    session.kill()
    await exited
  }, 4000)
})
