import { expect, it } from 'vitest'
import type { AppEdge, AppNode } from '../types'
import { focusOf } from './focus'

const shape = (id: string, label: string, selected = false) =>
  ({ id, type: 'shape', position: { x: 0, y: 0 }, selected, data: { shape: 'process', label, color: '#000' } }) as AppNode
const edge = (id: string, selected = false, label?: string) => ({ id, source: 'a', target: 'b', selected, label }) as AppEdge

it('nothing selected', () => {
  expect(focusOf([shape('a', 'A')], [edge('e1')])).toEqual({ ids: [], label: '' })
})
it('one node: its label', () => {
  expect(focusOf([shape('valid', 'Valid?', true), shape('b', 'B')], [])).toEqual({ ids: ['valid'], label: 'Valid?' })
})
it('one edge: its label, else its ends', () => {
  expect(focusOf([], [edge('e1', true)])).toEqual({ ids: ['e1'], label: 'a → b' })
  expect(focusOf([], [edge('e1', true, 'Yes')]).label).toBe('Yes')
})
it('several: nodes then edges, counted', () => {
  expect(focusOf([shape('a', 'A', true)], [edge('e1', true)])).toEqual({ ids: ['a', 'e1'], label: '2 elements' })
})
