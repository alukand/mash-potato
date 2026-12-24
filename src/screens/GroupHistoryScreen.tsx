import { useEffect, useState } from 'react'
import { fetchGroupHistory, fetchMembers } from '../lib/api'
import type { GroupHistoryNight, MemberInfo } from '../lib/api'
import {
  CLASH_GAP,
  closenessWord,
  groupRecap,
  myTilt,
  tasteTwins,
  whereTheyMeet,
  MIN_NIGHTS_FOR_A_CLAIM,
  type PairAgreement,
  type RecapNight,
} from '../lib/affinity'
import { formatScore } from '../lib/scoring'
import { colorForMember } from '../lib/palette'
import { Avatar } from '../components/avatars'
import { Film } from '../components/Film'
import { FitTitle } from '../components/FitTitle'
import { LoadingCards } from '../components/Moments'
import { Sticker } from '../components/Sticker'
import { PageHead, PosterImage, Problem } from '../components/ui'

interface GroupHistoryScreenProps {
  groupId: string
  groupName: string
  userId: string
  /** Reopen that night. */
  onOpenSession: (sessionId: string) => void
  onBack: () => void
}

/** A night worth remembering, in its own light. Every claim leads back to its Reveal. */
function Landmark({
  label,
  night,
  nights,
  unit,
  onOpen,
}: {
  label: string
  night: RecapNight
  nights: GroupHistoryNight[]
  /** What the number is. Only a Mashed is set in black. */
  unit: 'Mashed' | 'apart'
  onOpen: (sessionId: string) => void
}) {
  const poster = nights.find((n) => n.sessionId === night.sessionId)?.posterPath ?? null
  return (
    <Film posterPath={poster}>
      <button
        type="button"
        onClick={() => onOpen(night.sessionId)}
        className="mp-poster-button flex min-h-[126px] w-full text-left active:bg-surface"
      >
        <PosterImage path={poster} name={night.titleName} className="h-[126px] w-[84px] shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col justify-between py-3.5 pl-4">
          <span className="t-row">{label}</span>
          <span className="t-h2 line-clamp-2 break-words">{night.titleName}</span>
        </span>
        <span className="shrink-0 self-end py-3.5 pl-3 pr-5 text-right">
          <span className={`${unit === 'Mashed' ? 't-mash' : 't-num'} block`} style={{ fontSize: 64, lineHeight: 0.74 }}>
            {formatScore(night.value)}
          </span>
          <span className="t-small mt-2.5 block font-bold">{unit}</span>
        </span>
      </button>
    </Film>
  )
}

/** You and someone else at the two ends of a band as long as the gap between you. */
function Pair({
  verdict,
  member,
  agreement,
  widest,
  members,
  userId,
}: {
  verdict: string
  member: MemberInfo
  agreement: PairAgreement
  /** The gap that fills the page. */
  widest: number
  members: MemberInfo[]
  userId: string
}) {
  const me = members.find((m) => m.userId === userId)
  const gap = agreement.meanGap ?? 0
  return (
    <div>
      <div
        className={`bleed-x flex items-center justify-between py-2.5 pl-5 pr-3 ${gap < CLASH_GAP ? 'bg-surface-2' : 'bg-surface'}`}
        // never shorter than the two faces it holds
        style={{ width: `max(156px, ${Math.round((gap / widest) * 100)}% + 40px)`, maxWidth: 'calc(100% + 40px)' }}
      >
        <Avatar avatarKey={me?.avatarKey} displayName={me?.displayName ?? 'You'} color={colorForMember(members, userId)} size={56} />
        <Avatar
          avatarKey={member.avatarKey}
          displayName={member.displayName}
          color={colorForMember(members, member.userId)}
          size={56}
        />
      </div>
      <h2 className="t-h2 mt-4 break-words">{verdict}</h2>
      <p className="t-body mt-2">
        {closenessWord(gap)}: {formatScore(gap)} points between you over {agreement.nights} nights. {whereTheyMeet(agreement)}
      </p>
    </div>
  )
}

/** The viewer against the group, as a sentence. One person's number, theirs. */
function tiltLine(mine: number, group: number): string {
  const gap = Math.abs(mine - group)
  if (gap < 0.05) return 'You score exactly the way the group does.'
  return `You score ${formatScore(gap)} ${mine > group ? 'higher' : 'lower'} than the group does.`
}

/**
 * The group's whole run: the numbers, the category it keeps arguing over, the
 * nights worth remembering, and who the viewer actually agrees with. Everything
 * is computed client-side from the same two queries the group log already runs
 * (`fetchGroupHistory`). The nights themselves are the log's job.
 *
 * Deliberately absent: any table that ranks members. See DESIGN.md's reward
 * loop law: a sorted list of people is a leaderboard whatever it is made of.
 * The viewer sees their OWN tilt against the group, and nobody else's.
 */
