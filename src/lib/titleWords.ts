import type { EpisodeInfo, SeasonDetail, TitleDetail, TitlePart } from './api'
import { listNames } from './nightWords'
import { partLabel, partTitleName } from './titleParts'

// What a film's page says about it, in sentences. Pure.

/** "1h 46m" */
export function runtimeWords(minutes: number | null): string | null {
  if (!minutes || minutes <= 0) return null
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : whole(`${h}h ${m}m`)
}

/**
 * TMDB's "2025-01-17" is a calendar date, not an instant: parsed with
 * new Date(string) it is UTC midnight, which is the day before anywhere west
 * of Greenwich. Built from its parts it stays the date TMDB meant.
 */
export function airDateWords(date: string | null): string | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export const episodeCountWords = (n: number) => `${n} episode${n === 1 ? '' : 's'}`

/** "drama, mystery, sci-fi and fantasy". TMDB joins some of its genres with an ampersand. */
export function genreWords(genres: string[]): string {
  const words = genres
    .flatMap((g) => g.split(' & '))
    .map((g) => whole(g === 'TV Movie' ? 'TV movie' : g.toLowerCase()))
  return listNames([...new Set(words)].slice(0, 4), 4)
}

/** One fact stays on one line: "science fiction" and "1h 46m" never break in the middle. */
const whole = (fact: string) => fact.replace(/ /g, '\u00a0')

const sentence = (facts: (string | number | null | false | undefined)[]) => {
  const said = facts.filter(Boolean).join(', ')
  return said ? `${said}.` : ''
}

/** What a page calls itself: the film, the show, "Severance Season 2", or the episode's own name. */
export function headingFor(detail: TitleDetail, part: TitlePart | null, episode: EpisodeInfo | null): string {
  if (!part) return detail.name
  if (part.episode === null) return partTitleName(detail.name, part)
  return episode?.name ?? partTitleName(detail.name, part)
}

/** One line of facts, for a page that is a film, a show, a season or an episode. */
export function factsFor(
  detail: TitleDetail,
  part: TitlePart | null,
  season: SeasonDetail | null,
  episode: EpisodeInfo | null,
): string {
  const rated = (part ? episode?.tmdbRating : detail.tmdbRating) ?? 0
  const facts = !part
    ? [
        sentence([
          detail.year,
          genreWords(detail.genres),
          detail.mediaType === 'movie'
            ? runtimeWords(detail.runtimeMinutes)
            : detail.seasons && `${detail.seasons} season${detail.seasons === 1 ? '' : 's'}`,
        ]),
      ]
    : part.episode === null
      ? [
          sentence([
            // "Book One: Water" is worth saying; "Season 1" is already the title
            season && season.name !== partLabel(part) && season.name,
            season?.year,
            season && episodeCountWords(season.episodes.length),
          ]),
        ]
      : [
          sentence([
            detail.name,
            part.season === 0 ? 'specials' : `season ${part.season}`,
            `episode ${part.episode}`,
          ]),
          sentence([
            airDateWords(episode?.airDate ?? null) ?? episode?.year,
            runtimeWords(episode?.runtimeMinutes ?? null),
          ]),
        ]
  if (rated > 0) facts.push(whole(`${rated.toFixed(1)} on TMDB.`))
  return facts.filter(Boolean).join(' ')
}
