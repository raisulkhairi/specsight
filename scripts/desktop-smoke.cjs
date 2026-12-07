// `node scripts/desktop-smoke.cjs` (after `npm run build && npm run build:desktop`): drives the real Electron app.
// Native dialogs are answered automatically: 0 = close/restart anyway, 1 = cancel.
// Nothing appears on screen: Electron runs headless and is not given the desktop's display.
const { join } = require('node:path')
const fs = require('node:fs')
const ROOT = join(__dirname, '..')

if (!process.versions.electron) runAll()
else harness()

function runAll() {
  const { spawnSync } = require('node:child_process')
  const os = require('node:os')
  const electron = require('electron')
  const scenarios = [
    { name: 'basic' },
    { name: 'busy-cancel', busy: 1 },
    { name: 'save-cancel', unsaved: 1 },
    { name: 'save-close', unsaved: 0, saved: true },
    { name: 'close-while-streaming', busy: 0 },
    { name: 'close-with-hangup-ignored' },
  ]
  let failed = 0
  const report = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`) }
  for (const s of scenarios) {
    const tmp = fs.mkdtempSync(join(os.tmpdir(), 'specsight-smoke-'))
    const project = join(fs.realpathSync(tmp), 'proj')
    fs.mkdirSync(join(project, '.specsight'), { recursive: true })
    for (const f of ['first.md', 'second doc.md']) fs.writeFileSync(join(project, '.specsight', f), `# ${f}\n`)
    const env = { ...process.env, XDG_CONFIG_HOME: join(tmp, 'cfg'), SMOKE: s.name, SMOKE_PROJECT: project, ANSWER_BUSY: String(s.busy ?? 1), ANSWER_UNSAVED: String(s.unsaved ?? 1) }
    delete env.DISPLAY
    delete env.WAYLAND_DISPLAY
    const r = spawnSync(electron, ['--ozone-platform=headless', __filename, '--dir', join(project, '.specsight'), '--file=first.md'], { env, encoding: 'utf8', timeout: 45000 })
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('CHECK '))
    for (const l of lines) { const [, ok, ...rest] = l.split(' '); report(ok === 'ok', `${s.name}: ${rest.join(' ')}`) }
    if (!lines.length && !s.saved) report(false, `${s.name}: no checks ran`)
    report(r.status === 0, `${s.name}: app exited cleanly (status ${r.status}${r.signal ? `, ${r.signal}` : ''})`)
    report(!/Uncaught|Object has been destroyed/i.test(r.stdout + r.stderr), `${s.name}: no uncaught exception`)
    if (s.saved) report(fs.existsSync(join(project, '.specsight', 'saved.md')), `${s.name}: unsaved edit was written`)
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  process.exit(failed ? 1 : 0)
}

function harness() {
  const { app, dialog, BaseWindow } = require('electron')
  app.getAppPath = () => ROOT
  const check = (ok, text) => console.log(`CHECK ${ok ? 'ok' : 'no'} ${text}`)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const dialogs = []
  dialog.showMessageBoxSync = (_win, o) => {
    dialogs.push(o.message)
    if (/unsaved/i.test(o.message)) { const end = Date.now() + 1500; while (Date.now() < end); return Number(process.env.ANSWER_UNSAVED) }
    return Number(process.env.ANSWER_BUSY)
  }
  process.on('uncaughtException', (err) => { console.log(`Uncaught ${err.stack}`); app.exit(1) })

  const loaded = []
  app.on('web-contents-created', (_e, wc) => {
    wc.once('did-finish-load', () => { loaded.push(wc); if (loaded.length === 2) void run().catch((err) => { check(false, err.message); app.exit(1) }) })
  })
  setTimeout(() => { check(false, 'timed out'); app.exit(1) }, 35000)

  const quitForReal = () => { process.env.ANSWER_BUSY = '0'; process.env.ANSWER_UNSAVED = '0'; app.quit() }

  async function run() {
    const term = loaded.find((w) => w.getURL().startsWith('file:'))
    const editor = loaded.find((w) => w.getURL().startsWith('http:'))
    const win = BaseWindow.getAllWindows()[0]
    const js = (wc, code) => wc.executeJavaScript(code, true)
    const output = () => js(term, 'window.__out')
    const until = async (re, ms = 8000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const m = (await output()).match(re); if (m) return m }
      return null
    }
    const type = (text) => js(term, `specsightTerminal.write(${JSON.stringify(text)})`)
    // a headless window starts out 1×1
    win.setContentSize(1440, 900)
    await sleep(300)
    await js(term, `window.__out = ''; specsightTerminal.onData((d) => { window.__out += d })`)
    await js(term, 'specsightTerminal.toggle()')
    await sleep(1500)
    const scenario = process.env.SMOKE

    if (scenario === 'basic') {
      check((await js(editor, 'typeof window.specsightTerminal')) === 'undefined', 'editor has no terminal API')
      await type('echo "CWD=$(pwd) PID=$$"\r')
      const m = await until(/CWD=(\/\S+) PID=(\d+)/)
      check(m?.[1] === process.env.SMOKE_PROJECT, `shell starts in the project folder (${m?.[1]})`)
      check((await js(editor, 'location.hash')) === '#/f/first.md', '--file opens that file')
      app.emit('second-instance', {}, [`--dir=${join(process.env.SMOKE_PROJECT, '.specsight')}`, '--file=second doc.md'], process.cwd())
      await sleep(500)
      check((await js(editor, 'location.hash')) === '#/f/second%20doc.md' && BaseWindow.getAllWindows().length === 1, 'second launch shows the file in the same window')
      const [width] = win.getContentSize()
      const inner = await js(editor, 'innerWidth'), panelInner = await js(term, 'innerWidth')
      check(panelInner >= 320 && Math.abs(inner + panelInner - width) <= 2, `editor shrinks beside the panel (window ${width}, editor ${inner}, terminal ${panelInner})`)
      win.close()
      await sleep(500)
      let alive = true
      try { process.kill(Number(m?.[2]), 0) } catch { alive = false }
      check(!alive, 'shell dies when the window closes')
    } else if (scenario === 'busy-cancel') {
      await type('sleep 60\r')
      await sleep(700)
      win.close()
      await sleep(1500)
      check(dialogs.length === 1, 'asks before closing a running program')
      check(!win.isDestroyed() && !editor.isDestroyed(), 'Cancel keeps the window')
      quitForReal()
    } else if (scenario.startsWith('save-')) {
      await js(editor, `addEventListener('beforeunload', (e) => {
        fetch('/api/file?path=saved.md', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'edit', baseVersion: null }) })
        e.preventDefault()
      })`)
      app.quit()
      if (scenario === 'save-cancel') {
        await sleep(3500)
        check(dialogs.some((d) => /unsaved/i.test(d)), 'asks about unsaved edits')
        check(await js(editor, `fetch('/api/info', { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)`), 'server still up after Cancel')
        check(fs.existsSync(join(process.env.SMOKE_PROJECT, '.specsight', 'saved.md')), 'edit written after Cancel')
        quitForReal()
      }
    } else if (scenario === 'close-with-hangup-ignored') {
      await type("trap '' HUP; echo RE''ADY\r")
      check(!!(await until(/READY/)), 'shell ignores hang-up')
      win.close()
    } else {
      await type('yes\r')
      await sleep(700)
      check(true, 'closing while output streams')
      win.close()
    }
  }

  require(join(ROOT, 'dist-desktop', 'main.cjs'))
}
