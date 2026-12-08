/**
 * Pure vector SVG export: every node is redrawn as SVG elements (path, rect, text) —
 * no <foreignObject>, no CSS, no <marker> — so it can be opened & edited in Figma,
 * Illustrator, Inkscape, and converted to PDF (svg2pdf). This function is synchronous & pure:
 * arrow routes, images, code tokens, and the text measurer are supplied by the caller.
 */
import { isPinnable, isPinned } from './pins'
import type { AppEdge, AppNode, ArrowNodeT, CodeNodeT, EdgeStyle, FrameNodeT, ImageNodeT, SequenceNodeT, ShapeNodeT, StickyNodeT, SwimlaneNodeT, TableNodeT, TextNodeT, TreeNodeT, ApiNodeT, ApiCallNodeT } from '../types'
import { API, apiLayout, CODE_COLORS, highlightLine, METHOD_COLOR, statusColor, urlParts } from './apiContract'
import { FILE_COLOR, fileKind, parseTree, TREE } from './fileTree'
import { TABLE } from '../../shared/erd'
import { edgeStyleOf } from '../types'
import { SHAPES } from '../../shared/shapeKinds'
import { isNote, layoutSequence, messageNumbers, SEQ, type Participant } from '../../shared/sequence'
import type { Route } from './router'
import { wrapTokens } from './codeSize'
import { nodeSize } from './nodeFactory'
import { descendants, frameFirst, isContainer } from './frames'
import { LANE_HEAD, laneBands } from './swimlane'
import { POOL_TITLE_H } from './nodeFactory'
import { freePositions, linePath } from './linePath'
import { CODE_FG, type CodeToken } from './codeTokens'
import { relationEnds, sideDir } from './crowfoot'

export const SANS = "Inter, 'Helvetica Neue', Arial, sans-serif"
export const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace"
export const BG = '#0b0f19'
const INK = '#dfe2f1'

/** Text width in px. In the browser uses canvas.measureText; default: per-character estimate. */
export type Measure = (text: string, size: number, weight: number, mono: boolean) => number
export const approxMeasure: Measure = (text, size, weight, mono) => text.length * size * (mono ? 0.6 : weight >= 600 ? 0.58 : 0.55)

export type SvgInput = {
  nodes: AppNode[]
  edges: AppEdge[]
  /** arrow routes from the router (useRoutes) — arrows without a route are drawn as simple lines */
  routes?: Map<string, Route>
  /** imageId → data URL */
  images?: Record<string, string>
  /** nodeId → colored code lines */
  code?: Record<string, CodeToken[][]>
  measure?: Measure
  /** only selected nodes (+ contents of selected frames) and the arrows between them */
  selectedOnly?: boolean
  /** background color; null = transparent */
  background?: string | null
  padding?: number
  /** clipPath id prefix — must be unique when several SVGs are inlined on one page */
  idPrefix?: string
}
export type SvgOutput = { svg: string; width: number; height: number; nodeCount: number }

// ---------------------------------------------------------------- SVG utilities

const r2 = (n: number) => Math.round(n * 100) / 100
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
type Attrs = Record<string, string | number | undefined | null | false>
function el(tag: string, attrs: Attrs, children?: string): string {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => `${k}="${typeof v === 'number' ? r2(v) : esc(String(v))}"`)
    .join(' ')
  return children === undefined ? `<${tag} ${a}/>` : `<${tag} ${a}>${children}</${tag}>`
}

/** 3/4/6/8-digit hex color → 6-digit color + opacity (svg2pdf & Illustrator do not understand #rrggbbaa). */
export function paint(c: string, alpha = 1): { color: string; opacity: number } {
  const m = c.trim().match(/^#([0-9a-f]{3,8})$/i)
  if (!m) return { color: c, opacity: alpha }
  let h = m[1]
  if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('')
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
  return { color: `#${h.slice(0, 6).toLowerCase()}`, opacity: Math.round(a * alpha * 1000) / 1000 }
}
const fill = (c: string, alpha = 1): Attrs => { const p = paint(c, alpha); return { fill: p.color, 'fill-opacity': p.opacity < 1 ? p.opacity : undefined } }
const stroke = (c: string, alpha = 1): Attrs => { const p = paint(c, alpha); return { stroke: p.color, 'stroke-opacity': p.opacity < 1 ? p.opacity : undefined } }

// ---------------------------------------------------------------- text

type Font = { size: number; weight: number; mono?: boolean }
/** Wrap text to a maximum width (paragraphs from \n, long words broken per character). */
export function wrapText(text: string, maxW: number, f: Font, measure: Measure): string[] {
  const w = (s: string) => measure(s, f.size, f.weight, !!f.mono)
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (maxW <= 0 || w(para) <= maxW) { out.push(para); continue }
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue
      if (w(line + word) <= maxW) { line += word; continue }
      if (line.trim()) { out.push(line.trimEnd()); line = '' }
      if (/^\s+$/.test(word)) continue
      if (w(word) <= maxW) { line = word; continue }
      for (const ch of word) { if (line && w(line + ch) > maxW) { out.push(line); line = '' } line += ch }
    }
    out.push(line.trimEnd())
  }
  return out
}
/** Truncate a single line with an ellipsis so it fits. */
function ellipsis(text: string, maxW: number, f: Font, measure: Measure): string {
  if (measure(text, f.size, f.weight, !!f.mono) <= maxW) return text
  let s = text
  while (s && measure(`${s}…`, f.size, f.weight, !!f.mono) > maxW) s = s.slice(0, -1)
  return `${s}…`
}

const ASC = 0.969, CONTENT = 1.211 // Inter metrics (em)
type TextOpts = Font & { x: number; top: number; lh: number; color: string; anchor?: 'start' | 'middle' | 'end'; opacity?: number }
/** One <text> per line with an explicit baseline (portable: does not rely on dominant-baseline). */
function textLines(lines: string[], o: TextOpts): string {
  const p = paint(o.color, o.opacity ?? 1)
  return lines.map((line, i) => el('text', {
    x: o.x, y: o.top + i * o.lh + (o.lh - CONTENT * o.size) / 2 + ASC * o.size,
    'font-family': o.mono ? MONO : SANS, 'font-size': o.size, 'font-weight': o.weight === 400 ? undefined : o.weight,
    fill: p.color, 'fill-opacity': p.opacity < 1 ? p.opacity : undefined,
    'text-anchor': o.anchor && o.anchor !== 'start' ? o.anchor : undefined, 'xml:space': 'preserve',
  }, esc(line))).join('')
}

// ---------------------------------------------------------------- arrowheads

type Dir = { x: number; y: number }
export { sideDir }
function arrowHead(tip: Dir, d: Dir, color: string, open = false, len = 11, half = 5.5): string {
  const bx = tip.x - d.x * len, by = tip.y - d.y * len
  const nx = -d.y * half, ny = d.x * half
  const pts = `M${r2(bx + nx)} ${r2(by + ny)}L${r2(tip.x)} ${r2(tip.y)}L${r2(bx - nx)} ${r2(by - ny)}`
  return open
    ? el('path', { d: pts, fill: 'none', ...stroke(color), 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })
    : el('path', { d: `${pts}Z`, ...fill(color) })
}