export function GroupHistoryScreen({
  groupId,
  groupName,
  userId,
  onOpenSession,
  onBack,
}: GroupHistoryScreenProps) {
  const [nights, setNights] = useState<GroupHistoryNight[] | undefined>(undefined)
  const [members, setMembers] = useState<MemberInfo[]>([])
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    setNights(undefined)
    setFailed(false)
    Promise.all([fetchGroupHistory(groupId), fetchMembers(groupId)])
      .then(([h, m]) => {
        if (cancelled) return
        setNights(h)
        setMembers(m)
      })
      // nights stays undefined: a log that failed to load is not a group
      // with too few nights, and must not be told "not enough nights yet".
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [groupId, retry])

  const recap = nights ? groupRecap(nights) : null
  const twins = nights ? tasteTwins(nights, userId, members.map((m) => m.userId)) : null
  const tilt = nights ? myTilt(nights, userId) : null
  const memberById = (id: string | undefined) => members.find((m) => m.userId === id) ?? null
  const twin = memberById(twins?.twin?.memberId)
  const foil = memberById(twins?.foil?.memberId)
  // The furthest of the two fills the page; a lone twin is measured against a
  // gap people would call wide, so close still looks close.
  const widest = Math.max(twins?.foil?.agreement.meanGap ?? 3, 0.1)

  return (
    <div className="px-5 pb-12">
      <PageHead onBack={onBack} note={groupName}>
        The story so far
      </PageHead>

      {failed && (
        <Problem className="bleed-x" onRetry={() => setRetry((n) => n + 1)}>
          The nights could not load.
        </Problem>
      )}
      {nights === undefined && !failed && <LoadingCards />}

      {/* Below the floor there is nothing honest to say, so say that. */}
      {recap && recap.nights < MIN_NIGHTS_FOR_A_CLAIM && (
        <div>
          <Sticker name="skeptical" className="h-36" />
          <h2 className="t-h2 mt-5">
            {recap.nights === 0 ? 'No story yet.' : `${recap.nights} ${recap.nights === 1 ? 'night' : 'nights'} in.`}
          </h2>
          <p className="t-body mt-2">
            {recap.nights === 0
              ? 'Score something together and it starts here.'
              : `After ${MIN_NIGHTS_FOR_A_CLAIM}, this page can tell you who you actually agree with. Before that it would only be guessing.`}
          </p>
        </div>
      )}

      {recap && nights && recap.nights >= MIN_NIGHTS_FOR_A_CLAIM && (
        <div className="mp-rise">
          {/* ---- the run, in two lines as wide as the page ---- */}
          <FitTitle as="p" maxHeight={112}>
            {`${recap.nights} nights.`}
          </FitTitle>
          <FitTitle as="p" maxHeight={100} className="mt-3">
            {`${formatScore(recap.averageMashed)} on average.`}
          </FitTitle>
          {tilt && tilt.mine !== null && tilt.group !== null && (
            <p className="t-h3 mt-6">{tiltLine(tilt.mine, tilt.group)}</p>
          )}

          {/* ---- what this group always argues about: the dark block ---- */}
          {recap.sorestCategory && (
            <section className="bleed mt-10 bg-surface pb-7 pt-6">
              <h2 className="t-h3">You always argue about</h2>
              <FitTitle as="p" maxHeight={124} className="mt-5">
                {`${recap.sorestCategory.label}.`}
              </FitTitle>
              <p className="t-body mt-5">
                {formatScore(recap.sorestCategory.meanGap)} points between your highest score and your lowest, on an
                average night.
              </p>
            </section>
          )}

          {/* ---- the nights worth remembering, each in its own light ---- */}
          <section className="bleed-x mt-0.5 flex flex-col gap-0.5" aria-label="Nights worth remembering">
            {recap.highest && (
              <Landmark label="Best night" unit="Mashed" night={recap.highest} nights={nights} onOpen={onOpenSession} />
            )}
            {recap.lowest && recap.lowest.sessionId !== recap.highest?.sessionId && (
              <Landmark label="Roughest night" unit="Mashed" night={recap.lowest} nights={nights} onOpen={onOpenSession} />
            )}
            {recap.mostDivisive && (
              <Landmark label="Most divided" unit="apart" night={recap.mostDivisive} nights={nights} onOpen={onOpenSession} />
            )}
            {recap.mostUnited && recap.mostUnited.sessionId !== recap.mostDivisive?.sessionId && (
              <Landmark label="Closest call" unit="apart" night={recap.mostUnited} nights={nights} onOpen={onOpenSession} />
            )}
          </section>

          {/* ---- who you agree with ---- */}
          <section className="flex flex-col gap-10 pt-11" aria-label="Who you agree with">
            {twins?.twin && twin && (
              <Pair
                verdict={`${twin.displayName} is your taste twin.`}
                member={twin}
                agreement={twins.twin.agreement}
                widest={widest}
                members={members}
                userId={userId}
              />
            )}
            {twins?.foil && foil && (
              <Pair
                verdict={`${foil.displayName} is your foil.`}
                member={foil}
                agreement={twins.foil.agreement}
                widest={widest}
                members={members}
                userId={userId}
              />
            )}
            {twins && !twins.twin && members.length > 1 && (
              <p className="t-body">
                Nobody has locked in beside you for {MIN_NIGHTS_FOR_A_CLAIM} nights yet, so there is no honest twin to
                name.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
