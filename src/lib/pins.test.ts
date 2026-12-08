import { describe, expect, it } from 'vitest'
import type { AppEdge, AppNode } from '../types'
import { normalizeCanvas, serializeCanvas } from './canvasFile'
import { ANCHOR_SIZE, pinToImages } from './pins'
import { pruneRefs } from './integrity'
import { autoLayout } from './layout'
import { makeNode } from './nodeFactory'
import { nodeAtPoint } from './reconnect'
import { routeEdges } from './router'

const image = (x = 0, y = 0, width = 400, height = 200, id = 'img') => ({ ...makeNode({ kind: 'image', imageId: 'a.png', width, height }, { x, y }, id), width, height }) as AppNode
/** an anchor whose centre is at (cx, cy) */
const anchor = (cx: number, cy: number, data: object = {}, id = 'd') => {
  const n = makeNode({ kind: 'anchor' }, { x: cx - ANCHOR_SIZE / 2, y: cy - ANCHOR_SIZE / 2 }, id)
  return { ...n, data: { ...n.data, ...data } } as AppNode
}
const find = (nodes: AppNode[], id = 'd') => nodes.find((n) => n.id === id)!
const centre = (n: AppNode) => ({ x: n.position.x + ANCHOR_SIZE / 2, y: n.position.y + ANCHOR_SIZE / 2 })
const pinned = { on: 'img', at: { x: 0.25, y: 0.5 } }

describe('pinToImages', () => {
  it('attaches a new anchor to the image under it', () => {
    const next = pinToImages([image()], [image(), anchor(100, 100)])
    expect(find(next).data).toMatchObject(pinned)
  })

  it('keeps the anchor on the same spot when the image moves or is resized', () => {
    const before = [image(), anchor(100, 100, pinned)]
    expect(centre(find(pinToImages(before, [image(50, 30), before[1]])))).toEqual({ x: 150, y: 130 })
    expect(centre(find(pinToImages(before, [image(0, 0, 800, 400), before[1]])))).toEqual({ x: 200, y: 200 })
  })

  it('follows the anchor when it is dragged: to a new spot, another image, or off', () => {
    const other = image(1000, 0, 400, 200, 'other')
    const before = [image(), other, anchor(100, 100, pinned)]
    expect(find(pinToImages(before, [image(), other, anchor(200, 50, pinned)])).data).toMatchObject({ on: 'img', at: { x: 0.5, y: 0.25 } })
    expect(find(pinToImages(before, [image(), other, anchor(1100, 100, pinned)])).data).toMatchObject({ on: 'other', at: { x: 0.25, y: 0.5 } })
    const off = find(pinToImages(before, [image(), other, anchor(700, 600, pinned)])).data
    expect(off).not.toHaveProperty('on')
    expect(off).not.toHaveProperty('at')
  })

  it('returns the same array when nothing changes', () => {
    const nodes = [image(), anchor(100, 100, pinned), anchor(900, 900, {}, 'free')]
    expect(pinToImages(nodes, nodes)).toBe(nodes)
  })
})

it('a hand-written anchor needs only `on` and `at`, and survives a save', () => {
  const c = normalizeCanvas({ nodes: [{ id: 'img', type: 'image', position: { x: 40, y: 40 }, width: 400, height: 200, data: { imageId: 'a.png' } }, { id: 'd', type: 'anchor', data: { on: 'img', at: { x: 0.5, y: 0.5 } } }] }, 'x')
  expect(c.warnings).toEqual([])
  expect(c.needsLayout).toEqual([])
  expect(centre(find(c.nodes))).toEqual({ x: 240, y: 140 })
  const saved = JSON.parse(serializeCanvas(c)).nodes[1]
  expect(saved).toMatchObject({ type: 'anchor', data: { on: 'img', at: { x: 0.5, y: 0.5 } } })
})

it('deleting the image leaves the anchor free', () => {
  expect(find(pruneRefs([anchor(100, 100, pinned)], []).nodes).data).not.toHaveProperty('on')
})

it('auto layout moves a pinned anchor only along with its image', () => {
  const target = makeNode({ kind: 'shape', shape: 'process' }, { x: 900, y: 900 }, 's')
  const out = autoLayout([image(300, 300), anchor(400, 400, pinned), target], [{ id: 'e', source: 'd', target: 's' } as AppEdge], 'LR')
  const img = find(out, 'img')
  expect(centre(find(out))).toEqual({ x: img.position.x + 100, y: img.position.y + 100 })
  expect(find(out, 's').position.x).toBeGreaterThan(img.position.x + 400)
})

it('an arrow dropped on an anchor connects to the anchor, even with the image drawn above it', () => {
  expect(nodeAtPoint([anchor(100, 100, pinned), image()], { x: 100, y: 100 })?.id).toBe('d')
})

it('an arrow from a pinned anchor leaves straight across its image', () => {
  const rects = [
    { id: 'img', x: 0, y: 0, w: 400, h: 200, shape: 'image' },
    { id: 'd', x: 90, y: 90, w: 20, h: 20, shape: 'anchor', passable: true, host: 'img' },
    { id: 's', x: 600, y: 70, w: 160, h: 60, shape: 'process' },
  ]
  const route = routeEdges(rects, [{ id: 'e', source: 'd', target: 's', line: 'step' }]).get('e')!
  expect(route.points).toEqual([{ x: 110, y: 100 }, { x: 600, y: 100 }])
})

describe('a border element', () => {
  const border = (x: number, y: number, width = 80, height = 40, data: object = {}, id = 'b') => {
    const n = makeNode({ kind: 'border' }, { x, y }, id)
    return { ...n, width, height, data: { ...n.data, ...data } } as AppNode
  }
  const at = { x: 0.25, y: 0.5, w: 0.2, h: 0.2 }
  const on = { on: 'img', at }
  const box = (n: AppNode) => ({ ...n.position, width: n.width, height: n.height })

  it('is pinned to the area of the image it is dropped on', () => {
    expect(find(pinToImages([image()], [image(), border(100, 100)]), 'b').data).toMatchObject(on)
  })

  it('moves and scales with the image', () => {
    const before = [image(), border(100, 100, 80, 40, on)]
    expect(box(find(pinToImages(before, [image(50, 30), before[1]]), 'b'))).toEqual({ x: 150, y: 130, width: 80, height: 40 })
    expect(box(find(pinToImages(before, [image(0, 0, 800, 400), before[1]]), 'b'))).toEqual({ x: 200, y: 200, width: 160, height: 80 })
  })

  it('records its new area when moved or resized, and detaches when dragged off', () => {
    const before = [image(), border(100, 100, 80, 40, on)]
    expect(find(pinToImages(before, [image(), border(100, 100, 200, 40, on)]), 'b').data).toMatchObject({ at: { ...at, w: 0.5 } })
    expect(find(pinToImages(before, [image(), border(900, 900, 80, 40, on)]), 'b').data).not.toHaveProperty('on')
  })

  it('needs only `on` and `at` when written by hand, and is freed when its image is deleted', () => {
    const c = normalizeCanvas({ nodes: [{ id: 'img', type: 'image', position: { x: 0, y: 0 }, width: 400, height: 200, data: { imageId: 'a.png' } }, { id: 'b', type: 'border', data: on }] }, 'x')
    expect(c.warnings).toEqual([])
    expect(c.needsLayout).toEqual([])
    expect(box(find(c.nodes, 'b'))).toEqual({ x: 100, y: 100, width: 80, height: 40 })
    expect(find(pruneRefs([find(c.nodes, 'b')], []).nodes, 'b').data).not.toHaveProperty('on')
  })
})
