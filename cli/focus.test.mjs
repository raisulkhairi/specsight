import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { elementLines, focusContext } from '../skills/specsight/scripts/focus.mjs'

const SCRIPT = fileURLToPath(new URL('../skills/specsight/scripts/focus.mjs', import.meta.url))
const FILE = 'flows/a.canvas.json'

const CANVAS = JSON.stringify({
  specsight: 1,
  name: 'A',
  nodes: [
    { id: 'input', type: 'shape', data: { shape: 'io', label: 'Input email & password' } },
    { id: 'valid', type: 'shape', data: { shape: 'decision', label: 'Valid?' } },
    { id: 'home', type: 'shape', data: { label: 'Show dashboard' } },
    { id: 'other', type: 'shape', data: { label: 'Unrelated node' } },
    { id: 'c1', type: 'comment', data: { target: 'valid', resolved: false, thread: [{ id: 'm1', text: 'Handle locked accounts too' }] } },
    { id: 'c2', type: 'comment', data: { target: 'valid', resolved: true, thread: [{ id: 'm2', text: 'Old and done' }] } },
  ],
  edges: [
    { id: 'e1', source: 'input', target: 'valid' },
    { id: 'e2', source: 'valid', target: 'home', label: 'Yes' },
  ],
}, null, 2) + '\n'

const tmp = []
afterEach(() => { while (tmp.length) rmSync(tmp.pop(), { recursive: true, force: true }) })

function put(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

/** A temp `.specsight/` with one canvas and, unless null, a recorded selection. */
function project(canvas, selection) {
  const root = mkdtempSync(join(tmpdir(), 'specsight-focus-'))
  tmp.push(root)
  const dir = join(root, '.specsight')
  put(join(dir, FILE), canvas)
  // a real canvas just outside the project, so a missing path check would be noticed
  put(join(root, 'x.canvas.json'), '{"nodes":[{"id":"a","data":{"label":"outside"}}],"edges":[]}')
  if (selection) put(join(dir, '.history/selection.json'), JSON.stringify(selection))
  return dir
}

const lineOf = (needle) => CANVAS.split('\n').findIndex((l) => l.includes(needle)) + 1

it('prints only the selected node, with its connections, open comment and lines', () => {
  const out = focusContext(project(CANVAS, { file: FILE, ids: ['valid'] }))
  const first = lineOf('"id": "valid"') - 1
  expect(out).toContain(`node \`valid\` (lines ${first}-${first + 7}):`)
  expect(out).toContain('"label":"Valid?"')
  expect(out).toContain('in: `input` "Input email & password"')
  expect(out).toContain('out: `home` "Show dashboard" [Yes]')
  expect(out).toContain('open comment: "Handle locked accounts too"')
  expect(out).not.toContain('Old and done')
  expect(out).not.toContain('Unrelated node')
  expect(out.split('\n')[0]).toContain(`.specsight/${FILE}`)
})

it('describes a selected edge', () => {
  const out = focusContext(project(CANVAS, { file: FILE, ids: ['e2'] }))
  expect(out).toMatch(/- edge `e2` \(lines \d+-\d+\): `valid` "Valid\?" → `home` "Show dashboard" \[Yes\]/)
})

it('finds lines in compact JSON with brackets inside strings', () => {
  const text = '{"specsight":1,"name":"x","nodes":[{"id":"a","data":{"label":"} ] { \\" ["}},\n{"id":"b"}],"edges":[\n]}'
  expect(elementLines(text)).toEqual({ nodes: [[1, 1], [2, 2]], edges: [] })
})

it('is not confused by a nested key called nodes', () => {
  const text = '{"meta":{"nodes":[{}]},\n"nodes":[\n{"id":"a","data":{"edges":[{}]}}\n],"edges":[]}'
  expect(elementLines(text)).toEqual({ nodes: [[3, 3]], edges: [] })
})

it.each([
  ['no selection file', null],
  ['missing canvas', { file: 'nope.canvas.json', ids: ['a'] }],
  ['unknown id', { file: FILE, ids: ['zzz'] }],
  ['path escape', { file: '../x.canvas.json', ids: ['a'] }],
  ['empty selection', { file: FILE, ids: [] }],
  ['malformed selection', { file: 3, ids: 'a' }],
])('is silent: %s', (_name, selection) => {
  expect(focusContext(project(CANVAS, selection))).toBe('')
})

it('is silent on an invalid canvas', () => {
  expect(focusContext(project('{', { file: FILE, ids: ['a'] }))).toBe('')
})

it('cuts large data and says which lines to read', () => {
  const canvas = JSON.stringify({ nodes: [{ id: 'k', type: 'code', data: { code: 'x'.repeat(10_000) } }], edges: [] })
  const out = focusContext(project(canvas, { file: FILE, ids: ['k'] }))
  expect(out).toContain('… (cut; read lines 1-1)')
  expect(out.length).toBeLessThan(3000)
})

it('lists only ids and labels above 10 elements', () => {
  const nodes = Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, data: { label: `L${i}` } }))
  const out = focusContext(project(JSON.stringify({ nodes, edges: [] }), { file: FILE, ids: nodes.map((n) => n.id) }))
  expect(out.split('\n').filter((l) => l.startsWith('- node'))).toHaveLength(11)
  expect(out).toContain('- node `n0` "L0" (lines 1-1)')
  expect(out).not.toContain('{"')
})

