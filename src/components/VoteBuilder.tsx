import { useEffect, useRef, useState } from 'react'
import { createGroupPoll, ensureTitleRow, fetchGroupPlaylists, fetchPlaylist } from '../lib/api'
import { useTmdbSearch } from '../hooks/useTmdbSearch'
import type { TaggedResult } from '../hooks/useTmdbSearch'
import { TitleRow } from './TitleRow'
import { Action, CheckIcon, CloseIcon, CtaButton, PlusIcon, PosterImage, Problem, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

interface Candidate {
  titleId: string
  name: string
  posterPath: string | null
}

const MOST = 5

/**
 * Line up two to five films and put them to the group. What is on the lists is
 * a tap away; anything else is a search, and lands at the front of the row.
 */
export function VoteBuilder({
  groupId,
  lit,
  onOpened,
  onClose,
}: {
  groupId: string
  /** Nothing above asks for more, so opening the vote takes the light. */
  lit: boolean
  onOpened: () => Promise<void>
  onClose: () => void
}) {
  /** What goes on the ballot, in the order it was picked. */
  const [ballot, setBallot] = useState<Candidate[]>([])
  const [fromLists, setFromLists] = useState<Candidate[]>([])
  const [searched, setSearched] = useState<Candidate[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { results, searching, failed, retry } = useTmdbSearch(query, 'both')
  const top = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    top.current?.focus({ preventScroll: true })
    top.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchGroupPlaylists(groupId)
      .then((lists) => Promise.all(lists.map((l) => fetchPlaylist(l.id))))
      .then((details) => {
        if (cancelled) return
        const seen = new Set<string>()
        const picks: Candidate[] = []
        for (const item of details.flatMap((d) => d?.items ?? [])) {
          if (seen.has(item.titleId)) continue
          seen.add(item.titleId)
          picks.push({ titleId: item.titleId, name: item.name, posterPath: item.posterPath })
        }
        setFromLists(picks.slice(0, 12))
      })
      // the search still works without them
      .catch(() => !cancelled && setFromLists([]))
    return () => {
      cancelled = true
    }
  }, [groupId])

  // A searched film lands at the front. The row snaps, and would hold on to the
  // film that was first before, with the new one out of sight to the left.
  useEffect(() => {
    if (searched.length > 0) strip.current?.scrollTo({ left: 0 })
  }, [searched])

  const isOn = (c: Candidate) => ballot.some((x) => x.titleId === c.titleId)
  const full = ballot.length >= MOST
  const put = (c: Candidate) => setBallot((prev) => (prev.length >= MOST || prev.some((x) => x.titleId === c.titleId) ? prev : [...prev, c]))
  const choices = [...searched, ...fromLists.filter((l) => !searched.some((s) => s.titleId === l.titleId))]

  async function addFromSearch(r: TaggedResult) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const titleId = await ensureTitleRow({
        name: r.name,
        year: r.year,
        mediaType: r.mediaType,
        tmdbId: r.tmdbId,
        posterPath: r.posterPath,
      })
      const found = { titleId, name: r.name, posterPath: r.posterPath }
      setSearched((prev) => (prev.some((s) => s.titleId === titleId) ? prev : [found, ...prev]))
      put(found)
      setQuery('')
    } catch (err) {
      setError(saidWhy(err, 'It could not be added. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function open() {
    if (busy || ballot.length < 2) return
    setBusy(true)
    setError(null)
    try {
      await createGroupPoll(
        groupId,
        ballot.map((c) => c.titleId),
      )
      await onOpened()
    } catch (err) {
      setError(saidWhy(err, 'The vote could not open. Try again.'))
      setBusy(false)
    }
  }

  return (
    <div ref={top} tabIndex={-1} role="group" aria-label="Put it to a vote" className="mp-rise scroll-mb-24 scroll-mt-4 pt-5">
      <h3 className="t-h3 mb-3">{choices.length > 0 ? 'Tap two to five' : 'Find two to five'}</h3>
      {choices.length > 0 && (
        <div
          ref={strip}
          className="bleed-x mb-0.5 flex snap-x snap-proximity gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {choices.map((c) => {
            const on = isOn(c)
            return (
              <button
                key={c.titleId}
                type="button"
                aria-pressed={on}
                aria-label={c.name}
                disabled={!on && full}
                onClick={() => (on ? setBallot((prev) => prev.filter((x) => x.titleId !== c.titleId)) : put(c))}
                className="mp-poster-button relative w-[29.5%] shrink-0 snap-start overflow-hidden disabled:opacity-40"
              >
                <PosterImage named path={c.posterPath} name={c.name} size="w342" className="aspect-[2/3] w-full" />
                {/* along the top: a film with no poster has its name at the foot */}
                <span
                  aria-hidden
                  className={`absolute inset-x-0 top-0 grid h-10 place-items-center bg-accent text-on-accent transition-transform duration-300 ${
                    on ? '' : '-translate-y-full'
                  }`}
                >
                  <CheckIcon />
                </span>
              </button>
            )
          })}
        </div>
      )}
      <div className="bleed-x">
        <input
          type="text"
          maxLength={200}
          disabled={full}
          aria-label="Search films and shows"
          placeholder={full ? 'That is five, and five is the most' : choices.length > 0 ? 'Or search for one' : 'Search films and shows'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={fieldClass}
          style={{ minHeight: 60, paddingInline: 20 }}
        />
      </div>
      {searching && results.length === 0 && (
        <p role="status" className="t-body mt-3 text-muted">
          Looking…
        </p>
      )}
      {/* No answer is not "no matches". */}
      {failed && (
        <Problem className="bleed-x mt-0.5" onRetry={retry}>
          Search is not responding.
        </Problem>
      )}
      {results.length > 0 && !full && (
        <ul className="bleed-x mt-0.5 flex flex-col gap-0.5">
          {results.slice(0, 5).map((r) => (
            <li key={`${r.mediaType}:${r.tmdbId}`}>
              <TitleRow
                posterPath={r.posterPath}
                name={r.name}
                note={[r.year, r.mediaType === 'movie' ? 'film' : 'show'].filter(Boolean).join(', ')}
                onClick={() => void addFromSearch(r)}
                label={`Add ${r.name}`}
                end={<PlusIcon />}
              />
            </li>
          ))}
        </ul>
      )}
      {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
      {ballot.length >= 2 && (
        <CtaButton bleed arrow tone={lit ? 'main' : 'quiet'} disabled={busy} onClick={() => void open()} className="mt-0.5">
          {busy ? 'One moment…' : `Open the vote with ${ballot.length}`}
        </CtaButton>
      )}
      <Action icon={<CloseIcon />} onClick={onClose}>
        Never mind
      </Action>
    </div>
  )
}
