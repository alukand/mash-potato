import type { MemberInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import { earnedBadges, nextBadge, shelf, tallyLine } from '../lib/trophies'
import type { TrophyCount } from '../lib/trophies'
import { Avatar } from './avatars'
import { SectionTitle } from './ui'

// What the group has handed out: best takes and fights won on votes.
// Members with a win, in the group's own member order: never ranked by wins
// (DESIGN.md reward-loop law). Hidden until someone has won something.
export function TrophyShelf({
  counts,
  members,
  userId,
}: {
  counts: TrophyCount[]
  members: MemberInfo[]
  userId: string
}) {
  const rows = shelf(counts, members.map((m) => m.userId))
  if (rows.length === 0) return null

  return (
    <section>
      <SectionTitle note="The group voted for every one of these. A forfeit does not count.">Trophies</SectionTitle>
      <ul className="flex flex-col gap-6 pt-2">
        {rows.map((r) => {
          const member = members.find((m) => m.userId === r.userId)
          const isYou = r.userId === userId
          // your own next one on each track you have started: a goal, not a rank
          const nexts = isYou
            ? [
                r.takeWins > 0 ? nextBadge('take', r.takeWins) : null,
                r.fightWins > 0 ? nextBadge('fight', r.fightWins) : null,
              ].filter((n) => n !== null)
            : []
          return (
            <li key={r.userId} className="flex gap-4">
              <Avatar
                avatarKey={member?.avatarKey}
                displayName={member?.displayName ?? 'Member'}
                color={colorForMember(members, r.userId)}
                size={56}
              />
              <div className="min-w-0 flex-1 self-center">
                <h3 className="t-h2">
                  {earnedBadges(r.takeWins, r.fightWins)
                    .map((b) => b.name)
                    .join(', ')}
                </h3>
                <p className="t-body mt-1 break-words text-muted">
                  {isYou ? 'You' : (member?.displayName ?? 'Member')}, {tallyLine(r.takeWins, r.fightWins)}
                </p>
                {nexts.map((n) => (
                  <p key={n.badge.name} className="t-small mt-1 text-muted">
                    {n.remaining} more{' '}
                    {n.badge.track === 'take'
                      ? `best ${n.remaining === 1 ? 'take' : 'takes'}`
                      : `${n.remaining === 1 ? 'fight' : 'fights'} won`}{' '}
                    for {n.badge.name}.
                  </p>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
