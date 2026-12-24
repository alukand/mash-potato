import { describe, expect, it } from 'vitest'
import { revealHeadline } from './revealHeadline'
import type { CategoryStat } from './scoring'

const stat = (category: string, range: number) => ({ category, range }) as CategoryStat
const label = (k: string) => k.charAt(0).toUpperCase() + k.slice(1)

describe('revealHeadline', () => {
  it('names what the group agreed on and what split it', () => {
    expect(revealHeadline(stat('acting', 1), stat('pacing', 5), label)).toBe('United on Acting. Split over Pacing.')
  })
  it('never says united over a wide gap, or split over a point', () => {
    expect(revealHeadline(stat('acting', 4), stat('pacing', 7), label)).toBe('Closest on Acting. Split over Pacing.')
    expect(revealHeadline(stat('acting', 0), stat('pacing', 1), label)).toBe(
      'United on Acting. Barely apart, even on Pacing.',
    )
  })
  it('does not call one category both', () => {
    expect(revealHeadline(stat('story', 0), stat('story', 0), label)).toBe('Same wavelength, every category.')
    expect(revealHeadline(stat('story', 3), stat('story', 3), label)).toBe('Split by 3, every category.')
  })
})
