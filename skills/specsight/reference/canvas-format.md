# Canvas file format (`*.canvas.json`)

One file holds one canvas. Its path is relative to `.specsight/`, e.g. `flows/login.canvas.json`.

```json
{
  "specsight": 1,
  "name": "Login",
  "nodes": [
    { "id": "start", "type": "shape", "data": { "shape": "terminal", "label": "Start" } },
    { "id": "valid", "type": "shape", "data": { "shape": "decision", "label": "Valid?" } }
  ],
  "edges": [
    { "id": "e1", "source": "start", "target": "valid" }
  ]
}
```

## General rules

- **Write only what's needed.** Omitted fields get defaults: colors, sizes, and the heights of tables/API/tree/sequence nodes are computed from their content.
- **`position` can be omitted.** Nodes without a position are laid out automatically the first time the file is opened in the app, and their positions are then saved to the file. Nodes that already have a position aren't moved. So for a new diagram, leave all positions out. If you do write positions, every node needs its own spot, sticky notes and titles too (a text node is as wide as its text: a 28px title of 50 characters is ~700px wide): two nodes at the same `position` are drawn on top of each other, and a frame without `width`/`height` stays at its small default size.
- **Node ids must be unique and readable** (`start`, `login_api`, `tbl_users`). Ids are used by edges, Doc embeds (`node: login_api`), and element links.
- **An edge** only needs `source` and `target`. Without an `id`, its id is automatically `e_<source>_<target>`.
- **Don't write** `measured`, `selected`, `dragging`, or `internals`. Those fields belong to the editor and are dropped.
- After the developer edits in the app, the file is rewritten neatly (2-space indentation). It stays compact: only fields that differ from the default are written.
- Invalid nodes (unknown type, duplicate id) and edges to nonexistent nodes are **dropped**. Check with `specsight.sh check`.

## Shape (flowchart)

```json
{ "id": "pay", "type": "shape", "data": { "shape": "process", "label": "Process payment" } }
```

`shape` can be:
- `terminal`: start/end
- `process`: a step
- `decision`: yes/no, with exactly two labeled outgoing edges
- `io`: user input/output
- `document`, `multidoc`
- `database`
- `subroutine`: a sub-process
- `manual_input`, `preparation`, `manual_op`
- `delay`
- `display`: something shown to the user
- `connector`, `offpage`
- `merge`
- `annotation`

Prefer the four basic shapes (`terminal`, `process`, `decision`, `io`). `color` is optional and is a hex value, e.g. `"#10b981"`.

Shape size:
- **Leave `width`/`height` out.** A new shape (no `position` yet) is sized to fit its label: wider for a long line (up to 360px, after that the text wraps), taller for more lines. A shape that already has a position keeps the default width and only grows taller, so its neighbors stay uncovered. Short labels keep the default size.
- **Only write `width`/`height` when the developer set them.** A guessed size usually cuts off the label.
- **Keep labels short:** a name, then at most two short detail lines separated by `\n`. Put long lists (every use case, every interceptor) in a Doc or a `tree` node instead.
- **Flows must be closed.** In a canvas with a `terminal`, every step needs a way in and a way out: a flow ends only at a `terminal` or an `offpage` shape naming the canvas where it continues, and a decision has at least two outgoing edges. `check` warns about every gap.

## Edge

```json
{
  "nodes": [
    { "id": "a", "type": "shape", "data": { "shape": "decision", "label": "In stock?" } },
    { "id": "b", "type": "shape", "data": { "shape": "process", "label": "Ship" } },
    { "id": "c", "type": "shape", "data": { "shape": "display", "label": "Out of stock", "color": "#ef4444" } }
  ],
  "edges": [
    { "id": "yes", "source": "a", "target": "b", "label": "Yes", "data": { "color": "#10b981" } },
    { "id": "no", "source": "a", "target": "c", "label": "No", "data": { "dashed": true } }
  ]
}
```

`data` fields (all optional):

| Field | Values | Default |
| --- | --- | --- |
| `line` | `step`, `straight`, `curve` | `step` |
| `dashed` | `true` / `false` | `false` |
| `arrow` | `end`, `both`, `none` | `end` |
| `color` | hex | `#8b93a7` |
| `animated` | `true` / `false` | `false` |

