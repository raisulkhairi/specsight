/**
 * Orthogonal arrow router that avoids shapes.
 *
 * - Every node (except free arrows) becomes an obstacle inflated by MARGIN px.
 * - Exit/entry sides are picked from several candidates based on route cost.
 * - Edges that share a side are spread along that side (no stacking).
 * - A* on an orthogonal visibility grid; cost = length + bend penalty
 *   + penalty for overlapping/crossing routes already built.
 *
 * Pure (no React/DOM) so it can be tested in Node.
 */

import { manualPoints } from './edgeBend'

export type Pt = { x: number; y: number }
export type Side = 'top' | 'right' | 'bottom' | 'left'
export type LineKind = 'step' | 'straight' | 'curve'
/** passable = arrows may pass through it (e.g. frame/group): it can still be an arrow endpoint, but is not an obstacle. */
export type Rect = { id: string; x: number; y: number; w: number; h: number; shape?: string; passable?: boolean; /** the node this one sits on (an anchor on an image): not an obstacle for its arrows */ host?: string }
/**
 * sourceRow/targetRow: fixed attachment point on the left/right side at this y distance from the node's top (ERD column row).
 * waypoints: bend points set by the user (elbow line dragged manually) — the automatic route is not used.
 */
export type EdgeIn = { id: string; source: string; target: string; line: LineKind; label?: string; sourceRow?: number; targetRow?: number; waypoints?: Pt[] }
export type Route = { points: Pt[]; path: string; label: Pt; sourceSide: Side; targetSide: Side; routed: boolean }

export const MARGIN = 14
const STUB = MARGIN + 8 // exit point from the port, outside the inflated obstacle
const BEND = 40
const OVERLAP = 3 // cost per px overlapping another route
const CROSS = 18 // cost per crossing with another route
const REGION_PAD = 240

const OPP: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const DIRS: Side[] = ['top', 'right', 'bottom', 'left']

// ---------------------------------------------------------------- ports

type PortRule = { kind: 'flat' } | { kind: 'point'; inset: number }

/** How arrows attach to a shape side: 'flat' can be spread, 'point' only at the middle (+ inward inset). */
function portRule(shape: string | undefined, side: Side, w: number, h: number): PortRule {
  const flat: PortRule = { kind: 'flat' }
  const point = (inset = 0): PortRule => ({ kind: 'point', inset })
  const horiz = side === 'left' || side === 'right'
  switch (shape) {
    case 'decision':
    case 'connector':
    case 'anchor':
      return point()
    case 'terminal':
      return horiz ? point() : flat
    case 'database':
      return horiz ? flat : point()
    case 'io':
    case 'manual_op':
      return horiz ? point(Math.min(w * (shape === 'io' ? 0.16 : 0.14), shape === 'io' ? 30 : 26) / 2) : flat
    case 'manual_input':
      return side === 'top' ? point(h * 0.15) : flat
    case 'preparation':
      return horiz ? point() : flat
    case 'delay':
      return side === 'right' ? point() : flat
    case 'display':
      return horiz ? point() : flat
    case 'offpage':
      return side === 'bottom' ? point() : flat
    case 'merge':
      return side === 'bottom' ? point() : horiz ? point(w / 4) : flat
    default:
      return flat
  }
}

function portPoint(r: Rect, side: Side, t: number, inset: number): Pt {
  // t = position 0..1 along the side
  switch (side) {
    case 'top': return { x: r.x + r.w * t, y: r.y + inset }
    case 'bottom': return { x: r.x + r.w * t, y: r.y + r.h - inset }
    case 'left': return { x: r.x + inset, y: r.y + r.h * t }
    case 'right': return { x: r.x + r.w - inset, y: r.y + r.h * t }
  }
}
const stubOf = (r: Rect, side: Side, p: Pt): Pt => {
  // stub is computed from the box edge (not from the port point, which may be inset)
  if (side === 'top') return { x: p.x, y: r.y - STUB }
  if (side === 'bottom') return { x: p.x, y: r.y + r.h + STUB }
  if (side === 'left') return { x: r.x - STUB, y: p.y }
  return { x: r.x + r.w + STUB, y: p.y }
}

