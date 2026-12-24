import { posterUrl } from '../lib/api'
import { initialOf } from '../lib/palette'
import { anchorFilms } from '../lib/yardstick'
import type { Anchor } from '../lib/yardstick'

/**
 * The Yardstick, on the row you just moved: your own past films, standing at
 * the numbers you gave them. Your own scores only, so it can never hint at the
 * group's.
 */
export function YardFilms({ anchor }: { anchor: Anchor }) {
  return (
    <>
      {anchorFilms(anchor).map((film) => (
        <span key={film.key} aria-hidden className="mp-yard mp-view-enter" style={{ left: `${(film.score - 1) * 10}%` }}>
          {film.posterPath ? (
            <img src={posterUrl(film.posterPath, 'w92')} alt="" draggable={false} />
          ) : (
            <span className="t-h3 grid place-items-center bg-ink text-light">{initialOf(film.name)}</span>
          )}
        </span>
      ))}
    </>
  )
}
