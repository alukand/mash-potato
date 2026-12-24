import { useCallback, useEffect, useState } from 'react'
import { Ask } from '../components/Ask'
import { Chip, CtaButton, PageHead, Problem, fieldClass } from '../components/ui'
import {
  fetchAmModerator,
  fetchModerationLog,
  fetchModerationQueue,
  resolveReport,
  setUserBanned,
} from '../lib/api'
import type { ModerationAction, ModerationItem, ModerationKind } from '../lib/api'

/**
 * The report queue.
 *
 * App Store guideline 1.2 asks you to attest that reported content is acted on
 * within 24 hours. Reporting, blocking and the wordlist have shipped since
 * 2026-07-14, but nothing could ACT on a report — triage meant hand-writing
 * UPDATEs, which is not a promise anyone can keep on a Sunday.
 *
 * The gate is NOT this screen. Every RPC behind it checks `is_moderator()`
 * server-side; hiding the door is a courtesy, and typing /moderation gets a
 * non-moderator nothing but a polite refusal.
 */

const HOUR = 60 * 60 * 1000

/** What the queue calls each kind of reported content. */
const KIND_LABEL: Record<ModerationKind, string> = {
  comment: 'Comment',
  message: 'Message',
  take: 'Take',
  argument: 'Fight argument',
}
const SLA_HOURS = 24

/** How long this has been waiting, and whether the 24-hour clock has run out. */
function age(firstReported: string): { label: string; overdue: boolean } {
  const ms = Date.now() - new Date(firstReported).getTime()
  const hours = Math.floor(ms / HOUR)
  if (hours < 1) return { label: 'Just now', overdue: false }
  if (hours < SLA_HOURS) return { label: `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`, overdue: false }
  const days = Math.floor(hours / SLA_HOURS)
  return { label: `${days} ${days === 1 ? 'day' : 'days'} ago`, overdue: true }
}

/** Whether an unban recorded after this ban has already lifted it. */
function alreadyLifted(ban: ModerationAction, log: ModerationAction[]): boolean {
  const at = Date.parse(ban.createdAt)
  return log.some(
    (e) =>
      e.action === 'unban' &&
      e.targetUserId === ban.targetUserId &&
      Date.parse(e.createdAt) > at,
  )
}

/** One piece of reported content, with everything needed to judge it. */
function QueueCard({
  item,
  busy,
  onResolve,
}: {
  item: ModerationItem
  busy: boolean
  onResolve: (action: 'dismiss' | 'remove' | 'ban', note: string) => void
}) {
  const [note, setNote] = useState('')
  // Banning is the one action that reaches past this content to the person,
  // so it asks twice. The other two are reversible enough not to.
  const [confirmingBan, setConfirmingBan] = useState(false)
  const { label, overdue } = age(item.firstReported)

  return (
    <li className="bg-surface pt-5">
      <div className="px-5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="t-h3 min-w-0 break-words">
            {KIND_LABEL[item.kind]} by {item.authorName}
          </h2>
          <span className={`t-small shrink-0 ${overdue ? 'font-bold text-alert' : 'text-muted'}`}>{overdue ? `Overdue, ${label}` : label}</span>
        </div>
        <p className="t-small mt-1 text-muted">
          {item.reportCount} {item.reportCount === 1 ? 'report' : 'reports'}
          {item.reasons.length > 0 && `: ${[...new Set(item.reasons)].join(', ')}`}.{item.alreadyHidden && ' Hidden automatically.'}
          {item.authorBanned && ' This person is already banned.'}
        </p>
        {/* The reported words, verbatim: a judgement call needs the thing
            itself, not a summary of it. */}
        <blockquote className="t-body mt-4 whitespace-pre-wrap break-words" style={{ fontSize: 20 }}>
          {item.body || <span className="text-muted">Nothing was written.</span>}
        </blockquote>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        aria-label="Note for the record"
        placeholder="Note for the record, if it needs one"
        className={`mt-5 ${fieldClass}`}
        style={{ paddingInline: 20, background: 'var(--color-surface-2)' }}
      />
      {confirmingBan ? (
        <div className="p-5 pb-0">
          <Ask
            question={`Ban ${item.authorName}?`}
            note={`This removes the ${KIND_LABEL[item.kind].toLowerCase()} above and stops them posting anywhere.`}
            yes="Ban them"
            no="Keep them"
            busy={busy}
            onYes={() => onResolve('ban', note)}
            onNo={() => setConfirmingBan(false)}
          />
        </div>
      ) : (
        <div className="mt-0.5 flex gap-0.5">
          <CtaButton disabled={busy} onClick={() => onResolve('dismiss', note)} className="!text-[19px]">
            {/* Three reports auto-hide a comment, so dismissing has to put it
                back — otherwise brigading is a permanent mute. */}
            {item.alreadyHidden ? 'Put it back' : 'Leave it up'}
          </CtaButton>
          <CtaButton tone="danger" disabled={busy} onClick={() => onResolve('remove', note)} className="!text-[19px]">
            Remove
          </CtaButton>
          <CtaButton tone="danger" disabled={busy} onClick={() => setConfirmingBan(true)} className="!text-[19px]">
            Ban
          </CtaButton>
        </div>
      )}
    </li>
  )
}