// ---------------------------------------------------------------- geometry helpers

type Box = { x1: number; y1: number; x2: number; y2: number; id: string }
const inflate = (r: Rect, m: number): Box => ({ x1: r.x - m, y1: r.y - m, x2: r.x + r.w + m, y2: r.y + r.h + m, id: r.id })

/** Whether segment (a→b) passes through the box interior (Liang–Barsky, edges excluded). */
export function segmentHitsBox(a: Pt, b: Pt, box: { x1: number; y1: number; x2: number; y2: number }): boolean {
  const e = 0.5
  const x1 = box.x1 + e, y1 = box.y1 + e, x2 = box.x2 - e, y2 = box.y2 - e
  let t0 = 0, t1 = 1
  const dx = b.x - a.x, dy = b.y - a.y
  const p = [-dx, dx, -dy, dy]
  const q = [a.x - x1, x2 - a.x, a.y - y1, y2 - a.y]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue }
    const r = q[i] / p[i]
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r }
    else { if (r < t0) return false; if (r < t1) t1 = r }
  }
  return t1 - t0 > 1e-6
}

// ---------------------------------------------------------------- occupancy (routes already built)

class Occupancy {
  h: { y: number; x1: number; x2: number }[] = []
  v: { x: number; y1: number; y2: number }[] = []
  add(points: Pt[]) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      if (Math.abs(a.y - b.y) < 0.5) this.h.push({ y: a.y, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x) })
      else if (Math.abs(a.x - b.x) < 0.5) this.v.push({ x: a.x, y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) })
    }
  }
  cost(a: Pt, b: Pt): number {
    let c = 0
    if (Math.abs(a.y - b.y) < 0.5) {
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x)
      for (const s of this.h) if (Math.abs(s.y - a.y) < 6) c += Math.max(0, Math.min(x2, s.x2) - Math.max(x1, s.x1)) * OVERLAP
      for (const s of this.v) if (s.x > x1 && s.x < x2 && a.y > s.y1 && a.y < s.y2) c += CROSS
    } else {
      const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y)
      for (const s of this.v) if (Math.abs(s.x - a.x) < 6) c += Math.max(0, Math.min(y2, s.y2) - Math.max(y1, s.y1)) * OVERLAP
      for (const s of this.h) if (s.y > y1 && s.y < y2 && a.x > s.x1 && a.x < s.x2) c += CROSS
    }
    return c
  }
}

// ---------------------------------------------------------------- A*

class Heap {
  private a: { k: number; v: number }[] = []
  get size() { return this.a.length }
  push(k: number, v: number) {
    const a = this.a; a.push({ k, v })
    let i = a.length - 1
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].k <= a[i].k) break; [a[p], a[i]] = [a[i], a[p]]; i = p }
  }
  pop(): number {
    const a = this.a, top = a[0].v, last = a.pop()!
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < a.length && a[l].k < a[m].k) m = l
        if (r < a.length && a[r].k < a[m].k) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]; i = m
      }
    }
    return top
  }
}

const uniqSorted = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const out: number[] = []
  for (const x of s) if (!out.length || x - out[out.length - 1] > 0.5) out.push(x)
  return out
}

/**
 * Find an orthogonal path from S (leaving in direction sDir) to E (arriving in direction eDir).
 * Returns the bend points including S and E, or null.
 */
