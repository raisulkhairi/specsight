import type { Edge, Node } from '@xyflow/react'

import type { ShapeKind } from '../shared/shapeKinds'
import type { SequenceData } from '../shared/sequence'
import type { Cardinality, Column, TableData } from '../shared/erd'
export type { ShapeKind, SequenceData, Cardinality, Column, TableData }
export const LANGUAGES = ['javascript', 'typescript', 'python', 'java', 'cpp', 'sql', 'html', 'css', 'json'] as const
export type Lang = (typeof LANGUAGES)[number]

export type ShapeData = { shape: ShapeKind; label: string; color: string }
export type CodeData = { title: string; code: string; language: Lang; color: string }
export type TextData = { text: string; color: string; fontSize: number }
export type StickyData = { text: string; color: string }
/** Who wrote a comment message: the developer (default, field omitted) or Claude. */
export type CommentAuthor = 'user' | 'claude'
/** One message in a comment thread; `editedAt` = last edit time (only the developer's messages can be edited). */
export type CommentMsg = { id: string; text: string; at: number; editedAt?: number; author?: CommentAuthor }
/** Comment: discussion thread, optionally attached to node `target` (pointer line to that node). */
export type CommentData = { target?: string; resolved: boolean; thread: CommentMsg[] }
/** `border` = the area Claude is limited to, in fractions of the image (see lib/focusBorder.ts). */
export type ImageData = { imageId: string; name: string; radius: number; border?: { x: number; y: number; w: number; h: number } }
/** Frame/group: titled box; `members` = ids of direct member nodes (may be other frames → nested). */
export type FrameData = { title: string; color: string; members: string[] }
/** Swimlane (pool): ordered lanes; `size` = lane thickness (the last lane fills the rest), `members` = nodes in that lane. */
export type Lane = { id: string; label: string; size: number; members: string[] }
/** Folder structure: folder/file tree from indented text (see lib/fileTree). */
export type TreeData = { title: string; source: string; color: string }
/** API contract: one HTTP endpoint. `headers`/`query` = lines "Key: value  # note"; body = text (usually JSON). */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
export type ApiResponse = { id: string; status: number; description: string; body: string }
export type ApiData = { title: string; method: HttpMethod; url: string; description: string; headers: string; query: string; body: string; responses: ApiResponse[]; color: string }
export type SwimlaneData = { title: string; color: string; orientation: 'horizontal' | 'vertical'; lanes: Lane[] }

/** Line/arrow style — used by edges (edge.data) and free arrow nodes. */
export type LineKind = 'step' | 'straight' | 'curve'
export type ArrowHead = 'end' | 'both' | 'none'
export type EdgeStyle = { line: LineKind; dashed: boolean; arrow: ArrowHead; color: string; animated: boolean }
export const DEFAULT_EDGE_STYLE: EdgeStyle = { line: 'step', dashed: false, arrow: 'end', color: '#8b93a7', animated: false }
export const edgeStyleOf = (data: unknown): EdgeStyle => ({ ...DEFAULT_EDGE_STYLE, ...((data as Partial<EdgeStyle>) ?? {}) })

/** Free arrow: endpoints relative to the node position. */
export type ArrowData = EdgeStyle & { x1: number; y1: number; x2: number; y2: number }

export type ShapeNodeT = Node<ShapeData, 'shape'>
export type CodeNodeT = Node<CodeData, 'code'>
export type TextNodeT = Node<TextData, 'text'>
export type StickyNodeT = Node<StickyData, 'sticky'>
export type ImageNodeT = Node<ImageData, 'image'>
export type ArrowNodeT = Node<ArrowData, 'arrow'>
export type SequenceNodeT = Node<SequenceData, 'sequence'>
export type FrameNodeT = Node<FrameData, 'frame'>
export type SwimlaneNodeT = Node<SwimlaneData, 'swimlane'>
export type TableNodeT = Node<TableData, 'table'>
export type TreeNodeT = Node<TreeData, 'tree'>
export type ApiNodeT = Node<ApiData, 'api'>
export type CommentNodeT = Node<CommentData, 'comment'>
/** A point arrows can attach to; `on` = the image it is pinned to, `at` = the spot as fractions of that image. */
export type AnchorData = { color: string; on?: string; at?: { x: number; y: number } }
export type AnchorNodeT = Node<AnchorData, 'anchor'>
/** A rectangle around part of an image: arrows attach to it, and selecting it focuses Claude on that part. */
export type BorderData = { color: string; on?: string; at?: { x: number; y: number; w: number; h: number } }
export type BorderNodeT = Node<BorderData, 'border'>
/**
 * A part of the UI calls this API and uses this response: `doc` = canvas file of the contract, `api` = its node id,
 * `response` = the response id, `path` = the part of its body the UI uses (none = all of it). `method`/`title`/`status` mirror the contract so the card shows without loading that file.
 */
export type ApiCallData = { doc: string; api: string; response: string; path?: string; method: HttpMethod; title: string; status: number; color: string }
export type ApiCallNodeT = Node<ApiCallData, 'apicall'>
export type AppNode = ShapeNodeT | CodeNodeT | TextNodeT | StickyNodeT | ImageNodeT | ArrowNodeT | SequenceNodeT | FrameNodeT | SwimlaneNodeT | TableNodeT | TreeNodeT | ApiNodeT | CommentNodeT | AnchorNodeT | BorderNodeT | ApiCallNodeT
/** ERD relation on an edge: cardinality + (optional) connected columns (FK → PK). */
export type RelationData = { relation?: Cardinality; sourceColumn?: string; targetColumn?: string; optional?: boolean }
/** Arrow attached to one API contract response (response id); its end sits on that response's status row. */
export type ResponsePortData = { sourceResponse?: string; targetResponse?: string }
/** Bend points of an elbow line dragged manually by the user (canvas coordinates, excluding endpoints). */
export type RouteData = { waypoints?: { x: number; y: number }[] }
export type AppEdge = Edge<Partial<EdgeStyle> & RelationData & ResponsePortData & RouteData>

export const COLORS = ['#7c3aed', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#64748b'] as const
export const STICKY_COLORS = ['#fde68a', '#fbcfe8', '#bbf7d0', '#bfdbfe', '#ddd6fe'] as const
