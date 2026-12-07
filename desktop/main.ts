/**
 * Specsight desktop (Electron): runs the file server (`server/`) inside the main process and shows the UI in a
 * window. One window + one server per `.specsight/` folder.
 *
 *   npm run desktop                       # opens a blank project; others via File > Open Project / Open Recent
 *   npm run desktop -- --dir <project>/.specsight [--file=<path inside .specsight>]
 */
import { app, BaseWindow, dialog, Menu, shell, WebContentsView } from 'electron'
import express from 'express'
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { createFileStore } from '../server/files.ts'
import { createApp } from '../server/app.ts'
import { watchDir } from '../server/watch.ts'
import { clearSelection } from '../server/selection.ts'
import { filePathToHash } from '../shared/refs.ts'
import { attachTerminalPanel, type TerminalPanel } from './terminal/panel.ts'
import { ensureDir, listenFree, parseArgs, DEFAULT_PORT } from '../server/boot.ts'

const ROOT = app.getAppPath()
const DIST = join(ROOT, 'dist')
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }

const ICON = join(ROOT, 'build', 'icon.png')
/**
 * How long a server stays up after its last window closes. The UI saves on unload, and the unsaved-edits dialog blocks
 * this process (and so the server) while it is open: those save requests are only handled afterwards.
 */
const FLUSH_MS = 1000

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

/** What a launch without a project shows. Kept between launches, so nothing drawn in it is lost. */
const BLANK_DIR = join(app.getPath('userData'), 'Untitled', '.specsight')

type Project = { dir: string; port: number; windows: Set<BaseWindow>; stop: () => void }
const projects = new Map<string, Project>()
/** What each window shows, for the menu. */
const views = new Map<BaseWindow, { editor: WebContentsView; panel: TerminalPanel }>()

async function startServer(dir: string): Promise<{ port: number; stop: () => void }> {
  await ensureDir(dir)
  // left over from a run that did not close cleanly
  clearSelection(dir)
  const store = createFileStore(dir)
  const { app: web, emit } = createApp({ store, info: { dir, project: basename(dirname(dir)), version } })
  const stopWatch = await watchDir(store, emit)
  web.use(express.static(DIST))
  web.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(join(DIST, 'index.html')) : next()))
  const { server, port } = await listenFree(createServer(web), DEFAULT_PORT)
  return {
    port,
    stop: () => { stopWatch(); server.closeAllConnections(); server.close(); clearSelection(dir) },
  }
}

/** Show the project's window (opening it first if needed), on `file` when given (a path inside `.specsight/`). */
async function openProject(dir: string, file?: string | null): Promise<void> {
  let project = projects.get(dir)
  const shown = project && [...project.windows][0]
  if (shown) {
    if (shown.isMinimized()) shown.restore()
    shown.focus()
    if (file) await views.get(shown)?.editor.webContents.executeJavaScript(`location.hash = ${JSON.stringify(filePathToHash(file))}`)
    return
  }
  if (!project) {
    const s = await startServer(dir)
    project = { dir, port: s.port, windows: new Set(), stop: s.stop }
    projects.set(dir, project)
  }
  const { port } = project

  const win = new BaseWindow({ width: 1440, height: 900, icon: ICON, title: `Specsight — ${basename(dirname(dir))}`, backgroundColor: '#0b0d12' })
  // two views side by side: the editor (no preload) and the terminal panel
  const editor = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } })
  win.contentView.addChildView(editor)
  const panel = attachTerminalPanel(win, editor, dirname(dir), join(ROOT, 'dist-desktop', 'terminal'))
  views.set(win, { editor, panel })
  const proj = project
  proj.windows.add(win)
  win.on('closed', () => {
    proj.windows.delete(win)
    views.delete(win)
    if (proj.windows.size > 0) return
    setTimeout(() => {
      if (proj.windows.size === 0 && projects.get(dir) === proj) { proj.stop(); projects.delete(dir) }
    }, FLUSH_MS)
  })
  // links to other sites open in the system browser, not in this window
  editor.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' } })
  editor.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`) && !url.startsWith(`http://localhost:${port}`)) { e.preventDefault(); void shell.openExternal(url) }
  })
  // the UI asks for confirmation on unload when it has unsaved edits (Workspace.tsx); Electron needs this handler to show it
  editor.webContents.on('will-prevent-unload', (e) => {
    const stay = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Close anyway', 'Cancel'], defaultId: 1, cancelId: 1, message: 'You have unsaved edits.',
      detail: 'They were saved just now where possible. Close this window anyway?',
    }) === 1
    if (!stay) e.preventDefault()
  })
  // a BaseWindow does not run its views' `beforeunload`: close the editor first, and the window once it is gone
  let approved = false
  win.on('close', (e) => {
    if (approved) return
    e.preventDefault()
    if (panel.busy() && dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Close anyway', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'A program is still running in the terminal.', detail: 'Closing this window ends it.',
    }) !== 0) return
    editor.webContents.close({ waitForBeforeUnload: true })
  })
  editor.webContents.once('destroyed', () => {
    approved = true
    panel.dispose()
    if (!win.isDestroyed()) win.destroy()
  })
  await editor.webContents.loadURL(`http://127.0.0.1:${port}/${file ? filePathToHash(file) : ''}`)
  editor.webContents.focus()
  rememberRecent(dir)
}

