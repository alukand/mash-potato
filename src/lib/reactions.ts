import type { MessageReactionKind, ReactionKind } from './api'

// Positive or in sympathy, never against: there is no thumbs down anywhere.

export const MESSAGE_REACTIONS: { kind: MessageReactionKind; glyph: string; label: string }[] = [
  { kind: 'like', glyph: '\u{1F44D}', label: 'Like' },
  { kind: 'funny', glyph: '\u{1F602}', label: 'Funny' },
  { kind: 'fire', glyph: '\u{1F525}', label: 'Fire' },
  { kind: 'love', glyph: '\u{2764}\u{FE0F}', label: 'Love' },
  { kind: 'sad', glyph: '\u{1F622}', label: 'Sad' },
]

export const TAKE_REACTIONS: { kind: ReactionKind; glyph: string; label: string }[] = [
  { kind: 'like', glyph: '\u{1F44D}', label: 'Like' },
  { kind: 'funny', glyph: '\u{1F602}', label: 'Funny' },
  { kind: 'fire', glyph: '\u{1F525}', label: 'Hot take' },
]
