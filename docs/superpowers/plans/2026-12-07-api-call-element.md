# API Call Element Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new canvas element `apicall` that says "this part of the UI calls API X and uses response Y": border → API call card (`GET Services Content ↗`) → code block with that response's body, created in one go from a two-step picker.

**Architecture:** `apicall` is a small node that stores a reference to an `api` contract node in any canvas file (`doc` + `api` + `response`) plus a cached `method`/`title`/`status` so pure code (SVG export, mini preview, focus hook) can show it without loading other files. The node component reads the live contract via `useCanvasSource` and refreshes the cache when it differs. A pure `lib/apiCall.ts` lists contracts and builds/updates the apicall + code block + edges; a two-step dialog (`ApiCallPicker`) drives it from a border's toolbar, the sidebar, or a double-click on the card.

**Tech Stack:** React 19, @xyflow/react, zustand, Tailwind, vitest, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-07-api-call-element-design.md`

## Global Constraints

- UI copy in English (app language). Element name in the sidebar: `API Call`. Toolbar button: `Link API`. Open button title: `Open API contract`.
- Card shows only method + title, never the URL.
- Code block = a copy of the response body (`prettyJson`), language `json`, title `<status> <description>` (e.g. `200 SUCCESS`).
- Edges: border → apicall → code block, `sourceHandle: 'r'`, `targetHandle: 'l'`.
- Missing contract: card shows `API contract not found`; it is never removed automatically.
- One apicall = one API + one response.
- The working tree already holds uncommitted border/anchor work. Do this on a branch created after that work is committed; each task commits only its own files.
- Checks: `npm test` and `npm run typecheck` pass after every task.

## Review Focus

- Contract file deleted or renamed after linking → card shows `API contract not found`, ↗ disabled, no crash, file still saves. (Task 4 test on `resolveApiCall`.)
- Response deleted from the contract → card keeps cached status, picker on re-open starts at the response step with nothing selected. (Task 2 test.)
- Re-picking when the developer deleted the linked code block → a new code block + edge is created, not an error. (Task 2 test.)
- Re-picking when the code block was edited by hand → its content is replaced (spec: re-pick refreshes it). (Task 2 test.)
- A contract with zero responses → picker shows "This API has no responses" and Insert is disabled; no apicall created. (Task 3, manual check.)

---

### Task 1: `apicall` node type in the data model and file format

**Files:**
- Modify: `src/types.ts`, `src/lib/nodeFactory.ts`, `src/lib/canvasFile.ts`, `src/lib/presentation.ts`, `src/lib/embed.ts`
- Test: `src/lib/canvasFile.test.ts`

**Interfaces:**
- Produces:
  - `type ApiCallData = { doc: string; api: string; response: string; method: HttpMethod; title: string; status: number; color: string }`
  - `type ApiCallNodeT = Node<ApiCallData, 'apicall'>`, added to `AppNode`
  - `NewNodeSpec` member `{ kind: 'apicall'; data?: Partial<ApiCallData> }`
  - `APICALL_SIZE = { width: 240, height: 44 }` exported from `nodeFactory.ts`
  - `nodeLabel` for apicall: `` `${method} ${title}` `` (title empty → `API call`)
  - `TYPE_LABEL.apicall = 'API call'`; excluded from `embeddable()` like border/anchor

- [ ] **Step 1: Write the failing tests** in `canvasFile.test.ts`

```ts
it('reads an apicall node and keeps its reference', () => {
  const r = normalizeCanvas({ specsight: 1, name: 'x', nodes: [{ id: 'c', type: 'apicall', position: { x: 0, y: 0 }, data: { doc: 'API.canvas.json', api: 'api_services_content', response: 'api_services_content_r1', method: 'GET', title: 'Services Content', status: 200 } }], edges: [] })
  const n = r.nodes[0]
  expect(n.type).toBe('apicall')
  expect(n).toMatchObject({ width: 240, height: 44, data: { doc: 'API.canvas.json', api: 'api_services_content', method: 'GET', status: 200 } })
  expect(r.warnings).toEqual([])
})
it('round-trips an apicall node without writing defaults', () => {
  // serialize → parse → same node; the default color is not written
})
```

- [ ] **Step 2:** Run `npx vitest run src/lib/canvasFile.test.ts` — FAIL (`type "apicall" is unknown`).
- [ ] **Step 3:** Add the types; `makeNode` case `apicall` → `{ doc: '', api: '', response: '', method: 'GET', title: '', status: 200, color: '#3b82f6', ...spec.data }` at `APICALL_SIZE`; add `'apicall'` to `NODE_TYPES`; `defaultSize` → `APICALL_SIZE`; `IDENTITY.apicall = ['doc', 'api']`; nodeLabel/TYPE_LABEL/embeddable as above. Fix every exhaustive `switch` the typechecker flags (svgExport, MiniPreview get a placeholder returning `''`/`null` until Task 5).
- [ ] **Step 4:** `npx vitest run src/lib/canvasFile.test.ts && npm run typecheck` — PASS.
- [ ] **Step 5:** Commit `feat(canvas): apicall node type`.

### Task 2: Pure logic — list contracts, link and re-link

**Files:**
- Create: `src/lib/apiCall.ts`, `src/lib/apiCall.test.ts`

**Interfaces:**
- Consumes: `ApiCallData`, `makeNode`, `APICALL_SIZE`, `nodeSize`, `prettyJson`, `statusColor` (`apiContract.ts`)
- Produces:
  - `type ContractItem = { doc: string; node: ApiNodeT }`
  - `listContracts(files: { path: string; nodes: AppNode[] }[]): ContractItem[]` — every `api` node, files in given order, nodes by title
  - `type ApiPick = { doc: string; api: ApiNodeT; response: ApiResponse }`
  - `linkApiCall(nodes: AppNode[], edges: AppEdge[], pick: ApiPick, target: { from?: string; call?: string; at?: { x: number; y: number } }): { nodes: AppNode[]; edges: AppEdge[]; callId: string }`
    - `from` = border id: new apicall placed right of the border's host image (or the border itself when unpinned) + 80px, vertically centred on the border; code block at apicall right + 60px, top aligned with the apicall. Edges `from→call`, `call→code`.
    - `call` = existing apicall: update its data; update the code block it has an outgoing edge to (title, code, language `json`); if none exists, create one + edge.
    - `at` = no border (sidebar): apicall at `at`, code block to its right.
  - `resolveApiCall(data: ApiCallData, contract: ApiNodeT | undefined): { found: boolean; patch: Partial<ApiCallData> | null }` — `patch` is the changed `method`/`title`/`status` (null when cache is current)

- [ ] **Step 1: Write the failing tests**

```ts
it('creates apicall + code block + two edges from a border', () => {
  const r = linkApiCall([image, border], [], pick200, { from: border.id })
  const call = r.nodes.find((n) => n.id === r.callId)!
  const code = r.nodes.find((n) => n.type === 'code')!
  expect(call.data).toMatchObject({ doc: 'API.canvas.json', api: 'api_services_content', response: 'r1', method: 'GET', title: 'Services Content', status: 200 })
  expect(call.position.x).toBe(image.position.x + image.width! + 80)
  expect(code.data).toMatchObject({ title: '200 SUCCESS', language: 'json', code: prettyJson(pick200.response.body) })
  expect(r.edges.map((e) => [e.source, e.target, e.sourceHandle, e.targetHandle])).toEqual([[border.id, r.callId, 'r', 'l'], [r.callId, code.id, 'r', 'l']])
})
it('re-linking replaces the connected code block content, even if edited', () => { /* status 400 → title '400 Bad Request', code = its body; node count unchanged */ })
it('re-linking recreates the code block when it was deleted', () => { /* apicall with no outgoing edge → one new code node + edge */ })
it('lists api nodes from all files', () => { /* two files, three api nodes, one shape → three items with their doc */ })
it('resolveApiCall: cache current → patch null; title changed → patch { title }; contract missing → found false', () => {})
it('resolveApiCall: response removed → found true, status kept', () => {})
```

- [ ] **Step 2:** `npx vitest run src/lib/apiCall.test.ts` — FAIL (module missing).
- [ ] **Step 3:** Implement in `src/lib/apiCall.ts`. Ids via `uid()`; edges are plain `{ id, source, target, sourceHandle, targetHandle }` like the existing ones in canvas files.
- [ ] **Step 4:** Run the tests — PASS.
- [ ] **Step 5:** Commit `feat(canvas): link a UI area to an API contract response`.

### Task 3: Two-step picker dialog

**Files:**
- Create: `src/store/useApiContracts.ts`, `src/components/ApiCallPicker.tsx`

**Interfaces:**
- Consumes: `listContracts`, `ApiPick`, `useFiles` (`tree`, `canvases`, `loadCanvas`), `useDocStore` (open file's live nodes), `statusColor`, `METHOD_COLOR`
- Produces:
  - `useApiContracts(): { items: ContractItem[]; loading: boolean }` — every canvas in `tree`; the open file from `useDocStore`, the others from `useFiles.canvases` (calls `loadCanvas` for missing ones)
  - `<ApiCallPicker initial?: { doc: string; api: string; response?: string } onPick={(p: ApiPick) => void} onClose={() => void} />`

- [ ] **Step 1:** Build the dialog with the same shell as `EmbedPicker` (portal, `role="dialog"`, Esc closes, Enter confirms).
  - Step "Choose API": search box; list grouped by file name; each row = method badge (`METHOD_COLOR`) + title. Clicking a row goes straight to step 2.
  - Step "Choose response": header `← GET Services Content`; one row per response = status (`statusColor`) + description + first 3 lines of body in mono; clicking a row calls `onPick`. Empty → text `This API has no responses`.
  - `initial` opens at step 2 with the API chosen and the response highlighted when it still exists.
- [ ] **Step 2:** `npm run typecheck` — PASS.
- [ ] **Step 3:** Manual check (after Task 4 wires it): open picker in `assessment-global-search`, six APIs from `API.canvas.json` listed; Services Content → three responses shown.
- [ ] **Step 4:** Commit `feat(canvas): API call picker`.

### Task 4: The card on the canvas, and the ways to create it

**Files:**
- Create: `src/nodes/ApiCallNode.tsx`
- Modify: `src/components/Canvas.tsx` (register `apicall`), `src/nodes/BorderNode.tsx` (toolbar button), `src/components/Sidebar.tsx` (tile), `src/store/useDocStore.ts` (one action)
- Test: `src/lib/apiCall.test.ts` (resolve cases already from Task 2)

**Interfaces:**
- Consumes: `linkApiCall`, `resolveApiCall`, `ApiCallPicker`, `useCanvasSource(doc)`, `EmbedNav` context (`(docId, nodeId) => void`)
- Produces: store action `linkApi(pick: ApiPick, target: { from?: string; call?: string; at?: { x: number; y: number } }): void` — `snapshot()` then `setGraph(linkApiCall(...))`, selects the new apicall

- [ ] **Step 1:** `ApiCallNode`: card 240×44, border colour `data.color` (selected) / `#2a3142`, method badge + title (truncated). Button `↗` (lucide `ArrowUpRight`, title `Open API contract`) calls `EmbedNav(doc, api)`; disabled when not found. Not found → title replaced by `API contract not found` in `text-bad`. Double-click opens `ApiCallPicker` with `initial = { doc, api, response }`; pick → `linkApi(pick, { call: id })`. An effect applies `resolveApiCall(...).patch` with `updateNodeData` (no snapshot) when non-null. `FloatingToolbar` with `embed={false}` and an `Edit` button opening the picker. `Handles` for arrows.
- [ ] **Step 2:** `BorderNode`: inside its `FloatingToolbar`, button `Link API` (lucide `Plug`) opens the picker; pick → `linkApi(pick, { from: id })`.
- [ ] **Step 3:** Sidebar tile `API Call` in `OTHER_TILES` after `API Contract`: click opens the picker; pick → `linkApi(pick, { at: viewCenter() })`. Hint: `Says which API and response a part of the UI uses. Select a border and click Link API, or click here.` Dragging the tile is not supported (no data yet): tile is click-only.
- [ ] **Step 4:** `npm test && npm run typecheck` — PASS. Manual: in `non login`, select a border → Link API → Services Content → 200 → card + code block + arrows appear; ↗ opens `API.canvas.json` with the contract highlighted; rename the contract title → card follows; reload → still there.
- [ ] **Step 5:** Commit `feat(canvas): API call card, Link API on borders`.

