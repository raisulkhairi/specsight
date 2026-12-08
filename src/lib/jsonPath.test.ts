import { describe, expect, it } from 'vitest'
import { jsonParts, valueAt } from './jsonPath'

const body = {
  code: 'X', message: 'SUCCESS',
  data: {
    services: { content: [{ title: 'a' }, { title: 'b' }] },
    package: { offers: [{ id: '1', bonus: [{ name: 'x' }] }] },
    'odd.key': { v: 1 },
    empty: [],
  },
}

describe('jsonParts', () => {
  it('lists objects and arrays in order, arrays through their first item', () => {
    expect(jsonParts(body).map((p) => [p.path, p.kind, p.size, p.depth])).toEqual([
      ['data', 'object', 4, 0],
      ['data.services', 'object', 1, 1],
      ['data.services.content', 'array', 2, 2],
      ['data.services.content[0]', 'object', 1, 3],
      ['data.package', 'object', 1, 1],
      ['data.package.offers', 'array', 1, 2],
      ['data.package.offers[0]', 'object', 2, 3],
      ['data.package.offers[0].bonus', 'array', 1, 4],
      ['data.package.offers[0].bonus[0]', 'object', 1, 5],
      ['data["odd.key"]', 'object', 1, 1],
      ['data.empty', 'array', 0, 1],
    ])
  })
  it('a top-level array starts at [0]', () => {
    expect(jsonParts([{ a: { b: 1 } }]).map((p) => p.path)).toEqual(['[0]', '[0].a'])
  })
  it('nothing to choose in a flat or non-JSON value', () => {
    expect(jsonParts({ a: 1 })).toEqual([])
    expect(jsonParts('text')).toEqual([])
  })
})

describe('valueAt', () => {
  it('follows dots, quoted keys and indexes', () => {
    expect(valueAt(body, 'data.services.content')).toEqual([{ title: 'a' }, { title: 'b' }])
    expect(valueAt(body, 'data.package.offers[0].bonus')).toEqual([{ name: 'x' }])
    expect(valueAt(body, 'data["odd.key"]')).toEqual({ v: 1 })
    expect(valueAt(body, '')).toBe(body)
  })
  it('undefined for a path that is not there', () => {
    expect(valueAt(body, 'data.nope.x')).toBeUndefined()
  })
})
