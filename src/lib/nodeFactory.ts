import type { AppNode, EdgeStyle, Lang, ShapeKind } from '../types'
import { DEFAULT_EDGE_STYLE } from '../types'
import { SHAPES, SHAPE_KINDS } from '../../shared/shapeKinds'
import { uid } from './id'
import { DEFAULT_SEQUENCE_SOURCE, DEFAULT_SEQ_COLOR, parseSequence, sequenceSize, type SequenceData } from '../../shared/sequence'
import { apiSize, DEFAULT_API, DEFAULT_API_COLOR } from './apiContract'
import type { ApiCallData, ApiData } from '../types'
import { DEFAULT_TREE_COLOR, DEFAULT_TREE_SOURCE, treeSize } from './fileTree'
import { cid, DEFAULT_TABLE_COLOR, tableSize, type Column } from '../../shared/erd'
import { commentMsg } from './comments'
import { ANCHOR_SIZE, BORDER_SIZE } from './pins'
import { initialCodeWidth } from './codeSize'

export const SHAPE_SIZE = Object.fromEntries(SHAPE_KINDS.map((k) => [k, { width: SHAPES[k].width, height: SHAPES[k].height }])) as Record<ShapeKind, { width: number; height: number }>
export const ARROW_PAD = 16
export const CODE_SIZE = { width: 400, height: 240 }
export const APICALL_SIZE = { width: 240, height: 44 }
export const FRAME_SIZE = { width: 420, height: 300 }
export const FRAME_COLOR = '#64748b'
export const POOL_TITLE_H = 36
export const LANE_SIZE = { horizontal: 170, vertical: 260 }

export type NewNodeSpec =
  | { kind: 'shape'; shape: ShapeKind; label?: string; color?: string }
  | { kind: 'code'; title?: string; code?: string; language?: Lang; color?: string }
  | { kind: 'text'; text?: string; color?: string; fontSize?: number }
  | { kind: 'sticky'; text?: string; color?: string }
  | { kind: 'image'; imageId: string; name?: string; width: number; height: number }
  | { kind: 'arrow'; style?: Partial<EdgeStyle> }
  /** sequence diagram from Mermaid text (`source`) or ready-made data */
  | { kind: 'sequence'; source?: string; data?: SequenceData; color?: string }
  | { kind: 'frame'; title?: string; color?: string; members?: string[]; width?: number; height?: number }
  | { kind: 'table'; name?: string; color?: string; columns?: Column[]; width?: number }
  | { kind: 'tree'; title?: string; source?: string; color?: string; width?: number }
  | { kind: 'api'; data?: Partial<ApiData>; width?: number }
  | { kind: 'swimlane'; title?: string; color?: string; orientation?: 'horizontal' | 'vertical'; lanes?: string[] }
  /** comment: `text` = first message; height follows the content (measured by React Flow) */
  | { kind: 'comment'; target?: string; text?: string }
  | { kind: 'anchor'; color?: string }
  | { kind: 'border'; color?: string }
  | { kind: 'apicall'; data?: Partial<ApiCallData> }

export const IMAGE_MAX_SIDE = 480


