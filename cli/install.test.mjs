import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { hookCommand, installHook, installSkill, parseArgs, skillDest } from './install.mjs'

const SRC = new URL('../skills/specsight', import.meta.url).pathname
const tmp = []
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'specsight-cli-')); tmp.push(d); return d }
afterEach(() => { while (tmp.length) rmSync(tmp.pop(), { recursive: true, force: true }) })

it('copies the whole skill folder and its script is executable', () => {
  const dest = join(dir(), '.claude/skills/specsight')
  expect(installSkill(SRC, dest)).toBe('installed')
  for (const f of ['SKILL.md', 'reference/canvas-format.md', 'reference/doc-format.md', 'reference/recipes.md', 'scripts/specsight.sh', 'scripts/focus.mjs'])
    expect(existsSync(join(dest, f)), f).toBe(true)
  expect(statSync(join(dest, 'scripts/specsight.sh')).mode & 0o111).not.toBe(0)
})

it('reinstall = update: old files no longer in the new version are removed', () => {
  const dest = join(dir(), 'specsight')
  mkdirSync(join(dest, 'reference'), { recursive: true })
  writeFileSync(join(dest, 'reference/old.md'), 'x')
  writeFileSync(join(dest, 'SKILL.md'), 'old')
  expect(installSkill(SRC, dest)).toBe('updated')
  expect(existsSync(join(dest, 'reference/old.md'))).toBe(false)
  expect(readFileSync(join(dest, 'SKILL.md'), 'utf8')).toContain('name: specsight')
})

it('destination: project → <cwd>/.claude/skills/specsight, global → <home>/.claude/skills/specsight', () => {
  expect(skillDest('project', '/p', '/h')).toBe('/p/.claude/skills/specsight')
  expect(skillDest('global', '/p', '/h')).toBe('/h/.claude/skills/specsight')
})

it('arguments', () => {
  expect(parseArgs([])).toEqual({ scope: undefined, setup: true, yes: false, help: false })
  expect(parseArgs(['-g', '--no-setup', '-y'])).toEqual({ scope: 'global', setup: false, yes: true, help: false })
  expect(parseArgs(['--project'])).toMatchObject({ scope: 'project' })
  expect(() => parseArgs(['--bogus'])).toThrow(/--bogus/)
})

it('npm package, app, and skill versions always match', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
  const cli = JSON.parse(read('./package.json')).version
  const app = JSON.parse(read('../package.json')).version
  const skill = read('../skills/specsight/scripts/specsight.sh').match(/^VERSION="v(.+)"$/m)?.[1]
  expect(cli).toBe(app)
  expect(skill).toBe(app)
})

const settings = (text) => {
  const file = join(dir(), '.claude/settings.json')
  if (text !== undefined) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text) }
  return file
}

it('hook command points at the installed skill', () => {
  expect(hookCommand('project')).toBe('node "$CLAUDE_PROJECT_DIR/.claude/skills/specsight/scripts/focus.mjs"')
  expect(hookCommand('global')).toBe('node "$HOME/.claude/skills/specsight/scripts/focus.mjs"')
})

it('adds the hook once and keeps other settings', () => {
  const file = settings(JSON.stringify({ model: 'x', hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'mine' }] }] } }))
  expect(installHook(file, hookCommand('project'))).toBe('added')
  expect(installHook(file, hookCommand('project'))).toBe('present')
  const s = JSON.parse(readFileSync(file, 'utf8'))
  expect(s.model).toBe('x')
  expect(s.hooks.UserPromptSubmit.flatMap((g) => g.hooks.map((h) => h.command))).toEqual(['mine', hookCommand('project')])
})

it('creates a missing settings file', () => {
  const file = settings()
  expect(installHook(file, hookCommand('global'))).toBe('added')
  expect(JSON.parse(readFileSync(file, 'utf8')).hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: 'command', command: hookCommand('global') }] }])
})

it.each(['{ not json', '[]', '{"hooks":[]}', '{"hooks":{"UserPromptSubmit":{}}}'])('leaves %s untouched', (text) => {
  const file = settings(text)
  expect(installHook(file, hookCommand('project'))).toBe('invalid')
  expect(readFileSync(file, 'utf8')).toBe(text)
})
