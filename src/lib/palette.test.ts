import { describe, expect, it } from 'vitest'
import { AVATAR_PALETTE, colorForMember, colorForUser, initialOf } from './palette'

const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: `person-${i}` }))

describe('colorForMember', () => {
  it('is the person\'s own colour when nobody before them has it', () => {
    const group = ids(1)
    expect(colorForMember(group, 'person-0')).toBe(colorForUser('person-0'))
  })

  it('never gives two people the same colour while there are colours left', () => {
    const group = ids(AVATAR_PALETTE.length)
    const given = group.map((m) => colorForMember(group, m.userId))
    expect(new Set(given).size).toBe(AVATAR_PALETTE.length)
  })

  it('does not change for anyone when someone joins after them', () => {
    const before = ids(4)
    const after = ids(9)
    for (const m of before) expect(colorForMember(after, m.userId)).toBe(colorForMember(before, m.userId))
  })

  it('goes round again in a group bigger than the palette', () => {
    const group = ids(AVATAR_PALETTE.length * 2 + 1)
    for (const m of group) expect(AVATAR_PALETTE).toContain(colorForMember(group, m.userId))
  })

  it('falls back to their own colour for someone who has left', () => {
    expect(colorForMember(ids(3), 'gone')).toBe(colorForUser('gone'))
  })
})

describe('initialOf', () => {
  it('takes the first character a person would see', () => {
    expect(initialOf(' maya')).toBe('M')
    expect(initialOf('\u{1F954} spud')).toBe('\u{1F954}')
    expect(initialOf('')).toBe('')
  })
})
