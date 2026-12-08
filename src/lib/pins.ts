/**
 * Anchors and borders are pinned to an image: a spot (anchor) or an area (border) arrows can attach to.
 * A pinned element stores the image (`data.on`) and its place as fractions of it (`data.at`).
 * Pure; returns the SAME array when nothing changed so it does not trigger a render.
 */
import type { AnchorNodeT, AppNode, BorderNodeT, ImageNodeT } from '../types'
import { nodeSize } from './nodeFactory'

export const ANCHOR_SIZE = 8
export const BORDER_SIZE = { width: 120, height: 60 }

type PinNode = AnchorNodeT | BorderNodeT
export const isPinnable = (n: { type?: string }) => n.type === 'anchor' || n.type === 'border'
const pinnable = (n: AppNode): n is PinNode => isPinnable(n)
export const isPinned = (n: AppNode): n is PinNode => pinnable(n) && !!n.data.on && !!n.data.at

const round = (v: number) => Math.round(v * 10000) / 10000

/** The element's own size. Not `measured`, which lags behind when the size is set here. */
const sizeOf = (n: PinNode) => (n.type === 'anchor' ? { width: ANCHOR_SIZE, height: ANCHOR_SIZE } : { width: n.width ?? BORDER_SIZE.width, height: n.height ?? BORDER_SIZE.height })

/** Pinned to the topmost image under its centre, or detached when there is none. */
function repin(node: PinNode, images: ImageNodeT[]): PinNode {
  const size = sizeOf(node)
  const x = node.position.x + size.width / 2, y = node.position.y + size.height / 2
  const host = images.findLast((n) => {
    const s = nodeSize(n)
    return x >= n.position.x && x <= n.position.x + s.width && y >= n.position.y && y <= n.position.y + s.height
  })
  if (!host) {
    if (!node.data.on && !node.data.at) return node
    const { on: _on, at: _at, ...data } = node.data
    return { ...node, data } as PinNode
  }
  const s = nodeSize(host)
  const fx = (v: number) => round(v / s.width), fy = (v: number) => round(v / s.height)
  const at = node.type === 'anchor'
    ? { x: fx(x - host.position.x), y: fy(y - host.position.y) }
    : { x: fx(node.position.x - host.position.x), y: fy(node.position.y - host.position.y), w: fx(size.width), h: fy(size.height) }
  if (node.data.on === host.id && JSON.stringify(node.data.at) === JSON.stringify(at)) return node
  return { ...node, data: { ...node.data, on: host.id, at } } as PinNode
}

// less than a pixel is the rounding of `at`
const close = (a: number, b: number) => Math.abs(a - b) < 1

/** Moved (and a border scaled) to its place on the image. */
function follow(node: PinNode, host: ImageNodeT): PinNode {
  const s = nodeSize(host)
  const at = node.data.at!
  const left = host.position.x + at.x * s.width, top = host.position.y + at.y * s.height
  const size = node.type === 'anchor' ? sizeOf(node) : { width: node.data.at!.w * s.width, height: node.data.at!.h * s.height }
  const position = node.type === 'anchor' ? { x: left - ANCHOR_SIZE / 2, y: top - ANCHOR_SIZE / 2 } : { x: left, y: top }
  const own = sizeOf(node)
  const sized = node.width !== undefined && node.height !== undefined && close(own.width, size.width) && close(own.height, size.height)
  if (sized && close(position.x, node.position.x) && close(position.y, node.position.y)) return node
  return { ...node, position, ...size }
}

const sameRect = (a: AppNode, b: AppNode) => {
  const s = nodeSize(a), t = nodeSize(b)
  return a.position.x === b.position.x && a.position.y === b.position.y && s.width === t.width && s.height === t.height
}

/** Moved or resized by the developer (or new). */
const changedItself = (old: AppNode | undefined, n: PinNode) =>
  !old || old.position.x !== n.position.x || old.position.y !== n.position.y || old.width !== n.width || old.height !== n.height

/**
 * Keep pinned elements consistent after the nodes changed from `prev` to `next`: when an image moved or was resized
 * they go with it; when one was itself added, moved or resized, it is re-pinned to the image now under it.
 */
export function pinToImages(prev: AppNode[], next: AppNode[]): AppNode[] {
  if (!next.some(isPinnable)) return next
  const before = new Map(prev.map((n) => [n.id, n]))
  const images = next.filter((n): n is ImageNodeT => n.type === 'image')
  let changed = false
  const out = next.map((n) => {
    if (!pinnable(n)) return n
    const host = n.data.on ? images.find((i) => i.id === n.data.on) : undefined
    const oldHost = host && before.get(host.id)
    const hostMoved = !!host && !!oldHost && !sameRect(oldHost, host)
    const result = changedItself(before.get(n.id), n) && !hostMoved ? repin(n, images) : host && n.data.at ? follow(n, host) : n
    if (result !== n) changed = true
    return result
  })
  return changed ? out : next
}
