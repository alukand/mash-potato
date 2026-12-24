import { useState } from 'react'
import type { GroupInfo, MemberInfo } from '../lib/api'
import { listNames } from '../lib/nightWords'
import { AddGroupMembers } from './AddGroupMembers'
import { Faces } from './Faces'
import { JoinRequests } from './JoinRequests'

/** Past this many the line stops at SOME faces and counts the rest, so "Add" keeps its place. */
const ALL = 8
const SOME = 6

/** Who is in it, the way to bring someone in, and anyone at the door. */
export function GroupPeople({
  group,
  members,
  userId,
  addOnMount,
  refreshTick,
  onMembersChanged,
  onOpenMembers,
}: {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  /** Start with the panel open: the first thing a brand-new group needs. */
  addOnMount: boolean
  refreshTick?: number
  onMembersChanged: () => void
  /** The whole list, and who may add to it, are in Settings. */
  onOpenMembers: () => void
}) {
  const isOwner = group.role === 'owner'
  const [adding, setAdding] = useState(addOnMount)
  const shown = members.length > ALL ? SOME : ALL
  const names = members.map((m) => (m.userId === userId ? 'you' : m.displayName))

  return (
    <div>
      {/* The height is held while the members load, so the round does not jump. */}
      <div className="flex min-h-11 flex-wrap items-center gap-x-4">
        {members.length > 0 && (
          <button
            type="button"
            onClick={onOpenMembers}
            aria-label={`Members: ${listNames(names, members.length)}`}
            className="flex min-h-11 items-center gap-2.5 active:opacity-70"
          >
            <Faces ids={members.map((m) => m.userId)} members={members} size={36} max={shown} />
            {members.length > shown && <span className="t-small">and {members.length - shown} more</span>}
          </button>
        )}
        {isOwner && (
          <button
            type="button"
            aria-expanded={adding}
            aria-controls="group-add-friends"
            onClick={() => setAdding(!adding)}
            className="mp-chip"
          >
            {adding ? 'Close' : 'Add'}
          </button>
        )}
      </div>
      {adding && isOwner && (
        <div id="group-add-friends" className="mp-rise pt-5">
          <AddGroupMembers group={group} userId={userId} onAdded={onMembersChanged} />
        </div>
      )}
      {isOwner && (
        <JoinRequests groupId={group.id} onApproved={onMembersChanged} refreshTick={refreshTick} />
      )}
    </div>
  )
}
