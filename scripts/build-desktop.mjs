// Bundles the Electron app into dist-desktop/: main process, terminal preload and terminal page.
import { build } from 'esbuild'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
await rm('dist-desktop', { recursive: true, force: true })
await mkdir('dist-desktop/terminal', { recursive: true })

const node = { bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning', external: ['electron', 'node-pty'] }
await build({ ...node, entryPoints: ['desktop/main.ts'], outfile: 'dist-desktop/main.cjs', logOverride: { 'empty-import-meta': 'silent' } })
await build({ ...node, entryPoints: ['desktop/terminal/preload.ts'], outfile: 'dist-desktop/terminal/preload.cjs' })
await build({ bundle: true, platform: 'browser', format: 'iife', logLevel: 'warning', external: ['*.ttf'], entryPoints: { page: 'desktop/terminal/page/main.ts' }, outdir: 'dist-desktop/terminal' })

await copyFile('desktop/terminal/page/index.html', 'dist-desktop/terminal/index.html')
await copyFile('public/fonts/JetBrainsMono-Regular.ttf', 'dist-desktop/terminal/JetBrainsMono-Regular.ttf')
