<p align="center"><img src="assets/banners/github/product-1280x640.png" alt="Specsight" width="100%"></p>

# Specsight

A personal tool for developers who build projects by vibe coding: see visually whether the flows, PRDs, API contracts, ERDs, and design systems Claude produces are right. It is a desktop app that works on local files; nothing is hosted.

Everything is stored as files in the **`.specsight/`** folder of your project. Claude writes those files; you view and edit them in the Specsight app; your edits are saved back to the same files (and tracked by git).

## Screenshots

All screenshots come from the [`examples/.specsight/`](examples/.specsight) project in this repo.

<table>
  <tr>
    <td width="50%"><b>Flowchart</b>: decisions, labeled branches, and arrows that route around shapes (<code>flows/login</code>)<br><img src="assets/screenshots/flowchart.png" alt="Login flowchart on the Specsight canvas"></td>
    <td width="50%"><b>Sequence diagram</b>: actors, lifelines, and <code>alt</code> blocks, editable as Mermaid (<code>sequences/auth</code>)<br><img src="assets/screenshots/sequence.png" alt="Sign-in and token refresh sequence diagrams"></td>
  </tr>
  <tr>
    <td><b>API contracts</b>: method, URL, headers, request body, and responses per status (<code>api/orders</code>)<br><img src="assets/screenshots/api.png" alt="Orders and payments API contract cards"></td>
    <td><b>ERD</b>: tables with PK/FK columns and crow's-foot relations (<code>data/erd</code>)<br><img src="assets/screenshots/erd.png" alt="Database ERD with orders, payments, users and products tables"></td>
  </tr>
  <tr>
    <td><b>Architecture</b>: grouped services, data stores, a folder tree, and a code block (<code>architecture/system</code>)<br><img src="assets/screenshots/architecture.png" alt="System architecture diagram with clients, backend and data groups"></td>
    <td><b>Docs</b>: PRDs and design systems in a rich-text editor, saved as Markdown (<code>docs/design-system</code>)<br><img src="assets/screenshots/docs.png" alt="Design system document in the Doc editor"></td>
  </tr>
  <tr>
    <td colspan="2"><b>Comments</b>: pin a thread to any element; open comments are listed in the sidebar and Claude picks them up (<code>flows/checkout</code>)<br><img src="assets/screenshots/comments.png" alt="A comment thread pinned to the Enough stock? decision"></td>
  </tr>
</table>

## Using it in your project

The only thing your project needs is the **`specsight` skill**. Install it from your project folder:

```bash
npx specsight-skill
```

The installer asks whether to install the skill for this project (`./.claude/skills/`) or for all projects (`~/.claude/skills/`), then builds the app right away so your first request to Claude doesn't have to wait for a build. Options: `-p` (project), `-g` (global), `-y` (no questions), `--no-setup` (skip app setup). To update, run `npx specsight-skill@latest` again.

Other ways:

