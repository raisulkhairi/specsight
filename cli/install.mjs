import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Copy the skill folder to dest. The old folder is replaced entirely, so reinstalling = updating. */
export function installSkill(src, dest) {
  const existed = existsSync(dest)
  rmSync(dest, { recursive: true, force: true })
  cpSync(src, dest, { recursive: true })
  chmodSync(join(dest, 'scripts/specsight.sh'), 0o755)
  return existed ? 'updated' : 'installed'
}

export const skillDest = (scope, cwd, home) => join(scope === 'global' ? home : cwd, '.claude/skills/specsight')

export const hookCommand = (scope) =>
  `node "${scope === 'global' ? '$HOME' : '$CLAUDE_PROJECT_DIR'}/.claude/skills/specsight/scripts/focus.mjs"`

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Add the element-focus prompt hook to a Claude Code settings file. A file we don't understand is left as it is. */
export function installHook(settingsPath, command) {
  let settings = {}
  if (existsSync(settingsPath)) {
    try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')) } catch { return 'invalid' }
  }
  if (!isObject(settings) || (settings.hooks !== undefined && !isObject(settings.hooks))) return 'invalid'
  const groups = settings.hooks?.UserPromptSubmit ?? []
  if (!Array.isArray(groups)) return 'invalid'
  if (groups.some((g) => g?.hooks?.some?.((h) => h?.command?.includes?.('specsight/scripts/focus.mjs')))) return 'present'
  settings.hooks = { ...settings.hooks, UserPromptSubmit: [...groups, { hooks: [{ type: 'command', command }] }] }
  mkdirSync(dirname(settingsPath), { recursive: true })
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n')
  return 'added'
}

export function parseArgs(argv) {
  const o = { scope: undefined, setup: true, yes: false, help: false }
  for (const a of argv) {
    if (a === '-g' || a === '--global') o.scope = 'global'
    else if (a === '-p' || a === '--project') o.scope = 'project'
    else if (a === '--no-setup') o.setup = false
    else if (a === '-y' || a === '--yes') o.yes = true
    else if (a === '-h' || a === '--help') o.help = true
    else throw new Error(`unknown option: ${a} (see --help)`)
  }
  return o
}
