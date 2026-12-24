import { useBackdrop } from '../hooks/useBackdrop'
import type { SessionInfo } from '../lib/api'
import { nightWhen } from '../lib/nightWords'
import { nightAt } from '../lib/pulse'
import { formatScore } from '../lib/scoring'
import { Film, Still } from './Film'
import { Headline } from './Headline'
import { LockIcon } from './ui'

/**
 * A night that is over, as one band in ITS film's light: the still, what it
 * came down to, the Mashed. While it is sealed for you the lights stay down,
 * because lit means you have seen the scores.
 */
export function NightStrip({
  session,
  mashed,
  headline,
  groupName,
  onOpen,
}: {
  session: SessionInfo
  /** Null = revealed without your card. */
  mashed: number | null
  headline: string | null
  /** Shown when the page holds more than one group's nights. */
  groupName?: string
  onOpen: () => void
}) {
  const backdrop = useBackdrop(session.titleTmdbId, session.mediaType)
  const sealed = mashed === null
  return (
    <Film posterPath={session.posterPath} lights={sealed ? 'down' : 'up'}>
      <button type="button" onClick={onOpen} className="flex min-h-[116px] w-full text-left">
        <Still
          backdropPath={backdrop}
          posterPath={session.posterPath}
          lights={sealed ? 'down' : 'up'}
          className="w-[30%] shrink-0"
        />
        <span className="min-w-0 flex-1 py-3.5 pl-4">
          <span className="t-small block">
            {nightWhen(nightAt(session))}
            {groupName ? ` in ${groupName}` : ''}, {session.titleName}
          </span>
          <span className="t-row mt-1.5 block">
            {sealed ? (
              'They went ahead without your card. Score it to see.'
            ) : (
              <Headline>{headline ?? 'One card so far.'}</Headline>
            )}
          </span>
        </span>
        {sealed ? (
          <span className="grid w-20 shrink-0 place-items-center">
            <LockIcon size={28} />
          </span>
        ) : (
          <span className="shrink-0 py-3.5 pl-3 pr-5 text-right">
            <span className="t-mash block" style={{ fontSize: 76, marginRight: '.04em' }}>
              {formatScore(mashed)}
            </span>
            <span className="t-small mt-2.5 block font-bold">Mashed</span>
          </span>
        )}
      </button>
    </Film>
  )
}
