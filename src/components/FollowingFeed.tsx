import type { FeedRating } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { formatScore } from '../lib/scoring'
import { timeAgo } from '../lib/timeAgo'
import type { OpenTitle } from '../lib/urlState'
import { Avatar } from './avatars'
import { TitleRow } from './TitleRow'

/**
 * Solo ratings shared by people you follow (20261002140000). Their number is
 * theirs, on their own rubric, so it stands beside their face.
 */
export function FeedList({
  items,
  onOpenTitle,
  showWho = true,
}: {
  items: FeedRating[]
  onOpenTitle: OpenTitle
  /** Off on a person's own page, where every row is theirs. */
  showWho?: boolean
}) {
  return (
    <ul className="bleed-x flex flex-col gap-0.5">
      {items.map((it) => {
        const ago = timeAgo(it.ratedAt)
        return (
          <li key={`${it.userId}:${it.titleId}`}>
            <TitleRow
              posterPath={it.posterPath}
              name={it.titleName}
              note={`${showWho ? `${it.displayName}, ` : ''}${ago === 'now' ? 'just now' : ago}`}
              disabled={it.tmdbId === null}
              onClick={() => it.tmdbId !== null && onOpenTitle(it.tmdbId, it.mediaType, { part: it.part })}
              end={
                it.score !== null && (
                  <>
                    {showWho && (
                      <Avatar avatarKey={it.avatarKey} displayName={it.displayName} color={colorForUser(it.userId)} size={36} />
                    )}
                    <span className="t-num" style={{ fontSize: 30 }}>
                      {formatScore(it.score)}
                    </span>
                  </>
                )
              }
            />
          </li>
        )
      })}
    </ul>
  )
}