it('run directly: silent without SPECSIGHT_FOCUS_DIR, prints with it', () => {
  const dir = project(CANVAS, { file: FILE, ids: ['valid'] })
  const { SPECSIGHT_FOCUS_DIR: _drop, ...env } = process.env
  const without = spawnSync(process.execPath, [SCRIPT], { env, encoding: 'utf8' })
  expect([without.status, without.stdout]).toEqual([0, ''])
  const within = spawnSync(process.execPath, [SCRIPT], { env: { ...env, SPECSIGHT_FOCUS_DIR: dir }, encoding: 'utf8' })
  expect(within.status).toBe(0)
  expect(within.stdout).toContain('Specsight focus')
})

it('finds elements by the ids the app assigns when the file has none or repeats them', () => {
  const canvas = JSON.stringify({
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [{ source: 'a', target: 'b', label: 'first' }, { source: 'a', target: 'b', label: 'second' }],
  }, null, 2)
  expect(focusContext(project(canvas, { file: FILE, ids: ['e_a_b'] }))).toMatch(/edge `e_a_b` .*\[first\]/)
  expect(focusContext(project(canvas, { file: FILE, ids: ['e_a_b_2'] }))).toMatch(/edge `e_a_b_2` .*\[second\]/)
})

it('includes edge data', () => {
  const canvas = JSON.stringify({ nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ id: 'r', source: 'a', target: 'b', data: { relation: '1-n' } }] })
  expect(focusContext(project(canvas, { file: FILE, ids: ['r'] }))).toContain('{"relation":"1-n"}')
})

it.each([10, 500])('stays within the hook output limit with %i large elements', (count) => {
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `node-number-${i}`, data: { label: 'L'.repeat(80), code: 'x'.repeat(5000) } }))
  const out = focusContext(project(JSON.stringify({ nodes, edges: [] }), { file: FILE, ids: nodes.map((n) => n.id) }))
  expect(out.length).toBeLessThanOrEqual(9000)
  expect(out).toContain('node-number-0')
  if (count === 500) expect(out).toMatch(/… and \d+ more/)
})

