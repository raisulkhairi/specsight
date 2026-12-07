/** Preload of the terminal view only. The editor view has no preload. */
import { contextBridge, ipcRenderer } from 'electron'
import { CH, type TerminalApi, type TerminalState } from './channels.ts'

const api: TerminalApi = {
  start: (cols, rows) => ipcRenderer.invoke(CH.start, cols, rows),
  restart: (cols, rows) => ipcRenderer.invoke(CH.restart, cols, rows),
  write: (data) => ipcRenderer.send(CH.write, data),
  resize: (cols, rows) => ipcRenderer.send(CH.resize, cols, rows),
  toggle: () => ipcRenderer.send(CH.toggle),
  setWidth: (width) => ipcRenderer.send(CH.width, width),
  openLink: (url) => ipcRenderer.send(CH.link, url),
  onData: (cb) => { ipcRenderer.on(CH.data, (_e, d: string) => cb(d)) },
  onExit: (cb) => { ipcRenderer.on(CH.exit, (_e, code: number) => cb(code)) },
  onState: (cb) => { ipcRenderer.on(CH.state, (_e, s: TerminalState) => cb(s)) },
}
contextBridge.exposeInMainWorld('specsightTerminal', api)
