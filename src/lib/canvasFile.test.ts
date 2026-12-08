import { describe, expect, it } from 'vitest'
import { normalizeCanvas, parseCanvasText, serializeCanvas } from './canvasFile'
import { SHAPE_SIZE } from './nodeFactory'
import { SHAPES } from '../../shared/shapeKinds'
import { tableSize } from '../../shared/erd'
import { TEMPLATES } from '../templates'
import type { AppNode } from '../types'

const MIN = {
  specsight: 1, name: 'Login', nodes: [
    { id: 'start', type: 'shape', data: { shape: 'terminal', label: 'Start' } },
    { id: 'valid', type: 'shape', data: { shape: 'decision', label: 'Valid?' } },
  ], edges: [{ id: 'e1', source: 'start', target: 'valid' }],
}
const byId = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id)!

describe('normalizeCanvas', () => {
  it('minimal file: defaults filled in, nodes without a position go to needsLayout', () => {
    const c = normalizeCanvas(MIN, 'x')
    expect(c.name).toBe('Login')
    expect(c.nodes[0]).toMatchObject({ width: SHAPE_SIZE.terminal.width, height: SHAPE_SIZE.terminal.height, data: { color: SHAPES.terminal.color } })
    expect(c.needsLayout).toEqual(['start', 'valid'])
    expect(c.edges[0].type).toBe('floating')
    expect(c.warnings).toEqual([])
  })

  it('empty name → fallbackName', () => {
    expect(normalizeCanvas({ nodes: [], edges: [] }, 'fallback').name).toBe('fallback')
  })

  it('table height is recomputed from its content; manually resized width is kept', () => {
    const raw = { nodes: [{ id: 't', type: 'table', position: { x: 0, y: 0 }, width: 400, height: 999, data: { name: 'users', columns: [
      { name: 'id', type: 'bigint', pk: true }, { name: 'email', type: 'text' }, { name: 'name', type: 'text' },
    ] } }], edges: [] }
    const c = normalizeCanvas(raw, 'x')
    const t = byId(c.nodes, 't')
    expect(t.width).toBe(400)
    expect(t.height).toBe(tableSize(t.data as never, 400).height)
    const out = JSON.parse(serializeCanvas(c))
    expect(out.nodes[0].height).toBeUndefined()
    expect(out.nodes[0].width).toBe(400)
  })

  it('edge with an API response handle → sourceResponse is set so the arrow attaches to the status row', () => {
    const c = normalizeCanvas({ nodes: [
      { id: 'a', type: 'api', data: { method: 'POST', url: '/x', responses: [{ status: 201 }, { status: 400 }] } },
      { id: 'ok', type: 'shape', data: { shape: 'process', label: 'OK' } },
    ], edges: [{ id: 'e', source: 'a', target: 'ok', sourceHandle: 'res:a_r2:r' }] }, 'x')
    expect(c.edges[0].data).toMatchObject({ sourceResponse: 'a_r2' })
  })

  it('table without column ids → c_<name>; edge sourceColumn to c_user_id stays valid', () => {
    const raw = { nodes: [
      { id: 'orders', type: 'table', data: { name: 'orders', columns: [{ name: 'id', type: 'bigint', pk: true }, { name: 'user_id', type: 'bigint', fk: true }] } },
      { id: 'users', type: 'table', data: { name: 'users', columns: [{ name: 'id', type: 'bigint', pk: true }] } },
    ], edges: [{ id: 'r', source: 'orders', target: 'users', data: { relation: 'n-1', sourceColumn: 'c_user_id', targetColumn: 'c_id' } }] }
    const c = normalizeCanvas(raw, 'x')
    const o = byId(c.nodes, 'orders')
    expect(o.type === 'table' && o.data.columns.map((x) => x.id)).toEqual(['c_id', 'c_user_id'])
    expect(c.edges[0].data).toMatchObject({ sourceColumn: 'c_user_id' })
  })

  it('sequence is built from Mermaid source', () => {
    const c = normalizeCanvas({ nodes: [{ id: 's', type: 'sequence', data: { source: 'actor A\nparticipant B\nA->>B: hi' } }], edges: [] }, 'x')
    const s = byId(c.nodes, 's')
    expect(s.type === 'sequence' && s.data.participants.map((p) => p.id)).toEqual(['A', 'B'])
    expect(s.type === 'sequence' && s.data.messages).toHaveLength(1)
  })

  it('sequence with broken source → warning, node is still present', () => {
    const c = normalizeCanvas({ nodes: [{ id: 's', type: 'sequence', data: { source: 'alt without end' } }], edges: [] }, 'x')
    expect(byId(c.nodes, 's')).toBeTruthy()
    expect(c.warnings.join(' ')).toContain('s')
  })

  it('comment from text → single-message thread with id m1', () => {
    const c = normalizeCanvas({ nodes: [
      { id: 'a', type: 'shape', position: { x: 0, y: 0 }, data: { shape: 'process', label: 'A' } },
      { id: 'c', type: 'comment', position: { x: 300, y: 0 }, data: { target: 'a', text: 'check this' } },
    ], edges: [] }, 'x')
    const n = byId(c.nodes, 'c')
    expect(n.type === 'comment' && n.data.thread.map((m) => [m.id, m.text])).toEqual([['m1', 'check this']])
    expect(n.type === 'comment' && n.data.resolved).toBe(false)
  })

  it('comment thread: author "claude" is kept, any other author is the developer', () => {
    const c = normalizeCanvas({ nodes: [
      { id: 'c', type: 'comment', data: { resolved: true, thread: [
        { id: 'm1', text: 'Why?', at: 1 },
        { id: 'm2', text: 'Fixed', at: 2, author: 'claude' },
        { id: 'm3', text: 'Thanks', at: 3, author: 'bob' },
      ] } },
    ], edges: [] }, 'x')
    const n = byId(c.nodes, 'c')
    expect(n.type === 'comment' && n.data.thread.map((m) => m.author)).toEqual([undefined, 'claude', undefined])
    expect(n.type === 'comment' && 'author' in n.data.thread[2]).toBe(false)
  })

  it('swimlane: lanes given as text → id <node>_l<i>', () => {
    const c = normalizeCanvas({ nodes: [{ id: 'p', type: 'swimlane', data: { lanes: ['User', 'System'] } }], edges: [] }, 'x')
    const p = byId(c.nodes, 'p')
    expect(p.type === 'swimlane' && p.data.lanes.map((l) => [l.id, l.label])).toEqual([['p_l1', 'User'], ['p_l2', 'System']])
  })

  it('API response without id → <node>_r<i>', () => {
    const c = normalizeCanvas({ nodes: [{ id: 'login', type: 'api', data: { method: 'POST', url: '/login', responses: [{ status: 200 }, { status: 401, description: 'Wrong' }] } }], edges: [] }, 'x')
    const a = byId(c.nodes, 'login')
    expect(a.type === 'api' && a.data.responses.map((r) => r.id)).toEqual(['login_r1', 'login_r2'])
  })

  it('edge without id → e_<source>_<target>, duplicates get a suffix', () => {
    const c = normalizeCanvas({ nodes: MIN.nodes, edges: [{ source: 'start', target: 'valid' }, { source: 'start', target: 'valid' }] }, 'x')
    expect(c.edges.map((e) => e.id)).toEqual(['e_start_valid', 'e_start_valid_2'])
  })

  it('duplicate id, edge to missing node, unknown type → dropped + warning naming the id', () => {
    const c = normalizeCanvas({ nodes: [
      ...MIN.nodes, { id: 'start', type: 'shape', data: { shape: 'process' } }, { id: 'weird', type: 'gizmo', data: {} },
    ], edges: [{ id: 'e9', source: 'start', target: 'missing' }] }, 'x')
    expect(c.nodes.map((n) => n.id)).toEqual(['start', 'valid'])
    expect(c.edges).toEqual([])
    const w = c.warnings.join('\n')
    expect(w).toContain('start')
    expect(w).toContain('weird')
    expect(w).toContain('e9')
  })

  it('not a canvas object → empty + warning', () => {
    const c = normalizeCanvas([1, 2], 'x')
    expect(c.nodes).toEqual([])
    expect(c.warnings.length).toBeGreaterThan(0)
  })
})

