import { formatScore } from '../lib/scoring'
import type { TitlePart } from '../lib/titleParts'
import type { OpenTitle } from '../lib/urlState'
import { CloseIcon, PosterImage } from './ui'

export interface PosterGridItem {
  /** Unique in the grid: our title id, or "movie:123" for a search result. */
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  /** A season or episode opens its own page; absent for films and shows. */
  part?: TitlePart | null
  name: string
  year: number | null
  posterPath: string | null
  /** A person's number for it, printed on the poster. Yours, unless `scoredBy` says whose. */
  score?: number | null
}

/** Posters three across, edge to edge. The picture says the name. */
export function PosterGrid({
  items,
  onOpenTitle,
  onRemove,
  scoredBy,
}: {
  items: PosterGridItem[]
  onOpenTitle: OpenTitle
  /** While a list is being edited: each poster carries its own way out. */
  onRemove?: (titleId: string) => void
  /** Whose numbers these are, when they are not yours. */
  scoredBy?: string
}) {
  return (
    <ul className="bleed-x grid grid-cols-3 gap-0.5">
      {items.map((it) => (
        <li key={it.titleId} className="relative">
          <button
            type="button"
            disabled={it.tmdbId === null}
            onClick={() => it.tmdbId !== null && onOpenTitle(it.tmdbId, it.mediaType, { part: it.part ?? null })}
            aria-label={`${it.name}${it.year ? `, ${it.year}` : ''}${typeof it.score === 'number' ? `. ${scoredBy ?? 'You'} gave it ${formatScore(it.score)}` : ''}`}
            className="mp-poster-button block w-full"
          >
            <PosterImage named path={it.posterPath} name={it.name} size="w342" className="aspect-[2/3] w-full" />
          </button>
          {typeof it.score === 'number' && (
            <span
              aria-hidden
              className={`t-num pointer-events-none absolute left-0 top-0 px-2 py-1.5 ${scoredBy ? 'bg-ink text-light' : 'bg-accent text-on-accent'}`}
              style={{ fontSize: 24 }}
            >
              {formatScore(it.score)}
            </span>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(it.titleId)}
              aria-label={`Remove ${it.name}`}
              className="absolute right-0 top-0 grid h-11 w-11 place-items-center bg-ink text-light active:opacity-80"
            >
              <CloseIcon size={18} />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
