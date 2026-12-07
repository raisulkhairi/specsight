/** One shell in a pseudo-terminal, for the terminal panel of a project window. */
import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { IPty } from 'node-pty'
import { isBusy } from './guard.ts'

export type Session = { write(data: string): void; resize(cols: number, rows: number): void; busy(): boolean; kill(): void }

type Options = {
  cwd: string
  env: NodeJS.ProcessEnv
  cols: number
  rows: number
  onData(data: string): void
  onExit(code: number): void
  /** replaceable in tests; node-pty is a native module and an optional dependency, so it is loaded only when needed */
  load?: () => typeof import('node-pty')
}

// `__filename` in the CommonJS bundle, `import.meta.url` under Vitest
const loadPty = () => createRequire(typeof __filename === 'string' ? __filename : import.meta.url)('node-pty') as typeof import('node-pty')

export function pickShell(env: NodeJS.ProcessEnv): string {
  return env.SHELL && existsSync(env.SHELL) ? env.SHELL : '/bin/bash'
}

/** Shorter than the time the app stays up after its last window closes. */
const KILL_AFTER_MS = 400

const size = (n: number) => (Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1)

export function startSession({ cwd, env, cols, rows, onData, onExit, load = loadPty }: Options): { session: Session } | { error: string } {
  try { if (!statSync(cwd).isDirectory()) throw new Error('not a folder') } catch { return { error: `The project folder is not available: ${cwd}` } }
  const shell = pickShell(env)
  let pty: IPty
  try {
    const clean = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && !k.startsWith('ELECTRON_'))) as Record<string, string>
    pty = load().spawn(shell, ['-l'], { name: 'xterm-256color', cwd, cols: size(cols), rows: size(rows), env: { ...clean, SHELL: shell } })
  } catch (err) {
    return { error: `Could not start the terminal (node-pty): ${(err as Error).message}` }
  }
  let alive = true
  let exited = false
  pty.onData(onData)
  pty.onExit(({ exitCode }) => { alive = false; exited = true; onExit(exitCode) })
  return {
    session: {
      write: (data) => { if (alive) pty.write(data) },
      resize: (c, r) => { if (alive) try { pty.resize(size(c), size(r)) } catch { /* the shell just exited */ } },
      busy: () => alive && isBusy(pty.process, shell),
      kill: () => {
        if (!alive) return
        alive = false
        try { pty.kill() } catch { /* already gone */ }
        // a shell can ignore the hang-up; one still running when the app exits makes node-pty abort the process
        setTimeout(() => { if (!exited) try { pty.kill('SIGKILL') } catch { /* already gone */ } }, KILL_AFTER_MS)
      },
    },
  }
}