function linePaint(style: EdgeStyle): Attrs {
  return { fill: 'none', ...stroke(style.color), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': style.dashed || style.animated ? '7 5' : undefined }
}

// ---------------------------------------------------------------- node

type Ctx = { measure: Measure; images: Record<string, string>; code: Record<string, CodeToken[][]>; uid: () => string }
type Box = { x: number; y: number; w: number; h: number }
const boxOf = (n: AppNode): Box => { const s = nodeSize(n); return { x: n.position.x, y: n.position.y, w: s.width, h: s.height } }

function renderShape(n: ShapeNodeT, b: Box, c: Ctx): string {
  const def = SHAPES[n.data.shape] ?? SHAPES.process
  const fillA = n.data.shape === 'annotation' ? null : n.data.color
  const paths = def.paths(b.w, b.h).map((p) => el('path', {
    d: p.d, ...(p.fill && fillA ? fill(fillA, 0x1f / 255) : { fill: 'none' }), ...stroke(n.data.color),
    'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': p.dashed ? '5 4' : undefined,
  })).join('')
  const [t, r, bt, l] = def.inset
  const small = n.data.shape === 'connector' || n.data.shape === 'offpage'
  const f: Font = { size: small ? 12 : 13, weight: 600 }
  const iw = b.w * (1 - l - r), ih = b.h * (1 - t - bt)
  const lh = f.size * 1.25
  const lines = wrapText(n.data.label, iw, f, c.measure)
  const top = b.h * t + ih / 2 - (lines.length * lh) / 2
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` }, paths + textLines(lines, { ...f, x: b.w * l + iw / 2, top, lh, color: INK, anchor: 'middle' }))
}

const LANG_LABEL: Record<string, string> = { javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java', cpp: 'C++', sql: 'SQL', html: 'HTML', css: 'CSS', json: 'JSON' }
function renderCode(n: CodeNodeT, b: Box, c: Ctx): string {
  const { w, h } = b
  const clip = c.uid()
  const HEAD = 33, LH = 17.5, FS = 12.5
  const lines = c.code[n.id] ?? n.data.code.split('\n').map((l) => (l ? [{ text: l, color: CODE_FG }] : []))
  const charW = c.measure('0', FS, 400, true)
  const gutterW = Math.max(20, String(lines.length).length * charW) + 8
  const textX = gutterW + 1 + 6
  const maxLines = Math.max(0, Math.floor((h - HEAD - 4) / LH) + 1)
  // lines longer than the card width are wrapped as in the editor (soft wrap); line numbers only on the first segment
  const maxCols = Math.floor((w - textX - 2) / charW)
  const rows = lines.flatMap((toks, i) => wrapTokens(toks, maxCols).map((r, k) => ({ toks: r, num: k === 0 ? i + 1 : 0 })))
  const body = rows.slice(0, maxLines).map(({ toks, num: lineNo }, i) => {
    const y = HEAD + 4 + i * LH + (LH - CONTENT * FS) / 2 + ASC * FS
    const num = lineNo ? el('text', { x: gutterW - 3, y, 'font-family': MONO, 'font-size': FS, fill: '#787c99', 'text-anchor': 'end' }, String(lineNo)) : ''
    // consecutive tokens on one line → colored <tspan> (x position follows the text flow)
    const spans = toks.filter((tk) => tk.text).map((tk) => el('tspan', { fill: tk.color }, esc(tk.text))).join('')
    return num + (spans ? el('text', { x: textX, y, 'font-family': MONO, 'font-size': FS, fill: CODE_FG, 'xml:space': 'preserve' }, spans) : '')
  }).join('')
  const lang = (LANG_LABEL[n.data.language] ?? n.data.language).toUpperCase()
  const langF: Font = { size: 10.5, weight: 500, mono: true }
  const langW = c.measure(lang, langF.size, langF.weight, true) + 30
  const langX = w - 12 - 21 - 8 - langW
  const titleF: Font = { size: 11.5, weight: 400, mono: true }
  const title = ellipsis(n.data.title, Math.max(20, langX - 8 - 87), titleF, c.measure)
  const dots = ['#ff5f57', '#febc2e', '#28c840'].map((col, i) => el('circle', { cx: 17 + i * 16, cy: HEAD / 2, r: 5, fill: col })).join('')
  // small </> icon & copy icon
  const icon = el('path', { d: `M70 ${HEAD / 2 - 4}L66 ${HEAD / 2}L70 ${HEAD / 2 + 4}M75 ${HEAD / 2 - 4}L79 ${HEAD / 2}L75 ${HEAD / 2 + 4}`, fill: 'none', ...stroke(n.data.color), 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  const cx = w - 12 - 17
  const copy = el('rect', { x: cx + 3, y: HEAD / 2 - 3, width: 8, height: 8, rx: 1.5, fill: 'none', ...stroke('#958da1'), 'stroke-width': 1.2 })
    + el('path', { d: `M${cx} ${HEAD / 2 + 2}V${HEAD / 2 - 6}H${cx + 8}`, fill: 'none', ...stroke('#958da1'), 'stroke-width': 1.2 })
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` },
    el('defs', {}, el('clipPath', { id: clip }, el('rect', { width: w, height: h, rx: 12 })))
    + el('rect', { width: w, height: h, rx: 12, ...fill('#141823', 0.95) })
    + el('g', { 'clip-path': `url(#${clip})` },
      el('rect', { width: w, height: HEAD, fill: '#10141e' })
      + el('line', { x1: 0, x2: w, y1: HEAD, y2: HEAD, stroke: '#252b3a' })
      + el('line', { x1: gutterW + 1, x2: gutterW + 1, y1: HEAD, y2: h, stroke: '#252b3a' })
      + body)
    + el('rect', { x: 0.5, y: 0.5, width: w - 1, height: h - 1, rx: 11.5, fill: 'none', stroke: '#2a3142' })
    + dots + icon
    + textLines([title], { ...titleF, x: 87, top: HEAD / 2 - 8, lh: 16, color: '#958da1' })
    + el('rect', { x: langX, y: HEAD / 2 - 10, width: langW, height: 20, rx: 6, fill: '#1c1f2a', stroke: '#252b3a' })
    + textLines([lang], { ...langF, x: langX + 6, top: HEAD / 2 - 8, lh: 16, color: n.data.color === '#64748b' ? '#cbd5e1' : '#d2bbff' })
    + el('path', { d: `M${langX + langW - 14} ${HEAD / 2 - 2}l3 3l3 -3`, fill: 'none', stroke: '#958da1', 'stroke-width': 1.2, 'stroke-linecap': 'round' })
    + copy)
}

function renderText(n: TextNodeT, b: Box, c: Ctx): string {
  const f: Font = { size: n.data.fontSize, weight: 700 }
  const lh = f.size * 1.15
  // node width slightly relaxed: canvas measurement does not always match the DOM exactly
  const lines = wrapText(n.data.text, b.w - 16 + 4, f, c.measure)
  return textLines(lines, { ...f, x: b.x + 8, top: b.y + 4, lh, color: n.data.color === '#64748b' ? '#94a3b8' : n.data.color })
}