Keeping a busy flow readable:
- **Edge labels are short:** at most ~3 words or ~25 characters (`Yes`, `QRIS`, `timeout`, `401`). Details (query parameters, conditions, reasons) belong in the target node's label or in a `comment`, not on the line.
- **At most 3–4 outgoing edges per node.** When a step branches more (a page that leads to every payment method, plus error and retry paths), put a `decision` after it ("Method?") and branch from there, or move the error paths to their own canvas and link it with an `offpage` shape.
- **One edge per pair and direction.** Instead of several edges from different nodes all labelled "timeout" into the same target, merge them through one shared step when the code shares it.
- **Back edges** (retry, "change method") are `dashed`. Keep them few: each one crosses the whole flow.
- **Leave `position` out**: auto-layout leaves room for edge labels. Edges you add later to a canvas laid out by hand don't get that room, so after adding several edges, remove the positions of the nodes you wrote to have it laid out again.

## Sequence diagram

Write the source as a Mermaid `sequenceDiagram` (without the `sequenceDiagram` line) in `data.source`:

```json
{ "id": "seq_login", "type": "sequence", "data": { "source": "title: Login\nactor User\nparticipant Web\nparticipant API\ndatabase DB\nUser->>Web: Enter email & password\nWeb->>API: POST /login\nAPI->>DB: find user\nDB-->>API: user\nalt password correct\n  API-->>Web: 200 + token\nelse wrong\n  API-->>Web: 401\nend\nWeb-->>User: result" } }
```

Mermaid rules:
- **Participants:** `participant`, `actor`, `database`, or `queue`.
- **Messages:**
  - `->>`: call,
  - `-->>`: reply,
  - `-)`: async/event.
- **Fragments:** `alt`/`else`/`end`, `opt`, `loop`, `par`.
- **Notes:** `Note over A,B: text`.

After the developer edits a sequence in the app, the file stores structured data (`participants`, `messages`) instead of `source`.

## Table (ERD)

```json
{
  "nodes": [
    { "id": "users", "type": "table", "data": { "name": "users", "columns": [
      { "name": "id", "type": "bigserial", "pk": true },
      { "name": "email", "type": "varchar(255)", "unique": true }
    ] } },
    { "id": "orders", "type": "table", "data": { "name": "orders", "columns": [
      { "name": "id", "type": "bigserial", "pk": true },
      { "name": "user_id", "type": "bigint", "fk": true },
      { "name": "note", "type": "text", "nullable": true }
    ] } }
  ],
  "edges": [
    { "id": "orders_users", "source": "orders", "target": "users", "data": { "relation": "n-1", "sourceColumn": "c_user_id", "targetColumn": "c_id" } }
  ]
}
```

- **Column ids** are automatically `c_<column name>`. Use them in `sourceColumn`/`targetColumn` so the relation line attaches to the column row.
- **`relation`:**
  - `1-1`,
  - `1-n`,
  - `n-1`: many source rows → one target row,
  - `n-n`.
- **Optional column fields:** `pk`, `fk`, `unique`, `nullable`, `note`.

## API contract

```json
{ "id": "api_login", "type": "api", "data": {
  "title": "Login", "method": "POST", "url": "/api/v1/login",
  "description": "Exchange email & password for a token.",
  "headers": "Content-Type: application/json",
  "query": "",
  "body": "{\n  \"email\": \"jane@mail.com\",\n  \"password\": \"secret123\"\n}",
  "responses": [
    { "status": 200, "body": "{\n  \"token\": \"eyJ...\"\n}" },
    { "status": 401, "description": "Wrong email or password", "body": "{\n  \"error\": \"INVALID_CREDENTIALS\"\n}" }
  ]
} }
```

- **`headers` and `query`:** one entry per line, `Key: value  # note`.
- **`responses`:** `description` defaults from the status (200 → OK), and ids are automatically `<node>_r1`, `<node>_r2`, and so on.
- **`body`:** leave it as `""` for endpoints without a request body (GET, DELETE); an omitted `body` gets a sample body.
- **Arrow from a response row:** set `sourceHandle` to `res:<response id>:r` (right side) or `:l` (left side). The arrow then leaves from that status row. Put the target to the right of the card so the line stays straight:

