import { describe, expect, it } from 'vitest'
import { saidWhy } from './saidWhy'

const plain = 'It did not save. Try again.'

describe('saidWhy', () => {
  it("passes the server's own refusal on, as a sentence", () => {
    expect(saidWhy(new Error('that take was removed'), plain)).toBe('That take was removed.')
    expect(saidWhy(new Error('Choose another name.'), plain)).toBe('Choose another name.')
  })

  it.each([
    'TypeError: Failed to fetch',
    'TypeError: Load failed',
    'TypeError: The Internet connection appears to be offline.',
    'AbortError: signal is aborted without reason',
    'Edge Function returned a non-2xx status code',
    'canceling statement due to statement timeout',
    'new row violates row-level security policy for table "messages"',
    'permission denied for function start_dm',
    'JWT expired',
  ])('never repeats "%s"', (message) => {
    expect(saidWhy(new Error(message), plain)).toBe(plain)
  })

  it('never repeats a slip in the code, or nothing at all', () => {
    expect(saidWhy(new TypeError("Cannot read properties of undefined (reading 'id')"), plain)).toBe(plain)
    expect(saidWhy(new Error('  '), plain)).toBe(plain)
    expect(saidWhy('nope', plain)).toBe(plain)
  })
})
