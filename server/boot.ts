/** Server setup: the `--dir` argument, the `.specsight/` folder, and a free port. */
import type { Server } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export const DEFAULT_PORT = 8787
export const GITIGNORE = '.history/\n'

function flag(argv: string[], name: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}`) return argv[i + 1]
    if (argv[i].startsWith(`--${name}=`)) return argv[i].slice(name.length + 3)
  }
  return undefined
}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv, cwd: string): { dir: string } {
  return { dir: resolve(cwd, flag(argv, 'dir') ?? env.SPECSIGHT_DIR ?? '.specsight') }
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const gi = join(dir, '.gitignore')
  if (!existsSync(gi)) await writeFile(gi, GITIGNORE)
}

/** Listen on 127.0.0.1 starting at `start`; port in use → try the next one. */
export function listenFree(server: Server, start: number, tries = 20): Promise<{ server: Server; port: number }> {
  return new Promise((ok, fail) => {
    let port = start
    const attempt = () => {
      const onError = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && port < start + tries - 1) { port++; attempt() }
        else fail(err)
      }
      server.once('error', onError)
      server.listen(port, '127.0.0.1', () => { server.off('error', onError); ok({ server, port }) })
    }
    attempt()
  })
}