it('a copy of the hook stays silent when the project registers its own', () => {
  const dir = project(CANVAS, { file: FILE, ids: ['valid'] })
  const root = dirname(dir)
  const run = () => spawnSync(process.execPath, [SCRIPT], { env: { ...process.env, SPECSIGHT_FOCUS_DIR: dir, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' }).stdout
  put(join(root, '.claude/skills/specsight/scripts/focus.mjs'), '')
  // the project copy is not registered as a hook: this one still has to speak
  expect(run()).toContain('Specsight focus')
  put(join(root, '.claude/settings.json'), '{"hooks":{"UserPromptSubmit":[{"hooks":[{"command":"node x/specsight/scripts/focus.mjs"}]}]}}')
  expect(run()).toBe('')
})

it('in the app terminal, says that folders and files belong in .specsight/, even with no selection', () => {
  const dir = project(CANVAS, null)
  const run = spawnSync(process.execPath, [SCRIPT], { env: { ...process.env, SPECSIGHT_FOCUS_DIR: dir, CLAUDE_PROJECT_DIR: '' }, encoding: 'utf8' })
  expect(run.stdout).toMatch(/folder.*\.specsight\//)
  expect(run.stdout).not.toContain('Specsight focus')
})

const IMAGES = JSON.stringify({ nodes: [{ id: 'shot', type: 'image', data: { imageId: 'img_secret.png', name: 'screen.png' } }], edges: [] })

it('with a border, gives only the cropped picture, never the original image', () => {
  const dir = project(IMAGES, { file: FILE, ids: ['shot'], borders: [{ id: 'shot', crop: 'abc123.png' }] })
  put(join(dir, '.history/.crops/abc123.png'), 'png')
  const out = focusContext(dir)
  expect(out).toContain(join(dir, '.history/.crops/abc123.png'))
  expect(out).toContain('node `shot` (lines 1-1)')
  expect(out).toMatch(/outside the border/i)
  expect(out).not.toContain('img_secret')
})

it.each([
  ['no crop', null],
  ['missing crop file', 'abc123.png'],
  ['crop outside its folder', '../../flows/a.canvas.json'],
])('with a border and %s, does not fall back to the original image', (_name, crop) => {
  const out = focusContext(project(IMAGES, { file: FILE, ids: ['shot'], borders: [{ id: 'shot', crop }] }))
  expect(out).toMatch(/could not be prepared/)
  expect(out).not.toContain('img_secret')
  expect(out).not.toContain('a.canvas.json\n')
})

it('gives the crop even before the pasted image is saved to the canvas file', () => {
  const dir = project('{"nodes":[],"edges":[]}', { file: FILE, ids: ['shot'], borders: [{ id: 'shot', crop: 'abc123.png' }] })
  put(join(dir, '.history/.crops/abc123.png'), 'png')
  expect(focusContext(dir)).toContain('abc123.png')
})

it('for a border element, also says what it is connected to', () => {
  const canvas = JSON.stringify({
    nodes: [{ id: 'img', type: 'image', data: { imageId: 'img_secret.png' } }, { id: 'b', type: 'border', data: { on: 'img' } }, { id: 'api', data: { label: 'POST /login' } }],
    edges: [{ id: 'e', source: 'b', target: 'api', label: 'calls' }],
  })
  const dir = project(canvas, { file: FILE, ids: ['b'], borders: [{ id: 'b', crop: 'abc123.png' }] })
  put(join(dir, '.history/.crops/abc123.png'), 'png')
  const out = focusContext(dir)
  expect(out).toContain('out: `api` "POST /login" [calls]')
  expect(out).not.toContain('img_secret')
})

it('for a border linked to an API call, names the API, the response and the contract', () => {
  const canvas = JSON.stringify({
    nodes: [
      { id: 'img', type: 'image', data: { imageId: 'img_secret.png' } }, { id: 'b', type: 'border', data: { on: 'img' } },
      { id: 'call', type: 'apicall', data: { doc: 'API.canvas.json', api: 'svc', response: 'r1', method: 'GET', title: 'Services Content', status: 200 } },
    ],
    edges: [{ id: 'e', source: 'b', target: 'call' }],
  })
  const dir = project(canvas, { file: FILE, ids: ['b'], borders: [{ id: 'b', crop: 'abc123.png' }] })
  put(join(dir, '.history/.crops/abc123.png'), 'png')
  const out = focusContext(dir)
  expect(out).toContain('out: `call` "GET Services Content → 200"')
  expect(out).toContain('contract `svc` in .specsight/API.canvas.json')
})

it('an API call with a chosen part names that part', () => {
  const canvas = JSON.stringify({
    nodes: [
      { id: 'img', type: 'image', data: { imageId: 'i.png' } }, { id: 'b', type: 'border', data: { on: 'img' } },
      { id: 'call', type: 'apicall', data: { doc: 'API.canvas.json', api: 'gs', response: 'r1', path: 'data.services.content', method: 'POST', title: 'Global Search', status: 200 } },
    ],
    edges: [{ id: 'e', source: 'b', target: 'call' }],
  })
  const dir = project(canvas, { file: FILE, ids: ['b'], borders: [{ id: 'b', crop: 'abc123.png' }] })
  put(join(dir, '.history/.crops/abc123.png'), 'png')
  expect(focusContext(dir)).toContain('"POST Global Search → 200 · data.services.content"')
})