function renderSticky(n: StickyNodeT, b: Box, c: Ctx): string {
  const f: Font = { size: 13, weight: 500 }
  const lines = wrapText(n.data.text, b.w - 24, f, c.measure)
  const maxLines = Math.max(1, Math.floor((b.h - 24) / (13 * 1.375)))
  return el('g', { transform: `rotate(-1 ${r2(b.x + b.w / 2)} ${r2(b.y + b.h / 2)})` },
    el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 6, ...fill(n.data.color) })
    + textLines(lines.slice(0, maxLines), { ...f, x: b.x + 12, top: b.y + 12, lh: 13 * 1.375, color: '#1e293b' }))
}

function renderImage(n: ImageNodeT, b: Box, c: Ctx): string {
  const href = c.images[n.data.imageId]
  const clip = c.uid()
  const rx = Math.min(n.data.radius, b.w / 2, b.h / 2)
  const content = href
    ? el('image', { x: b.x, y: b.y, width: b.w, height: b.h, href, 'xlink:href': href, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${clip})` })
    : el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx, fill: '#1c1f2a', stroke: '#3a4152', 'stroke-dasharray': '4 3' })
      + textLines(['Image not found'], { size: 12, weight: 400, x: b.x + b.w / 2, top: b.y + b.h / 2 - 8, lh: 16, color: '#958da1', anchor: 'middle' })
  return el('defs', {}, el('clipPath', { id: clip }, el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx }))) + content
}

function renderFrame(n: FrameNodeT, b: Box, c: Ctx): string {
  const f: Font = { size: 12.5, weight: 600 }
  const title = ellipsis(n.data.title, b.w - 36, f, c.measure)
  const chipW = c.measure(title, f.size, f.weight, false) + 12
  return el('rect', { x: b.x + 1, y: b.y + 1, width: b.w - 2, height: b.h - 2, rx: 15, ...fill(n.data.color, 0x14 / 255), ...stroke(n.data.color, 0.5), 'stroke-width': 2, 'stroke-dasharray': '6 4' })
    + (title ? el('rect', { x: b.x + 12, y: b.y + 10, width: chipW, height: 21, rx: 6, ...fill(n.data.color, 0x2e / 255) })
      + textLines([title], { ...f, x: b.x + 18, top: b.y + 10, lh: 21, color: INK, opacity: 0.9 }) : '')
}

function renderSwimlane(n: SwimlaneNodeT, b: Box, c: Ctx): string {
  const { color, orientation } = n.data
  const horiz = orientation === 'horizontal'
  const clip = c.uid()
  const parts: string[] = []
  const bands = laneBands(n)
  bands.forEach((band, i) => {
    if (i % 2) parts.push(el('rect', { x: band.x1, y: band.y1, width: band.x2 - band.x1, height: band.y2 - band.y1, ...fill(color, 0x0a / 255) }))
    if (i > 0) parts.push(horiz
      ? el('line', { x1: band.x1, x2: band.x2, y1: band.y1, y2: band.y1, ...stroke(color, 0x55 / 255) })
      : el('line', { x1: band.x1, x2: band.x1, y1: band.y1, y2: band.y2, ...stroke(color, 0x55 / 255) }))
    const f: Font = { size: 12.5, weight: 600 }
    if (horiz) {
      const hx = band.x1, hy = band.y1, hh = band.y2 - band.y1
      parts.push(el('rect', { x: hx, y: hy, width: LANE_HEAD, height: hh, ...fill(color, 0x1a / 255) }))
      parts.push(el('line', { x1: hx + LANE_HEAD, x2: hx + LANE_HEAD, y1: hy, y2: hy + hh, ...stroke(color, 0x55 / 255) }))
      const label = ellipsis(band.lane.label, hh - 12, f, c.measure)
      const cx = hx + LANE_HEAD / 2, cy = hy + hh / 2
      // text rotated −90° (read bottom to top), as on the canvas
      parts.push(el('g', { transform: `rotate(-90 ${r2(cx)} ${r2(cy)})` }, textLines([label], { ...f, x: cx, top: cy - 8, lh: 16, color: INK, anchor: 'middle', opacity: 0.9 })))
    } else {
      const hy = band.y1 + POOL_TITLE_H, hw = band.x2 - band.x1
      parts.push(el('rect', { x: band.x1, y: hy, width: hw, height: LANE_HEAD, ...fill(color, 0x1a / 255) }))
      parts.push(el('line', { x1: band.x1, x2: band.x2, y1: hy + LANE_HEAD, y2: hy + LANE_HEAD, ...stroke(color, 0x55 / 255) }))
      parts.push(textLines([ellipsis(band.lane.label, hw - 12, f, c.measure)], { ...f, x: band.x1 + hw / 2, top: hy + LANE_HEAD / 2 - 8, lh: 16, color: INK, anchor: 'middle', opacity: 0.9 }))
    }
  })
  const titleF: Font = { size: 13.5, weight: 600 }
  const count = `${n.data.lanes.length} lanes`
  const countW = c.measure(count, 10, 400, true)
  return el('defs', {}, el('clipPath', { id: clip }, el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 12 })))
    + el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 12, ...fill(color, 0x0d / 255) })
    + el('g', { 'clip-path': `url(#${clip})` },
      parts.join('')
      + el('rect', { x: b.x, y: b.y, width: b.w, height: POOL_TITLE_H, ...fill(color, 0x26 / 255) })
      + el('line', { x1: b.x, x2: b.x + b.w, y1: b.y + POOL_TITLE_H, y2: b.y + POOL_TITLE_H, ...stroke(color, 0x66 / 255) }))
    + el('rect', { x: b.x + 1, y: b.y + 1, width: b.w - 2, height: b.h - 2, rx: 11, fill: 'none', ...stroke(color, 0.6), 'stroke-width': 2 })
    + el('rect', { x: b.x + 12, y: b.y + 13, width: 10, height: 10, rx: 2, ...fill(color) })
    + textLines([ellipsis(n.data.title, b.w - 60 - countW, titleF, c.measure)], { ...titleF, x: b.x + 30, top: b.y + POOL_TITLE_H / 2 - 9, lh: 18, color: INK })
    + textLines([count], { size: 10, weight: 400, mono: true, x: b.x + b.w - 12, top: b.y + POOL_TITLE_H / 2 - 8, lh: 16, color: INK, opacity: 0.5, anchor: 'end' })
}

/** 14×14 folder icon or file icon (sheet with a folded corner) at (x, y). */
function treeIcon(x: number, y: number, folder: boolean, color: string): string {
  return folder
    ? el('path', { d: `M${r2(x + 1)} ${r2(y + 3)}h4l1.5 1.5H${r2(x + 13)}V${r2(y + 12)}H${r2(x + 1)}Z`, ...fill(color, 0.2), ...stroke(color), 'stroke-width': 1.3, 'stroke-linejoin': 'round' })
    : el('path', { d: `M${r2(x + 3)} ${r2(y + 1)}h5.5l3 3V${r2(y + 13)}H${r2(x + 3)}ZM${r2(x + 8.5)} ${r2(y + 1)}v3h3`, fill: 'none', ...stroke(color), 'stroke-width': 1.2, 'stroke-linejoin': 'round' })
}

function renderTree(n: TreeNodeT, b: Box, c: Ctx): string {
  const { color, title, source } = n.data
  const rows = parseTree(source)
  const clip = c.uid()
  const R = TREE.ROW, top0 = TREE.HEAD + TREE.PAD_Y
  const cx = (d: number) => TREE.PAD_X + d * TREE.INDENT + 7
  let guides = ''
  const parts: string[] = []
  const nameF: Font = { size: 12.5, weight: 400, mono: true }, commentF: Font = { size: 11, weight: 400, mono: true }
  rows.forEach((r, i) => {
    const top = top0 + i * R, mid = top + R / 2
    r.guides.forEach((g, j) => { if (g) guides += `M${cx(j)} ${top}V${top + R}` })
    if (r.depth > 0) { const x = cx(r.depth - 1); guides += `M${x} ${top}V${r.last ? mid : top + R}M${x} ${mid}H${TREE.PAD_X + r.depth * TREE.INDENT - 3}` }
    if ((rows[i + 1]?.depth ?? -1) > r.depth) guides += `M${cx(r.depth)} ${mid + 8}V${top + R}`
    const kind = fileKind(r)
    const ix = TREE.PAD_X + r.depth * TREE.INDENT
    parts.push(treeIcon(ix, mid - 7, r.folder, kind === 'folder' ? color : FILE_COLOR[kind]))
    const tx = ix + 20, maxW = b.w - tx - TREE.PAD_X
    const name = ellipsis(r.name, maxW, nameF, c.measure)
    parts.push(textLines([name], { ...nameF, weight: r.folder ? 500 : 400, x: tx, top, lh: R, color: INK, opacity: r.folder ? 1 : 0.85 }))
    if (r.comment) {
      const cx2 = tx + c.measure(name, nameF.size, 400, true) + 8
      if (cx2 < b.w - TREE.PAD_X - 20) parts.push(textLines([ellipsis(`— ${r.comment}`, b.w - TREE.PAD_X - cx2, commentF, c.measure)], { ...commentF, x: cx2, top, lh: R, color: '#6b7280' }))
    }
  })
  const titleF: Font = { size: 13, weight: 600 }
  const count = `${rows.filter((r) => r.folder).length} folder · ${rows.filter((r) => !r.folder).length} file`
  const countW = c.measure(count, 10, 400, true)
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` },
    el('defs', {}, el('clipPath', { id: clip }, el('rect', { width: b.w, height: b.h, rx: 12 })))
    + el('rect', { width: b.w, height: b.h, rx: 12, fill: '#141823' })
    + el('g', { 'clip-path': `url(#${clip})` },
      el('rect', { width: b.w, height: TREE.HEAD, ...fill(color, 0x1f / 255) })
      + el('line', { x1: 0, x2: b.w, y1: TREE.HEAD, y2: TREE.HEAD, ...stroke(color, 0x55 / 255) })
      + (guides ? el('path', { d: guides, fill: 'none', stroke: '#3a4152' }) : '')
      + parts.join(''))
    + el('rect', { x: 0.5, y: 0.5, width: b.w - 1, height: b.h - 1, rx: 11.5, fill: 'none', stroke: '#2a3142' })
    + treeIcon(12, TREE.HEAD / 2 - 7, true, color)
    + textLines([ellipsis(title, b.w - 48 - countW - 12, titleF, c.measure)], { ...titleF, x: 33, top: TREE.HEAD / 2 - 9, lh: 18, color: INK })
    + textLines([count], { size: 10, weight: 400, mono: true, x: b.w - 12, top: TREE.HEAD / 2 - 8, lh: 16, color: '#6b7280', anchor: 'end' }))
}

