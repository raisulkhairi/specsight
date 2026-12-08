import { describe, expect, it } from 'vitest'
import { linkApiCall, listContracts, resolveApiCall, type ApiPick } from './apiCall'
import { makeNode } from './nodeFactory'
import { prettyJson } from './apiContract'
import type { ApiCallNodeT, ApiNodeT, AppNode, CodeNodeT } from '../types'

const api = makeNode({ kind: 'api', data: {
  title: 'Services Content', method: 'GET', url: '/content/v1/services',
  responses: [
    { id: 'r1', status: 200, description: 'SUCCESS', body: '{"source":"drpl","data":{}}' },
    { id: 'r2', status: 400, description: 'Bad Request', body: '{"error":"bad"}' },
  ],
} }, { x: 0, y: 0 }, 'api_services_content') as ApiNodeT
const pick = (resId: string): ApiPick => ({ doc: 'API.canvas.json', api, response: api.data.responses.find((r) => r.id === resId)! })

const image = { ...makeNode({ kind: 'image', imageId: 'i.png', width: 150, height: 480 }, { x: 100, y: 50 }, 'img'), width: 150, height: 480 } as AppNode
const border = { ...makeNode({ kind: 'border' }, { x: 102, y: 150 }, 'b'), width: 146, height: 40, data: { color: '#f43f5e', on: 'img', at: { x: 0.01, y: 0.2, w: 0.97, h: 0.08 } } } as AppNode

const call = (r: { nodes: AppNode[]; callId: string }) => r.nodes.find((n) => n.id === r.callId) as ApiCallNodeT
const codes = (nodes: AppNode[]) => nodes.filter((n): n is CodeNodeT => n.type === 'code')

describe('linkApiCall', () => {
  it('creates apicall + code block + two edges from a border', () => {
    const r = linkApiCall([image, border], [], pick('r1'), { from: 'b' })
    const c = call(r)
    const [code] = codes(r.nodes)
    expect(c.data).toMatchObject({ doc: 'API.canvas.json', api: 'api_services_content', response: 'r1', method: 'GET', title: 'Services Content', status: 200 })
    expect(c.position.x).toBe(100 + 150 + 80)
    expect(c.position.y).toBe(150 + 40 / 2 - 44 / 2)
    expect(code.position.x).toBe(c.position.x + 240 + 60)
    expect(code.position.y).toBe(c.position.y)
    expect(code.data).toMatchObject({ title: '200 SUCCESS', language: 'json', code: prettyJson('{"source":"drpl","data":{}}') })
    expect(r.edges.map((e) => [e.source, e.target, e.sourceHandle, e.targetHandle])).toEqual([['b', r.callId, 'r', 'l'], [r.callId, code.id, 'r', 'l']])
  })

  it('an unpinned border: placed right of the border itself', () => {
    const free = { ...border, data: { color: '#f43f5e' } } as AppNode
    const r = linkApiCall([free], [], pick('r1'), { from: 'b' })
    expect(call(r).position.x).toBe(102 + 146 + 80)
  })

  it('re-linking replaces the connected code block content, even if edited', () => {
    const first = linkApiCall([image, border], [], pick('r1'), { from: 'b' })
    const edited = first.nodes.map((n) => (n.type === 'code' ? { ...n, data: { ...n.data, code: 'hand edit' } } : n)) as AppNode[]
    const r = linkApiCall(edited, first.edges, pick('r2'), { call: first.callId })
    expect(r.nodes).toHaveLength(first.nodes.length)
    expect(r.edges).toHaveLength(2)
    expect(call(r).data).toMatchObject({ response: 'r2', status: 400 })
    expect(codes(r.nodes)[0].data).toMatchObject({ title: '400 Bad Request', code: prettyJson('{"error":"bad"}') })
  })

  it('re-linking recreates the code block when it was deleted', () => {
    const first = linkApiCall([image, border], [], pick('r1'), { from: 'b' })
    const nodes = first.nodes.filter((n) => n.type !== 'code')
    const edges = first.edges.filter((e) => e.source !== first.callId)
    const r = linkApiCall(nodes, edges, pick('r1'), { call: first.callId })
    expect(codes(r.nodes)).toHaveLength(1)
    expect(r.edges.filter((e) => e.source === first.callId && e.target === codes(r.nodes)[0].id)).toHaveLength(1)
  })

  it('a chosen part: the code block holds only that part, the path is in its title and on the card', () => {
    const body = { code: 'X', data: { services: { content: [{ title: 'a' }] }, faq: { content: [] } } }
    const resp = { id: 'r9', status: 200, description: 'SUCCESS', body: JSON.stringify(body) }
    const r = linkApiCall([image, border], [], { doc: 'API.canvas.json', api, response: resp, path: 'data.services.content' }, { from: 'b' })
    expect(call(r).data.path).toBe('data.services.content')
    expect(codes(r.nodes)[0].data).toMatchObject({ title: '200 SUCCESS · data.services.content', code: JSON.stringify([{ title: 'a' }], null, 2) })
  })

  it('re-linking to the whole response drops the path', () => {
    const resp = { id: 'r9', status: 200, description: 'SUCCESS', body: '{"data":{"a":[1]}}' }
    const first = linkApiCall([], [], { doc: 'API.canvas.json', api, response: resp, path: 'data.a' }, { at: { x: 0, y: 0 } })
    const r = linkApiCall(first.nodes, first.edges, { doc: 'API.canvas.json', api, response: resp }, { call: first.callId })
    expect(call(r).data.path).toBeUndefined()
    expect(codes(r.nodes)[0].data.title).toBe('200 SUCCESS')
  })

  it('without a border: apicall at the given point, code block to its right, one edge', () => {
    const r = linkApiCall([], [], pick('r1'), { at: { x: 10, y: 20 } })
    expect(call(r).position).toEqual({ x: 10, y: 20 })
    expect(codes(r.nodes)[0].position).toEqual({ x: 10 + 240 + 60, y: 20 })
    expect(r.edges).toHaveLength(1)
  })
})

describe('listContracts', () => {
  it('lists api nodes from all files, by title', () => {
    const a2 = { ...api, id: 'x', data: { ...api.data, title: 'Autocomplete' } } as ApiNodeT
    const other = makeNode({ kind: 'api' }, { x: 0, y: 0 }, 'y') as ApiNodeT
    const items = listContracts([
      { path: 'API.canvas.json', nodes: [api, a2, image] },
      { path: 'more/B.canvas.json', nodes: [other] },
    ])
    expect(items.map((i) => [i.doc, i.node.id])).toEqual([['API.canvas.json', 'x'], ['API.canvas.json', 'api_services_content'], ['more/B.canvas.json', 'y']])
  })
})

describe('resolveApiCall', () => {
  const data = call(linkApiCall([], [], pick('r1'), { at: { x: 0, y: 0 } })).data
  it('cache current → patch null', () => expect(resolveApiCall(data, api)).toEqual({ found: true, patch: null }))
  it('title changed → patch with the title', () => {
    expect(resolveApiCall(data, { ...api, data: { ...api.data, title: 'Services' } })).toEqual({ found: true, patch: { title: 'Services' } })
  })
  it('contract missing → found false', () => expect(resolveApiCall(data, undefined)).toEqual({ found: false, patch: null }))
  it('response removed → found, status kept', () => {
    expect(resolveApiCall(data, { ...api, data: { ...api.data, responses: [] } })).toEqual({ found: true, patch: null })
  })
})
