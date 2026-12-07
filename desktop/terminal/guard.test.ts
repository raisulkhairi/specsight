import { describe, expect, it } from 'vitest'
import { isBusy, isExternalLink } from './guard.ts'

describe('isExternalLink', () => {
  it('accepts web links', () => {
    expect(isExternalLink('https://claude.ai/oauth')).toBe(true)
    expect(isExternalLink('http://localhost:8787/')).toBe(true)
  })
  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'specsight://open?dir=x', 'not a url'])('rejects %s', (u) => expect(isExternalLink(u)).toBe(false))
})

describe('isBusy', () => {
  it('is idle when the shell is in the foreground', () => expect(isBusy('bash', '/bin/bash')).toBe(false))
  it('is busy when another program is in the foreground', () => expect(isBusy('claude', '/bin/bash')).toBe(true))
})
