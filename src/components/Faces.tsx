import { colorForMember } from '../lib/palette'
import type { MemberInfo } from '../lib/api'
import { Avatar } from './avatars'

/** A few people as overlapping faces. Decorative: the words beside them name them. */
export function Faces({
  ids,
  members,
  size = 28,
  max = 4,
  off = false,
  className = '',
}: {
  ids: string[]
  members: MemberInfo[]
  size?: number
  max?: number
  /** Not here yet: grey and half dark. */
  off?: boolean
  className?: string
}) {
  return (
    <span aria-hidden className={`flex shrink-0 ${off ? 'brightness-75 grayscale' : ''} ${className}`}>
      {ids.slice(0, max).map((id, i) => {
        const m = members.find((x) => x.userId === id)
        return (
          <span key={id} className="relative" style={{ marginLeft: i === 0 ? 0 : -size * 0.28, zIndex: max - i }}>
            <Avatar
              avatarKey={m?.avatarKey}
              displayName={m?.displayName ?? 'Member'}
              color={colorForMember(members, id)}
              size={size}
            />
          </span>
        )
      })}
    </span>
  )
}
