import { useEffect, useState } from 'react'
import { useSettingLines } from '../hooks/useSettingLines'
import { deleteGroup, removeMember, renameGroup } from '../lib/api'
import type { GroupInfo, MemberInfo } from '../lib/api'
import { Ask } from './Ask'
import { GroupDiscoverySettings } from './GroupDiscoverySettings'
import { GroupGamesSettings } from './GroupGamesSettings'
import { GroupMembers } from './GroupMembers'
import { GroupScoring } from './GroupScoring'
import { MyGroupRubric } from './MyGroupRubric'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { CtaButton, Problem, fieldClass } from './ui'
import type { GroupRubric } from '../hooks/useGroupRubric'
import { saidWhy } from '../lib/saidWhy'

export type SettingKey = 'name' | 'members' | 'group' | 'you' | 'games' | 'find' | 'end'

/**
 * Everything about the group that is not tonight: a list of words, each with
 * how it stands now, opening in place one at a time. An owner sees what they
 * can change; everyone else sees how it is set, and by whom.
 */
export function GroupSettings({
  group,
  members,
  userId,
  cred,
  rubric,
  startAt,
  onMembersChanged,
  onGroupsChanged,
  onOpenUser,
}: {
  group: GroupInfo
  members: MemberInfo[]
  userId: string
  /** Reactions received on this group's threads, by member. */
  cred: Map<string, number>
  rubric: GroupRubric
  /** Arrive with this line open. */
  startAt: SettingKey | null
  onMembersChanged: () => void
  onGroupsChanged: () => Promise<void>
  onOpenUser: (userId: string) => void
}) {
  const isOwner = group.role === 'owner'
  const owner = members.find((m) => m.role === 'owner')?.displayName ?? 'The group owner'
  const { line, setOpenKey } = useSettingLines<SettingKey>(startAt)

  return (
    // the browser's own scroll anchoring would correct for the same jump twice
    <div className="mp-rise pt-4" style={{ overflowAnchor: 'none' }}>
      {isOwner && <GroupName group={group} onGroupsChanged={onGroupsChanged} {...line('name')} />}
      <GroupMembers
        group={group}
        members={members}
        userId={userId}
        owner={owner}
        cred={cred}
        onMembersChanged={onMembersChanged}
        onOpenUser={onOpenUser}
        {...line('members')}
      />
      <GroupScoring group={group} isOwner={isOwner} owner={owner} userId={userId} rubric={rubric} onChanged={onGroupsChanged} {...line('group')} />
      {/* Normies all carry the same three rows, so there is nothing of yours to set. */}
      {group.tasteMode !== 'casual' && <MyGroupRubric rubric={rubric} {...line('you')} />}
      <GroupGamesSettings group={group} isOwner={isOwner} owner={owner} onChanged={onGroupsChanged} {...line('games')} />
      {isOwner && <GroupDiscoverySettings group={group} {...line('find')} />}
      <EndGroup group={group} userId={userId} owner={owner} onGroupsChanged={onGroupsChanged} onKeep={() => setOpenKey(null)} {...line('end')} />
    </div>
  )
}

function GroupName({ group, onGroupsChanged, ...line }: LineState & { group: GroupInfo; onGroupsChanged: () => Promise<void> }) {
  const [name, setName] = useState(group.name)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setName(group.name), [group.name])
  const next = name.trim()

  async function rename() {
    if (busy || next.length === 0 || next === group.name) return
    setBusy(true)
    setError(null)
    try {
      await renameGroup(group.id, next)
      // the rename stood, whatever the refresh does (see EndGroup)
      await onGroupsChanged().catch(() => {})
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(saidWhy(err, 'The name did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine name="Name" value={group.name} {...line}>
      <div className="bleed-x">
        <input
          type="text"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setSaved(false)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void rename()}
          aria-label="The group's name"
          className={fieldClass}
          style={{ minHeight: 60, paddingInline: 20 }}
        />
        {error && <Problem className="mt-0.5">{error}</Problem>}
        {/* a way to save shows up with something to save */}
        {(saved || busy || next !== group.name) && (
          <CtaButton disabled={saved || busy || next.length === 0} onClick={() => void rename()} className="mt-0.5">
            {busy ? 'Saving…' : saved ? 'Saved' : 'Save the name'}
          </CtaButton>
        )}
      </div>
    </SettingLine>
  )
}

/** Member: leave the group. Owner: delete it for everyone. */
function EndGroup({
  group,
  userId,
  owner,
  onGroupsChanged,
  onKeep,
  ...line
}: LineState & { group: GroupInfo; userId: string; owner: string; onGroupsChanged: () => Promise<void>; onKeep: () => void }) {
  const isOwner = group.role === 'owner'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function end() {
    setBusy(true)
    setError(null)
    try {
      if (isOwner) await deleteGroup(group.id)
      else await removeMember(group.id, userId)
    } catch (err) {
      setError(saidWhy(err, isOwner ? 'The group could not be deleted. Try again.' : 'You could not leave. Try again.'))
      setBusy(false)
      return
    }
    // The write stood. A refresh that fails after it is not a failed delete
    // (it used to be reported as one, for a group that was already gone).
    try {
      await onGroupsChanged()
      // this screen unmounts (or switches group) via the refreshed list
    } catch {
      // The list is stale, not the write. Free the buttons: the same tap
      // again deletes nothing and retries the refresh.
      setBusy(false)
      onKeep()
    }
  }

  return (
    <SettingLine danger name={isOwner ? 'Delete this group' : 'Leave this group'} {...line}>
      <Ask
        question={isOwner ? `Delete ${group.name} for everyone?` : `Leave ${group.name}?`}
        note={
          isOwner
            ? 'Every round, every Reveal and every rubric goes with it, and there is no undo. An owner cannot leave their own group, so this is the way out.'
            : `Your scores on past Reveals stay. ${owner} can add you back later.`
        }
        yes={isOwner ? `Delete ${group.name}` : `Leave ${group.name}`}
        no={isOwner ? 'Keep it' : 'Stay'}
        busy={busy}
        busyLabel={isOwner ? 'Deleting…' : 'Leaving…'}
        onYes={() => void end()}
        onNo={onKeep}
      />
      {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
    </SettingLine>
  )
}