/** API call card: method + contract title (no URL), as on the canvas. */
function renderApiCall(n: ApiCallNodeT, b: Box, c: Ctx): string {
  const P = 12
  const methodF: Font = { size: 11, weight: 700, mono: true }
  const titleF: Font = { size: 13, weight: 600 }
  const mw = c.measure(n.data.method, methodF.size, methodF.weight, true)
  const top = b.y + b.h / 2 - 9
  return el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 8, fill: '#141823', stroke: '#2a3142', 'stroke-width': 1.5 })
    + textLines([n.data.method], { ...methodF, x: b.x + P, top, lh: 18, color: METHOD_COLOR[n.data.method] ?? INK })
    + textLines([ellipsis(n.data.title || 'API call', b.w - P * 2 - mw - 8, titleF, c.measure)], { ...titleF, x: b.x + P + mw + 8, top, lh: 18, color: INK })
}

function renderApi(n: ApiNodeT, b: Box, c: Ctx): string {
  const d = n.data
  const clip = c.uid()
  const W = b.w, P = API.PAD_X
  const code: Font = { size: 11.5, weight: 400, mono: true }
  const parts: string[] = []
  const charW = c.measure('0', code.size, 400, true)
  /** one line of colored tokens, truncated to the maximum width */
  const tokLine = (toks: { text: string; color: string }[], x: number, top: number, maxW: number) => {
    let room = Math.max(0, Math.floor(maxW / charW))
    const spans: string[] = []
    for (const t of toks) {
      if (room <= 0) break
      const text = t.text.length > room ? `${t.text.slice(0, Math.max(0, room - 1))}…` : t.text
      room -= text.length
      spans.push(el('tspan', { fill: t.color }, esc(text)))
    }
    const y = top + (API.ROW - CONTENT * code.size) / 2 + ASC * code.size
    return spans.length ? el('text', { x, y, 'font-family': MONO, 'font-size': code.size, 'xml:space': 'preserve' }, spans.join('')) : ''
  }
  for (const blk of apiLayout(d).blocks) {
    switch (blk.kind) {
      case 'text':
        blk.lines.forEach((l, i) => parts.push(textLines([ellipsis(l, W - P * 2, { size: 12, weight: 400 }, c.measure)], { size: 12, weight: 400, x: P, top: blk.y + i * API.ROW, lh: API.ROW, color: '#958da1' })))
        break
      case 'section': {
        const f: Font = { size: 10, weight: 600, mono: true }
        const label = blk.label.toUpperCase()
        const lw = c.measure(label, f.size, f.weight, true) + label.length * 1.5
        const ty = blk.y + API.SECTION - 6 - 14
        parts.push(el('text', { x: P, y: ty + 14 - 3.5, 'font-family': MONO, 'font-size': 10, 'font-weight': 600, 'letter-spacing': 1.5, fill: '#6b7280' }, esc(label)))
        let x = P + lw + 8
        if (blk.extra) {
          const ew = c.measure(blk.extra, 9.5, 400, true) + 12
          parts.push(el('rect', { x, y: ty, width: ew, height: 16, rx: 3, fill: '#ffffff', 'fill-opacity': 0.06 }) + textLines([blk.extra], { size: 9.5, weight: 400, mono: true, x: x + ew / 2, top: ty, lh: 16, color: '#6b7280', anchor: 'middle' }))
          x += ew + 8
        }
        parts.push(el('line', { x1: x, x2: W - P, y1: ty + 8.5, y2: ty + 8.5, stroke: '#2a3142' }))
        break
      }
      case 'kv':
        blk.rows.forEach((r, i) => {
          const toks = [{ text: r.key, color: CODE_COLORS.key }]
          if (r.value) toks.push({ text: ': ', color: CODE_COLORS.punct }, { text: r.value, color: CODE_COLORS.string })
          if (r.note) toks.push({ text: `  — ${r.note}`, color: '#6b7280' })
          parts.push(tokLine(toks, P, blk.y + i * API.ROW, W - P * 2))
        })
        break
      case 'code':
        parts.push(el('rect', { x: P, y: blk.y, width: W - P * 2, height: blk.lines.length * API.ROW, rx: 6, fill: '#0f131d' }))
        blk.lines.forEach((l, i) => parts.push(tokLine(highlightLine(l), P + 10, blk.y + i * API.ROW, W - P * 2 - 20)))
        break
      case 'response': {
        const col = statusColor(blk.res.status), cy = blk.y + API.RESP / 2
        const st = String(blk.res.status)
        const sw = c.measure(st, 12, 700, true)
        parts.push(el('circle', { cx: P + 4, cy, r: 4, fill: col }))
        parts.push(textLines([st], { size: 12, weight: 700, mono: true, x: P + 16, top: cy - 8, lh: 16, color: col }))
        if (blk.res.description) parts.push(textLines([ellipsis(blk.res.description, W - P * 2 - 24 - sw, { size: 12, weight: 400 }, c.measure)], { size: 12, weight: 400, x: P + 16 + sw + 8, top: cy - 8, lh: 16, color: '#958da1' }))
        break
      }
    }
  }
  // header: title + method & URL line
  const mc = METHOD_COLOR[d.method] ?? '#64748b'
  const mF: Font = { size: 11.5, weight: 700, mono: true }
  const mw = c.measure(d.method, mF.size, mF.weight, true) + 16
  const uy = API.TITLE + API.URL / 2
  const ux = P + mw + 10
  const urlRoom = Math.floor((W - ux - P) / c.measure('0', 13, 400, true))
  let used = 0
  const urlSpans = urlParts(d.url || '/path').map((p) => {
    const left = urlRoom - used
    if (left <= 0) return ''
    const t = p.text.length > left ? `${p.text.slice(0, Math.max(0, left - 1))}…` : p.text
    used += t.length
    return el('tspan', { fill: !d.url ? '#6b7280' : p.param ? '#e0af68' : INK }, esc(t))
  }).join('')
  const titleF: Font = { size: 13, weight: 600 }
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` },
    el('defs', {}, el('clipPath', { id: clip }, el('rect', { width: W, height: b.h, rx: 12 })))
    + el('rect', { width: W, height: b.h, rx: 12, fill: '#141823' })
    + el('g', { 'clip-path': `url(#${clip})` },
      el('rect', { width: W, height: API.TITLE, ...fill(d.color, 0x1a / 255) })
      + el('line', { x1: 0, x2: W, y1: API.TITLE, y2: API.TITLE, stroke: '#2a3142' })
      + el('line', { x1: 0, x2: W, y1: API.TITLE + API.URL, y2: API.TITLE + API.URL, stroke: '#2a3142' })
      + parts.join(''))
    + el('rect', { x: 0.5, y: 0.5, width: W - 1, height: b.h - 1, rx: 11.5, fill: 'none', stroke: '#2a3142' })
    // simple webhook icon: three connected dots
    + el('path', { d: `M${P + 7} ${API.TITLE / 2 - 4}L${P + 3} ${API.TITLE / 2 + 4}H${P + 11}Z`, fill: 'none', ...stroke(d.color), 'stroke-width': 1.4, 'stroke-linejoin': 'round' })
    + textLines([ellipsis(d.title, W - 70, titleF, c.measure)], { ...titleF, x: P + 21, top: API.TITLE / 2 - 9, lh: 18, color: INK })
    + textLines(['API'], { size: 10, weight: 400, mono: true, x: W - P, top: API.TITLE / 2 - 8, lh: 16, color: '#6b7280', anchor: 'end' })
    + el('rect', { x: P, y: uy - 10, width: mw, height: 20, rx: 6, ...fill(mc, 0x22 / 255), ...stroke(mc, 0x55 / 255) })
    + textLines([d.method], { ...mF, x: P + mw / 2, top: uy - 8, lh: 16, color: mc, anchor: 'middle' })
    + el('text', { x: ux, y: uy - 8 + (16 - CONTENT * 13) / 2 + ASC * 13, 'font-family': MONO, 'font-size': 13, 'xml:space': 'preserve' }, urlSpans))
}