```json
{
  "nodes": [
    { "id": "api_me", "type": "api", "data": { "title": "Me", "method": "GET", "url": "/api/v1/me", "body": "", "responses": [{ "status": 200 }, { "status": 401 }] } },
    { "id": "dashboard", "type": "shape", "data": { "shape": "process", "label": "Show dashboard", "color": "#10b981" } },
    { "id": "to_login", "type": "shape", "data": { "shape": "display", "label": "Redirect to login", "color": "#ef4444" } }
  ],
  "edges": [
    { "id": "r200", "source": "api_me", "target": "dashboard", "sourceHandle": "res:api_me_r1:r", "data": { "color": "#10b981" } },
    { "id": "r401", "source": "api_me", "target": "to_login", "sourceHandle": "res:api_me_r2:r", "data": { "color": "#ef4444" } }
  ]
}
```

## Folder structure (tree)

```json
{ "id": "structure", "type": "tree", "data": { "title": "Project structure", "source": "app/\n  src/\n    routes/\n      auth.ts  # login & register\n    db.ts\n  package.json" } }
```

2-space indentation. A trailing `/` marks a folder. `# text` becomes a note.

## Swimlane

```json
{
  "nodes": [
    { "id": "order", "type": "shape", "data": { "shape": "process", "label": "Place order" } },
    { "id": "check", "type": "shape", "data": { "shape": "decision", "label": "In stock?" } },
    { "id": "lanes", "type": "swimlane", "data": { "title": "Ordering", "lanes": [
      { "label": "Customer", "members": ["order"] },
      { "label": "System", "members": ["check"] }
    ] } }
  ],
  "edges": [{ "id": "e1", "source": "order", "target": "check" }]
}
```

- Each lane has a `label` and `members` (ids of the nodes that actor handles).
- `orientation` can be `horizontal` (default) or `vertical`.

## Frame (group)

```json
{
  "nodes": [
    { "id": "api_gw", "type": "shape", "data": { "shape": "process", "label": "API Gateway" } },
    { "id": "auth_svc", "type": "shape", "data": { "shape": "process", "label": "Auth service" } },
    { "id": "backend", "type": "frame", "data": { "title": "Backend", "members": ["api_gw", "auth_svc"] } }
  ],
  "edges": [{ "id": "e1", "source": "api_gw", "target": "auth_svc" }]
}
```

Use frames for architecture layers or process phases. Not needed for small diagrams (fewer than 6 nodes).

## Code block

```json
{ "id": "hash_pw", "type": "code", "data": { "title": "auth.ts", "language": "typescript", "code": "export const hash = (pw: string) => bcrypt.hash(pw, 12)\n" } }
```

`language` can be `javascript`, `typescript`, `python`, `java`, `cpp`, `sql`, `html`, `css`, or `json`.

## Sticky note, text, comment

```json
{ "id": "note", "type": "sticky", "data": { "text": "Rate limit: 5x / 15 minutes", "color": "#fde68a" } }
```

```json
{ "id": "heading", "type": "text", "data": { "text": "Login Flow", "fontSize": 28 } }
```

```json
{
  "nodes": [
    { "id": "check", "type": "shape", "data": { "shape": "decision", "label": "Token valid?" } },
    { "id": "question", "type": "comment", "data": { "target": "check", "text": "Should we check expiry too?" } }
  ],
  "edges": []
}
```

- **A comment with a `target`** attaches to that node.
- **The thread** is stored in `data.thread` (`[{ "id", "text", "at", "author"? }]`). Messages without `author` were written by the developer; read them as feedback. Messages you write must have `"author": "claude"`, so they show as **Claude** (AI) in the app, not **You**. Only `"claude"` is kept; any other value is treated as the developer.
- **Element references** inside comment text look like `@[Label](node_id)`.

## Image

`{ "type": "image", "data": { "imageId": "img_abc.png", "name": "mockup.png" }, "width": 480, "height": 300 }`

The image file lives at `.specsight/assets/<imageId>`. Images are usually added by the developer by pasting in the app.