export const stats = { calls: 0, wide: 0 }
function astar(S: Pt, sDir: Side, E: Pt, eDir: Side, boxes: Box[], occ: Occupancy, wide = false, allowWide = true): { pts: Pt[]; cost: number } | null {
  stats.calls++
  const pad = wide ? REGION_PAD * 3 : REGION_PAD
  const rx1 = Math.min(S.x, E.x) - pad, rx2 = Math.max(S.x, E.x) + pad
  const ry1 = Math.min(S.y, E.y) - pad, ry2 = Math.max(S.y, E.y) + pad
  const obs = boxes.filter((b) => b.x2 > rx1 && b.x1 < rx2 && b.y2 > ry1 && b.y1 < ry2)

  let xs = [S.x, E.x, rx1, rx2]
  let ys = [S.y, E.y, ry1, ry2]
  for (const b of obs) { xs.push(b.x1, b.x2); ys.push(b.y1, b.y2) }
  xs = uniqSorted(xs); ys = uniqSorted(ys)
  // midlines between grid lines so routes pass through the middle of gaps between shapes
  const mid = (a: number[]) => { const m: number[] = []; for (let i = 1; i < a.length; i++) m.push((a[i - 1] + a[i]) / 2); return uniqSorted([...a, ...m]) }
  xs = mid(xs); ys = mid(ys)

  const W = xs.length, H = ys.length
  // Rasterize obstacles once: blocked grid points & blocked grid segments
  const free = new Uint8Array(W * H).fill(1)
  const hBlocked = new Uint8Array(W * H) // segment (i,j)→(i+1,j)
  const vBlocked = new Uint8Array(W * H) // segment (i,j)→(i,j+1)
  const lowerBound = (a: number[], v: number) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v - 0.01) lo = m + 1; else hi = m } return lo }
  for (const b of obs) {
    const i0 = lowerBound(xs, b.x1), i1 = lowerBound(xs, b.x2) // xs[i0]≈x1, xs[i1]≈x2
    const j0 = lowerBound(ys, b.y1), j1 = lowerBound(ys, b.y2)
    for (let j = j0; j <= Math.min(j1, H - 1); j++) {
      const yIn = ys[j] > b.y1 + 0.01 && ys[j] < b.y2 - 0.01
      for (let i = i0; i <= Math.min(i1, W - 1); i++) {
        const xIn = xs[i] > b.x1 + 0.01 && xs[i] < b.x2 - 0.01
        if (xIn && yIn) free[j * W + i] = 0
        // horizontal segment inside an obstacle: row inside & both ends within the obstacle's x range
        if (yIn && i < i1 && i + 1 < W && xs[i] >= b.x1 - 0.01 && xs[i + 1] <= b.x2 + 0.01) hBlocked[j * W + i] = 1
        if (xIn && j < j1 && j + 1 < H && ys[j] >= b.y1 - 0.01 && ys[j + 1] <= b.y2 + 0.01) vBlocked[j * W + i] = 1
      }
    }
  }
  const idx = (i: number, j: number) => j * W + i
  const si = xs.findIndex((x) => Math.abs(x - S.x) < 0.5), sj = ys.findIndex((y) => Math.abs(y - S.y) < 0.5)
  const ei = xs.findIndex((x) => Math.abs(x - E.x) < 0.5), ej = ys.findIndex((y) => Math.abs(y - E.y) < 0.5)
  if (si < 0 || sj < 0 || ei < 0 || ej < 0) return null
  // stub points are usable even when touching another obstacle
  free[idx(si, sj)] = 1; free[idx(ei, ej)] = 1

  const segFree = (i1: number, j1: number, i2: number, j2: number) =>
    j1 === j2 ? !hBlocked[j1 * W + Math.min(i1, i2)] : !vBlocked[Math.min(j1, j2) * W + i1]

  const N = W * H * 4
  const g = new Float64Array(N).fill(Infinity)
  const prev = new Int32Array(N).fill(-1)
  const heap = new Heap()
  const dIndex = (s: Side) => DIRS.indexOf(s)
  const h = (i: number, j: number) => Math.abs(xs[i] - E.x) + Math.abs(ys[j] - E.y)

  const start = idx(si, sj) * 4 + dIndex(sDir)
  g[start] = 0
  heap.push(h(si, sj), start)
  const goalDir = dIndex(eDir)
  const backDir = dIndex(OPP[sDir])
  const steps: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]] // top,right,bottom,left

  let found = -1
  let iter = 0
  while (heap.size && iter++ < 200000) {
    const cur = heap.pop()
    const node = cur >> 2, d = cur & 3
    const ci = node % W, cj = (node - ci) / W
    if (ci === ei && cj === ej) {
      // reached E: final direction must be eDir (or add one bend)
      if (d === goalDir) { found = cur; break }
      const alt = node * 4 + goalDir
      const c = g[cur] + BEND
      if (d !== dIndex(OPP[eDir]) && c < g[alt]) { g[alt] = c; prev[alt] = cur; heap.push(c, alt) }
      continue
    }
    for (let nd = 0; nd < 4; nd++) {
      if ((nd + 2) % 4 === d) continue // no U-turns
      if (node === idx(si, sj) && nd === backDir) continue
      const ni = ci + steps[nd][0], nj = cj + steps[nd][1]
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue
      if (!free[idx(ni, nj)] || !segFree(ci, cj, ni, nj)) continue
      const a = { x: xs[ci], y: ys[cj] }, b = { x: xs[ni], y: ys[nj] }
      const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
      const c = g[cur] + len + (nd !== d ? BEND : 0) + occ.cost(a, b)
      const nxt = idx(ni, nj) * 4 + nd
      if (c < g[nxt]) { g[nxt] = c; prev[nxt] = cur; heap.push(c + h(ni, nj), nxt) }
    }
  }
  if (found < 0) {
    if (wide || !allowWide) return null
    stats.wide++
    return astar(S, sDir, E, eDir, boxes, occ, true)
  }

  const pts: Pt[] = []
  for (let s = found; s >= 0; s = prev[s]) {
    const node = s >> 2, i = node % W, j = (node - i) / W
    const p = { x: xs[i], y: ys[j] }
    if (!pts.length || pts[pts.length - 1].x !== p.x || pts[pts.length - 1].y !== p.y) pts.push(p)
  }
  pts.reverse()
  return { pts: simplify(pts), cost: g[found] }
}