function renderTable(n: TableNodeT, b: Box, c: Ctx): string {
  const { color, columns, name } = n.data
  const clip = c.uid()
  const parts: string[] = []
  const nameF: Font = { size: 13.5, weight: 600 }
  columns.forEach((col, i) => {
    const y = b.y + TABLE.HEAD + i * TABLE.ROW, cy = y + TABLE.ROW / 2
    if (i % 2) parts.push(el('rect', { x: b.x, y, width: b.w, height: TABLE.ROW, fill: '#ffffff', 'fill-opacity': 0.02 }))
    const ix = b.x + 18
    if (col.pk) parts.push(el('circle', { cx: ix - 2.5, cy, r: 3.2, fill: 'none', stroke: '#f59e0b', 'stroke-width': 1.5 }) + el('path', { d: `M${r2(ix + 0.7)} ${r2(cy)}H${r2(ix + 6)}V${r2(cy + 2.5)}M${r2(ix + 4)} ${r2(cy)}V${r2(cy + 2)}`, fill: 'none', stroke: '#f59e0b', 'stroke-width': 1.5, 'stroke-linecap': 'round' }))
    else if (col.fk) parts.push(el('path', { d: `M${r2(ix - 5)} ${r2(cy + 2)}l3 -3a2.2 2.2 0 0 1 3 3l-1 1M${r2(ix + 5)} ${r2(cy - 2)}l-3 3a2.2 2.2 0 0 1 -3 -3l1 -1`, fill: 'none', stroke: '#22d3ee', 'stroke-width': 1.4, 'stroke-linecap': 'round' }))
    const typeF: Font = { size: 11, weight: 400, mono: true }
    const typeW = Math.min(c.measure(col.type, 11, 400, true), b.w * 0.45)
    const type = ellipsis(col.type, b.w * 0.45, typeF, c.measure)
    const typeRight = b.x + b.w - 20
    let nameMax = typeRight - typeW - 8 - (b.x + 32)
    if (col.unique && !col.pk) {
      const ux = typeRight - typeW - 6 - 20
      parts.push(el('rect', { x: ux, y: cy - 7, width: 20, height: 14, rx: 3, fill: 'none', stroke: '#3a4152' }) + textLines(['UQ'], { size: 9, weight: 400, mono: true, x: ux + 10, top: cy - 7, lh: 14, color: '#958da1', anchor: 'middle' }))
      nameMax -= 26
    }
    parts.push(textLines([ellipsis(col.name, nameMax, { size: 12.5, weight: col.pk ? 600 : 400 }, c.measure)], { size: 12.5, weight: col.pk ? 600 : 400, x: b.x + 32, top: y + 6, lh: 16, color: INK, opacity: col.pk ? 1 : 0.9 }))
    parts.push(textLines([type], { ...typeF, x: typeRight, top: y + 6, lh: 16, color: '#958da1', anchor: 'end' }))
    if (col.nullable) parts.push(textLines(['?'], { ...typeF, x: b.x + b.w - 10, top: y + 6, lh: 16, color: '#7d7a8f', anchor: 'middle' }))
  })
  const icon = el('path', { d: `M${r2(b.x + 12)} ${r2(b.y + 13)}h13v12h-13zM${r2(b.x + 12)} ${r2(b.y + 17)}h13M${r2(b.x + 12)} ${r2(b.y + 21)}h13M${r2(b.x + 18.5)} ${r2(b.y + 17)}v8`, fill: 'none', ...stroke(color), 'stroke-width': 1.3, 'stroke-linejoin': 'round' })
  return el('defs', {}, el('clipPath', { id: clip }, el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 12 })))
    + el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 12, fill: '#141823' })
    + el('g', { 'clip-path': `url(#${clip})` },
      el('rect', { x: b.x, y: b.y, width: b.w, height: TABLE.HEAD, ...fill(color, 0x26 / 255) })
      + el('line', { x1: b.x, x2: b.x + b.w, y1: b.y + TABLE.HEAD, y2: b.y + TABLE.HEAD, ...stroke(color, 0x66 / 255) })
      + parts.join(''))
    + el('rect', { x: b.x + 0.5, y: b.y + 0.5, width: b.w - 1, height: b.h - 1, rx: 11.5, fill: 'none', stroke: '#2a3142' })
    + icon + textLines([ellipsis(name, b.w - 50, nameF, c.measure)], { ...nameF, x: b.x + 33, top: b.y + TABLE.HEAD / 2 - 9, lh: 18, color: INK })
}

