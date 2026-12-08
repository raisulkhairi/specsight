import { describe, expect, it } from 'vitest'
import { borderFromDrag, borderInBox, cleanBorder, cropPixels } from './focusBorder'

const box = { width: 200, height: 100 }

describe('borderFromDrag', () => {
  it('gives fractions of the image, whichever corner the drag started at', () => {
    const want = { x: 0.1, y: 0.2, w: 0.4, h: 0.5 }
    expect(borderFromDrag({ x: 20, y: 20 }, { x: 100, y: 70 }, box, box)).toEqual(want)
    expect(borderFromDrag({ x: 100, y: 70 }, { x: 20, y: 20 }, box, box)).toEqual(want)
  })

  it('stops at the image edges', () => {
    expect(borderFromDrag({ x: -50, y: 50 }, { x: 500, y: 500 }, box, box)).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 })
  })

  it('ignores a click or a sliver', () => {
    expect(borderFromDrag({ x: 20, y: 20 }, { x: 23, y: 80 }, box, box)).toBeNull()
  })

  it('accounts for the part of the image the node hides (object-cover)', () => {
    // a square image in a 200x100 box is shown 200x200, 50px cut off at the top and bottom
    expect(borderFromDrag({ x: 0, y: 0 }, { x: 200, y: 100 }, box, { width: 400, height: 400 })).toEqual({ x: 0, y: 0.25, w: 1, h: 0.5 })
  })
})

it('borderInBox is the reverse, in percent of the node', () => {
  expect(borderInBox({ x: 0, y: 0.25, w: 1, h: 0.5 }, box, { width: 400, height: 400 })).toEqual({ left: 0, top: 0, width: 100, height: 100 })
})

it('cropPixels covers the border in whole image pixels', () => {
  expect(cropPixels({ x: 0.1, y: 0.2, w: 0.4, h: 0.5 }, { width: 1000, height: 500 })).toEqual({ x: 100, y: 100, width: 400, height: 250 })
  expect(cropPixels({ x: 0.999, y: 0.999, w: 0.001, h: 0.001 }, { width: 10, height: 10 })).toEqual({ x: 9, y: 9, width: 1, height: 1 })
})

it('cleanBorder accepts only a rectangle inside the image', () => {
  expect(cleanBorder({ x: 0.5, y: 0, w: 0.9, h: 1 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 })
  for (const bad of [undefined, null, {}, { x: 0, y: 0, w: 0, h: 1 }, { x: 2, y: 0, w: 1, h: 1 }, { x: '0', y: 0, w: 1, h: 1 }]) expect(cleanBorder(bad)).toBeNull()
})
