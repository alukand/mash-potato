// A night in words: who, and when. Pure.

/** "Val", "Val and Vic", "Val, Vic and Theo", or "Val, Vic and 2 more" past `max`. */
export function listNames(names: string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length <= max) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const shown = names.slice(0, Math.max(1, max - 1))
  return `${shown.join(', ')} and ${names.length - shown.length} more`
}

/** "20 hours", "1 hour", "40 minutes": how long is left. */
export function timeLeft(ms: number): string {
  const hours = Math.floor(ms / 3_600_000)
  if (hours >= 1) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const minutes = Math.max(1, Math.floor(ms / 60_000))
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

/** A headline's sentences, so each can start its own line. */
export const sentences = (text: string): string[] => (text.match(/[^.]+\.?/g) ?? [text]).map((s) => s.trim())

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** When a night was: "Tonight", "Last night", "Tuesday", then the date. */
export function nightWhen(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  // rounded, because a day is 23 or 25 hours long twice a year
  const days = Math.round((dayStart(now) - dayStart(then)) / 86_400_000)
  if (days <= 0) return 'Tonight'
  if (days === 1) return 'Last night'
  if (days < 7) return then.toLocaleDateString(undefined, { weekday: 'long' })
  return then.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}
