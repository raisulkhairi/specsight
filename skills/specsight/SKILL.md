---
name: specsight
description: Show this project's flows, flowcharts, feature flows, sequence diagrams, ERDs/database schemas, API contracts, PRDs, specs, or design system visually in Specsight (a desktop app with a canvas + Doc editor). Use when the developer asks to create/update such diagrams or documents, asks to "show it in Specsight", or asks Claude to read the comments/edits they made in Specsight. Also use for any request to document the project, a module, or a feature, in any language (e.g. "buatkan dokumentasi"), when the project root has a .specsight/ folder, even if Specsight is not mentioned. Also use to create, rename, move or delete folders and files in a project that has nothing but .specsight/, or from the Specsight app's terminal (e.g. "buat folder API").
---

# Specsight

Specsight shows the files in the `.specsight/` folder (at the project root) as canvases and documents in its desktop app. Claude writes the files; the developer views and edits them in the app; edits are saved back to the same files.

- `*.canvas.json`: canvases (flowchart, sequence, ERD, API contract, swimlane, …). Format: [reference/canvas-format.md](reference/canvas-format.md)
- `*.md`: Docs (PRD, spec, design system). Format: [reference/doc-format.md](reference/doc-format.md)
- How to build commonly requested content: [reference/recipes.md](reference/recipes.md). To document a whole project or module, follow "Document a whole project (audit)" there: the docs exist so the developer can find bugs and broken flows.

`S` below is `scripts/specsight.sh` in this skill's folder (the folder containing this SKILL.md, given as the *base directory* when the skill is loaded). Usually `.claude/skills/specsight/scripts/specsight.sh` in the project, or `~/.claude/skills/specsight/scripts/specsight.sh` when installed globally.

## Where documentation goes

In a project with a `.specsight/` folder, a request to document something means writing it in `.specsight/`: the app shows nothing outside that folder, so files in `docs/` or elsewhere never appear. Write outside it only when the developer names another location or asks for a file that belongs there (such as the repository's `README.md`).

## Folders and files

When the project root holds nothing but `.specsight/` (a project that starts from an empty folder), or you run in the app's terminal, "create a folder `API`" means `.specsight/API/`: a folder next to `.specsight/` never appears in the app. The same goes for renaming, moving and deleting. Create it outside only when the developer asks for source code or names a location outside `.specsight/`.

## Steps

1. **Set up Specsight** (once per device; afterwards it only checks for updates):
   `bash S ensure`
   The script needs git and Node.js 20+, clones Specsight into `~/.specsight/app` and builds the desktop app. If it fails, pass the error message on to the developer.
2. **Write or change files** in `.specsight/` following the reference. Group them in folders, for example:
   - `flows/` for flowcharts,
   - `api/` for API contracts,
   - `data/` for ERDs,
   - `docs/` for PRDs.
3. **Check:**
   `bash S check "$PWD"`
   Fix every error (✗), including Doc content the editor doesn't support (it will be lost as soon as the developer edits the Doc). A warning (⚠) means something was fixed or dropped automatically; fix that too if it isn't what you intended.
   A warning "Node "a" overlaps "b"" means two nodes you positioned are drawn on top of each other: always fix it, preferably by removing `position` from the nodes you wrote so they are laid out automatically (sticky notes and titles included).
   `check` also records the current file contents as read by you, so your own writes don't show up in `feedback`.
4. **Show the file** in the desktop app:
   `bash S open "$PWD" <path>`, e.g. `bash S open "$PWD" flows/checkout.canvas.json` (`<path>` is relative to `.specsight/`).
   A window already open for this project is reused. Ask the developer to review it and leave comments in the app. If the app can't start (for example there is no graphical session), pass the error on.

## Language

Write everything in `.specsight/` in **English** by default: Doc text, node and edge labels, table cells, sticky notes, titles, file names, and replies in comment threads. This applies even when the developer talks to you in another language.

Use a different language only when the developer explicitly asks for it (e.g. "write the docs in Indonesian"), and then use it consistently across the files you write for that request. When updating an existing file, keep the language it is already written in unless asked to change it. Code identifiers, API paths, field names, and technical terms stay as they appear in the code.

## Safe editing rules

- **Re-read a file right before changing it.** Don't rely on an earlier read, because the developer may have just moved a node, added a comment, or typed in a Doc in the app. Change only what's needed, and keep existing `position`s, sizes, and comments.
- **Don't delete the developer's comments** (`comment` nodes) unless asked. Read their `data.thread` as feedback.
- **If the developer's edits were overwritten,** previous versions are in `.specsight/.history/<path>/` (the last 20 versions per file). Copy back what's needed.
- **When renaming or moving a file,** update its references yourself: `doc:` in embed blocks and `#/f/<path>` links in other files. Renames done through the Explorer in the app update references automatically.
- **Don't modify** `.specsight/.gitignore`.

## Element focus

A prompt may carry a **"Specsight focus"** block: the elements the developer has selected in the app, with their content, connections and line numbers. "This" or "it" in their message means those elements. Work from the block; do not read the whole canvas. To edit, read only the listed lines.

A **"Specsight focus border"** block means the developer drew a border on an image, or selected a border element on one. Read the cropped picture it lists and treat it as the whole scope of the message: never open the original image, and do not change or comment on anything outside the border without asking.

## Reading feedback from the app

When the developer says "check my comments in Specsight" or "I changed it in Specsight", run:
`bash S feedback "$PWD"`

The output contains:
- **open comments** across all canvases: comment id, the element commented on, and its thread,
- **files changed by the developer** since you last ran `check` or `feedback`, with a line-by-line diff.

Then:
- do what the comments ask, and re-read a file before changing it;
- once a comment is handled, add a reply to `data.thread` (`{ "id": "m<n>", "text": "…", "at": <epoch ms>, "author": "claude" }`) and set `"resolved": true`, so it drops off the open list. Always set `"author": "claude"` on your own replies: the app then shows them as **Claude** (with an AI badge) instead of **You**, and `feedback` labels them `Claude:` instead of `Developer:`;
- `git diff .specsight/` is still useful for seeing all changes since the last commit.

## Other commands

- `bash S feedback "$PWD"`: open comments and changes from the developer (see above).
- `SPECSIGHT_REPO=<url or path>`: change the clone source, e.g. to test a local version.
- `SPECSIGHT_REF=<tag or branch>`: use a different app version. Defaults to the version written in `scripts/specsight.sh` (`VERSION`), so the skill and app always match.