describe('apicall node', () => {
  const RAW = { specsight: 1, name: 'x', nodes: [{ id: 'c', type: 'apicall', position: { x: 0, y: 0 }, data: { doc: 'API.canvas.json', api: 'api_services_content', response: 'api_services_content_r1', method: 'GET', title: 'Services Content', status: 200 } }], edges: [] }

  it('reads an apicall node and keeps its reference', () => {
    const r = normalizeCanvas(RAW, 'x')
    expect(r.nodes[0].type).toBe('apicall')
    expect(r.nodes[0]).toMatchObject({ width: 240, height: 44, data: { doc: 'API.canvas.json', api: 'api_services_content', response: 'api_services_content_r1', method: 'GET', title: 'Services Content', status: 200 } })
    expect(r.warnings).toEqual([])
  })

  it('round-trips an apicall node without writing defaults', () => {
    const out = JSON.parse(serializeCanvas(normalizeCanvas(RAW, 'x')))
    expect(out.nodes[0]).toEqual(RAW.nodes[0])
  })

  it('keeps the chosen part of the response', () => {
    const raw = { ...RAW, nodes: [{ ...RAW.nodes[0], data: { ...RAW.nodes[0].data, path: 'data.services.content' } }] }
    expect(JSON.parse(serializeCanvas(normalizeCanvas(raw, 'x'))).nodes[0].data.path).toBe('data.services.content')
  })
})

