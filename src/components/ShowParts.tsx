import { useState } from 'react'
import type { ReactNode } from 'react'
import { stillUrl } from '../lib/api'
import type { EpisodeInfo, SeasonDetail, SeasonSummary, TitlePart } from '../lib/api'
import { partLabel } from '../lib/titleParts'
import { Action, PosterImage, SectionTitle } from './ui'
import { airDateWords, episodeCountWords, runtimeWords } from '../lib/titleWords'

/** Rows shown before the rest wait behind a word: The Simpsons has 37 seasons. */
const SEASONS = 5
const EPISODES = 12

interface ShowPartsProps {
  /** The show's name: every way up to it says it. */
  show: string
  /** Null on the show's own page. */
  part: TitlePart | null
  /** Specials last. Empty when the server has not sent them. */
  seasons: SeasonSummary[]
  /** On a season's page, and on an episode's: the season it is in. */
  season: SeasonDetail | null
  /** Null opens the show itself. */
  onOpen: (part: TitlePart | null) => void
}

/**
 * A show, its seasons and their episodes: one list of rows for wherever you
 * are, with the one you are on marked, and the way up as words under it. Each
 * is a title of its own: scored, talked about and logged apart from the rest.
 */
export function ShowParts({ show, part, seasons, season, onOpen }: ShowPartsProps) {
  const [all, setAll] = useState(false)

  if (!part) {
    if (seasons.length === 0) return null
    const shown = all ? seasons : seasons.slice(0, seasons.length === SEASONS + 1 ? undefined : SEASONS)
    return (
      <section aria-labelledby="show-seasons">
        <SectionTitle id="show-seasons">Seasons</SectionTitle>
        <Rows>
          {shown.map((s) => (
            <SeasonRow key={s.seasonNumber} season={s} onOpen={onOpen} />
          ))}
        </Rows>
        {shown.length < seasons.length && (
          <Action icon={null} onClick={() => setAll(true)}>
            All {seasons.length} seasons
          </Action>
        )}
      </section>
    )
  }

  if (part.episode === null) {
    const episodes = season?.episodes ?? []
    const shown = all ? episodes : episodes.slice(0, episodes.length <= EPISODES + 2 ? undefined : EPISODES)
    // the seasons either side of this one, when there are too many to list
    const at = seasons.findIndex((s) => s.seasonNumber === part.season)
    const near = seasons.length <= SEASONS + 1 ? seasons : seasons.slice(Math.max(0, at - 1), at + 2)
    return (
      <>
        {episodes.length > 0 && (
          <section aria-labelledby="show-episodes">
            <SectionTitle id="show-episodes">Episodes</SectionTitle>
            <Rows>
              {shown.map((e) => (
                <EpisodeRow key={e.episodeNumber} episode={e} season={part.season} onOpen={onOpen} />
              ))}
            </Rows>
            {shown.length < episodes.length && (
              <Action icon={null} onClick={() => setAll(true)}>
                All {episodeCountWords(episodes.length)}
              </Action>
            )}
          </section>
        )}
        {near.length > 1 && (
          <section aria-labelledby="show-seasons" className={episodes.length > 0 ? 'mt-10' : ''}>
            <SectionTitle id="show-seasons">Seasons</SectionTitle>
            <Rows>
              {near.map((s) => (
                <SeasonRow key={s.seasonNumber} season={s} here={s.seasonNumber === part.season} onOpen={onOpen} />
              ))}
            </Rows>
          </section>
        )}
        <Action onClick={() => onOpen(null)}>{show}, the whole show</Action>
      </>
    )
  }

  const episodes = season?.episodes ?? []
  const at = episodes.findIndex((e) => e.episodeNumber === part.episode)
  const near = at < 0 ? [] : episodes.slice(Math.max(0, at - 1), at + 2)
  const inSeason = part.season === 0 ? 'the specials' : partLabel({ season: part.season, episode: null }).toLowerCase()
  return (
    <section aria-labelledby="show-episodes">
      <SectionTitle id="show-episodes">
        {part.season === 0 ? 'Specials' : `Season ${part.season}`}
      </SectionTitle>
      <Rows>
        {near.map((e) => (
          <EpisodeRow
            key={e.episodeNumber}
            episode={e}
            season={part.season}
            here={e.episodeNumber === part.episode}
            onOpen={onOpen}
          />
        ))}
      </Rows>
      <Action onClick={() => onOpen({ season: part.season, episode: null })}>
        {episodes.length > 1 ? `All ${episodeCountWords(episodes.length)} of ${inSeason}` : `All of ${inSeason}`}
      </Action>
      <Action onClick={() => onOpen(null)}>{show}, the whole show</Action>
    </section>
  )
}

const Rows = ({ children }: { children: ReactNode }) => (
  <ul className="bleed-x flex flex-col gap-0.5">{children}</ul>
)

/** One row. The page you are on is raised and says so, and is not a button. */
function PartRow({
  picture,
  name,
  note,
  here = false,
  onClick,
}: {
  picture: ReactNode
  name: string
  note: string
  here?: boolean
  onClick: () => void
}) {
  const words = (
    <>
      {picture}
      <span className="min-w-0 flex-1 py-2.5 pr-5">
        <span className="t-h3 block break-words" style={{ fontSize: 20 }}>
          {name}
        </span>
        <span className={`t-small mt-1 block ${here ? 'font-bold' : 'text-muted'}`}>{here ? 'You are here' : note}</span>
      </span>
    </>
  )
  return (
    <li>
      {here ? (
        <div aria-current="page" className="flex items-center gap-4 bg-surface-2">
          {words}
        </div>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="mp-poster-button flex w-full items-center gap-4 bg-surface text-left active:bg-surface-2"
        >
          {words}
        </button>
      )}
    </li>
  )
}

function SeasonRow({
  season: s,
  here,
  onOpen,
}: {
  season: SeasonSummary
  here?: boolean
  onOpen: (part: TitlePart) => void
}) {
  return (
    <PartRow
      picture={<PosterImage path={s.posterPath} name={s.name} className="h-[90px] w-[60px] shrink-0" />}
      name={s.name}
      note={[s.year, s.episodeCount > 0 ? episodeCountWords(s.episodeCount) : 'No episodes yet'].filter(Boolean).join(', ')}
      here={here}
      onClick={() => onOpen({ season: s.seasonNumber, episode: null })}
    />
  )
}

function EpisodeRow({
  episode: e,
  season,
  here,
  onOpen,
}: {
  episode: EpisodeInfo
  season: number
  here?: boolean
  onOpen: (part: TitlePart) => void
}) {
  return (
    <PartRow
      picture={
        <span className="mp-poster min-h-[72px] w-[128px] shrink-0 self-stretch" aria-hidden>
          {e.stillPath && (
            <img src={stillUrl(e.stillPath)} alt="" loading="lazy" draggable={false} className="absolute inset-0" />
          )}
        </span>
      }
      name={`${e.episodeNumber}. ${e.name}`}
      note={
        [airDateWords(e.airDate), runtimeWords(e.runtimeMinutes)].filter(Boolean).join(', ') || 'No date yet'
      }
      here={here}
      onClick={() => onOpen({ season, episode: e.episodeNumber })}
    />
  )
}
