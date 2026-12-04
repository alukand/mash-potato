// A scorecard in progress, kept on this device only.
//
// Nothing reaches the server before the lock, so a tab switch, a background
// reload, or a Reveal that went ahead without you used to cost every slider
// and the sentence you had typed. The draft is written to localStorage as you
// score and cleared when the card locks. It never leaves the phone, so the
// round stays exactly as blind as it was.

import type { CategoryScores } from './scoring'

export interface ScoreDraft {
  scores: CategoryScores
  oneLiner: string
  take: string
}

const PREFIX = 'mp.scoreDraft.'
/** A round is long over by then; the key is only litter. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const keyFor = (sessionId: string, userId: string) => `${PREFIX}${sessionId}.${userId}`

/**
 * What a stored value holds, or null when it is missing or unreadable.
 * Anything that is not a 1 to 10 number is dropped rather than trusted: this
 * text sat in storage any script on the page could have written.
 */
export function parseScoreDraft(raw: string | null): ScoreDraft | null {
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const value = parsed as { scores?: unknown; oneLiner?: unknown; take?: unknown }
  if (typeof value.scores !== 'object' || value.scores === null) return null
  const scores: CategoryScores = {}
  for (const [key, score] of Object.entries(value.scores as Record<string, unknown>)) {
    if (typeof score === 'number' && Number.isFinite(score) && score >= 1 && score <= 10) {
      scores[key] = score
    }
  }
  return {
    scores,
    oneLiner: typeof value.oneLiner === 'string' ? value.oneLiner : '',
    take: typeof value.take === 'string' ? value.take : '',
  }
}

export function readScoreDraft(sessionId: string, userId: string): ScoreDraft | null {
  try {
    return parseScoreDraft(localStorage.getItem(keyFor(sessionId, userId)))
  } catch {
    return null
  }
}

export function writeScoreDraft(sessionId: string, userId: string, draft: ScoreDraft): void {
  try {
    localStorage.setItem(keyFor(sessionId, userId), JSON.stringify({ ...draft, at: Date.now() }))
  } catch {
    // storage full or switched off: the draft just is not kept
  }
}

export function clearScoreDraft(sessionId: string, userId: string): void {
  try {
    localStorage.removeItem(keyFor(sessionId, userId))
  } catch {
    // nothing to clear
  }
}

/** True for a stored draft old enough to throw away. */
export function isStaleDraft(raw: string | null, now: number): boolean {
  if (!raw) return true
  try {
    const at = (JSON.parse(raw) as { at?: unknown }).at
    return typeof at !== 'number' || now - at > MAX_AGE_MS
  } catch {
    return true
  }
}

/** Drop drafts for rounds long gone. Called once at launch. */
export function pruneScoreDrafts(now: number = Date.now()): void {
  try {
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(PREFIX) && isStaleDraft(localStorage.getItem(key), now)) stale.push(key)
    }
    for (const key of stale) localStorage.removeItem(key)
  } catch {
    // ignore
  }
}
