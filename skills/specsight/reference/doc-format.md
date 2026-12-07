# Doc format (`*.md`)

A Doc is a plain GFM Markdown file in `.specsight/`. It reads fine on GitHub and in other editors.

## Supported by the editor

- Headings `#` through `######`, paragraphs, **bold**, *italic*, ~~strikethrough~~, `code`
- `-` and `1.` lists, nested with 2-space indentation
- Checklists `- [ ]` / `- [x]`
- GFM tables
- Blockquotes `>` and rules `---`
- Code blocks with a language: ```` ```ts ````
- Links `[text](url)`

### Extra formatting (HTML snippets)

Formatting that Markdown lacks is written exactly in these forms:

| Format | Write |
| --- | --- |
| Text color | `<span style="color:#ef4444">text</span>` |
| Font size | `<span style="font-size:18px">text</span>` |
| Color + size | `<span style="color:#ef4444;font-size:18px">text</span>` |
| Highlight | `<mark style="background:#fde68a">text</mark>` |
| Underline | `<u>text</u>` |
| Center/right align | `<p align="center">text</p>`, `<h2 align="right">Heading</h2>` |

Colors are always lowercase hex.

## Embedding canvas elements

Parts of a canvas can be shown directly in a Doc. They always show the latest version of the canvas file:

````markdown
## Login flow

```embed
doc: flows/login.canvas.json
```

## Endpoint contract

```embed
doc: api/auth.canvas.json
node: api_login
```
````

- `doc:` is the canvas file path, relative to `.specsight/`.
- `node:` is the element id. Without `node:`, the whole canvas is shown.
- Embeds are most useful for API contracts, ERD tables, sequences, and flowcharts.

## Links to other files or elements

```markdown
See the [login flow](#/f/flows/login.canvas.json) and the [validation step](#/f/flows/login.canvas.json?node=valid).
```

Link paths are encoded per segment; spaces are written as `%20`. Don't write `http://localhost:…` or `http://127.0.0.1:…`: the app's port can change.

## Not supported (lost when the developer edits the Doc)

- Markdown images `![]()`
- Footnotes `[^1]`
- Reference-style link definitions `[x]: url`
- HTML other than the snippets above

`check` flags this content as an error. If it remains, the app shows a warning and asks for confirmation before saving. Avoid it. For images, ask the developer to paste them onto a canvas and embed the image node.
