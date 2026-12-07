/**
 * The terminal panel of a project window: its own view and local page, next to the editor view. Only this view has a
 * preload and IPC handlers, so nothing the editor renders can reach the shell.
 */
import { dialog, shell, WebContentsView, type BaseWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CH, type StartResult, type TerminalState } from './channels.ts'
import { isExternalLink } from './guard.ts'
import { DEFAULT_WIDTH, panelWidth, splitBounds } from './layout.ts'
import { startSession, type Session } from './session.ts'

export type TerminalPanel = { toggle(): void; busy(): boolean; dispose(): void }

export function attachTerminalPanel(win: BaseWindow, editor: WebContentsView, projectRoot: string, assets: string): TerminalPanel {
  const view = new WebContentsView({ webPreferences: { preload: join(assets, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
  const wc = view.webContents
  const pageUrl = pathToFileURL(join(assets, 'index.html')).href
  win.contentView.addChildView(view)
  view.setBackgroundColor('#0b0f19')

  let open = false
  let width = DEFAULT_WIDTH
  let session: Session | null = null
  let disposed = false

  const send = (channel: string, payload: unknown) => { if (!disposed && !wc.isDestroyed()) wc.send(channel, payload) }
  const currentWidth = () => panelWidth(width, win.getContentSize()[0], open)
  const layout = () => {
    const [w, h] = win.getContentSize()
    const bounds = splitBounds(w, h, currentWidth())
    editor.setBounds(bounds.editor)
    view.setBounds(bounds.terminal)
  }
  const sendState = () => send(CH.state, { open, width: currentWidth(), project: basename(projectRoot) } satisfies TerminalState)

  function toggle() {
    open = !open
    // while the terminal is open, Ctrl+W, Ctrl+R etc. belong to the shell, not to the app menu
    wc.setIgnoreMenuShortcuts(open)
    layout()
    sendState()
    if (open) wc.focus()
    else editor.webContents.focus()
  }

  function spawn(cols: number, rows: number): StartResult {
    session?.kill()
    session = null
    let mine: Session | null = null
    // output and exit of a replaced session are dropped
    const result = startSession({
      // SPECSIGHT_FOCUS_DIR turns on the Claude prompt hook in this terminal only
      cwd: projectRoot, env: { ...process.env, SPECSIGHT_FOCUS_DIR: join(projectRoot, '.specsight') }, cols, rows,
      onData: (data) => { if (session === mine) send(CH.data, data) },
      onExit: (code) => { if (session === mine) { session = null; send(CH.exit, code) } },
    })
    if ('error' in result) return { ok: false, error: result.error }
    mine = session = result.session
    return { ok: true }
  }

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent) => !!e.senderFrame && e.senderFrame.parent === null && e.senderFrame.url === pageUrl

  wc.ipc.handle(CH.start, (e, cols: number, rows: number): StartResult => {
    if (!trusted(e)) return { ok: false, error: '' }
    return session ? { ok: true } : spawn(cols, rows)
  })
  wc.ipc.handle(CH.restart, (e, cols: number, rows: number): StartResult => {
    if (!trusted(e)) return { ok: false, error: '' }
    if (session?.busy() && dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Restart anyway', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'A program is still running in the terminal.', detail: 'Restarting ends it.',
    }) !== 0) return { ok: false, error: '' }
    return spawn(cols, rows)
  })
  wc.ipc.on(CH.write, (e, data: unknown) => { if (trusted(e) && typeof data === 'string') session?.write(data) })
  wc.ipc.on(CH.resize, (e, cols: number, rows: number) => { if (trusted(e)) session?.resize(cols, rows) })
  wc.ipc.on(CH.toggle, (e) => { if (trusted(e)) toggle() })
  wc.ipc.on(CH.width, (e, wanted: number) => {
    if (!trusted(e) || !open) return
    width = panelWidth(wanted, win.getContentSize()[0], true)
    layout()
    sendState()
  })
  wc.ipc.on(CH.link, (e, url: unknown) => { if (trusted(e) && typeof url === 'string' && isExternalLink(url)) void shell.openExternal(url) })

  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && !input.shift && !input.alt && input.code === 'Backquote') { e.preventDefault(); toggle() }
  })
  wc.on('did-finish-load', sendState)
  win.on('resize', () => { layout(); sendState() })

  layout()
  void wc.loadURL(pageUrl)

  return {
    toggle,
    busy: () => session?.busy() ?? false,
    dispose() {
      disposed = true
      session?.kill()
      session = null
      // child views are not destroyed with a BaseWindow
      if (!wc.isDestroyed()) wc.close()
    },
  }
}