function LogRow({
  entry,
  lifted,
  busy,
  onUnban,
}: {
  entry: ModerationAction
  /** A later unban already undid this ban, so there is nothing left to lift. */
  lifted: boolean
  busy: boolean
  onUnban: () => void
}) {
  // Lifting a ban writes a permanent record like any other action, so it
  // asks twice too.
  const [confirmingLift, setConfirmingLift] = useState(false)
  const target = entry.targetName ?? 'someone'
  const what =
    entry.action === 'dismiss'
      ? `left up a ${entry.targetKind} by ${target}`
      : entry.action === 'remove'
        ? `removed a ${entry.targetKind} by ${target}`
        : entry.action === 'ban'
          ? `banned ${target}`
          : `lifted the ban on ${target}`

  return (
    <li className="py-3.5">
      <p className="t-row break-words">
        {entry.moderatorName} {what}
      </p>
      {entry.note && <p className="t-body mt-1 break-words">“{entry.note}”</p>}
      <div className="flex items-center justify-between gap-4">
        <span className="t-small text-muted">{new Date(entry.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
        {/* A ban with no visible way back is a ban nobody reviews — and
            banning from the QUEUE records the content as target_kind, so
            keying this on 'user' hid it from the common path entirely. Key
            it on the affected PERSON instead. Once a later unban has lifted
            it the button goes: another tap would only write the same
            permanent record again. */}
        {entry.action === 'ban' && entry.targetUserId && !lifted && !confirmingLift && (
          <button type="button" onClick={() => setConfirmingLift(true)} className="t-row min-h-11 shrink-0 active:opacity-60">
            Lift the ban
          </button>
        )}
      </div>
      {confirmingLift && !lifted && (
        <div className="mt-3">
          <Ask
            question={`Let ${target} back in?`}
            note="They can post again at once. What was removed stays removed."
            yes="Lift the ban"
            no="Keep it"
            tone="main"
            busy={busy}
            onYes={onUnban}
            onNo={() => setConfirmingLift(false)}
          />
        </div>
      )}
    </li>
  )
}

export default function ModerationScreen({ onBack }: { onBack: () => void }) {
  const [allowed, setAllowed] = useState<boolean | undefined>(undefined)
  const [queue, setQueue] = useState<ModerationItem[] | undefined>(undefined)
  const [log, setLog] = useState<ModerationAction[]>([])
  const [pane, setPane] = useState<'queue' | 'log'>('queue')
  // A set, not one id: several rows can be in flight at once, and a single id
  // re-enabled one row the moment another started or finished.
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)
  // A load that failed is not an answer about who is asking. It keeps its own
  // flag, so a moderator who opens this offline gets a retry, not the refusal.
  const [loadFailed, setLoadFailed] = useState(false)

  function markBusy(id: string, on: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const load = useCallback(async () => {
    setError(null)
    setLoadFailed(false)
    try {
      const mod = await fetchAmModerator()
      setAllowed(mod)
      if (!mod) return
      const [q, l] = await Promise.all([fetchModerationQueue(), fetchModerationLog()])
      setQueue(q)
      setLog(l)
    } catch {
      setError('The reports could not load.')
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function act(item: ModerationItem, action: 'dismiss' | 'remove' | 'ban', note: string) {
    if (busyIds.has(item.contentId)) return
    markBusy(item.contentId, true)
    setError(null)
    try {
      await resolveReport(item.kind, item.contentId, action, note)
      // Refetch rather than splice: resolving closes every report row for that
      // content, and a ban changes rows this one never touched.
      const [q, l] = await Promise.all([fetchModerationQueue(), fetchModerationLog()])
      setQueue(q)
      setLog(l)
    } catch {
      setError('That did not go through. Try again.')
    } finally {
      markBusy(item.contentId, false)
    }
  }

  async function unban(userId: string) {
    if (busyIds.has(userId)) return
    markBusy(userId, true)
    setError(null)
    try {
      await setUserBanned(userId, false, 'lifted from the log')
      setLog(await fetchModerationLog())
    } catch {
      setError('That did not go through. Try again.')
    } finally {
      markBusy(userId, false)
    }
  }

  const overdue = (queue ?? []).filter((i) => age(i.firstReported).overdue).length

  return (
    <div className="px-5 pb-12">
      <PageHead onBack={onBack}>Reports</PageHead>

      {error && (
        <Problem className="bleed-x mb-5" onRetry={loadFailed ? () => void load() : undefined}>
          {error}
        </Problem>
      )}

      {allowed === undefined && !loadFailed && (
        <p role="status" className="t-body text-muted">
          One moment…
        </p>
      )}

      {allowed === false && <p className="t-body">This page is for moderators.</p>}

      {allowed && !loadFailed && (
        <>
          <div className="mb-6 flex gap-2">
            <Chip on={pane === 'queue'} onClick={() => setPane('queue')}>
              {queue?.length ? `Waiting, ${queue.length}` : 'Waiting'}
            </Chip>
            <Chip on={pane === 'log'} onClick={() => setPane('log')}>
              What was done
            </Chip>
          </div>

          {pane === 'queue' && (
            <>
              {/* The SLA is the whole reason this screen exists, so it is stated
                  rather than left to be inferred from timestamps. */}
              {overdue > 0 && (
                <Problem className="bleed-x mb-0.5">
                  {overdue} {overdue === 1 ? 'report has' : 'reports have'} waited more than 24 hours.
                </Problem>
              )}
              {queue === undefined && (
                <p role="status" className="t-body text-muted">
                  Reading them…
                </p>
              )}
              {queue?.length === 0 && <p className="t-body">Nothing is waiting. Whatever somebody reports lands here.</p>}
              <ul className="bleed-x flex flex-col gap-3">
                {(queue ?? []).map((item) => (
                  <QueueCard
                    key={`${item.kind}:${item.contentId}`}
                    item={item}
                    busy={busyIds.has(item.contentId)}
                    onResolve={(action, note) => void act(item, action, note)}
                  />
                ))}
              </ul>
            </>
          )}

          {pane === 'log' && (
            <>
              {log.length === 0 ? (
                <p className="t-body">Nothing yet.</p>
              ) : (
                <ul>
                  {log.map((entry, i) => (
                    <LogRow
                      key={`${entry.createdAt}:${i}`}
                      entry={entry}
                      lifted={alreadyLifted(entry, log)}
                      busy={entry.targetUserId !== null && busyIds.has(entry.targetUserId)}
                      onUnban={() => entry.targetUserId && void unban(entry.targetUserId)}
                    />
                  ))}
                </ul>
              )}
              <p className="t-small mt-4 text-muted">
                Every action is kept for good. Nobody can edit or delete one, including whoever took it.
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}