- [skills CLI](https://github.com/vercel-labs/skills): `npx skills add raisulkhairi/specsight --skill specsight -a claude-code` (add `-g` for global).
- Manual: copy the `skills/specsight/` folder from this repo into `.claude/skills/`.

**In the app's terminal,** Claude Code is told it runs inside Specsight, so "create a folder API" makes it in `.specsight/`, where the Explorer shows it. This uses the same hook as element focus.

**Anchors.** Drag **Anchor** from the Elements panel onto an image to pin a point to that spot, then drag an arrow from the anchor's edge to any other element. The anchor stays on its spot when the image is moved or resized.

**Borders.** Drag **Border** onto an image to put a rectangle around part of it, then resize it to fit. It behaves like an anchor (stays on its spot, takes arrows), and while it is selected Claude is focused on what is inside it, like the focus border below.

**Element focus.** Select elements on a canvas, then type a message to Claude Code in the app's terminal: the selected elements (content, connections, line numbers) are added to your message, so you can say "rename this" and Claude doesn't read the whole canvas. It works only with Claude Code in the app's terminal, through a `UserPromptSubmit` hook that `npx specsight-skill` adds to `.claude/settings.json` (in your project or your home folder). With the skills CLI or a manual copy, add the hook yourself:

```json
{ "hooks": { "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/skills/specsight/scripts/focus.mjs\"" }] }] } }
```

For a global install, use `$HOME` instead of `$CLAUDE_PROJECT_DIR`.

**Focus border.** To point at part of a picture, such as one button in a pasted screenshot, select the image, click **Draw a focus border** in its toolbar and drag over that part. While that image is selected, your messages to Claude Code in the app's terminal carry only a cropped picture of the inside of the border, with a strict instruction to leave everything outside alone. Claude is not given the original image. This uses the same hook as element focus, so update the skill (`npx specsight-skill@latest`) to get it. The code limit is an instruction, not a sandbox.

*Formerly called Specloop (and before that, Syntext).* Older projects with a `.specloop/` or `.syntext/` folder are moved to `.specsight/` automatically the first time the skill runs.

**Requirements:** Claude Code, git, Node.js 20+ (22.20+ for `npx skills`), a bash shell, and a graphical desktop. The app needs g++, make and python3 for its terminal. Tested on Linux only.

Then ask Claude, for example: *"create the checkout flow and its PRD in Specsight"*. The skill will:

1. clone and build Specsight once into `~/.specsight/app` (requires git and Node.js 20+),
2. write files in `.specsight/` and check them,
3. open the desktop app on the file it wrote.

Contents of `.specsight/`:

| Path | Contents |
| --- | --- |
| `**/*.canvas.json` | Canvases (flowchart, sequence, ERD, API contract, …). Format: `skills/specsight/reference/canvas-format.md` |
| `**/*.md` | Docs (Markdown + canvas embeds). Format: `skills/specsight/reference/doc-format.md` |
| `assets/` | Images pasted onto canvases |
| `.history/` | The last 20 versions of each file, for recovering overwritten edits (not committed) |

When Claude changes a file you have open, the view updates immediately. If you also have unsaved edits, the version on disk is shown and a banner above the file keeps your edits: **View diff**, **Use my edits** (overwrites the file; the overwritten version stays in `.history/`), or **Copy my edits**. Closing a window with unsaved edits asks for confirmation.

To give Claude feedback, add comments on the canvas. The **Open comments** panel below the Explorer lists every unresolved comment. Then ask Claude to *"check my comments in Specsight"*: the skill runs `feedback`, which prints the open comments and a diff of the files you changed since Claude last read them.

## Desktop app

Each project folder gets its own window.

```bash
npm run desktop                                       # build, then open a blank project (File > Open Project / Open Recent for others)
npm run desktop -- --dir /path/to/project/.specsight  # open a specific project
npm run dist                                          # release/Specsight-<version>.AppImage and .deb
```

**File → Open Project…** (Ctrl+O) and **Open Recent** switch projects. Starting the app again hands the folder to the running app instead of opening a second copy; add `--file=<path inside .specsight>` to open a specific file. The installed `.deb` also handles `specsight://open?dir=<path to an existing .specsight folder>&file=<path>` links. `npm run dist:mac` and `npm run dist:win` are configured but have not been tested, and builds are not code-signed and do not auto-update.

### Terminal and Claude Code

The desktop app has a terminal panel on the right: open it with the **>_** button, **View → Terminal** or Ctrl+`. It runs your shell in the project folder; **Run Claude** types `claude`, so you can sign in and ask the agent to create flows, ERDs or docs, and watch them appear in the editor. Claude Code and the `specsight` skill have to be installed already.

- Copy and paste with Ctrl+Shift+C and Ctrl+Shift+V. While the panel is open and focused, app menu shortcuts are off so that Ctrl+C, Ctrl+W and Ctrl+R reach the shell.
- Hiding the panel keeps the session; closing the window ends it (you are asked first if a program is running).
- The terminal runs commands with your user's permissions. It is a separate view that the editor, and therefore anything a document contains, cannot reach.
- It uses the native module `node-pty`, which needs g++, make and python3 to install from source.
- Checked on Linux only. `node scripts/desktop-smoke.cjs` drives the real app headlessly.

## Developing Specsight

```bash
npm install
npm run desktop -- --dir "$PWD/examples/.specsight"   # build and run the app
npm test                                              # unit tests (Vitest)
npm run typecheck
npm run check -- --dir /path/to/project/.specsight    # check all files
```

App: `desktop/` (Electron main process and terminal). UI: `src/`. File server inside the app: `server/` (Express, `127.0.0.1` only). File formats: `src/lib/canvasFile.ts` and `src/lib/docMarkdown.ts`. Skill: `skills/specsight/`.

### Contributing

1. Branch from `main` (`feat/...`, `fix/...`, `docs/...`).
2. Run `npm run typecheck && npm test` before pushing.
3. Open a pull request. Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(comments): ...`).

