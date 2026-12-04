import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet } from './Sheet'
import {
  createSession,
  fetchGenreRubricsOf,
  fetchGroupRubrics,
  fetchLatestSession,
  hasGroupRatedTitle,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, NewTitle } from '../lib/api'
import type { MemberRubric } from '../lib/rubricCatalog'
import { TASTE_MODES } from '../lib/rubricCatalog'
import { genreDef, genreForTitle, resolveGenreRound } from '../lib/genres'
import { readRecentGroupIds, touchRecentGroup } from '../lib/activeGroup'
import { partTitleName } from '../lib/titleParts'
import { CtaButton, GroupMark, fieldClassSm } from './ui'
import { RubricReceipt } from './RubricReceipt'

interface GroupInviteSheetProps {
  groups: GroupInfo[]
  userId: string
  title: NewTitle
  /** TMDB genre ids, in TMDB's order: they pick the round's genre ([] for manual entries). */
  genreIds: number[]
  /** A round was created for this group; the caller navigates to it. */
  onStarted: (groupId: string) => void
  /** The picked group is mid-round: go to that round instead. */
  onOpenRound?: (groupId: string) => void
  onClose: () => void
}

// "Invite" always asks WHICH group: recently engaged groups float to the top,
// the list is searchable, and picking one shows that group's rubric receipt
// (with genre opt-outs) before the round starts. No screen assumes the
// last-active group anymore.
export function GroupInviteSheet({
  groups,
  userId,
  title,
  genreIds,
  onStarted,
  onOpenRound,
  onClose,
}: GroupInviteSheetProps) {
  const [query, setQuery] = useState('')
  // One group is no choice: the sheet opens on it (the effect below loads it).
  const [selected, setSelected] = useState<GroupInfo | null>(
    groups.length === 1 ? groups[0] : null,
  )
  const selectionRequest = useRef(0)
  // null = the selected group's rubric + round state are still loading.
  const [rubrics, setRubrics] = useState<MemberRubric[] | null>(null)
  // The rubric could not be read. Not the same as an empty one: an empty
  // rubric resolves to the default, and a round must not start on that.
  const [rubricFailed, setRubricFailed] = useState(false)
  // Each member's own rubric for the round's genre (absent: the standard).
  const [genreRubrics, setGenreRubrics] = useState<Map<string, GroupRubricRow[] | null>>(new Map())
  const [blindLive, setBlindLive] = useState(false)
  // This group already revealed a round on this title: the CTA becomes
  // "Rate it again" and the copy promises the old night survives.
  const [ratedBefore, setRatedBefore] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const recents = useMemo(() => readRecentGroupIds(), [])
  const ordered = useMemo(() => {
    const rank = new Map(recents.map((id, i) => [id, i]))
    return [...groups].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    )
  }, [groups, recents])
  const q = query.trim().toLowerCase()
  const shown = q ? ordered.filter((g) => g.name.toLowerCase().includes(q)) : ordered
  const recentSet = useMemo(() => new Set(recents.slice(0, 3)), [recents])

  async function selectGroup(g: GroupInfo) {
    const request = ++selectionRequest.current
    setSelected(g)
    setRubrics(null)
    setRubricFailed(false)
    setBlindLive(false)
    setRatedBefore(false)
    setError(null)
    const [rows, latest, rated] = await Promise.all([
      // null = the read failed. Falling back to [] here would resolve to the
      // default rubric and let a round start on the wrong categories.
      fetchGroupRubrics(g.id).catch(() => null),
      fetchLatestSession(g.id).catch(() => null),
      hasGroupRatedTitle(g.id, title.tmdbId ?? null, title.mediaType, title.part).catch(
        () => false,
      ),
    ])
    // The round's genre follows the GROUP's rule; its members' own rubrics for
    // that genre blend into the round (Normie groups use the standard).
    const genre = genreForTitle(genreIds, g.genreRule)
    const own =
      rows === null
        ? null
        : genre && g.tasteMode !== 'casual'
          ? await fetchGenreRubricsOf(rows.map((r) => r.userId), genre).catch(() => null)
          : new Map<string, GroupRubricRow[] | null>()
    if (request !== selectionRequest.current) return
    if (rows === null || own === null) {
      setRubricFailed(true)
      return
    }
    setGenreRubrics(own)
    setRubrics(rows)
    setBlindLive(latest?.state === 'blind')
    setRatedBefore(rated)
  }

  useEffect(() => {
    if (groups.length === 1) void selectGroup(groups[0])
    // once, on open: the sheet's groups do not change under it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The round's genre (by the selected group's rule) and its resolved
  // rubric: what the receipt shows is exactly what the round freezes.
  const roundGenre = selected ? genreForTitle(genreIds, selected.genreRule) : null
  const receiptEntries =
    selected && rubrics !== null
      ? resolveGenreRound({
          memberRubrics: rubrics,
          genreRubrics,
          genre: roundGenre,
          genreIds,
          casual: selected.tasteMode === 'casual',
        })
      : []

  async function handleStart() {
    if (!selected || rubrics === null || starting) return
    setStarting(true)
    setError(null)
    try {
      // The sheet read this group's round when the group was picked, and a
      // groupmate may have started one since. Look again right before
      // creating, with no fallback: a failed look is not "nothing live", so
      // it lands in the catch below and nothing starts.
      const latest = await fetchLatestSession(selected.id)
      if (latest?.state === 'blind') {
        // The note under the button says why, and offers the way there.
        setBlindLive(true)
        setStarting(false)
        return
      }
      // The full resolved rubric ships in the snapshot, with its genre;
      // whether to rate another genre's extra is each member's own call.
      const rubric = receiptEntries.map((e) => ({ key: e.key, label: e.label, weight: e.weight }))
      await createSession(selected.id, userId, title, rubric, roundGenre)
      touchRecentGroup(selected.id)
      onStarted(selected.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the session')
      setStarting(false)
    }
  }

  return (
    <Sheet label="Invite a group" onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] font-semibold leading-tight">
            {selected ? `Invite ${selected.name}` : 'Invite a group'}
          </h2>
          {/* Truncate the TITLE, not the sentence: `truncate` on the whole
              <p> let a long name eat the explanation of what this does. */}
          <p className="mt-0.5 text-[13px] leading-snug text-muted">
            <span className="block truncate font-medium">
              {title.part ? partTitleName(title.name, title.part) : title.name}
              {title.year ? ` (${title.year})` : ''}
            </span>
            scored blind until the Reveal
          </p>
        </div>
        <button
          type="button"
          data-sheet-close
          aria-label="Close"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:text-text"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      {!selected ? (
        <>
          {groups.length > 4 && (
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your groups…"
              aria-label="Search your groups"
              className={`mt-4 w-full ${fieldClassSm}`}
            />
          )}
          <ul className="mt-3 divide-y divide-line/50">
            {shown.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => void selectGroup(g)}
                  className="group flex w-full items-center gap-3 py-3 text-left transition-colors active:bg-surface-2"
                >
                  <GroupMark
                    groupId={g.id}
                    name={g.name}
                    size={34}
                    className="transition-transform group-active:scale-95"
                  />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold transition-colors group-hover:text-teal">
                    {g.name}
                  </span>
                  {recentSet.has(g.id) && (
                    <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                      Recent
                    </span>
                  )}
                </button>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="py-4 text-[13px] leading-snug text-muted">
                No group by that name.
              </li>
            )}
          </ul>
        </>
      ) : (
        <div className="mt-4">
          {/* with one group there is no list to go back to */}
          {groups.length > 1 && (
            <button
              type="button"
              onClick={() => { selectionRequest.current++; setSelected(null) }}
              className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-text"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m15 5-7 7 7 7" />
              </svg>
              All groups
            </button>
          )}
          {rubricFailed ? (
            // No receipt and no Start control: a round started now would
            // snapshot the default rubric, not this group's.
            <div className="py-4">
              <p role="alert" className="text-[13px] leading-snug text-coral">
                Could not load the rubric.
              </p>
              <button
                type="button"
                onClick={() => void selectGroup(selected)}
                className="mt-3 min-h-11 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
              >
                Try again
              </button>
            </div>
          ) : rubrics === null ? (
            <p className="py-6 text-center text-[13px] text-muted">Loading the rubric…</p>
          ) : (
            <>
              <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-teal">
                {TASTE_MODES[selected.tasteMode].plural}
              </p>
              <RubricReceipt
                className="mt-2"
                title={roundGenre ? `Scored as ${genreDef(roundGenre).label}` : "Tonight's rubric"}
                entries={receiptEntries}
                extrasAreOptIn={selected.tasteMode !== 'casual'}
              />
              <CtaButton
                onClick={() => void handleStart()}
                disabled={starting || blindLive}
                className="mt-4 w-full py-3.5 text-[14px] disabled:opacity-50"
              >
                {starting
                  ? 'Starting…'
                  : ratedBefore
                    ? `Rate it again with ${selected.name}`
                    : `Invite ${selected.name} to score it blind`}
              </CtaButton>
              {blindLive ? (
                <div className="mt-2 text-center">
                  <p className="font-mono text-[10px] text-muted">
                    Finish {selected.name}'s current blind round first.
                  </p>
                  {onOpenRound && (
                    <button
                      type="button"
                      onClick={() => onOpenRound(selected.id)}
                      className="min-h-11 px-4 text-[13px] font-semibold text-teal transition-colors hover:text-text"
                    >
                      Go to that round
                    </button>
                  )}
                </div>
              ) : ratedBefore ? (
                <p className="mt-2 text-center font-mono text-[10px] text-muted">
                  {selected.name} has mashed this one before. A fresh blind
                  round starts; the old night stays in the log.
                </p>
              ) : null}
            </>
          )}
          {error && (
            <p role="alert" className="mt-2 text-[13px] leading-snug text-coral">
              {error}
            </p>
          )}
        </div>
      )}
    </Sheet>
  )
}
