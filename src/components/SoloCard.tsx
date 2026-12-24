import { useEffect, useRef, useState } from 'react'
import { deleteGlobalRating, fetchPeopleProfiles, saveGlobalRating, saveMyGenreRubric } from '../lib/api'
import type { GroupRubricRow, NewTitle, SessionRubricEntry, TitlePart } from '../lib/api'
import { genreDef, needsGenrePrompt, soloEntriesFor } from '../lib/genres'
import type { GenreKey } from '../lib/genres'
import { weightsFromRubric } from '../lib/mapping'
import { colorForUser } from '../lib/palette'
import type { TasteMode } from '../lib/rubricCatalog'
import { showRow, unscored, withScore } from '../lib/scoreCard'
import { formatScore, memberWeightedScore } from '../lib/scoring'
import type { CategoryScores } from '../lib/scoring'
import { markKey } from '../lib/yardstick'
import { Ask } from './Ask'
import { Avatar } from './avatars'
import { CategoryLegend } from './CategoryLegend'
import { Still } from './Film'
import { GenrePrompt } from './GenrePrompt'
import { GenreRubricSheet } from './GenreRubricSheet'
import { ScoreRows } from './ScoreRows'
import { holdBack } from '../lib/ownBack'
import { saidWhy } from '../lib/saidWhy'
import { Action, Arrow, BackButton, Problem } from './ui'

export type GenreRubrics = Map<GenreKey, GroupRubricRow[] | null>

/** The scores a card already has; a row nobody scored stays missing. */
function scoresFor(card: { key: string }[], from: CategoryScores): CategoryScores {
  return Object.fromEntries(card.flatMap((e) => (typeof from[e.key] === 'number' ? [[e.key, from[e.key]]] : [])))
}

interface SoloCardProps {
  userId: string
  /** What the page calls it. */
  heading: string
  /** The title as a rating files it: the film or show, or one of the show's parts. */
  title: NewTitle
  tmdbId: number
  mediaType: 'movie' | 'tv'
  part: TitlePart | null
  picturePath: string | null
  posterPath: string | null
  genreIds: number[]
  /** A solo rating follows YOUR mode and the title's genre, by your own rule. */
  mode: TasteMode
  genre: GenreKey | null
  /** Null while unknown: the read failed, which is not "never asked". */
  genreRubrics: GenreRubrics | null
  onGenreRubrics: (next: GenreRubrics) => void
  /** What I gave it before, and what that came to on the card I used then. */
  mine: { scores: CategoryScores; number: number } | null
  onSaved: (scores: CategoryScores, card: SessionRubricEntry[]) => void
  onRemoved: () => void
  /** Close without saving. */
  onLeave: () => void
}

/**
 * Scoring a title on your own: the same rows as a night, with nobody waiting.
 * Mounted for one sitting, so it always opens on what is saved.
 */
