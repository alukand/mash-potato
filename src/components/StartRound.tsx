import { useEffect, useState } from 'react'
import { fetchBrowse, fetchGroupPlaylists, fetchGroupSeen, fetchPlaylist, fetchTitleDetail } from '../lib/api'
import type { GroupInfo, NewTitle } from '../lib/api'
import { useBackdrop } from '../hooks/useBackdrop'
import { useTmdbSearch } from '../hooks/useTmdbSearch'
import type { TaggedResult } from '../hooks/useTmdbSearch'
import { Film, Still } from './Film'
import { FitTitle } from './FitTitle'
import { GroupInviteSheet } from './GroupInviteSheet'
import { PosterShelf } from './PosterShelf'
import { SearchBand } from './SearchBand'
import { TitleRow } from './TitleRow'
import { Chip, CtaButton, Problem, SectionTitle, WhereToWatchLine, fieldClass } from './ui'

interface StartRoundProps {
  /** Whose round it will be. */
  group: GroupInfo
  userId: string
  /** A round started (or the picked group was already mid-round): open it. */
  onOpenNight: (groupId: string, sessionId: string) => void
}

type TypeFilter = 'both' | 'movie' | 'tv'

const kindOf = (t: { mediaType: 'movie' | 'tv'; year: number | null }) =>
  [t.year, t.mediaType === 'movie' ? 'film' : 'show'].filter(Boolean).join(', ')

/**
 * Pick what the group scores next. What it has already lined up comes first,
 * because that is usually the answer; the search covers films and shows at
 * once, and the chips narrow it when you already know.
 */
