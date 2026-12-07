#!/usr/bin/env node
// npx specsight-skill: install the Specsight skill for Claude Code, then set up its app.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { hookCommand, installHook, installSkill, parseArgs, skillDest } from './install.mjs'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const { version } = JSON.parse(readFileSync(here('./package.json'), 'utf8'))
// in the npm package the skill is bundled in ./skills; when run from the repo, use ../skills
const SRC = [here('./skills/specsight'), here('../skills/specsight')].find((p) => existsSync(p))

const HELP = `specsight-skill ${version}: install the Specsight skill for Claude Code

  npx specsight-skill      ask: this project or all projects
  npx specsight-skill -p   install in this project   (./.claude/skills/specsight)
  npx specsight-skill -g   install for all projects  (~/.claude/skills/specsight)

  --no-setup   don't set up the app now (Claude sets it up on first use)
  -y           no questions (default: project)
`

async function askScope() {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log('Install the Specsight skill for:\n  1) this project (./.claude/skills)\n  2) all projects (~/.claude/skills)')
    const a = (await rl.question('Choose [1]: ')).trim()
    return a === '2' ? 'global' : 'project'
  } finally { rl.close() }
}

async function main() {
  let opts
  try { opts = parseArgs(process.argv.slice(2)) } catch (e) { console.error(`specsight: ${e.message}`); process.exit(1) }
  if (opts.help) { console.log(HELP); return }
  if (!SRC) { console.error('specsight: skill files not found in this package'); process.exit(1) }

  const scope = opts.scope ?? (opts.yes || !process.stdin.isTTY ? 'project' : await askScope())
  const dest = skillDest(scope, process.cwd(), homedir())
  const result = installSkill(SRC, dest)
  console.log(`✓ skill specsight ${version} ${result === 'updated' ? 'updated' : 'installed'} → ${dest}`)

  const settings = join(scope === 'global' ? homedir() : process.cwd(), '.claude/settings.json')
  const hook = installHook(settings, hookCommand(scope))
  if (hook === 'added') console.log(`✓ focus hook added → ${settings}`)
  if (hook === 'invalid') console.error(`specsight: ${settings} was not changed (unexpected format). To get element focus, add this UserPromptSubmit command hook yourself:\n  ${hookCommand(scope)}`)

  if (opts.setup) {
    console.log('Setting up the Specsight app (once per machine, ~1 minute the first time) …')
    const r = spawnSync('bash', [`${dest}/scripts/specsight.sh`, 'ensure'], { stdio: 'inherit' })
    if (r.status !== 0) console.error('specsight: app is not ready yet. The skill is still installed; Claude will try again on first use.')
  }

  console.log(`
Done. Open Claude Code ${scope === 'global' ? 'in any project' : 'in this project'} and ask, for example:
  "create a checkout flow and its PRD in Specsight"`)
}

main()
