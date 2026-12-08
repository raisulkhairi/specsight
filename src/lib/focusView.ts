/**
 * Camera for "go to this element": readable (at most zoom 1), the whole width in view. A node taller than the view
 * is shown from its top instead of being shrunk to fit, so a long API contract can still be read.
 */
type Rect = { x: number; y: number; width: number; height: number }
type Size = { width: number; height: number }

const MARGIN = 72

export function focusViewport(node: Rect, view: Size): { x: number; y: number; zoom: number } {
  const zoom = Math.min(1, (view.width - 2 * MARGIN) / node.width)
  const x = view.width / 2 - (node.x + node.width / 2) * zoom
  const fits = node.height * zoom <= view.height - 2 * MARGIN
  const y = fits ? view.height / 2 - (node.y + node.height / 2) * zoom : MARGIN - node.y * zoom
  return { x, y, zoom }
}
