import { posterUrl } from '../lib/api'
import type { TmdbResult } from '../lib/api'

interface PosterResultGridProps {
  /** Every result carries its own side of TMDB (films and shows can mix). */
  results: (TmdbResult & { mediaType: 'movie' | 'tv' })[]
  onOpenTitle: (tmdbId: number, mediaType: 'movie' | 'tv') => void
}

// Poster-forward search / discover results — a 3-up grid of poster tiles
// (Letterboxd-style), the poster itself the tap target. Shares the tile look
// with PosterShelf so browse and search feel like one system.
export function PosterResultGrid({ results, onOpenTitle }: PosterResultGridProps) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {results.map((r) => (
        <button
          key={`${r.mediaType}:${r.tmdbId}`}
          type="button"
          onClick={() => onOpenTitle(r.tmdbId, r.mediaType)}
          className="mp-poster-button self-start text-left"
        >
          <div className="mp-poster-art relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-line/60 bg-surface-2">
            {r.posterPath ? (
              <img
                src={posterUrl(r.posterPath, 'w342')}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <span
                aria-hidden
                className="grid h-full w-full place-items-center px-1 text-center font-display text-lg font-semibold leading-tight text-bg"
                style={{ backgroundImage: 'linear-gradient(160deg, #51C5BE, #3E7CB8)' }}
              >
                {r.name.charAt(0)}
              </span>
            )}
          </div>
          <p className="mp-poster-title mt-2 line-clamp-2 text-[12px] font-medium leading-snug">{r.name}</p>
          <p className="font-mono text-[10px] text-muted">{r.year ?? '\u00A0'}</p>
        </button>
      ))}
    </div>
  )
}
