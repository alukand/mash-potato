import { posterUrl } from '../lib/api'
import type { TitleDetail } from '../lib/api'
import { initialOf } from '../lib/palette'
import { SectionTitle } from './ui'

/** Who is in it: faces you can recognise, running off the page. Names wrap; they are never cut. */
export function CastRow({ cast }: { cast: TitleDetail['cast'] }) {
  if (cast.length === 0) return null
  return (
    <section aria-labelledby="title-cast">
      <SectionTitle id="title-cast">The cast</SectionTitle>
      <ul className="bleed-x flex gap-3 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {cast.map((c, i) => (
          <li key={`${c.name}-${i}`} className="w-[92px] shrink-0">
            <span className="block h-20 w-20 overflow-hidden rounded-full bg-surface-2" aria-hidden>
              {c.profilePath ? (
                <img
                  src={posterUrl(c.profilePath, 'w185')}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-cover"
                  style={{ objectPosition: '50% 20%' }}
                />
              ) : (
                <span className="t-h2 grid h-full w-full place-items-center">{initialOf(c.name)}</span>
              )}
            </span>
            <span className="t-small mt-2.5 block break-words font-bold">{c.name}</span>
            {c.character && <span className="t-small mt-0.5 block break-words text-muted">{c.character}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
