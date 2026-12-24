// Bright on purpose: with the page in one film's colour, people and groups are
// the only other colours on it.
export const AVATAR_PALETTE = ['#f8cd3c', '#fc89b1', '#8fe28a', '#c3b3f8', '#7fcdf8', '#ffa261'] as const

/** Stable colour hash of any id. */
function hashColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]
}

/** Colour for a group id, stable across screens (hash of the id). */
export function colorForGroup(groupId: string): string {
  return hashColor(groupId)
}

/** Colour for a person, stable across screens (hash of the id). */
export function colorForUser(userId: string): string {
  return hashColor(userId)
}

/**
 * A person's colour inside a group: their own, unless someone who joined before
 * them already has it here; then the next one free. So one face looks the same
 * in a chat, on its own page and in a group, and two people in a group are
 * never mistaken for each other until there are more of them than colours.
 */
export function colorForMember(members: { userId: string }[], userId: string): string {
  const taken = new Set<string>()
  for (const m of members) {
    if (taken.size === AVATAR_PALETTE.length) taken.clear()
    const own = AVATAR_PALETTE.indexOf(colorForUser(m.userId) as (typeof AVATAR_PALETTE)[number])
    const color = AVATAR_PALETTE.map((_, k) => AVATAR_PALETTE[(own + k) % AVATAR_PALETTE.length]).find((c) => !taken.has(c))!
    if (m.userId === userId) return color
    taken.add(color)
  }
  return colorForUser(userId)
}

/**
 * The letter that stands in for a name on a coloured mark: its first whole
 * character as a person sees it, not charAt(0). Half of an emoji's surrogate
 * pair is a broken glyph, and a flag or a keycap is several code points.
 */
export function initialOf(name: string): string {
  const s = name.trim()
  if (!s) return ''
  try {
    const first = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
      .segment(s)
      [Symbol.iterator]()
      .next().value
    if (first) return first.segment.toUpperCase()
  } catch {
    // an engine without Intl.Segmenter: the first code point will do
  }
  return (Array.from(s)[0] ?? '').toUpperCase()
}
