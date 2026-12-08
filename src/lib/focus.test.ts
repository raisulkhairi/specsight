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

const border = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
const image = (id: string, selected = true) => ({ id, type: 'image', selected, position: { x: 0, y: 0 }, data: { imageId: `${id}.png`, name: `${id}.png`, radius: 0, border } }) as AppNode

it('a bordered image narrows the focus to its border', () => {
  expect(focusOf([image('a'), shape('s', 'S', true)], [edge('e1', true)]))
    .toEqual({ ids: ['a'], label: 'a.png, inside border only', borders: [{ id: 'a', imageId: 'a.png', border }] })
})
it('an unselected bordered image does not count', () => {
  expect(focusOf([image('a', false), shape('s', 'S', true)], [])).toEqual({ ids: ['s'], label: 'S' })
})

it('a selected border element focuses Claude on that part of its image', () => {
  const el = { id: 'b', type: 'border', selected: true, position: { x: 0, y: 0 }, data: { color: '#000', on: 'a', at: border } } as AppNode
  expect(focusOf([image('a', false), el], [])).toEqual({ ids: ['b'], label: 'Border, inside border only', borders: [{ id: 'b', imageId: 'a.png', border }] })
  const free = { ...el, data: { color: '#000' } } as AppNode
  expect(focusOf([free], [])).toEqual({ ids: ['b'], label: 'Border' })
})
