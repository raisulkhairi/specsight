/**
 * A border drawn on an image: Claude is only given what is inside it. Stored as fractions of the image
 * (`data.border`), so it survives resizing the node.
 */
export type Border = { x: number; y: number; w: number; h: number }
type Size = { width: number; height: number }
type Point = { x: number; y: number }

/** Smallest drag, in screen pixels, that counts as a border. */
const MIN_DRAG = 6

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const round = (v: number) => Math.round(v * 10000) / 10000

/** A valid border within the image, or null (files may be written by hand). */
export function cleanBorder(value: unknown): Border | null {
  const b = value as Border | null | undefined
  if (!b || ![b.x, b.y, b.w, b.h].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  const x = round(clamp(b.x)), y = round(clamp(b.y))
  const w = round(clamp(b.x + b.w) - x), h = round(clamp(b.y + b.h) - y)
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

/** Where the whole image lies relative to the node box: the node shows it with `object-cover`. */
function shown(box: Size, image: Size) {
  const scale = Math.max(box.width / image.width, box.height / image.height)
  const width = image.width * scale, height = image.height * scale
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height }
}

/** The border for a drag between two points of the node box; null if too small to be meant. */
export function borderFromDrag(a: Point, b: Point, box: Size, image: Size): Border | null {
  const inBox = (v: number, max: number) => Math.min(max, Math.max(0, v))
  const x1 = inBox(Math.min(a.x, b.x), box.width), x2 = inBox(Math.max(a.x, b.x), box.width)
  const y1 = inBox(Math.min(a.y, b.y), box.height), y2 = inBox(Math.max(a.y, b.y), box.height)
  if (x2 - x1 < MIN_DRAG || y2 - y1 < MIN_DRAG) return null
  const s = shown(box, image)
  return cleanBorder({ x: (x1 - s.left) / s.width, y: (y1 - s.top) / s.height, w: (x2 - x1) / s.width, h: (y2 - y1) / s.height })
}

/** The border's position in percent of the node box. */
export function borderInBox(border: Border, box: Size, image: Size) {
  const s = shown(box, image)
  return {
    left: round(((s.left + border.x * s.width) / box.width) * 100),
    top: round(((s.top + border.y * s.height) / box.height) * 100),
    width: round(((border.w * s.width) / box.width) * 100),
    height: round(((border.h * s.height) / box.height) * 100),
  }
}

export function cropPixels(border: Border, image: Size) {
  const x = Math.min(image.width - 1, Math.floor(border.x * image.width))
  const y = Math.min(image.height - 1, Math.floor(border.y * image.height))
  return {
    x, y,
    width: Math.max(1, Math.min(image.width - x, Math.round(border.w * image.width))),
    height: Math.max(1, Math.min(image.height - y, Math.round(border.h * image.height))),
  }
}
