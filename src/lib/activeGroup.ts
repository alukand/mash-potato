// Which group is "active" across the app. The choice persists in localStorage
// so a reload lands you back where you were, and falls back gracefully when the
// stored group no longer exists (you left it, or signed in as someone else).

import type { GroupInfo } from './api'

const STORAGE_KEY = 'mp.activeGroupId'

/**
 * The group to make active: the stored one if the user is still a member,
 * else the first (oldest) group, else null when they have none.
 */
export function pickActiveGroup(groups: GroupInfo[], storedId: string | null): GroupInfo | null {
  if (groups.length === 0) return null
  if (storedId) {
    const stored = groups.find((g) => g.id === storedId)
    if (stored) return stored
  }
  return groups[0]
}

export function readStoredGroupId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeGroupId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // ignore (private mode / storage disabled) — we just fall back to first
  }
}

// Recently engaged groups (switched to, invited to a round). The invite
// picker floats these to the top, most recent first.

const RECENT_KEY = 'mp.recentGroupIds'
const RECENT_CAP = 8

export function readRecentGroupIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export function touchRecentGroup(id: string): void {
  try {
    const next = [id, ...readRecentGroupIds().filter((g) => g !== id)].slice(0, RECENT_CAP)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
}

