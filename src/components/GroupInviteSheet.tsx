import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, SheetHead } from './Sheet'
import {
  createSession,
  fetchGenreRubricsOf,
  fetchGroupRubrics,
  fetchLatestSession,
  hasGroupRatedTitle,
} from '../lib/api'
import type { GroupInfo, GroupRubricRow, NewTitle, SessionInfo } from '../lib/api'
import type { MemberRubric } from '../lib/rubricCatalog'
import { genreDef, genreForTitle, resolveGenreRound } from '../lib/genres'
import { readRecentGroupIds, touchRecentGroup } from '../lib/activeGroup'
import { partTitleName, samePart } from '../lib/titleParts'
import { Action, CtaButton, GroupMark, Problem, fieldClass } from './ui'
import { RubricReceipt } from './RubricReceipt'
import { saidWhy } from '../lib/saidWhy'

interface GroupInviteSheetProps {
  groups: GroupInfo[]
  /**
   * The group the button that opened this already named. The sheet opens on it,
   * with the others one tap away. Without it, more than one group is a question.
   */
  startWith?: string
  userId: string
  title: NewTitle
  /** TMDB genre ids, in TMDB's order: they pick the round's genre ([] for manual entries). */
  genreIds: number[]
  /** A round was created for this group; the caller navigates to it. */
  onStarted: (groupId: string, sessionId: string) => void
  /** The picked group is mid-round: go to that round instead. */
  onOpenRound?: (groupId: string, sessionId: string) => void
  onClose: () => void
}

/**
 * Start a round on a title: with which group, on what card. No screen starts
 * one for a group it has not named, and the card shown is the card the round
 * freezes.
 */
export function GroupInviteSheet({
  groups,
  startWith,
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
    groups.length === 1 ? groups[0] : (groups.find((g) => g.id === startWith) ?? null),
  )
  const selectionRequest = useRef(0)
  // null = the selected group's rubric + round state are still loading.
  const [rubrics, setRubrics] = useState<MemberRubric[] | null>(null)
  // The rubric could not be read. Not the same as an empty one: an empty
  // rubric resolves to the default, and a round must not start on that.
  const [rubricFailed, setRubricFailed] = useState(false)
  // Each member's own rubric for the round's genre (absent: the standard).
  const [genreRubrics, setGenreRubrics] = useState<Map<string, GroupRubricRow[] | null>>(new Map())
  /** The picked group's open round, when it is already in the middle of one. */
  const [live, setLive] = useState<SessionInfo | null>(null)
  // This group already revealed a round on this title: the copy promises the
  // old night survives.
  const [ratedBefore, setRatedBefore] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Recently engaged groups float to the top.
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
    setLive(null)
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
    setLive(latest?.state === 'blind' ? latest : null)
    setRatedBefore(rated)
  }

  useEffect(() => {
    if (selected) void selectGroup(selected)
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
        // The sheet now says why, and its button is the way there.
        setLive(latest)
        setStarting(false)
        return
      }
      // The full resolved rubric ships in the snapshot, with its genre;
      // whether to rate another genre's extra is each member's own call.
      const rubric = receiptEntries.map((e) => ({ key: e.key, label: e.label, weight: e.weight }))
      const started = await createSession(selected.id, userId, title, rubric, roundGenre)
      touchRecentGroup(selected.id)
      onStarted(selected.id, started.id)
    } catch (err) {
      setError(saidWhy(err, 'Could not start the round. Check your connection and try again.'))
      setStarting(false)
    }
  }

  const name = title.part ? partTitleName(title.name, title.part) : title.name
  // a round typed in by hand has no TMDB id to compare
  const sameTitle =
    live !== null &&
    live.titleTmdbId !== null &&
    live.titleTmdbId === title.tmdbId &&
    live.mediaType === title.mediaType &&
    samePart(live.titlePart, title.part)

  return (
    <Sheet label="Score it with a group" onClose={onClose}>
      <SheetHead note={selected ? `${name}. Everyone scores blind until the Reveal.` : name}>
        {selected ? `Score it with ${selected.name}` : 'Score it with which group?'}
      </SheetHead>

      {!selected ? (
        <>
          {groups.length > 4 && (
            <div className="bleed-x mb-3">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your groups"
                aria-label="Search your groups"
                className={fieldClass}
                style={{ minHeight: 60, paddingInline: 20 }}
              />
            </div>
          )}
          <ul className="bleed-x flex flex-col gap-0.5">
            {shown.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => void selectGroup(g)}
                  className="flex w-full items-center gap-4 bg-surface text-left active:bg-surface-2"
                >
                  <GroupMark groupId={g.id} name={g.name} size={64} />
                  <span className="t-h3 min-w-0 flex-1 break-words py-2.5">{g.name}</span>
                  {recentSet.has(g.id) && <span className="t-small shrink-0 pr-5 text-muted">Lately</span>}
                </button>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="t-body text-muted">No group by that name.</p>}
        </>
      ) : (
        <>
          {rubricFailed ? (
            // No receipt and no Start control: a round started now would
            // snapshot the default rubric, not this group's.
            <Problem className="bleed-x" onRetry={() => void selectGroup(selected)}>
              Could not load what {selected.name} scores on.
            </Problem>
          ) : rubrics === null ? (
            <p role="status" className="t-body py-2 text-muted">
              Getting the group's card…
            </p>
          ) : live !== null ? (
            <p className="t-body">
              {sameTitle
                ? `${selected.name} already has a round open on it.`
                : `${selected.name} is still scoring ${live.titleName}. One round at a time: finish that one first.`}
            </p>
          ) : (
            <>
              <RubricReceipt
                title={roundGenre ? `Scored as ${genreDef(roundGenre).label}` : 'What you score'}
                entries={receiptEntries}
                extrasAreOptIn={selected.tasteMode !== 'casual'}
              />
              {ratedBefore && (
                <p className="t-body mt-3 text-muted">
                  {selected.name} has scored it before. This starts a fresh round, and the old night stays in the log.
                </p>
              )}
            </>
          )}
          {/* with one group there is no list to go back to */}
          {groups.length > 1 && (
            <Action
              className="mt-2"
              onClick={() => {
                selectionRequest.current++
                setSelected(null)
              }}
            >
              Another group
            </Action>
          )}
          {error && <Problem className="bleed-x mt-3">{error}</Problem>}
          {/* the one thing to do here: start it, or go to the one that is open */}
          {rubrics !== null && !rubricFailed && (live === null || onOpenRound) && (
            <CtaButton
              bleed
              arrow
              disabled={starting}
              onClick={() => (live !== null ? onOpenRound?.(selected.id, live.id) : void handleStart())}
              className={error ? 'mt-0.5' : groups.length > 1 ? 'mt-2' : 'mt-6'}
            >
              {live !== null ? 'Go to that round' : starting ? 'Starting…' : ratedBefore ? 'Start a new round' : 'Start the round'}
            </CtaButton>
          )}
        </>
      )}
    </Sheet>
  )
}
