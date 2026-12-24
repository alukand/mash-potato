import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchMembers } from '../lib/api'
import type { GroupInfo, MemberInfo } from '../lib/api'
import type { OpenTitle } from '../lib/urlState'
import { SessionPanel } from '../components/SessionPanel'
import { Sticker } from '../components/Sticker'
import { CtaButton } from '../components/ui'

interface NightScreenProps {
  group: GroupInfo
  sessionId: string
  userId: string
  /** The app's copy of this group's members, if it has one: no blank first paint. */
  knownMembers: MemberInfo[]
  refreshTick: number
  onBack: () => void
  onOpenTitle: OpenTitle
  /** "Start the next round": the group's page, with the picker open. */
  onStartNext: () => void
  /** "Rate it again" made a new round: this page becomes that night. */
  onReplaceNight: (sessionId: string) => void
}

/**
 * One film night, on a page of its own: the blind card while the round is open,
 * the Reveal once it is not. Every door to a night opens this (Home, the group,
 * the log, the history, a title's verdicts), so Back always leaves the night
 * and lands where you came from.
 */
export function NightScreen({
  group,
  sessionId,
  userId,
  knownMembers,
  refreshTick,
  onBack,
  onOpenTitle,
  onStartNext,
  onReplaceNight,
}: NightScreenProps) {
  // The app holds the ACTIVE group's members; a night can belong to another.
  const [members, setMembers] = useState<MemberInfo[]>(knownMembers)
  const seq = useRef(0)
  // Without the names a sealed card cannot say who it is waiting for, and the
  // Reveal never comes up. So a dropped read is asked again until it answers.
  const loadMembers = useCallback(() => {
    const mine = ++seq.current
    const ask = (tries: number) => {
      fetchMembers(group.id)
        .then((list) => mine === seq.current && setMembers(list))
        .catch(() => {
          if (mine === seq.current) setTimeout(() => mine === seq.current && ask(tries + 1), 1500 * Math.min(tries, 4))
        })
    }
    ask(1)
  }, [group.id])
  useEffect(() => {
    loadMembers()
    return () => {
      seq.current += 1
    }
  }, [loadMembers, refreshTick])

  return (
    <div className="px-5">
      <SessionPanel
        key={sessionId}
        group={group}
        members={members}
        userId={userId}
        viewSessionId={sessionId}
        refreshTick={refreshTick}
        onRosterStale={loadMembers}
        onBack={onBack}
        onOpenTitle={onOpenTitle}
        startRound={
          <>
            <Sticker name="skeptical" className="mb-5 h-32" />
            <h1 className="t-h1">This round was called off.</h1>
            <p className="t-body mt-3 text-muted">Nothing was scored or saved.</p>
            {/* The host got here from "Wrong film?", so the right one is next. */}
            <CtaButton bleed arrow onClick={onStartNext} className="mt-7">
              Pick another film
            </CtaButton>
          </>
        }
        onStartNext={onStartNext}
        onRerated={onReplaceNight}
        onDiscuss={(tmdbId, mediaType, seed, part) =>
          onOpenTitle(tmdbId, mediaType, { part, discuss: { groupId: group.id, seed } })
        }
      />
    </div>
  )
}