### Task 5: SVG export and mini preview

**Files:**
- Modify: `src/lib/svgExport.ts`, `src/components/MiniPreview.tsx`
- Test: `src/lib/svgExport.test.ts`

- [ ] **Step 1: Failing test**

```ts
it('draws an apicall card with method and title, without URL', () => {
  const s = buildSvg({ nodes: [apicallNode({ method: 'GET', title: 'Services Content' })], edges: [] })!.svg
  expect(s).toContain('GET')
  expect(s).toContain('Services Content')
  expect(s).not.toContain('/content/v1/services')
})
```

- [ ] **Step 2:** Run — FAIL. **Step 3:** `renderApiCall`: rounded rect `#141823` stroke `data.color`, method text in `METHOD_COLOR[method]` bold mono, title in `SANS`, both from cached data. MiniPreview: rect in `data.color`.
- [ ] **Step 4:** Run tests — PASS. **Step 5:** Commit `feat(export): API call card in SVG`.

### Task 6: Claude knows about it

**Files:**
- Modify: `skills/specsight/scripts/focus.mjs`, `skills/specsight/reference/canvas-format.md`
- Test: `cli/focus.test.mjs`

- [ ] **Step 1: Failing test** — canvas with image, pinned border `b`, apicall `call` (`method: 'GET', title: 'Services Content', status: 200, doc: 'API.canvas.json', api: 'svc'`), edge `b→call`; selection borders `[{ id: 'b', crop }]`. Expect `focusContext(dir)` to contain `` out: `call` "GET Services Content → 200" `` and `API.canvas.json`.
- [ ] **Step 2:** Run `npx vitest run cli/focus.test.mjs` — FAIL.
- [ ] **Step 3:** `labelOf` for `type === 'apicall'` → `` `${method} ${title} → ${status} (contract \`${api}\` in .specsight/${doc})` ``. In `canvas-format.md`, add an `### apicall` section after `### border`: the data fields, that `method`/`title`/`status` mirror the contract, and that Claude should create the code block + both edges the same way when asked to link a border to an API.
- [ ] **Step 4:** Run — PASS. **Step 5:** Commit `feat(skill): API call in focus context and canvas format`.
