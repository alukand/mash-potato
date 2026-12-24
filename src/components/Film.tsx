import type { ReactNode } from 'react'
import { backdropUrl, posterUrl } from '../lib/api'
import { filmVars, useFilmHue } from '../lib/ground'
import type { Lights } from '../lib/ground'
import { HOUSE_HUE } from '../lib/filmColour'

/**
 * A block in ITS film's colour on a page that has another's: last night's
 * Mashed on Home, a row in the log, a pick in a vote. Lights up by default,
 * because a film that gets quoted has usually been revealed.
 */
export function Film({
  posterPath,
  lights = 'up',
  className = '',
  children,
}: {
  posterPath: string | null
  lights?: Lights
  className?: string
  children: ReactNode
}) {
  const hue = useFilmHue(posterPath)
  return (
    <div
      className={`${lights === 'up' ? 'mp-up' : 'mp-down'} transition-colors duration-300 ${className}`}
      // a poster still being read borrows the house teal rather than the page's
      // colour, so the block is a block from the first frame
      style={filmVars(hue === undefined ? HOUSE_HUE : hue)}
    >
      {children}
    </div>
  )
}

/**
 * A film's still. With the lights down it is printed in the page's own colour;
 * with them up it is a photograph. The poster stands in when TMDB has no wide
 * image, cropped to its upper half, where the faces are.
 */
export function Still({
  backdropPath,
  posterPath,
  lights = 'down',
  className = '',
  imageClassName = '',
}: {
  /** Undefined while it is still loading: the band holds its place, empty. */
  backdropPath: string | null | undefined
  posterPath: string | null
  lights?: Lights
  className?: string
  imageClassName?: string
}) {
  const src = backdropPath
    ? backdropUrl(backdropPath, 'w1280')
    : backdropPath === null && posterPath
      ? posterUrl(posterPath, 'w500')
      : null
  return (
    <div className={`mp-still ${className}`} data-lights={lights} aria-hidden>
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          className={`mp-view-enter ${imageClassName}`}
          style={{ objectPosition: backdropPath ? '50% 30%' : '50% 18%' }}
        />
      )}
    </div>
  )
}
