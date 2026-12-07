/** Sizes of the terminal panel and the two views that share a project window. */
export const COLLAPSED = 36
export const DEFAULT_WIDTH = 480
export const MIN_WIDTH = 320
export const MAX_RATIO = 0.6

export type Rectangle = { x: number; y: number; width: number; height: number }

export function panelWidth(requested: number, windowWidth: number, open: boolean): number {
  if (!open) return COLLAPSED
  const wanted = Number.isFinite(requested) ? requested : DEFAULT_WIDTH
  return Math.round(Math.max(MIN_WIDTH, Math.min(wanted, windowWidth * MAX_RATIO)))
}

export function splitBounds(width: number, height: number, panel: number): { editor: Rectangle; terminal: Rectangle } {
  const left = Math.max(0, width - panel)
  return { editor: { x: 0, y: 0, width: left, height }, terminal: { x: left, y: 0, width: width - left, height } }
}
