import type { MemberInfo } from '../lib/api'
import { listNames } from '../lib/nightWords'
import { Faces } from './Faces'

/**
 * Faces, and the sentence about them: "You and Theo have locked." Whoever is
 * looking always comes first.
 */
export function Who({
  ids: anyOrder,
  members,
  userId,
  locked,
  after = '',
  className = '',
}: {
  ids: string[]
  members: MemberInfo[]
  userId: string
  /** True: they have locked. False: they have not, and their faces are grey. */
  locked: boolean
  /** More to say in the same breath. */
  after?: string
  className?: string
}) {
  if (anyOrder.length === 0) return null
  const ids = [...anyOrder].sort((a, b) => Number(b === userId) - Number(a === userId))
  const names = ids.map((id) =>
    id === userId ? 'You' : (members.find((m) => m.userId === id)?.displayName ?? 'Someone'),
  )
  const verb = names.length === 1 && names[0] !== 'You' ? 'has' : 'have'
  return (
    <span className={`t-body flex items-center gap-2.5 ${locked ? 'font-bold' : ''} ${className}`}>
      <Faces ids={ids} members={members} off={!locked} />
      <span className="min-w-0">
        {listNames(names)} {verb} {locked ? 'locked.' : 'not locked.'}
        {after && ` ${after}`}
      </span>
    </span>
  )
}