export function SoloCard({
  userId,
  heading,
  title,
  tmdbId,
  mediaType,
  part,
  picturePath,
  posterPath,
  genreIds,
  mode,
  genre,
  genreRubrics,
  onGenreRubrics,
  mine,
  onSaved,
  onRemoved,
  onLeave,
}: SoloCardProps) {
  const cardFor = (rubrics: GenreRubrics | null) =>
    soloEntriesFor({ mode, genre, genreIds, own: genre ? rubrics?.get(genre) : null })
  const card = cardFor(genreRubrics)
  // Only what you have actually scored: a row nobody touched is missing, never
  // a 5, and the card cannot be saved while one is.
  const [scores, setScores] = useState<CategoryScores>(() => scoresFor(card, mine?.scores ?? {}))
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  // Each failure is said beside the control that failed.
  const [error, setError] = useState<{ at: 'save' | 'remove' | 'genre'; text: string } | null>(null)
  const [genreSheet, setGenreSheet] = useState(false)
  const [genreBusy, setGenreBusy] = useState(false)
  const [leaving, setLeaving] = useState<'top' | 'foot' | null>(null)
  const [removing, setRemoving] = useState(false)

  // The button that opened this is hidden behind it now, so the focus moves in.
  const name = useRef<HTMLHeadingElement>(null)
  useEffect(() => name.current?.focus({ preventScroll: true }), [])

  // Your face, beside your number. It decorates: unread, an initial stands in.
  const [me, setMe] = useState<{ displayName: string; avatarKey: string | null } | null>(null)
  useEffect(() => {
    let live = true
    fetchPeopleProfiles([userId])
      .then((found) => live && setMe(found.get(userId) ?? null))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [userId])

  const left = unscored(card, scores)
  const ready = left.length === 0
  const running = Object.keys(scores).length > 0 ? memberWeightedScore(scores, weightsFromRubric(card)) : null
  const changed = Object.keys(scores).some((key) => scores[key] !== mine?.scores[key])
  // The same scores can add up differently on today's card (an old rating, or a
  // rubric made since), so "Saved" is only said of the number that is saved.
  const saved = ready && !changed && running !== null && mine !== null && formatScore(running) === formatScore(mine.number)
  const askGenre = needsGenrePrompt(genre, genreRubrics, mode === 'casual')

  // The answer to the genre question, or a rubric just made: the card changes
  // at once (alone, nothing is frozen), keeping the scores it had.
  function applyGenre(key: GenreKey, rows: GroupRubricRow[] | null) {
    const next = new Map(genreRubrics ?? [])
    next.set(key, rows)
    onGenreRubrics(next)
    const nextCard = cardFor(next)
    setScores((prev) => scoresFor(nextCard, { ...mine?.scores, ...prev }))
  }

  async function keepStandard(key: GenreKey) {
    // Unknown rubrics are never written over: the null saved here would erase
    // a rubric this page could not see.
    if (genreRubrics === null) return
    setGenreBusy(true)
    setError(null)
    try {
      await saveMyGenreRubric(userId, key, null)
      applyGenre(key, null)
    } catch (err) {
      setError({ at: 'genre', text: saidWhy(err, 'Could not save that. Check your connection and try again.') })
    } finally {
      setGenreBusy(false)
    }
  }

  async function save() {
    if (!ready || busy) return
    setBusy('save')
    setError(null)
    try {
      await saveGlobalRating(userId, title, scores, card, genre)
    } catch (err) {
      setError({ at: 'save', text: saidWhy(err, 'Could not save your score. Everything you set is still here.') })
      setBusy(null)
      return
    }
    onSaved(scores, card)
  }

  async function remove() {
    setBusy('remove')
    setError(null)
    try {
      await deleteGlobalRating(userId, tmdbId, mediaType, part)
    } catch (err) {
      setError({ at: 'remove', text: saidWhy(err, 'Could not remove your score. Check your connection and try again.') })
      setBusy(null)
      return
    }
    onRemoved()
  }

  const leave = (from: 'top' | 'foot') => (changed ? setLeaving(from) : onLeave())
  // The browser's Back is this card's own, from wherever you are on it: the
  // question is at the top, so that is where it takes you.
  const goBack = useRef(() => {})
  useEffect(() => {
    goBack.current = () => {
      if (changed) window.scrollTo(0, 0)
      leave('top')
    }
  })
  useEffect(() => holdBack(() => goBack.current()), [])
  const leaveAsk = (
    <Ask
      question="Leave without saving?"
      note={
        mine
          ? `Your ${formatScore(mine.number)} stays as it was. What you just changed is lost.`
          : 'What you set here is lost.'
      }
      yes="Leave"
      no="Keep scoring"
      onYes={onLeave}
      onNo={() => setLeaving(null)}
    />
  )

  return (
    <div>
      <header className="relative">
        <Still backdropPath={picturePath} posterPath={posterPath} className="!absolute inset-0" />
        <div className="pt-safe relative px-5 pb-4">
          <div className="flex items-center gap-1">
            <BackButton onClick={() => leave('top')} />
            <h1
              ref={name}
              tabIndex={-1}
              className="t-h3 min-w-0 break-words outline-none"
              style={{ fontSize: heading.length > 26 ? 21 : 27 }}
            >
              {heading}
            </h1>
          </div>
          <div className="mt-2 flex min-h-[62px] items-center gap-3">
            <Avatar
              avatarKey={me?.avatarKey}
              displayName={me?.displayName ?? 'You'}
              color={colorForUser(userId)}
              size={44}
            />
            {running !== null && (
              <output aria-label="Your score so far" className="t-num" style={{ fontSize: 62 }}>
                {formatScore(running)}
              </output>
            )}
            <p className="t-small font-semibold">
              {running === null ? (
                'Tap a number, or drag along the row'
              ) : (
                <>
                  {ready ? 'is your number' : `so far, ${card.length - left.length} of ${card.length} set`}
                  <br />
                  {saved ? 'Saved' : 'Not saved yet'}
                </>
              )}
            </p>
          </div>
        </div>
      </header>

      <div className="px-5">
        {leaving === 'top' && <div className="pb-7 pt-6">{leaveAsk}</div>}
        <ScoreRows
          entries={card}
          scores={scores}
          // weights are a Cinephile's vocabulary
          showWeights={mode === 'buff'}
          disabled={busy !== null}
          userId={userId}
          titleKey={markKey({ titleId: '', tmdbId, mediaType, part })}
          onScore={(key, v) => setScores((prev) => withScore(prev, key, v))}
        />
        {/* Under your thumb the whole time, like the band that locks a night's
            card. A save that fails says so here, on top of the button that
            failed. */}
        <div className="bleed-x sticky bottom-0 z-10 mt-0.5">
          {error?.at === 'save' && <Problem>{error.text}</Problem>}
          <button
            type="button"
            disabled={busy !== null}
            data-ready={ready || undefined}
            onClick={() => (ready ? void save() : showRow(left[0].key))}
            className="mp-lock"
            style={{ position: 'static', width: '100%', margin: 0 }}
          >
            <span className="min-w-0">{busy === 'save' ? 'Saving…' : 'Save my score'}</span>
            {ready ? <Arrow /> : <span className="t-row shrink-0">{left.length} to go</span>}
          </button>
        </div>

        <div className="pt-8">
          {askGenre && (
            <div className="mb-7">
              <GenrePrompt
                genre={genre}
                where="solo"
                busy={genreBusy}
                onKeepStandard={() => void keepStandard(genre)}
                onMakeOwn={() => setGenreSheet(true)}
              />
              {error?.at === 'genre' && <Problem className="bleed-x mt-0.5">{error.text}</Problem>}
            </div>
          )}
          <CategoryLegend entries={card} note={genre ? `Scored as ${genreDef(genre).label}.` : undefined} />
          {/* not while your rubrics are unknown (the read failed): the sheet
              would start from the standard and overwrite yours */}
          {genre && mode === 'buff' && !askGenre && genreRubrics !== null && (
            <Action onClick={() => setGenreSheet(true)}>Edit my {genreDef(genre).label} rubric</Action>
          )}
          {mine &&
            (removing ? (
              <div className="pb-7 pt-5">
                <Ask
                  question={`Remove your ${formatScore(mine.number)}?`}
                  note="It also comes out of what everyone gave it."
                  yes="Remove it"
                  no="Keep it"
                  busy={busy === 'remove'}
                  busyLabel="Removing…"
                  onYes={() => void remove()}
                  onNo={() => {
                    setRemoving(false)
                    setError(null)
                  }}
                />
                {error?.at === 'remove' && <Problem className="bleed-x mt-0.5">{error.text}</Problem>}
              </div>
            ) : (
              <Action icon={null} disabled={busy !== null} onClick={() => setRemoving(true)}>
                Remove my score
              </Action>
            ))}
          {leaving === 'foot' ? (
            <div className="pt-5">{leaveAsk}</div>
          ) : (
            <Action icon={null} disabled={busy !== null} onClick={() => leave('foot')}>
              Close without saving
            </Action>
          )}
        </div>
      </div>

      {genreSheet && genre && genreRubrics !== null && (
        <GenreRubricSheet
          userId={userId}
          genre={genre}
          initial={genreRubrics.get(genre) ?? null}
          onSaved={(rows) => {
            applyGenre(genre, rows)
            setGenreSheet(false)
          }}
          onClose={() => setGenreSheet(false)}
        />
      )}
    </div>
  )
}