/** Remove collinear points. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    if (out.length && Math.abs(out[out.length - 1].x - p.x) < 0.01 && Math.abs(out[out.length - 1].y - p.y) < 0.01) continue
    out.push(p)
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3)
      const col = (Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01)
      if (!col) break
      out.splice(out.length - 2, 1)
    }
  }
  return out
}

// ---------------------------------------------------------------- path building

const f = (n: number) => Math.round(n * 10) / 10

/** Orthogonal polyline with rounded corners. */
export function roundedPath(pts: Pt[], r = 10): string {
  if (pts.length < 2) return ''
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1]
    const l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y)
    const rr = Math.min(r, l1 / 2, l2 / 2)
    const p1 = { x: b.x - ((b.x - a.x) / l1) * rr, y: b.y - ((b.y - a.y) / l1) * rr }
    const p2 = { x: b.x + ((c.x - b.x) / l2) * rr, y: b.y + ((c.y - b.y) / l2) * rr }
    d += `L${f(p1.x)} ${f(p1.y)}Q${f(b.x)} ${f(b.y)} ${f(p2.x)} ${f(p2.y)}`
  }
  const z = pts[pts.length - 1]
  return `${d}L${f(z.x)} ${f(z.y)}`
}

/** Smooth curve through the points (Catmull-Rom → cubic Bézier). */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return ''
  if (pts.length === 2) return `M${f(pts[0].x)} ${f(pts[0].y)}L${f(pts[1].x)} ${f(pts[1].y)}`
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`
  const t = 0.5
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2
    const c1 = { x: p1.x + ((p2.x - p0.x) / 6) * t * 2, y: p1.y + ((p2.y - p0.y) / 6) * t * 2 }
    const c2 = { x: p2.x - ((p3.x - p1.x) / 6) * t * 2, y: p2.y - ((p3.y - p1.y) / 6) * t * 2 }
    d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`
  }
  return d
}

/** Estimated label box size (10.5px mono font + padding). */
export const labelSize = (text: string) => ({ w: text.length * 6.6 + 16, h: 20 })

