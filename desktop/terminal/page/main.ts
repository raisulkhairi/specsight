import '@xterm/xterm/css/xterm.css'
import './style.css'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import type { StartResult, TerminalApi } from '../channels.ts'

declare global { interface Window { specsightTerminal: TerminalApi } }
const api = window.specsightTerminal
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const claude = $<HTMLButtonElement>('claude')

const term = new Terminal({
  fontFamily: '"JetBrains Mono", monospace', fontSize: 13, cursorBlink: true, scrollback: 5000,
  theme: { background: '#0b0f19', foreground: '#dfe2f1', cursor: '#d2bbff', selectionBackground: '#7c3aed66' },
  // hyperlinks embedded by programs (OSC 8) go through the same check as plain links
  linkHandler: { activate: (_e, uri) => api.openLink(uri) },
})
const fit = new FitAddon()
term.loadAddon(fit)
term.loadAddon(new WebLinksAddon((_e, uri) => api.openLink(uri)))

let started = false
let panelWidth = 0
let opened = false

/** "Run Claude" types into the shell, so it is only offered while nothing else has been typed. */
const touched = () => { claude.disabled = true }
term.onKey(touched)
term.onData((d) => api.write(d))
term.onResize(({ cols, rows }) => api.resize(cols, rows))

function report(r: StartResult) {
  if (r.ok) { claude.disabled = false; return }
  if (r.error) term.write(`\r\n\x1b[31m${r.error}\x1b[0m\r\n`)
}

function show(open: boolean) {
  $('strip').hidden = open
  $('panel').hidden = !open
  if (!open) return
  if (!opened) {
    opened = true
    term.open($('term'))
    $('term').addEventListener('paste', touched, true)
  }
  fit.fit()
  term.focus()
  if (!started) {
    started = true
    // measure with the right font before the shell gets its size
    void document.fonts.load('13px "JetBrains Mono"').then(() => { fit.fit(); return api.start(term.cols, term.rows) }).then(report)
  }
}

term.attachCustomKeyEventHandler((e) => {
  if (!e.ctrlKey || !e.shiftKey || (e.code !== 'KeyC' && e.code !== 'KeyV')) return true
  e.preventDefault()
  if (e.type !== 'keydown') return false
  if (e.code === 'KeyC') void navigator.clipboard.writeText(term.getSelection())
  else void navigator.clipboard.readText().then((text) => { touched(); term.paste(text) })
  return false
})

new ResizeObserver(() => { if (opened && !$('panel').hidden) fit.fit() }).observe($('term'))

api.onData((d) => term.write(d))
api.onExit((code) => { claude.disabled = true; term.write(`\r\n\x1b[2m[process exited with code ${code}]\x1b[0m\r\n`) })
api.onState(({ open, width, project }) => { panelWidth = width; $('project').textContent = project; show(open) })

$('open').addEventListener('click', () => api.toggle())
$('close').addEventListener('click', () => api.toggle())
claude.addEventListener('click', () => { touched(); api.write('claude\r'); term.focus() })
$('restart').addEventListener('click', () => {
  void api.restart(term.cols, term.rows).then((r) => { if (r.ok) term.reset(); report(r); term.focus() })
})

const grip = $('grip')
grip.addEventListener('pointerdown', (down) => {
  const from = down.screenX
  const width = panelWidth
  grip.setPointerCapture(down.pointerId)
  const move = (e: PointerEvent) => api.setWidth(width + from - e.screenX)
  grip.addEventListener('pointermove', move)
  grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true })
})