describe('serializeCanvas', () => {
  it('serialize(normalize(minimal file)) only adds position', () => {
    const c = normalizeCanvas(MIN, 'x')
    const placed = c.nodes.map((n, i) => ({ ...n, position: { x: i * 10.4, y: 0 } }))
    const out = JSON.parse(serializeCanvas({ ...c, nodes: placed }))
    expect(out).toEqual({
      specsight: 1, name: 'Login',
      nodes: [
        { id: 'start', type: 'shape', position: { x: 0, y: 0 }, data: { shape: 'terminal', label: 'Start' } },
        { id: 'valid', type: 'shape', position: { x: 10, y: 0 }, data: { shape: 'decision', label: 'Valid?' } },
      ],
      edges: [{ id: 'e1', source: 'start', target: 'valid' }],
    })
  })

  it('transient fields are dropped and key order is stable', () => {
    const c = normalizeCanvas(MIN, 'x')
    const dirty = c.nodes.map((n) => ({ ...n, selected: true, dragging: false, measured: { width: 1, height: 1 } }))
    const text = serializeCanvas({ ...c, nodes: dirty })
    expect(text).not.toMatch(/selected|dragging|measured/)
    expect(Object.keys(JSON.parse(text).nodes[0])).toEqual(['id', 'type', 'position', 'data'])
    expect(text.endsWith('\n')).toBe(true)
  })

  it('stable: serialize ∘ normalize on serialize output is the identity', () => {
    const once = serializeCanvas(normalizeCanvas(MIN, 'x'))
    expect(serializeCanvas(normalizeCanvas(JSON.parse(once), 'x'))).toBe(once)
  })

  it('edge with non-default style stores only what differs', () => {
    const c = normalizeCanvas({ ...MIN, edges: [{ id: 'e1', source: 'start', target: 'valid', label: 'Yes', data: { dashed: true, line: 'step' } }] }, 'x')
    expect(JSON.parse(serializeCanvas(c)).edges[0]).toEqual({ id: 'e1', source: 'start', target: 'valid', label: 'Yes', data: { dashed: true } })
  })

  it.each(Object.keys(TEMPLATES))('template %s survives the round-trip without losing nodes/edges', (id) => {
    const t = TEMPLATES[id as keyof typeof TEMPLATES]
    const once = serializeCanvas({ name: t.docName, nodes: t.nodes, edges: t.edges })
    const back = normalizeCanvas(JSON.parse(once), 'x')
    expect(back.nodes.map((n) => n.id)).toEqual(t.nodes.map((n) => n.id))
    expect(back.edges.map((e) => e.id)).toEqual(t.edges.map((e) => e.id))
    expect(back.warnings).toEqual([])
    expect(serializeCanvas(back)).toBe(once)
  })
})

describe('parseCanvasText', () => {
  it('JSON valid', () => {
    expect(parseCanvasText('{"nodes":[]}')).toEqual({ ok: true, raw: { nodes: [] } })
  })
  it('reports line & column of broken JSON', () => {
    const r = parseCanvasText('{\n  "a": 1,\n  oops\n}')
    expect(r).toMatchObject({ ok: false, line: 3 })
    expect(r.ok === false && r.column).toBeGreaterThan(0)
  })
  it('location stays accurate even when the JSON.parse message has no position', () => {
    expect(parseCanvasText('{\n  "nodes": [\n  oops\n}')).toMatchObject({ ok: false, line: 3, column: 3 })
    expect(parseCanvasText('{"a": [1, 2,]}')).toMatchObject({ ok: false, line: 1, column: 13 })
    expect(parseCanvasText('{"a": 1')).toMatchObject({ ok: false, line: 1, column: 8 })
  })
  it('error message without a snippet of the file content', () => {
    const r = parseCanvasText('{\n  "nodes": [\n  random\n}')
    expect(r.ok === false && r.error).toBe("Unexpected token 'r'")
  })
})
