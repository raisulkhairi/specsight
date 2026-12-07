/**
 * Specsight desktop (Electron): runs the same file server as `server/index.ts` inside the main process
 * and shows the UI in a window. One window + one server per `.specsight/` folder.
 *
 *   npm run desktop                       # asks which project folder to open
 *   npm run desktop -- --dir <project>/.specsight
 */
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import express from 'express'
import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createFileStore } from '../server/files.ts'
import { createApp } from '../server/app.ts'
import { watchDir } from '../server/watch.ts'
import { ensureDir, listenFree, parseArgs, removeRuntime, writeRuntime, DEFAULT_PORT } from '../server/boot.ts'

const ROOT = app.getAppPath()
const DIST = join(ROOT, 'dist')
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }

const ICON = join(ROOT, 'build', 'icon.png')

/** Recently opened `.specsight/` folders, newest first, kept in the app's user-data folder. */
const RECENT_FILE = join(app.getPath('userData'), 'recent-projects.json')
const RECENT_MAX = 8
function loadRecent(): string[] {
  try {
    const list = JSON.parse(readFileSync(RECENT_FILE, 'utf8')) as unknown
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && existsSync(p)).slice(0, RECENT_MAX) : []
  } catch { return [] }
}
function rememberRecent(dir: string) {
  const list = [dir, ...loadRecent().filter((p) => p !== dir)].slice(0, RECENT_MAX)
  try { writeFileSync(RECENT_FILE, JSON.stringify(list, null, 2) + '\n') } catch { /* not critical */ }
  buildMenu()
}

type Project = { dir: string; port: number; windows: Set<BrowserWindow>; stop: () => void }
const projects = new Map<string, Project>()

async function startServer(dir: string): Promise<{ port: number; stop: () => void }> {
  await ensureDir(dir)
  const store = createFileStore(dir)
  const { app: web, emit } = createApp({ store, info: { dir, project: basename(dirname(dir)), version } })
  const stopWatch = await watchDir(store, emit)
  web.use(express.static(DIST))
  web.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(join(DIST, 'index.html')) : next()))
  const { server, port } = await listenFree(createServer(web), DEFAULT_PORT)
  await writeRuntime(dir, port)
  return {
    port,
    stop: () => { stopWatch(); removeRuntime(dir); server.closeAllConnections(); server.close() },
  }
}

async function openProject(dir: string): Promise<void> {
  let project = projects.get(dir)
  if (!project) {
    const s = await startServer(dir)
    project = { dir, port: s.port, windows: new Set(), stop: s.stop }
    projects.set(dir, project)
  }
  const { port } = project

  const win = new BrowserWindow({
    width: 1440, height: 900, icon: ICON, title: `Specsight — ${basename(dirname(dir))}`, backgroundColor: '#0b0d12',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  const proj = project
  proj.windows.add(win)
  win.on('closed', () => {
    proj.windows.delete(win)
    if (proj.windows.size === 0) { proj.stop(); projects.delete(dir) }
  })
  // links to other sites open in the system browser, not in this window
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`) && !url.startsWith(`http://localhost:${port}`)) { e.preventDefault(); void shell.openExternal(url) }
  })
  // the UI asks for confirmation on unload when it has unsaved edits (Workspace.tsx); Electron needs this handler to show it
  win.webContents.on('will-prevent-unload', (e) => {
    const stay = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Close anyway', 'Cancel'], defaultId: 1, cancelId: 1, message: 'You have unsaved edits.',
      detail: 'They were saved just now where possible. Close this window anyway?',
    }) === 1
    if (!stay) e.preventDefault()
  })
  await win.loadURL(`http://127.0.0.1:${port}/`)
  rememberRecent(dir)
}

/** `<project>/.specsight` from a folder picked in the dialog. */
async function pickProject(): Promise<string | null> {
  const r = await dialog.showOpenDialog({ title: 'Open project folder', properties: ['openDirectory', 'createDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  const picked = r.filePaths[0]
  return basename(picked) === '.specsight' ? picked : join(picked, '.specsight')
}

async function open(dir: string | null) {
  if (!dir) return
  try { await openProject(dir) } catch (err) { dialog.showErrorBox('Specsight', `Could not open ${dir}\n\n${(err as Error).message}`) }
}

function buildMenu() {
  const recent = loadRecent()
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: () => { void pickProject().then(open) } },
      { label: 'Open Recent', enabled: recent.length > 0, submenu: recent.map((dir) => ({ label: `${basename(dirname(dir))}  —  ${dirname(dir)}`, click: () => { void open(dir) } })) },
      { type: 'separator' },
      { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]))
}

app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => { for (const p of projects.values()) p.stop() })

void app.whenReady().then(async () => {
  if (!existsSync(DIST)) {
    dialog.showErrorBox('Specsight', 'The dist/ folder does not exist. Run `npm run build` first.')
    app.quit()
    return
  }
  buildMenu()
  const argv = process.argv.slice(app.isPackaged ? 1 : 2)
  const hasDir = argv.some((a) => a === '--dir' || a.startsWith('--dir=')) || !!process.env.SPECSIGHT_DIR
  // no argument: reopen the last project, or ask when there is none
  await open(hasDir ? parseArgs(argv, process.env, process.cwd()).dir : loadRecent()[0] ?? await pickProject())
  if (projects.size === 0) app.quit()
})
