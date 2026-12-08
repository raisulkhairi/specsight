import { describe, expect, it } from 'vitest'
import { focusViewport } from './focusView'

const view = { width: 1600, height: 900 }

describe('focusViewport', () => {
  it('a small node is centred at zoom 1', () => {
    const v = focusViewport({ x: 100, y: 200, width: 240, height: 44 }, view)
    expect(v.zoom).toBe(1)
    expect(v.x + (100 + 120) * v.zoom).toBeCloseTo(800)
    expect(v.y + (200 + 22) * v.zoom).toBeCloseTo(450)
  })

  it('a tall node stays readable: zoom 1, its top near the top of the view, centred horizontally', () => {
    const v = focusViewport({ x: 544, y: 8, width: 440, height: 3800 }, view)
    expect(v.zoom).toBe(1)
    expect(v.y + 8 * v.zoom).toBeCloseTo(72)
    expect(v.x + (544 + 220) * v.zoom).toBeCloseTo(800)
  })

  it('a wide node is zoomed out just enough to fit its width', () => {
    const v = focusViewport({ x: 0, y: 0, width: 2000, height: 300 }, view)
    expect(v.zoom).toBeCloseTo((1600 - 2 * 72) / 2000)
  })
})
