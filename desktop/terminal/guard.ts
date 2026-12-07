/** Rules the terminal panel enforces on what it is given. */
import { basename } from 'node:path'

/** Only web links are handed to the system; terminal output can contain anything. */
export function isExternalLink(url: string): boolean {
  try { return ['http:', 'https:'].includes(new URL(url).protocol) } catch { return false }
}

/** Something other than the shell itself is running in the foreground. */
export function isBusy(foreground: string, shell: string): boolean {
  return basename(foreground) !== basename(shell)
}