/** `<project>/.specsight` from a folder picked in the dialog. */
async function pickProject(): Promise<string | null> {
  const r = await dialog.showOpenDialog({ title: 'Open project folder', properties: ['openDirectory', 'createDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  const picked = r.filePaths[0]
  return basename(picked) === '.specsight' ? picked : join(picked, '.specsight')
}

async function open(dir: string | null, file?: string | null) {
  if (!dir) return
  try { await openProject(dir, file) } catch (err) { dialog.showErrorBox('Specsight', `Could not open ${dir}\n\n${(err as Error).message}`) }
}

function buildMenu() {
  const recent = loadRecent()
  const current = () => { const win = BaseWindow.getFocusedWindow(); return win ? views.get(win) : undefined }
  const zoom = (step: number | null) => { const wc = current()?.editor.webContents; if (wc) wc.setZoomLevel(step === null ? 0 : wc.getZoomLevel() + step) }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: () => { void pickProject().then(open) } },
      { label: 'Open Recent', enabled: recent.length > 0, submenu: recent.map((dir) => ({ label: `${basename(dirname(dir))}  —  ${dirname(dir)}`, click: () => { void open(dir) } })) },
      { type: 'separator' },
      { role: 'quit' },
    ] },
    { role: 'editMenu' },
    // the `viewMenu` role only works with a BrowserWindow
    { label: 'View', submenu: [
      { label: 'Terminal', accelerator: 'CmdOrCtrl+`', click: () => current()?.panel.toggle() },
      { type: 'separator' },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => current()?.editor.webContents.reload() },
      { label: 'Developer Tools', accelerator: 'CmdOrCtrl+Shift+I', click: () => current()?.editor.webContents.toggleDevTools() },
      { type: 'separator' },
      { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => zoom(null) },
      { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => zoom(0.5) },
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.5) },
    ] },
    { role: 'windowMenu' },
  ]))
}

/** `--file=<path inside .specsight>` or the link's `file` parameter. */
function fileFromArgs(argv: string[]): string | null {
  const link = argv.find((a) => a.startsWith('specsight://'))
  if (link) { try { return new URL(link).searchParams.get('file') } catch { return null } }
  return argv.find((a) => a.startsWith('--file='))?.slice('--file='.length) || null
}

/**
 * `--dir <path>` or `specsight://open?dir=<path>` from a second launch. Only existing `.specsight` folders.
 * Chromium reorders a second launch's argv (switches first, then positional args), so `--dir` can be separated from its
 * value: accept `--dir=<path>` and any positional argument that is a `.specsight` folder.
 */
function dirFromArgs(argv: string[], cwd = process.cwd()): string | null {
  let dir: string | null = null
  const link = argv.find((a) => a.startsWith('specsight://'))
  if (link) { try { dir = new URL(link).searchParams.get('dir') } catch { /* malformed link */ } }
  else {
    const eq = argv.find((a) => a.startsWith('--dir='))
    dir = eq ? eq.slice('--dir='.length) : argv.find((a) => !a.startsWith('-') && basename(a) === '.specsight') ?? null
  }
  if (!dir) return null
  const abs = resolve(cwd, dir)
  if (basename(abs) !== '.specsight') return null
  try { return statSync(abs).isDirectory() ? abs : null } catch { return null }
}

function focusAny() {
  const win = BaseWindow.getAllWindows()[0]
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
if (app.isPackaged) app.setAsDefaultProtocolClient('specsight')
app.on('second-instance', (_e, argv, cwd) => {
  const dir = dirFromArgs(argv, cwd)
  if (dir) void open(dir, fileFromArgs(argv))
  else focusAny()
})
// macOS delivers links here, not via argv
app.on('open-url', (e, url) => { e.preventDefault(); const dir = dirFromArgs([url]); if (dir) void open(dir, fileFromArgs([url])) })

app.on('window-all-closed', () => app.quit())
// `will-quit`, not `before-quit`: it fires only once every window has really closed (the user can still cancel before that)
app.on('will-quit', (e) => {
  e.preventDefault()
  setTimeout(() => { for (const p of projects.values()) p.stop(); app.exit(0) }, FLUSH_MS)
})

void app.whenReady().then(async () => {
  if (!gotLock) return
  if (!existsSync(DIST)) {
    dialog.showErrorBox('Specsight', 'The dist/ folder does not exist. Run `npm run desktop`, which builds it first.')
    app.quit()
    return
  }
  buildMenu()
  const argv = process.argv.slice(app.isPackaged ? 1 : 2)
  const hasDir = argv.some((a) => a === '--dir' || a.startsWith('--dir=')) || !!process.env.SPECSIGHT_DIR
  // no argument: the blank project
  const linked = dirFromArgs(argv.filter((a) => a.startsWith('specsight://')))
  await open(linked ?? (hasDir ? parseArgs(argv, process.env, process.cwd()).dir : BLANK_DIR), fileFromArgs(argv))
  if (projects.size === 0) app.quit()
})
