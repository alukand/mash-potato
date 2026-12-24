import { useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ScoredTitle } from '../lib/api'
import { averageOf, scaleColumns } from '../lib/scale'
import { formatScore } from '../lib/scoring'
import type { OpenTitle } from '../lib/urlState'
import { PosterGrid } from './PosterGrid'
import { Action, Chevron, PosterImage, SectionTitle } from './ui'

/** The tallest pile, in posters. */
const TALLEST = 5
/** Two rows of the grid under it. */
const CAP = 6

/**
 * Films standing on the numbers one person gave them: the whole of a taste in
 * one look, on the same ten columns the score rows use. A number is a way in,
 * so one of two hundred films is still two taps away. Yours on You; on a
 * friend's page, what they chose to share.
 */
export function FilmScale({
  films,
  who,
  onlyLatest = false,
  onOpenTitle,
}: {
  films: ScoredTitle[]
  /** Their name. Left out, it is you. */
  who?: string
  /** There are more than these: say so, and do not call this their count. */
  onlyLatest?: boolean
  onOpenTitle: OpenTitle
}) {
  const [at, setAt] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const { step, columns } = useMemo(() => scaleColumns(films, TALLEST), [films])
  const average = averageOf(films)
  // a number can empty under you: scored again, its last film moved
  const picked = at !== null && columns[at - 1].films.length > 0 ? at : null
  const shown = picked === null ? films : columns[picked - 1].films

  return (
    <section>
      <SectionTitle note={`${onlyLatest ? `The last ${films.length}` : films.length} scored${who ? ' alone' : ''}. Tap a number to see them.`}>
        {films.length < 3 || average === null ? (
          who ? `${who}'s scale` : 'Your scale'
        ) : (
          <>
            {who ? `${who} averages` : 'You average'} <span className="t-num">{formatScore(average)}</span>
          </>
        )}
      </SectionTitle>
      <div className="mp-scale bleed-x" style={{ '--step': step } as CSSProperties}>
        {columns.map((c) => (
          <button
            key={c.number}
            type="button"
            disabled={c.films.length === 0}
            aria-pressed={picked === c.number}
            aria-label={`${c.number}: ${c.films.length === 0 ? 'nothing' : `${c.films.length} ${c.films.length === 1 ? 'title' : 'titles'}`}`}
            data-off={(picked !== null && picked !== c.number) || undefined}
            onClick={() => {
              setAt(picked === c.number ? null : c.number)
              setAll(false)
            }}
          >
            <span className="mp-scale-pile" style={{ animationDelay: `${c.number * 25}ms` }}>
              {c.drawn.map((f, i) => (
                <PosterImage
                  key={f.titleId}
                  path={f.posterPath}
                  name={f.name}
                  size={step < 1 ? 'w92' : 'w185'}
                  className={i === 0 ? '!z-20' : ''}
                />
              ))}
            </span>
            <span className="mp-scale-num">{c.number}</span>
          </button>
        ))}
      </div>

      <h3 ref={heading} className="t-h3 mb-3 mt-7 scroll-mt-16">
        {picked === null ? 'The latest' : `${who ? `${who}'s` : 'Your'} ${picked}s`}
      </h3>
      <PosterGrid items={all ? shown : shown.slice(0, CAP)} scoredBy={who} onOpenTitle={onOpenTitle} />
      {shown.length > CAP && (
        <Action
          expanded={all}
          icon={<Chevron open={all} />}
          onClick={() => {
            setAll(!all)
            // Folding takes away the rows above this button: without this the
            // page would land somewhere below them.
            if (all) requestAnimationFrame(() => heading.current?.scrollIntoView({ block: 'nearest' }))
          }}
        >
          {all ? 'Show fewer' : `All ${shown.length}`}
        </Action>
      )}
    </section>
  )
}