type LBox = { x1: number; y1: number; x2: number; y2: number }
const overlaps = (a: LBox, b: LBox) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1

/**
 * Label position: try several points on the route segments (longest first) and
 * pick one whose label box overlaps neither shapes nor other labels.
 */
function placeLabel(pts: Pt[], text: string | undefined, rects: Rect[], placed: LBox[]): Pt {
  const fallback = labelPoint(pts)
  if (!text) return fallback
  const { w, h } = labelSize(text)
  const segs = pts.slice(1).map((b, i) => ({ a: pts[i], b, len: Math.abs(pts[i].x - b.x) + Math.abs(pts[i].y - b.y), i }))
  // first/last stubs are avoided unless there is no other choice
  segs.sort((s1, s2) => (s1.i === 0 || s1.i === pts.length - 2 ? 1 : 0) - (s2.i === 0 || s2.i === pts.length - 2 ? 1 : 0) || s2.len - s1.len)
  const fits = (c: Pt) => {
    const box = { x1: c.x - w / 2 - 4, y1: c.y - h / 2 - 3, x2: c.x + w / 2 + 4, y2: c.y + h / 2 + 3 }
    if (rects.some((r) => overlaps(box, { x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h }))) return false
    if (placed.some((p) => overlaps(box, p))) return false
    placed.push(box)
    return true
  }
  // 1) right on the line; 2) beside the line (narrow gap, e.g. a loop back)
  for (const beside of [false, true]) {
    for (const sg of segs) {
      const vertical = Math.abs(sg.a.x - sg.b.x) < 0.5
      for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const c = { x: sg.a.x + (sg.b.x - sg.a.x) * t, y: sg.a.y + (sg.b.y - sg.a.y) * t }
        const opts = !beside ? [c] : vertical
          ? [{ x: c.x - w / 2 - 6, y: c.y }, { x: c.x + w / 2 + 6, y: c.y }]
          : [{ x: c.x, y: c.y - h / 2 - 5 }, { x: c.x, y: c.y + h / 2 + 5 }]
        for (const o of opts) if (fits(o)) return o
      }
    }
  }
  return fallback
}

function labelPoint(pts: Pt[]): Pt {
  // middle of the longest segment (ignore first & last stubs if there are other segments)
  const inner = pts.length > 4 ? pts.slice(1, -1) : pts
  let best = 0, at = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 }
  for (let i = 1; i < inner.length; i++) {
    const a = inner[i - 1], b = inner[i]
    const l = Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
    if (l > best) { best = l; at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  }
  return at
}

// ---------------------------------------------------------------- main

/** Fixed attachment point for row-anchored ends (left/right sides only). */
function anchorPoint(r: Rect, side: Side, row: number | undefined): Pt | null {
  if (row === undefined || (side !== 'left' && side !== 'right')) return null
  return { x: side === 'left' ? r.x : r.x + r.w, y: r.y + Math.min(Math.max(row, 0), r.h) }
}
/** Left/right side pairs for row-anchored relations: facing first, then looping around from the same side. */
function rowPairs(s: Rect, t: Rect): [Side, Side][] {
  const hs: Side = t.x + t.w / 2 >= s.x + s.w / 2 ? 'right' : 'left'
  return [[hs, OPP[hs]], [hs, hs], [OPP[hs], OPP[hs]], [OPP[hs], hs]]
}

/** Candidate side order for a node pair (starting with the most natural). */
function candidatePairs(s: Rect, t: Rect): [Side, Side][] {
  const dx = t.x + t.w / 2 - (s.x + s.w / 2)
  const dy = t.y + t.h / 2 - (s.y + s.h / 2)
  const vs: Side = dy >= 0 ? 'bottom' : 'top'
  const hs: Side = dx >= 0 ? 'right' : 'left'
  const vertFirst = Math.abs(dy) / (s.h + t.h) >= (Math.abs(dx) / (s.w + t.w)) * 0.9
  const pairs: [Side, Side][] = vertFirst
    ? [[vs, OPP[vs]], [hs, OPP[hs]], [vs, OPP[hs]], [hs, OPP[vs]]]
    : [[hs, OPP[hs]], [vs, OPP[vs]], [hs, OPP[vs]], [vs, OPP[hs]]]
  // loop back (e.g. a "retry" loop to a node above): exit & enter from the same side
  pairs.push([hs, hs], [OPP[hs], OPP[hs]])
  return pairs
}

