import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchGroupRubrics, fetchMyRubricPresets, saveMyRubric, savePersonalRubric } from '../lib/api'
import type { GroupRubricRow, UserRubricPreset } from '../lib/api'
import { defaultRubricRows } from '../lib/rubricCatalog'
import type { MemberRubric, TasteMode } from '../lib/rubricCatalog'

/**
 * Everyone's rubric in one group, and mine as I am editing it. It belongs to
 * the page rather than to Settings, so closing Settings never drops sliders
 * that have not been saved.
 */
export function useGroupRubric(groupId: string, userId: string, memberCount: number, tasteMode: TasteMode) {
  const [others, setOthers] = useState<MemberRubric[]>([])
  const [saved, setSaved] = useState<GroupRubricRow[] | null>(null)
  const [rows, setRows] = useState<GroupRubricRow[] | null>(null)
  // A failed load, shown where the rubric would be (rows stays null).
  const [error, setError] = useState<string | null>(null)
  const [presets, setPresets] = useState<UserRubricPreset[]>([])

  // Every member's rubric for this group. Only the latest request lands. A
  // refetch (members came or went) refreshes the others and leaves my sliders
  // alone, since they may be mid-edit. `replaceMine` is for a first load, a
  // retry, and a mode switch that rewrote every row on the server.
  const seq = useRef(0)
  const load = useCallback(
    async (replaceMine = true) => {
      const mine = ++seq.current
      setError(null)
      try {
        const all = await fetchGroupRubrics(groupId)
        if (mine !== seq.current) return
        const own = all.find((m) => m.userId === userId)?.rows ?? defaultRubricRows()
        setSaved((prev) => (replaceMine || prev === null ? own : prev))
        setRows((prev) => (replaceMine || prev === null ? own : prev))
        setOthers(all.filter((m) => m.userId !== userId))
      } catch {
        if (mine === seq.current) setError('Could not load the rubric.')
      }
    },
    [groupId, userId],
  )

  useEffect(() => {
    let cancelled = false
    void load()
    fetchMyRubricPresets(userId)
      .then((p) => !cancelled && setPresets(p))
      .catch(() => {})
    return () => {
      cancelled = true
      // anything still in flight belongs to the group we just left
      seq.current += 1
    }
  }, [userId, load])

  // Members came or went, and the mash divides by everyone, so the group's
  // weights are stale until the rubrics load again. An empty list is the
  // member fetch still in flight, not a change.
  const seenCount = useRef(memberCount)
  useEffect(() => {
    if (memberCount === 0 || seenCount.current === memberCount) return
    const firstLoad = seenCount.current === 0
    seenCount.current = memberCount
    if (!firstLoad) void load(false)
  }, [memberCount, load])

  /** The rows were rewritten on the server (a mode switch): drop these. */
  const forget = useCallback(() => {
    setSaved(null)
    setRows(null)
  }, [])

  // The owner switched the group while this page was open. What is here, with
  // any edits, is for the other set of categories: saved, it would join it.
  const seenMode = useRef(tasteMode)
  useEffect(() => {
    if (seenMode.current === tasteMode) return
    seenMode.current = tasteMode
    forget()
    void load()
  }, [tasteMode, load, forget])

  async function save() {
    if (rows === null) return
    await saveMyRubric(groupId, userId, rows)
    setSaved(rows)
  }

  /** Keeps these rows as one of my own saved rubrics. */
  async function saveCopy(name: string) {
    if (rows === null) return
    await savePersonalRubric(userId, null, name, rows)
    // The copy exists by now, whatever this does: a list that fails to refresh
    // is not a copy that failed to save.
    await fetchMyRubricPresets(userId)
      .then(setPresets)
      .catch(() => {})
  }

  return {
    rows,
    setRows,
    others,
    error,
    presets,
    dirty: rows !== null && saved !== null && JSON.stringify(rows) !== JSON.stringify(saved),
    load,
    forget,
    save,
    saveCopy,
  }
}

export type GroupRubric = ReturnType<typeof useGroupRubric>
