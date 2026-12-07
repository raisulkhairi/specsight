/** IPC between the terminal page and the main process. Shared by both sides; no runtime imports. */
export const CH = {
  start: 'term:start', restart: 'term:restart', write: 'term:write', resize: 'term:resize', toggle: 'term:toggle',
  width: 'term:width', link: 'term:link', data: 'term:data', exit: 'term:exit', state: 'term:state',
} as const

export type TerminalState = { open: boolean; width: number; project: string }
/** `error` is empty when the user cancelled a restart. */
export type StartResult = { ok: true } | { ok: false; error: string }

export type TerminalApi = {
  start(cols: number, rows: number): Promise<StartResult>
  restart(cols: number, rows: number): Promise<StartResult>
  write(data: string): void
  resize(cols: number, rows: number): void
  toggle(): void
  setWidth(width: number): void
  openLink(url: string): void
  onData(cb: (data: string) => void): void
  onExit(cb: (code: number) => void): void
  onState(cb: (s: TerminalState) => void): void
}
