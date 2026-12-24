import { useCallback, useEffect, useRef, useState } from 'react'
import { onSessionChange } from '../lib/api'
import type { GroupInfo, SessionInfo } from '../lib/api'
import { liveRound, loadPulse } from '../lib/pulse'
import type { GroupPulse } from '../lib/pulse'
import { LoadingCards } from './Moments'
import { NightStrip } from './NightStrip'
import { RoundHero } from './RoundHero'
import { StartRound } from './StartRound'
import { Sticker } from './Sticker'
import { Action, CloseIcon, CtaButton, Problem } from './ui'

interface GroupRoundProps {
  group: GroupInfo
  userId: string
  onOpenNight: (groupId: string, sessionId: string) => void
  /** A round started or revealed while this was on screen: the log is behind. */
  onRoundChanged: () => void
  /**
   * The round that is on, or null for none. Called with every answer, so pass
   * something stable. The rest of the page makes room for it.
   */
  onLive: (live: SessionInfo | null) => void
  /** The next film is settled further down, so starting another is the other way. */
  quiet?: boolean
  /** "Start the next round" was tapped on a night: arrive with the picker open. */
  startOnMount?: boolean
  onStartShown?: () => void
  refreshTick?: number
}

/**
 * Where the group is right now: the live round, or the last night with the way
 * to the next one. The night itself is a page of its own.
 */
export function GroupRound({
  group,
  userId,
  onOpenNight,
  onRoundChanged,
  onLive,
  quiet = false,
  startOnMount = false,
  onStartShown,
  refreshTick,
}: GroupRoundProps) {
  const [pulse, setPulse] = useState<GroupPulse | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [startOpen, setStartOpen] = useState(startOnMount)
  const startRef = useRef<HTMLDivElement | null>(null)
  const seq = useRef(0)
  const seen = useRef<string | null>(null)
  const changed = useRef(onRoundChanged)
  useEffect(() => {
    changed.current = onRoundChanged
  }, [onRoundChanged])

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = await loadPulse(group)
      if (mine !== seq.current) return
      const key = next.live ? `live:${next.live.id}` : (next.night?.session.id ?? 'none')
      if (seen.current !== null && seen.current !== key) changed.current()
      seen.current = key
      setPulse(next)
      setFailed(false)
      onLive(next.live)
    } catch {
      if (mine !== seq.current) return
      // a failed refresh keeps the card that is already up
      setFailed(true)
      if (seen.current === null) onLive(null)
    }
  }, [group, onLive])

  useEffect(() => {
    void load()
    const unsubscribe = onSessionChange(group.id, () => void load())
    return () => {
      seq.current += 1
      unsubscribe()
    }
  }, [load, group.id, refreshTick])

  // The hand-off is spent once shown; coming Back here must not reopen it.
  useEffect(() => {
    if (startOnMount) {
      setStartOpen(true)
      onStartShown?.()
    }
  }, [startOnMount, onStartShown])

  // The picker opens under the button: bring it up with the cursor in it.
  const ready = pulse !== undefined
  useEffect(() => {
    if (!startOpen || !ready) return
    const el = startRef.current
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el?.querySelector<HTMLInputElement>('input[type="text"]')?.focus({ preventScroll: true })
  }, [startOpen, ready])

  if (pulse === undefined) {
    return failed ? (
      <Problem
        className="bleed-x"
        onRetry={() => {
          setFailed(false)
          void load()
        }}
      >
        Could not load this group's round.
      </Problem>
    ) : (
      <LoadingCards label="Getting your round ready…" />
    )
  }

  const live = liveRound(pulse, userId)
  if (live) {
    return (
      <RoundHero
        round={live}
        userId={userId}
        showGroup={false}
        onOpen={() => onOpenNight(group.id, live.session.id)}
        onAnswered={load}
      />
    )
  }

  const { night } = pulse
  return (
    <div>
      {night && (
        <div className="bleed-x mb-0.5">
          <NightStrip
            session={night.session}
            mashed={night.mashed}
            headline={night.headline}
            onOpen={() => onOpenNight(group.id, night.session.id)}
          />
        </div>
      )}
      {!night && !startOpen && (
        // A new group has nothing to show for itself, so this says what a
        // round is. The next time it matters there is a night here instead.
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 pb-5">
            <h2 className="t-h2">No nights yet</h2>
            <p className="t-body mt-2 text-muted">
              Pick something you have all seen. You each score it blind, then find out who agreed.
            </p>
          </div>
          <Sticker name="popcorn" className="mb-4 h-28" />
        </div>
      )}
      {startOpen ? (
        <div ref={startRef} className={`scroll-mt-4 ${night ? 'pt-8' : ''}`}>
          <StartRound group={group} userId={userId} onOpenNight={onOpenNight} />
          <Action icon={<CloseIcon />} onClick={() => setStartOpen(false)}>
            Not now
          </Action>
        </div>
      ) : (
        <CtaButton bleed arrow tone={quiet ? 'quiet' : 'main'} onClick={() => setStartOpen(true)}>
          {night ? 'Start the next round' : 'Start a round'}
        </CtaButton>
      )}
    </div>
  )
}