export function StartRound({ group, userId, onOpenNight }: StartRoundProps) {
  const [titleName, setTitleName] = useState('')
  const [titleYear, setTitleYear] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('both')
  // Manual entries (no TMDB match) still need a side to live on.
  const [manualType, setManualType] = useState<'movie' | 'tv'>('movie')
  const [picked, setPicked] = useState<TaggedResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [invitePayload, setInvitePayload] = useState<{
    title: NewTitle
    genreIds: number[]
  } | null>(null)
  const [pickedGenres, setPickedGenres] = useState<number[] | null>(null)

  const { results, searching, failed, retry } = useTmdbSearch(titleName, typeFilter, !picked)
  const query = titleName.trim()
  // A search that ran and found nothing: the only time a typed title may
  // start a round as it stands. One that got no answer (`failed`) proved
  // nothing about the title, so it offers the retry instead.
  const noMatch =
    !picked && query.length >= 2 && !searching && !failed && results.length === 0

  // Before anything is typed: the group's own list, or what is trending while
  // it has none. A nicety, so a failed read leaves just the search.
  const [ideas, setIdeas] = useState<{ ours: boolean; items: TaggedResult[] } | null>(null)
  useEffect(() => {
    let cancelled = false
    async function lineUp(): Promise<{ ours: boolean; items: TaggedResult[] }> {
      const [lists, seen] = await Promise.all([
        fetchGroupPlaylists(group.id),
        fetchGroupSeen(group.id).catch(() => new Set<string>()),
      ])
      const loaded = await Promise.all(lists.slice(0, 3).map((l) => fetchPlaylist(l.id)))
      const items: TaggedResult[] = []
      for (const t of loaded.flatMap((l) => l?.items ?? [])) {
        const key = `${t.mediaType}:${t.tmdbId}`
        if (t.tmdbId === null || seen.has(key)) continue
        seen.add(key)
        items.push({ tmdbId: t.tmdbId, mediaType: t.mediaType, name: t.name, year: t.year, posterPath: t.posterPath })
      }
      if (items.length > 0) return { ours: true, items }
      const trending = await fetchBrowse('trending', 'movie')
      return { ours: false, items: trending.map((t) => ({ ...t, mediaType: 'movie' as const })) }
    }
    lineUp()
      .then((found) => !cancelled && setIdeas(found))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [group.id])

  const backdrop = useBackdrop(picked?.tmdbId ?? null, picked?.mediaType ?? 'movie')

  // Fetch the picked title's genres so the invite sheet can resolve add-ons.
  useEffect(() => {
    if (!picked) {
      setPickedGenres(null)
      return
    }
    let cancelled = false
    fetchTitleDetail(picked.tmdbId, picked.mediaType)
      .then((d) => !cancelled && setPickedGenres(d?.genreIds ?? []))
      .catch(() => !cancelled && setPickedGenres([]))
    return () => {
      cancelled = true
    }
  }, [picked])

  // Only ever a picked title, and only from its own band. Return in the search
  // box used to start a round on the bare text: no poster, no title page, no
  // genre rubric.
  async function handleCreate() {
    if (busy || !picked) return
    setBusy(true)
    try {
      // Genre add-ons (Humor for a comedy, Fear Factor for a horror, …) come
      // from the title's TMDB genres; manual entries have none. Usually
      // already loaded; fall back to fetching here.
      let genreIds: number[] = pickedGenres ?? []
      if (pickedGenres === null) {
        try {
          genreIds = (await fetchTitleDetail(picked.tmdbId, picked.mediaType))?.genreIds ?? []
        } catch {
          // non-fatal: the round just starts without genre categories
        }
      }
      setInvitePayload({
        title: {
          name: picked.name,
          year: picked.year,
          mediaType: picked.mediaType,
          tmdbId: picked.tmdbId,
          posterPath: picked.posterPath,
        },
        genreIds,
      })
    } finally {
      setBusy(false)
    }
  }

  // The one way a typed title starts a round: a search that found nothing,
  // and a button that says what it does. A typed title has no poster, no
  // title page and no genre rubric, so it is never what Return does.
  function handleUseTyped() {
    if (busy || !noMatch) return
    setInvitePayload({
      title: {
        name: query,
        year: titleYear ? Number(titleYear) : null,
        mediaType: typeFilter === 'both' ? manualType : typeFilter,
        tmdbId: null,
        posterPath: null,
      },
      genreIds: [],
    })
  }

  return (
    <section className="mp-rise">
      {picked ? (
        <Film posterPath={picked.posterPath} lights="down" className="bleed-x">
          <div className="relative">
            <Still backdropPath={backdrop} posterPath={picked.posterPath} className="!absolute inset-0" />
            <div className="relative flex min-h-[300px] flex-col justify-end px-5 pb-4">
              <FitTitle as="h2" className="mb-4">
                {picked.name}
              </FitTitle>
              <p className="t-body">{kindOf(picked)}</p>
              {/* The last screen before a round starts is the last useful
                  moment to learn nobody can actually play this tonight. */}
              <WhereToWatchLine tmdbId={picked.tmdbId} mediaType={picked.mediaType} className="mt-2" />
            </div>
          </div>
          <CtaButton arrow disabled={busy} onClick={() => void handleCreate()}>
            {busy ? 'One moment…' : `Score it with ${group.name}`}
          </CtaButton>
          <CtaButton tone="quiet" onClick={() => setPicked(null)} className="mt-0.5">
            Pick something else
          </CtaButton>
        </Film>
      ) : (
        <>
          <SectionTitle>What are we scoring?</SectionTitle>
          <SearchBand value={titleName} onChange={setTitleName} label="Search films and shows" placeholder="Film or show" />
          {query.length >= 2 && (
            <div className="mt-3 flex gap-2">
              {(
                [
                  ['both', 'All'],
                  ['movie', 'Films'],
                  ['tv', 'Shows'],
                ] as const
              ).map(([value, label]) => (
                <Chip key={value} on={typeFilter === value} onClick={() => setTypeFilter(value)}>
                  {label}
                </Chip>
              ))}
            </div>
          )}
          {searching && results.length === 0 && (
            <p role="status" className="t-body mt-4 text-muted">
              Looking…
            </p>
          )}
          {results.length > 0 && (
            <ul className="bleed-x mt-3 flex flex-col gap-0.5">
              {results.map((r) => (
                <li key={`${r.mediaType}:${r.tmdbId}`}>
                  <TitleRow posterPath={r.posterPath} name={r.name} note={kindOf(r)} onClick={() => setPicked(r)} />
                </li>
              ))}
            </ul>
          )}
          {failed && (
            <Problem className="bleed-x mt-3" onRetry={retry}>
              Search is not responding.
            </Problem>
          )}
          {noMatch && (
            <div className="pt-5">
              <p role="status" className="t-h3">
                Nothing by that name.
              </p>
              <p className="t-body mt-1.5 text-muted">
                You can score it as you typed it. It just gets no poster and no genre categories.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {typeFilter === 'both' &&
                  (
                    [
                      ['movie', 'A film'],
                      ['tv', 'A show'],
                    ] as const
                  ).map(([value, label]) => (
                    <Chip key={value} on={manualType === value} onClick={() => setManualType(value)}>
                      {label}
                    </Chip>
                  ))}
                <input
                  type="number"
                  min={1870}
                  max={2200}
                  aria-label="Year"
                  placeholder="Year"
                  value={titleYear}
                  onChange={(e) => setTitleYear(e.target.value)}
                  className={fieldClass}
                  style={{ width: 112, minHeight: 44, paddingBlock: 8 }}
                />
              </div>
              <CtaButton bleed arrow onClick={handleUseTyped} disabled={busy} className="mt-4">
                <span className="min-w-0 break-words">Use “{query}”</span>
              </CtaButton>
            </div>
          )}
          {query.length < 2 && ideas && ideas.items.length > 0 && (
            <div className="pt-7">
              <PosterShelf
                heading={ideas.ours ? 'You lined these up' : 'Everyone is watching'}
                items={ideas.items}
                onPick={(t) => setPicked(ideas.items.find((i) => i.tmdbId === t.tmdbId && i.name === t.name) ?? null)}
              />
            </div>
          )}
          <p className="t-small mt-4 text-muted">
            Search by{' '}
            <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="text-text underline underline-offset-4">
              TMDB
            </a>
          </p>
        </>
      )}
      {invitePayload && (
        <GroupInviteSheet
          // the page it opened from is the answer to "which group?"
          groups={[group]}
          userId={userId}
          title={invitePayload.title}
          genreIds={invitePayload.genreIds}
          onStarted={(groupId, sessionId) => {
            setInvitePayload(null)
            setTitleName('')
            setTitleYear('')
            setPicked(null)
            onOpenNight(groupId, sessionId)
          }}
          onOpenRound={(groupId, sessionId) => {
            // The picked title stays in the form: nothing was started.
            setInvitePayload(null)
            onOpenNight(groupId, sessionId)
          }}
          onClose={() => setInvitePayload(null)}
        />
      )}
    </section>
  )
}
