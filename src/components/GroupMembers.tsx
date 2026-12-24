import { useState } from 'react'
import { removeMember } from '../lib/api'
import type { GroupInfo, MemberInfo } from '../lib/api'
import { credFlair } from '../lib/cred'
import { colorForMember } from '../lib/palette'
import { AddGroupMembers } from './AddGroupMembers'
import { Ask } from './Ask'
import { Avatar } from './avatars'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Action, CloseIcon, IconButton, PlusIcon, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

interface GroupMembersProps {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  /** The owner's name, for who to ask. */
  owner: string
  cred: Map<string, number>
  onMembersChanged: () => void
  onOpenUser: (userId: string) => void
}

export function GroupMembers({ open, onToggle, ...roster }: GroupMembersProps & LineState) {
  return (
    <SettingLine name="Members" value={roster.members.length || undefined} open={open} onToggle={onToggle}>
      <Roster {...roster} />
    </SettingLine>
  )
}

/** Everyone in the group. A tap opens their page; an owner can also take someone out. */
function Roster({ group, members, userId, owner, cred, onMembersChanged, onOpenUser }: GroupMembersProps) {
  const isOwner = group.role === 'owner'
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  async function remove(memberId: string) {
    setBusy(true)
    setError(null)
    try {
      await removeMember(group.id, memberId)
      setRemoving(null)
      onMembersChanged()
    } catch (err) {
      setError(saidWhy(err, 'They could not be removed. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      {members.length === 0 && (
        <p role="status" className="t-body text-muted">
          Getting everyone…
        </p>
      )}
      <ul className="bleed-x">
        {members.map((m) => {
          const isYou = m.userId === userId
          const runs = m.role === 'owner'
          const note = [
            isYou ? (runs ? 'You, the owner' : 'You') : runs && 'The owner',
            credFlair(cred.get(m.userId) ?? 0),
          ]
            .filter(Boolean)
            .join(', ')
          return (
            <li key={m.userId}>
              <div className="flex items-center pr-2.5">
                <button
                  type="button"
                  disabled={isYou}
                  onClick={() => onOpenUser(m.userId)}
                  className="mp-row flex min-h-16 min-w-0 flex-1 items-center gap-3.5 py-1.5 pl-5 pr-2 text-left"
                >
                  <Avatar avatarKey={m.avatarKey} displayName={m.displayName} color={colorForMember(members, m.userId)} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="t-row block break-words">{m.displayName}</span>
                    {note && <span className="t-small block text-muted">{note}</span>}
                  </span>
                </button>
                {isOwner && !isYou && m.role !== 'owner' && (
                  <IconButton
                    label={`Remove ${m.displayName}`}
                    expanded={removing === m.userId}
                    disabled={busy}
                    onClick={() => setRemoving(removing === m.userId ? null : m.userId)}
                    className="text-muted"
                  >
                    <CloseIcon size={18} />
                  </IconButton>
                )}
              </div>
              {removing === m.userId && (
                <div className="px-5 pb-4 pt-2">
                  <Ask
                    question={`Remove ${m.displayName}?`}
                    note="Their scores on past Reveals stay in the log."
                    yes={`Remove ${m.displayName}`}
                    no="Keep them"
                    busy={busy}
                    busyLabel="Removing…"
                    onYes={() => void remove(m.userId)}
                    onNo={() => setRemoving(null)}
                  />
                  {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {isOwner ? (
        <>
          <Action expanded={adding} icon={adding ? <CloseIcon /> : <PlusIcon />} onClick={() => setAdding(!adding)}>
            Add friends
          </Action>
          {adding && <AddGroupMembers group={group} userId={userId} onAdded={onMembersChanged} />}
        </>
      ) : (
        <p className="t-body pt-3 text-muted">{owner} adds people here. Ask them if someone is missing.</p>
      )}
    </div>
  )
}