function renderArrow(n: ArrowNodeT, b: Box): string {
  const d = n.data
  const style: EdgeStyle = { line: d.line, dashed: d.dashed, arrow: d.arrow, color: d.color, animated: d.animated }
  const [p1, p2] = freePositions(d.x1, d.y1, d.x2, d.y2)
  const [path] = linePath(style.line, { x: d.x1, y: d.y1, pos: p1 }, { x: d.x2, y: d.y2, pos: p2 })
  const heads = (style.arrow !== 'none' ? arrowHead({ x: d.x2, y: d.y2 }, sideDir(p2), style.color) : '')
    + (style.arrow === 'both' ? arrowHead({ x: d.x1, y: d.y1 }, sideDir(p1), style.color) : '')
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` }, el('path', { d: path, ...linePaint(style) }) + heads)
}

// ---- sequence diagram (mirrors SequenceNode)
const SEQ_LINE = '#9aa3b8', SEQ_FILL = '#171b26'
function seqHead(p: Participant, x: number, y: number, w: number, color: string, measure: Measure, dim: boolean): string {
  const h = SEQ.HEAD_H
  const sw = 1.6
  let shape: string
  if (p.kind === 'actor') {
    const cx = x + w / 2, t = y + 3
    shape = el('circle', { cx, cy: t + 7, r: 6.5, fill: SEQ_FILL, ...stroke(color), 'stroke-width': sw })
      + el('path', { d: `M${r2(cx)} ${t + 13.5}V${t + 26}M${r2(cx - 10)} ${t + 18}H${r2(cx + 10)}M${r2(cx)} ${t + 26}L${r2(cx - 8)} ${t + 36}M${r2(cx)} ${t + 26}L${r2(cx + 8)} ${t + 36}`, fill: 'none', ...stroke(color), 'stroke-width': sw, 'stroke-linecap': 'round' })
  } else if (p.kind === 'database') {
    shape = el('g', { transform: `translate(${r2(x)} ${r2(y)})` }, SHAPES.database.paths(w, h).map((s) => el('path', { d: s.d, fill: s.fill ? SEQ_FILL : 'none', ...stroke(color), 'stroke-width': sw })).join(''))
  } else if (p.kind === 'queue') {
    const r = 9
    shape = el('path', { d: `M${r2(x + r)} ${y + 1}H${r2(x + w - r)}A${r} ${h / 2 - 1} 0 0 1 ${r2(x + w - r)} ${y + h - 1}H${r2(x + r)}A${r} ${h / 2 - 1} 0 0 1 ${r2(x + r)} ${y + 1}Z`, fill: SEQ_FILL, ...stroke(color), 'stroke-width': sw })
      + el('path', { d: `M${r2(x + w - r)} ${y + 1}A${r} ${h / 2 - 1} 0 0 0 ${r2(x + w - r)} ${y + h - 1}`, fill: 'none', ...stroke(color), 'stroke-width': sw })
  } else {
    shape = el('rect', { x: x + 0.8, y: y + 0.8, width: w - 1.6, height: h - 1.6, rx: 9, fill: SEQ_FILL, ...stroke(color), 'stroke-width': sw })
  }
  const f: Font = { size: 12.5, weight: 600 }
  const top = p.kind === 'actor' ? y + h - 17 : p.kind === 'database' ? y + 16 : y
  const height = p.kind === 'actor' ? 17 : h - (p.kind === 'database' ? 16 : 0)
  const label = ellipsis(p.label, w - 12, f, measure)
  return shape + textLines([label], { ...f, x: x + w / 2, top: top + height / 2 - 8, lh: 16, color: INK, anchor: 'middle', opacity: dim ? 0.7 : 1 })
}

function renderSequence(n: SequenceNodeT, b: Box, c: Ctx): string {
  const d = n.data
  const L = layoutSequence(d)
  const nums = messageNumbers(d)
  const { ACT_W, PAD } = SEQ
  const parts: string[] = []
  parts.push(el('rect', { x: 0.5, y: 0.5, width: L.width - 1, height: L.height - 1, rx: 16, ...fill('#0f131d', 0.9), stroke: '#252b3a' }))
  const mono11: Font = { size: 11, weight: 400, mono: true }
  ;(d.boxes ?? []).forEach((bx, k) => {
    const r = L.boxes[k]
    const col = bx.color && bx.color !== 'transparent' ? bx.color : '#8b93a7'
    parts.push(el('rect', { x: r.x1, y: r.y1, width: r.x2 - r.x1, height: r.y2 - r.y1, rx: 10, ...fill(col, bx.color === 'transparent' ? 0 : 0.08), ...stroke(col, 0.45), 'stroke-dasharray': '4 3' }))
    if (bx.label) parts.push(textLines([ellipsis(bx.label, r.x2 - r.x1 - 16, { size: 11, weight: 600, mono: true }, c.measure)], { size: 11, weight: 600, mono: true, x: r.x1 + 8, top: r.y1 + 4, lh: 15, color: INK, opacity: 0.7 }))
  })
  d.fragments.forEach((f, k) => {
    const r = L.frags[k]
    const tabW = f.kind.length * 7.5 + 18
    parts.push(el('rect', { x: r.x1, y: r.y1, width: r.x2 - r.x1, height: r.y2 - r.y1, rx: 6, ...fill(d.color, 0x0f / 255), stroke: '#5d6680', 'stroke-width': 1.2 }))
    parts.push(el('path', { d: `M${r2(r.x1)} ${r2(r.y1 + 6)}Q${r2(r.x1)} ${r2(r.y1)} ${r2(r.x1 + 6)} ${r2(r.y1)}H${r2(r.x1 + tabW)}V${r2(r.y1 + 12)}L${r2(r.x1 + tabW - 6)} ${r2(r.y1 + 19)}H${r2(r.x1)}Z`, fill: '#2a3142', stroke: '#5d6680', 'stroke-width': 1.2 }))
    parts.push(textLines([f.kind], { size: 11, weight: 700, mono: true, x: r.x1 + 8, top: r.y1 + 2, lh: 15, color: INK }))
    if (f.label) parts.push(textLines([`[${f.label}]`], { ...mono11, x: r.x1 + tabW + 8, top: r.y1 + 2, lh: 15, color: INK, opacity: 0.75 }))
    r.elses.forEach((ey, j) => {
      parts.push(el('line', { x1: r.x1, x2: r.x2, y1: ey + 4, y2: ey + 4, stroke: '#5d6680', 'stroke-dasharray': '6 4' }))
      const lbl = f.elses[j]?.label
      if (lbl) parts.push(textLines([`[${lbl}]`], { ...mono11, x: r.x1 + 10, top: ey + 7, lh: 15, color: INK, opacity: 0.75 }))
    })
  })
  for (const l of L.lifelines) {
    const x = L.cols[l.col].x
    parts.push(el('line', { x1: x, x2: x, y1: l.y1, y2: l.y2, stroke: '#4a5164', 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }))
    if (l.destroyed) parts.push(el('path', { d: `M${r2(x - 9)} ${r2(l.y2 - 9)}L${r2(x + 9)} ${r2(l.y2 + 9)}M${r2(x + 9)} ${r2(l.y2 - 9)}L${r2(x - 9)} ${r2(l.y2 + 9)}`, stroke: '#ef4444', 'stroke-width': 2.4, 'stroke-linecap': 'round' }))
  }
  for (const a of L.activations) parts.push(el('rect', { x: L.cols[a.col].x - ACT_W / 2 + (a.depth * ACT_W) / 2, y: a.y1, width: ACT_W, height: Math.max(6, a.y2 - a.y1), rx: 2, fill: '#262c3d', ...stroke(d.color), 'stroke-width': 1.3 }))
  d.messages.forEach((m, i) => {
    const r = L.rows[i]
    if (isNote(m) && r.note) {
      const nr = r.note, fo = 9
      parts.push(el('path', { d: `M${r2(nr.x1)} ${r2(nr.y1)}H${r2(nr.x2 - fo)}L${r2(nr.x2)} ${r2(nr.y1 + fo)}V${r2(nr.y2)}H${r2(nr.x1)}Z`, fill: '#3a3320', stroke: '#b59a4a', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }))
      parts.push(el('path', { d: `M${r2(nr.x2 - fo)} ${r2(nr.y1)}V${r2(nr.y1 + fo)}H${r2(nr.x2)}`, fill: 'none', stroke: '#b59a4a', 'stroke-width': 1.2 }))
      const f: Font = { size: 11.5, weight: 400 }
      const lines = wrapText(m.label, nr.x2 - nr.x1 - 20, f, c.measure)
      parts.push(textLines(lines, { ...f, x: (nr.x1 + nr.x2) / 2, top: (nr.y1 + nr.y2) / 2 - (lines.length * 15) / 2, lh: 15, color: '#f5e7b8', anchor: 'middle' }))
      return
    }
    const path = r.self ? `M${r2(r.x1)} ${r2(r.y)}H${r2(r.x1 + 40)}V${r2(r.y + 22)}H${r2(r.x2)}` : `M${r2(r.x1)} ${r2(r.y)}H${r2(r.x2)}`
    parts.push(el('path', { d: path, fill: 'none', stroke: SEQ_LINE, 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-dasharray': m.kind === 'reply' ? '6 4' : undefined }))
    const tip = r.self ? { x: r.x2, y: r.y + 22 } : { x: r.x2, y: r.y }
    const dir = r.self ? { x: -1, y: 0 } : { x: Math.sign(r.x2 - r.x1) || 1, y: 0 }
    parts.push(arrowHead(tip, dir, SEQ_LINE, m.kind !== 'sync', 10, 5))
    // label above the arrow (+ number when autonumber)
    const label = m.label
    const tw = c.measure(label, 11, 400, true)
    const badge = d.autonumber && nums[i] !== null ? 20 : 0
    const total = badge + tw + 8
    const left = r.self ? r.x1 + 6 : (r.x1 + r.x2) / 2 - total / 2
    const top = r.y - 20
    if (badge) {
      parts.push(el('circle', { cx: left + 4 + 8, cy: top + 10, r: 8, ...fill(d.color) }))
      parts.push(textLines([String(nums[i])], { size: 9.5, weight: 700, x: left + 12, top: top + 2, lh: 16, color: '#ffffff', anchor: 'middle' }))
    }
    if (label) parts.push(textLines([label], { ...mono11, x: left + 4 + badge, top: top + 2, lh: 16, color: INK, opacity: 0.9 }))
  })
  for (const h of L.heads) { const col = L.cols[h.col]; parts.push(seqHead(d.participants[h.col], col.x - col.w / 2, h.y, col.w, d.color, c.measure, false)) }
  for (const h of L.bottomHeads) { const col = L.cols[h.col]; parts.push(seqHead(d.participants[h.col], col.x - col.w / 2, h.y, col.w, d.color, c.measure, true)) }
  if (d.title) parts.push(textLines([d.title], { size: 15, weight: 600, x: PAD, top: PAD - 4, lh: 22, color: INK }))
  return el('g', { transform: `translate(${r2(b.x)} ${r2(b.y)})` }, parts.join(''))
}

function renderNode(n: AppNode, c: Ctx): string {
  const b = boxOf(n)
  switch (n.type) {
    case 'shape': return renderShape(n, b, c)
    case 'code': return renderCode(n, b, c)
    case 'text': return renderText(n, b, c)
    case 'sticky': return renderSticky(n, b, c)
    case 'image': return renderImage(n, b, c)
    case 'frame': return renderFrame(n, b, c)
    case 'swimlane': return renderSwimlane(n, b, c)
    case 'table': return renderTable(n, b, c)
    case 'tree': return renderTree(n, b, c)
    case 'api': return renderApi(n, b, c)
    case 'arrow': return renderArrow(n, b)
    case 'border': return el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 4, fill: 'none', stroke: n.data.color, 'stroke-width': 1.5 })
    case 'anchor': return el('circle', { cx: b.x + b.w / 2, cy: b.y + b.h / 2, r: b.w / 2, fill: n.data.color })
    case 'sequence': return renderSequence(n, b, c)
    // comments = working discussion, not part of the diagram → not exported (like comments in Figma)
    case 'comment': return ''
    case 'apicall': return renderApiCall(n, b, c)
  }
}

// ---------------------------------------------------------------- edge

type EdgeDraw = { line: string; label: string; bounds: Box[] }
function renderEdge(e: AppEdge, byId: Map<string, AppNode>, routes: Map<string, Route> | undefined, c: Ctx): EdgeDraw | null {
  const s = byId.get(e.source), t = byId.get(e.target)
  if (!s || !t) return null
  const style = edgeStyleOf(e.data)
  const route = routes?.get(e.id)
  let path: string, lx: number, ly: number, start: { x: number; y: number }, end: { x: number; y: number }, sSide: string, tSide: string
  const pts: { x: number; y: number }[] = []
  if (route) {
    path = route.path; lx = route.label.x; ly = route.label.y
    start = route.points[0]; end = route.points[route.points.length - 1]
    sSide = route.sourceSide; tSide = route.targetSide
    pts.push(...route.points)
  } else {
    // no route (e.g. before the router finishes): nearest side based on the dominant axis
    const a = boxOf(s), b = boxOf(t)
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
    const dx = bc.x - ac.x, dy = bc.y - ac.y
    const vertical = Math.abs(dy) / (a.h + b.h) >= (Math.abs(dx) / (a.w + b.w)) * 0.9
    if (vertical) {
      const down = dy >= 0
      start = { x: ac.x, y: down ? a.y + a.h : a.y }; end = { x: bc.x, y: down ? b.y : b.y + b.h }
      sSide = down ? 'bottom' : 'top'; tSide = down ? 'top' : 'bottom'
    } else {
      const right = dx >= 0
      start = { x: right ? a.x + a.w : a.x, y: ac.y }; end = { x: right ? b.x : b.x + b.w, y: bc.y }
      sSide = right ? 'right' : 'left'; tSide = right ? 'left' : 'right'
    }
    ;[path, lx, ly] = linePath(style.line, { ...start, pos: sSide as never }, { ...end, pos: tSide as never })
    pts.push(start, end)
  }
  let line = el('path', { d: path, ...linePaint(style) })
  const rel = e.data?.relation
  if (rel) {
    // ERD relation: crow's foot notation at both ends (same as the canvas)
    for (const ce of relationEnds(rel, !!e.data?.optional, start, sideDir(sSide), end, sideDir(tSide))) {
      line += el('path', { d: ce.d, fill: 'none', ...stroke(style.color), 'stroke-width': 2, 'stroke-linecap': 'round' })
      if (ce.circle) line += el('circle', { ...ce.circle, fill: BG, ...stroke(style.color), 'stroke-width': 1.8 })
    }
  } else {
    if (style.arrow !== 'none') line += arrowHead(end, sideDir(tSide), style.color)
    if (style.arrow === 'both') line += arrowHead(start, sideDir(sSide), style.color)
  }
  const bounds: Box[] = [{ x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)), w: 0, h: 0 }, { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)), w: 0, h: 0 }]
  // label: rounded box, "yes" green / "no" red, as on the canvas
  let label = ''
  const text = typeof e.label === 'string' ? e.label.trim() : ''
  if (text) {
    const tone = /^(ya|yes|true|ok|benar|valid)/i.test(text) ? 'ok' : /^(tidak|no|false|gagal|invalid|salah)/i.test(text) ? 'bad' : 'neutral'
    const col = tone === 'ok' ? { b: '#34d399', t: '#34d399', bg: '#0d1f1a' } : tone === 'bad' ? { b: '#f87171', t: '#f87171', bg: '#241216' } : { b: '#3a4152', t: INK, bg: '#1c1f2a' }
    const f: Font = { size: 10.5, weight: 500, mono: true }
    const w = c.measure(text, f.size, f.weight, true) + 14, h = 19
    label = el('rect', { x: lx - w / 2, y: ly - h / 2, width: w, height: h, rx: 6, fill: col.bg, ...stroke(col.b, tone === 'neutral' ? 1 : 0.5) })
      + textLines([text], { ...f, x: lx, top: ly - h / 2, lh: h, color: col.t, anchor: 'middle', opacity: tone === 'neutral' ? 0.8 : 1 })
    bounds.push({ x: lx - w / 2, y: ly - h / 2, w, h })
  }
  return { line, label, bounds }
}

// ---------------------------------------------------------------- document

/** Exported nodes: all, or the selected ones + all contents of selected frames. Comments are never included. */
export function exportedNodes(all: AppNode[], selectedOnly: boolean): AppNode[] {
  const nodes = all.filter((n) => n.type !== 'comment')
  if (!selectedOnly) return nodes
  const ids = new Set(nodes.filter((n) => n.selected).map((n) => n.id))
  for (const n of nodes) if (n.selected && isContainer(n)) for (const d of descendants(n.id, nodes)) ids.add(d)
  return nodes.filter((n) => ids.has(n.id))
}

export function buildSvg(input: SvgInput): SvgOutput | null {
  const measure = input.measure ?? approxMeasure
  const nodes = exportedNodes(input.nodes, !!input.selectedOnly)
  if (!nodes.length) return null
  const ids = new Set(nodes.map((n) => n.id))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let k = 0
  const ctx: Ctx = { measure, images: input.images ?? {}, code: input.code ?? {}, uid: () => `${input.idPrefix ?? 'cf'}${++k}` }

  const ordered = frameFirst(nodes)
  const frames = ordered.filter(isContainer)
  const others = ordered.filter((n) => !isContainer(n))
  const pinned = new Set(nodes.filter(isPinned).map((n) => n.id))
  const edges = input.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).flatMap((e) => {
    const draw = renderEdge(e, byId, input.routes, ctx)
    return draw ? [{ ...draw, above: pinned.has(e.source) || pinned.has(e.target) }] : []
  })
  const lines = (above: boolean) => edges.filter((e) => e.above === above).map((e) => e.line).join('')

  // bounds: nodes + arrow routes + arrow labels
  const boxes = [...nodes.map(boxOf), ...edges.flatMap((e) => e.bounds)]
  const pad = input.padding ?? 40
  const x1 = Math.min(...boxes.map((b) => b.x)) - pad, y1 = Math.min(...boxes.map((b) => b.y)) - pad
  const x2 = Math.max(...boxes.map((b) => b.x + b.w)) + pad, y2 = Math.max(...boxes.map((b) => b.y + b.h)) + pad
  const width = Math.ceil(x2 - x1), height = Math.ceil(y2 - y1)

  // layer order as on the canvas: frames → arrow lines → nodes → arrows of pinned elements → borders → anchors → arrow labels
  const body = frames.map((n) => renderNode(n, ctx)).join('')
    + el('g', { id: 'edges' }, lines(false))
    + others.filter((n) => !isPinnable(n)).map((n) => renderNode(n, ctx)).join('')
    + (pinned.size ? el('g', { id: 'edges-on-images' }, lines(true)) : '')
    + ['border', 'anchor'].flatMap((t) => others.filter((n) => n.type === t)).map((n) => renderNode(n, ctx)).join('')
    + el('g', { id: 'edge-labels' }, edges.map((e) => e.label).join(''))
  const bg = input.background === undefined ? BG : input.background
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n`
    + el('svg', {
      xmlns: 'http://www.w3.org/2000/svg', 'xmlns:xlink': 'http://www.w3.org/1999/xlink',
      width, height, viewBox: `0 0 ${width} ${height}`,
    }, (bg ? el('rect', { width, height, fill: bg }) : '') + el('g', { transform: `translate(${r2(-x1)} ${r2(-y1)})` }, body))
  return { svg, width, height, nodeCount: nodes.length }
}