export function routeEdges(rects: Rect[], edges: EdgeIn[]): Map<string, Route> {
  const byId = new Map(rects.map((r) => [r.id, r]))
  const solid = rects.filter((r) => !r.passable)
  const boxes = solid.map((r) => inflate(r, MARGIN))
  const boxesFor = (s: Rect, t: Rect) => (s.host || t.host ? boxes.filter((b) => b.id !== s.host && b.id !== t.host) : boxes)
  const out = new Map<string, Route>()
  const valid = edges.filter((e) => byId.has(e.source) && byId.has(e.target) && e.source !== e.target)

  // 1) pick sides for each edge (port at the side's middle, without occupancy)
  const usedPoint = new Map<string, number>() // `${node}:${side}` → number of users of a 'point' side
  const emptyOcc = new Occupancy()
  const sides = new Map<string, [Side, Side]>()
  const order = [...valid].sort((a, b) => dist(byId.get(a.source)!, byId.get(a.target)!) - dist(byId.get(b.source)!, byId.get(b.target)!))
  for (const e of order) {
    const s = byId.get(e.source)!, t = byId.get(e.target)!
    let best: { c: number; p: [Side, Side] } | null = null
    const anchored = e.sourceRow !== undefined || e.targetRow !== undefined
    // row-anchored relation (ERD): left/right sides only, attached at its column row
    const pairs = anchored ? rowPairs(s, t) : candidatePairs(s, t)
    const manhattan = dist(s, t)
    for (let pi = 0; pi < pairs.length; pi++) {
      const [ss, ts] = pairs[pi]
      // loop-back candidates only if the normal route makes a long detour
      if (pi >= 4 && best && best.c < manhattan * 1.6 + 3 * BEND) break
      const rs = portRule(s.shape, ss, s.w, s.h), rt = portRule(t.shape, ts, t.w, t.h)
      const ps = anchorPoint(s, ss, e.sourceRow) ?? portPoint(s, ss, 0.5, rs.kind === 'point' ? rs.inset : 0)
      const pt = anchorPoint(t, ts, e.targetRow) ?? portPoint(t, ts, 0.5, rt.kind === 'point' ? rt.inset : 0)
      const r = astar(stubOf(s, ss, ps), ss, stubOf(t, ts, pt), OPP[ts], boxesFor(s, t), emptyOcc, false, pi === 0 /* wide area only for the primary candidate */)
      if (!r) continue
      // point-type side already in use → expensive (arrows would stack)
      let c = r.cost
      if (rs.kind === 'point') c += (usedPoint.get(`${s.id}:${ss}`) ?? 0) * 400
      if (rt.kind === 'point') c += (usedPoint.get(`${t.id}:${ts}`) ?? 0) * 400
      // don't exit & enter on the same side of the same node (in/out conflict)
      c += (usedPoint.get(`${s.id}:${ss}:in`) ?? 0) * 150 + (usedPoint.get(`${t.id}:${ts}:out`) ?? 0) * 150
      if (!best || c < best.c) best = { c, p: [ss, ts] }
    }
    const p = best?.p ?? pairs[0]
    sides.set(e.id, p)
    const inc = (k: string) => usedPoint.set(k, (usedPoint.get(k) ?? 0) + 1)
    inc(`${s.id}:${p[0]}`); inc(`${t.id}:${p[1]}`); inc(`${s.id}:${p[0]}:out`); inc(`${t.id}:${p[1]}:in`)
  }

  // 2) spread ports on 'flat' sides used by several edges
  type End = { edge: string; node: string; side: Side; other: Pt; isSource: boolean }
  const groups = new Map<string, End[]>()
  const ports = new Map<string, Pt>() // `${edge}:s|t`
  for (const e of valid) {
    const [ss, ts] = sides.get(e.id)!
    const s = byId.get(e.source)!, t = byId.get(e.target)!
    const cs = { x: s.x + s.w / 2, y: s.y + s.h / 2 }, ct = { x: t.x + t.w / 2, y: t.y + t.h / 2 }
    // row-anchored ends have a fixed point → not spread
    const fs = anchorPoint(s, ss, e.sourceRow), ft = anchorPoint(t, ts, e.targetRow)
    if (fs) ports.set(`${e.id}:s`, fs)
    if (ft) ports.set(`${e.id}:t`, ft)
    for (const end of ([
      { edge: e.id, node: s.id, side: ss, other: ct, isSource: true },
      { edge: e.id, node: t.id, side: ts, other: cs, isSource: false },
    ] as End[]).filter((x) => !(x.isSource ? fs : ft))) {
      const k = `${end.node}:${end.side}`
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k)!.push(end)
    }
  }
  for (const [, list] of groups) {
    const r = byId.get(list[0].node)!, side = list[0].side
    const rule = portRule(r.shape, side, r.w, r.h)
    const horizSide = side === 'top' || side === 'bottom'
    list.sort((a, b) => (horizSide ? a.other.x - b.other.x : a.other.y - b.other.y))
    list.forEach((end, i) => {
      // spread over the middle 70% of the side to avoid rounded corners
      const t = rule.kind === 'flat' && list.length > 1 ? 0.15 + (0.7 * (i + 1)) / (list.length + 1) : 0.5
      ports.set(`${end.edge}:${end.isSource ? 's' : 't'}`, portPoint(r, side, t, rule.kind === 'point' ? rule.inset : 0))
    })
  }

  // 3) final routes in order; each route avoids the previous ones
  const occ = new Occupancy()
  const placed: LBox[] = []
  for (const e of order) {
    const s = byId.get(e.source)!, t = byId.get(e.target)!
    const [ss, ts] = sides.get(e.id)!
    const ps = ports.get(`${e.id}:s`)!, pt = ports.get(`${e.id}:t`)!
    const S = stubOf(s, ss, ps), E = stubOf(t, ts, pt)

    // manual route (segment dragged by user): ports still from the router, bend points from the user
    if (e.line === 'step' && e.waypoints?.length) {
      const pts = simplify(manualPoints(ps, ss, e.waypoints, pt, ts))
      occ.add(pts)
      out.set(e.id, { points: pts, path: roundedPath(pts, 10), label: placeLabel(pts, e.label, solid, placed), sourceSide: ss, targetSide: ts, routed: true })
      continue
    }

    // straight line is kept if it doesn't hit other shapes
    if (e.line === 'straight') {
      const others = boxesFor(s, t).filter((b) => b.id !== s.id && b.id !== t.id)
      if (!others.some((b) => segmentHitsBox(ps, pt, b))) {
        const pts = [ps, pt]
        out.set(e.id, { points: pts, path: `M${f(ps.x)} ${f(ps.y)}L${f(pt.x)} ${f(pt.y)}`, label: placeLabel(pts, e.label, solid, placed), sourceSide: ss, targetSide: ts, routed: true })
        continue
      }
    }

    const r = astar(S, ss, E, OPP[ts], boxesFor(s, t), occ)
    if (!r) continue // fallback handled by the caller
    const pts = simplify([ps, ...r.pts, pt])
    occ.add(pts)
    const path = e.line === 'curve' ? smoothPath(pts) : e.line === 'straight' ? roundedPath(pts, 0) : roundedPath(pts, 10)
    out.set(e.id, { points: pts, path, label: placeLabel(pts, e.label, solid, placed), sourceSide: ss, targetSide: ts, routed: true })
  }
  return out
}

const dist = (a: Rect, b: Rect) => Math.abs(a.x + a.w / 2 - b.x - b.w / 2) + Math.abs(a.y + a.h / 2 - b.y - b.h / 2)