export function makeNode(spec: NewNodeSpec, position: { x: number; y: number }, id = uid()): AppNode {
  switch (spec.kind) {
    case 'shape':
      return {
        id, type: 'shape', position, ...SHAPE_SIZE[spec.shape],
        data: { shape: spec.shape, label: spec.label ?? SHAPES[spec.shape].defaultLabel, color: spec.color ?? SHAPES[spec.shape].color },
      }
    case 'code': {
      const code = spec.code ?? 'function hello(name) {\n  return `Hello, ${name}!`\n}\n'
      return {
        // initial width fits the longest line (capped); after that it can be resized freely, long lines wrap
        id, type: 'code', position, width: initialCodeWidth(code), height: CODE_SIZE.height,
        data: {
          title: spec.title ?? 'snippet',
          code,
          language: spec.language ?? 'javascript',
          color: spec.color ?? '#7c3aed',
        },
      }
    }
    case 'text':
      return { id, type: 'text', position, data: { text: spec.text ?? 'Title', color: spec.color ?? '#dfe2f1', fontSize: spec.fontSize ?? 24 } }
    case 'sticky':
      return { id, type: 'sticky', position, width: 180, height: 160, data: { text: spec.text ?? 'Note…', color: spec.color ?? '#fde68a' } }
    case 'arrow': {
      // elbow/curved lines are made diagonal so their shape is visible
      const style = { ...DEFAULT_EDGE_STYLE, ...spec.style }
      const dx = 180, dy = style.line === 'straight' ? 0 : 90
      return {
        id, type: 'arrow', position, width: dx + ARROW_PAD * 2, height: dy + ARROW_PAD * 2,
        data: { ...style, x1: ARROW_PAD, y1: ARROW_PAD, x2: dx + ARROW_PAD, y2: dy + ARROW_PAD },
      }
    }
    case 'frame':
      return {
        id, type: 'frame', position, width: spec.width ?? FRAME_SIZE.width, height: spec.height ?? FRAME_SIZE.height,
        data: { title: spec.title ?? 'Group', color: spec.color ?? FRAME_COLOR, members: spec.members ?? [] },
      }
    case 'table': {
      const columns = spec.columns ?? [
        { id: cid(), name: 'id', type: 'bigint', pk: true },
        { id: cid(), name: 'name', type: 'varchar(255)' },
        { id: cid(), name: 'created_at', type: 'timestamp' },
      ]
      const data = { name: spec.name ?? 'table_name', color: spec.color ?? DEFAULT_TABLE_COLOR, columns }
      return { id, type: 'table', position, ...tableSize(data, spec.width), data }
    }
    case 'tree': {
      const data = { title: spec.title ?? 'Folder structure', source: spec.source ?? DEFAULT_TREE_SOURCE, color: spec.color ?? DEFAULT_TREE_COLOR }
      return { id, type: 'tree', position, ...treeSize(data.source, spec.width), data }
    }
    case 'api': {
      const data: ApiData = { ...structuredClone(DEFAULT_API), color: DEFAULT_API_COLOR, ...spec.data }
      return { id, type: 'api', position, ...apiSize(data, spec.width), data }
    }
    case 'swimlane': {
      const orientation = spec.orientation ?? 'horizontal'
      const labels = spec.lanes?.length ? spec.lanes : ['Customer', 'System', 'Admin']
      const lane = orientation === 'horizontal' ? LANE_SIZE.horizontal : LANE_SIZE.vertical
      const lanes = labels.map((label, i) => ({ id: `${id}_l${i + 1}`, label, size: lane, members: [] as string[] }))
      return {
        id, type: 'swimlane', position,
        ...(orientation === 'horizontal'
          ? { width: 960, height: POOL_TITLE_H + lane * lanes.length }
          : { width: lane * lanes.length, height: 640 }),
        data: { title: spec.title ?? 'Process', color: spec.color ?? '#3b82f6', orientation, lanes },
      }
    }
    case 'sequence': {
      const data = sequenceFromSpec(spec)
      return { id, type: 'sequence', position, ...sequenceSize(data), data }
    }
    case 'anchor':
      return { id, type: 'anchor', position, width: ANCHOR_SIZE, height: ANCHOR_SIZE, data: { color: spec.color ?? '#f43f5e' } }
    case 'border':
      return { id, type: 'border', position, ...BORDER_SIZE, data: { color: spec.color ?? '#f43f5e' } }
    case 'apicall':
      return { id, type: 'apicall', position, ...APICALL_SIZE, data: { doc: '', api: '', response: '', method: 'GET', title: '', status: 200, color: DEFAULT_API_COLOR, ...spec.data } }
    case 'comment':
      return {
        // no width/height: the node is pin-sized (measured by React Flow); the thread card floats outside the node
        id, type: 'comment', position,
        data: { ...(spec.target ? { target: spec.target } : {}), resolved: false, thread: spec.text?.trim() ? [commentMsg(spec.text)] : [] },
      }
    case 'image': {
      const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(spec.width, spec.height, 1))
      return {
        id, type: 'image', position,
        width: Math.max(40, Math.round(spec.width * scale)),
        height: Math.max(40, Math.round(spec.height * scale)),
        data: { imageId: spec.imageId, name: spec.name ?? 'image', radius: 12 },
      }
    }
  }
}

export const nodeSize = (n: AppNode) => ({
  width: n.measured?.width ?? n.width ?? 180,
  height: n.measured?.height ?? n.height ?? 70,
})

export function sequenceFromSpec(spec: { source?: string; data?: SequenceData; color?: string }): SequenceData {
  if (spec.data) return structuredClone(spec.data)
  const r = parseSequence(spec.source ?? DEFAULT_SEQUENCE_SOURCE, { color: spec.color ?? DEFAULT_SEQ_COLOR })
  if (!r.ok) throw new Error(`Line ${r.line}: ${r.error}`)
  return r.data
}
