import { describe, expect, it } from 'vitest'
import { panelWidth, splitBounds } from './layout.ts'

describe('panelWidth', () => {
  it('is the narrow strip while closed', () => expect(panelWidth(480, 1440, false)).toBe(36))
  it('keeps a width inside the limits', () => expect(panelWidth(480, 1440, true)).toBe(480))
  it('is at least 320', () => expect(panelWidth(100, 1440, true)).toBe(320))
  it('is at most 60% of the window', () => expect(panelWidth(2000, 1440, true)).toBe(864))
  it('keeps the minimum in a narrow window', () => expect(panelWidth(480, 400, true)).toBe(320))
  it('falls back to the default for a non-number', () => expect(panelWidth(NaN, 1440, true)).toBe(480))
})

describe('splitBounds', () => {
  it('puts the editor on the left and the terminal on the right', () => {
    expect(splitBounds(1440, 900, 480)).toEqual({ editor: { x: 0, y: 0, width: 960, height: 900 }, terminal: { x: 960, y: 0, width: 480, height: 900 } })
  })
  it('never gives the editor a negative width', () => expect(splitBounds(300, 900, 320).editor.width).toBe(0))
})
