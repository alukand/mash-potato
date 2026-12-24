import { useEffect, useState } from 'react'
import { fetchMyMarks } from '../lib/api'
import type { Mark } from '../lib/yardstick'

/**
 * Your own past scores, for the Yardstick. Empty until they arrive, and empty
 * if they never do: the scale is a help, so its absence is not an error.
 */
export function useMarks(userId: string | null): Mark[] {
  const [marks, setMarks] = useState<Mark[]>([])
  useEffect(() => {
    if (!userId) return
    let live = true
    fetchMyMarks(userId)
      .then((m) => live && setMarks(m))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [userId])
  return marks
}