## Features
- **Explorer**: a tree of the `.specsight/` folder on the left (VS Code style). Folders in the Explorer are folders on disk. Add folders, **Editor** files (`*.canvas.json`), and **Doc** files (`*.md`, rich text with a formatting toolbar; saved as Markdown) via the header buttons or right-click / ⋯. Rename, delete, and drag & drop move files on disk; embeds and links in other files are updated too. URL `#/f/<path>`. Logic in `src/lib/pathTree.ts` and `server/files.ts`
- **Embed elements in Docs** (PRDs, specs, READMEs): the **Embed** button in the Doc toolbar opens a picker of elements from Editor files in the same project (API contracts, ERDs, folder structures, sequences, swimlanes, frames, code blocks, … or the whole canvas) with a preview. In the Editor, select an element → *Copy embed code* icon → paste into a Doc. Embeds are stored as ```` ```embed ```` blocks (`doc:` canvas file path + `node:`) and **do not copy the content**: the Doc preview always renders the latest version, so Editor changes show up in the Doc immediately. API contracts render as HTML cards (text is copyable), other elements as vector SVG (the same renderer as Export). *Open in Editor* opens the source file and highlights the element; embeds whose element was deleted are marked *broken* and counted in the Doc footer. Logic in `src/lib/embed.ts`
- Basic flowchart shapes: Start/End, Process, Decision, I/O. Advanced shapes (Document, Database, Delay, etc.) are not offered in the UI but are still rendered for older documents and Mermaid imports. Their definitions live in `shared/shapeKinds.ts`
- Lines & arrows: step/straight/curved, solid/dashed, arrowhead at end/both ends/none, color, flow animation. A toolbar appears when an arrow is clicked. There is also a free arrow whose ends can be dragged onto two shapes to connect them
- **Sequence diagrams (UML)**: participants (participant/actor/database/queue) with lifelines, sync/async/reply/self messages, automatic activation bars, `loop`/`alt`/`opt`/`par` fragments, notes (`over`/`left of`/`right of`), `box` to group participants, `create`/`destroy` participants, automatic or manual activation (`+`/`-`, `activate`/`deactivate`), autonumbering. Edit labels by double-clicking, click a message/participant to change direction, type, order; or edit as **Mermaid** text (`sequenceDiagram`) and copy as Mermaid. Logic (parser, layout) in `shared/sequence.ts`
- **Mermaid import**: paste (Ctrl+V) Mermaid `flowchart`/`graph` or `sequenceDiagram` text straight onto the canvas (```` ```mermaid ```` blocks from a README work too), or use **Import → Mermaid**. Node shapes (including the v11 `@{ shape }` syntax), arrow labels, dashed/headless/bidirectional lines, colors from `classDef`/`style`, and front-matter titles are all read; the new diagram is placed and laid out to the right of the existing content (one undo step). Parser in `shared/mermaid.ts`
- **Frames / groups**: titled boxes behind their contents (the *Frame / Group* tile, or select several nodes and press **Ctrl+G**; **Ctrl+Shift+G** ungroups without deleting the contents). Nodes dropped into a frame become members and move with it; frames can nest, be resized, colored, and connected with arrows. Auto layout keeps members inside their frame. Mermaid `subgraph`s are imported as frames
- **Presentation mode** (the *Presentation* button at the top): walks the flow step by step following the arrows — the "Yes" branch first, loops shown as "back to …", and sequence diagrams message by message. The active node lights up, the rest are dimmed, and the camera follows. Arrows leaving an **API contract response** highlight that response on the card (the rest of the card is dimmed), the camera frames the response row + its target, branches are ordered from the lowest status (2xx first), and step labels are generated automatically, e.g. `400 Bad Request → …`. Navigate with ← → / Space, **P** to autoplay, fullscreen, **Esc** to exit. Starts from the selected node if any. Does not modify the document
- **Database / ERD**: table nodes (columns, types, PK/FK/UQ/nullable) and relations in crow's foot notation (1–1, 1–N, N–1, N–N, optional). Drag from the handle at the edge of a column row to a column in another table to create an FK → PK relation attached to its row. Paste SQL `CREATE TABLE` (or Mermaid `erDiagram`) straight onto the canvas to import a schema — FKs to existing tables are connected too. Copy a table as SQL, or Export → SQL. *Database (ERD)* template. Parser in `shared/erd.ts`
- **Swimlanes** (flows across roles/departments): a pool of horizontal lanes (left → right flow) or vertical lanes (top → bottom). Drop a node onto a lane band to add it; the pool carries its contents when moved. Add/remove lanes, rename by double-clicking, drag the line between lanes to change their thickness (lanes below shift along), switch orientation, and *Tidy lane contents* lays out the flow with every node kept in its lane. There is a *Swimlane* template (Customer / System / Warehouse)
- **Folder structure**: a folder & file tree diagram with branch lines (├ └ │), per-file-type icons, and comments. Double-click it to write it as indented text (names ending in `/` are folders, `# comment` after a name; Tab/Shift+Tab adjust indentation, Enter keeps indentation). Paste the output of the `tree` command straight onto the canvas, or copy it back as `tree` text. Node height follows the number of lines. Parser in `src/lib/fileTree.ts`
- **API contract**: a contract card for one endpoint — method (color per method), URL with `{id}` / `:id` path parameters highlighted, description, headers & query params (`Key: value  # note`), request body, and a list of responses per status code (200/201/204/400/401/403/404/422/500, color per status class) with JSON-highlighted example bodies. Double-click to open the edit form (JSON validation & formatting, one-click add response, Ctrl+Enter to save). Copy as **cURL** or **Markdown** (ready to paste into a Doc), or copy the body **per response** via the *Copy* button that appears on hover over a status row (also in Doc embeds). Each response has **its own connection handles** on the left & right of its status row: drag an arrow from `201` to the success step and from `400` to the error handling; the arrow sticks to that response row (moves when the card content changes, is removed when the response is deleted, and is included in exports). Included in SVG/PNG/PDF export. Logic in `src/lib/apiContract.ts`
- **Align & distribute**: select ≥ 2 nodes (Shift+click or drag a marquee) → selection toolbar: align left/center/right/top/middle/bottom, distribute horizontally/vertically (≥ 3 nodes), group, duplicate, delete. Figma-style shortcuts: Alt+A/H/D, Alt+W/V/S, Alt+Shift+H/V. Frames carry their contents
- **Comments** (like Figma comments): comments on a specific element appear as a **pin** (message-count badge, ✓ when resolved) beside the element with a leader line; **hover** the pin to read the thread, **click** it to keep the card open. Reply in the reply box (**Enter** = save). Mark as *Resolved* (the pin dims and shows ✓); a new reply reopens it. Replies written by Claude (`"author": "claude"` in the thread) are shown as **Claude** with an AI badge and a violet avatar, the developer's as **You**; the *Open comments* panel notes when Claude replied last, and `feedback` labels each message `Developer:` or `Claude:`. Messages can be **edited** (✏️ → the message loads into the same input as replies; Enter saves · Esc cancels and restores the reply draft; marked *edited*) or **deleted** (🗑, Ctrl+Z to undo; the comment is removed when no messages remain). Created from the *Comment* tile. Comments are not included in exports / embeds. Comments **stick to their element**: they move when the element is moved / laid out, and a pin can't be more than 64 px from the element's edge (older comments that drifted too far are pulled closer when the file is opened). Logic in `src/lib/comments.ts`
- Code blocks (9 languages, syntax highlighting, copy; width & height are resizable; lines longer than the block width **wrap automatically** (soft wrap, line numbers preserved) so there's no horizontal scrolling — SVG/PNG/PDF export wraps lines the same way; a new code block's initial width fits its code (max. 720 px). Logic in `src/lib/codeSize.ts`), text, sticky notes
- Drag & drop, connecting arrows (click an arrow, then **drag the handle at its head / tail** to another element to move the connection — including API response handles / ERD columns; releasing on empty space cancels; **double-click an arrow** to add / change its label — Enter saves, Esc cancels; a single click only selects the arrow), double-click to edit text, floating toolbar (color, shape, duplicate, delete)
- **Data always stays consistent**: deleting a node (Delete or the delete button) also removes its id from swimlane lanes, frame members, comment targets, and attached arrows; a deleted container hands its contents to its parent container. Older documents are cleaned up when opened. One delete = one undo step. Logic in `src/lib/integrity.ts`
- Undo/redo (Ctrl+Z / Ctrl+Y), copy/paste (Ctrl+C / Ctrl+V), duplicate (Ctrl+D), auto layout (dagre), minimap
- **Images**: paste (Ctrl+V) screenshots/images, image URLs, `<svg>` markup (e.g. *Copy as SVG* from Figma, Lucide/Heroicons icons), or `data:image/…` data URLs. The format follows the clipboard: *Copy as SVG* → vector image, *Copy as PNG* → PNG. Logic in `src/lib/pasteSvg.ts`. You can also drag & drop files, or use the **Uploads** tab. Images can be resized (aspect ratio locked), given rounded corners, replaced, downloaded, and connected with arrows.
- Templates (offered when the canvas is empty), autosave to files (`.specsight/`; images in `.specsight/assets/`), PNG/JSON export (images embedded), JSON import (becomes a new canvas file)
- **Vector SVG & PDF export**: every node is redrawn as pure SVG (no `foreignObject`/CSS/`marker`) so it can be opened & edited in Figma, Illustrator, Inkscape; code blocks keep their syntax highlighting. One-click PDF with Inter & JetBrains Mono fonts embedded (text is selectable). The *Selected only* option applies to PNG/SVG/PDF. Renderer in `src/lib/svgExport.ts`; OFL fonts in `public/fonts`
- **Element links → reference in comments**: the *Copy element link* (🔗 icon) button in the element toolbar — or in the multi-selection toolbar for several elements at once — copies a `…/#/f/<path>?node=<id>` URL. Paste it (Ctrl+V) into a comment reply → it becomes `@Label` (stored as `@[Label](id)`) and shows as a clickable chip (struck through if the element was deleted). Links from other files are not converted. Logic in `src/lib/elementLink.ts` & `src/lib/mentions.ts`

## Releasing

1. Bump the version to the same number in three places: `package.json`, `cli/package.json`, and `VERSION` in `skills/specsight/scripts/specsight.sh` (enforced by the `cli/install.test.mjs` test).
2. Commit, then `git tag vX.Y.Z && git push origin main vX.Y.Z`.
3. Publish the installer: `cd cli && npm publish`. The skill is bundled automatically on `npm pack`/`publish`.

## License

MIT. See [LICENSE](LICENSE).
