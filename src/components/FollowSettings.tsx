import { useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { fetchMyFollowing, setShareRatings, unfollowUser } from '../lib/api'
import type { FollowSummary, FollowedPerson } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { Avatar } from './avatars'
import { Action, Chevron, Problem, Switch } from './ui'

/**
 * Your side of follows (20261002140000): whether your solo ratings reach the
 * people who follow you (off until you say so), your own counts (nobody else
 * sees them), and who you follow.
 */
export function FollowSettings({
  summary,
  onSummary,
  onOpenUser,
}: {
  summary: FollowSummary
  onSummary: Dispatch<SetStateAction<FollowSummary | null>>
  onOpenUser: (userId: string) => void
}) {
  const [people, setPeople] = useState<FollowedPerson[] | null>(null)
  // The list could not be read. Not the same as following nobody.
  const [listFailed, setListFailed] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // People with an unfollow in flight. A second tap on the same row would
  // take them off the count twice.
  const [unfollowing, setUnfollowing] = useState<ReadonlySet<string>>(() => new Set())
  const [failed, setFailed] = useState(false)

  async function share(next: boolean) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await setShareRatings(next)
      // From what it is by now, not what it was when this was tapped: an unfollow may have landed.
      onSummary((s) => s && { ...s, shareRatings: next })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  function loadList() {
    setListFailed(false)
    void fetchMyFollowing()
      .then(setPeople)
      .catch(() => setListFailed(true))
  }

  async function unfollow(person: FollowedPerson) {
    if (unfollowing.has(person.userId)) return
    setUnfollowing((ids) => new Set(ids).add(person.userId))
    setFailed(false)
    try {
      await unfollowUser(person.userId)
      setPeople((prev) => prev?.filter((p) => p.userId !== person.userId) ?? prev)
      onSummary((s) => s && { ...s, following: Math.max(0, s.following - 1) })
    } catch {
      setFailed(true)
    } finally {
      setUnfollowing((ids) => {
        const next = new Set(ids)
        next.delete(person.userId)
        return next
      })
    }
  }

  return (
    <div>
      <div className="flex min-h-14 items-center justify-between gap-5">
        <span className="t-row">Show my followers what I rate</span>
        <Switch checked={summary.shareRatings} disabled={busy} onChange={(next) => void share(next)} label="Show my followers what I rate" />
      </div>
      <p className="t-body mt-1 text-muted">
        They see what you score on your own, and your number, including what you scored before. What you score with a
        group is never shown.
      </p>
      <p className="t-body mt-4">
        {summary.followers === 0 ? 'Nobody follows' : summary.followers === 1 ? '1 person follows' : `${summary.followers} people follow`} you
        {summary.followers === 0 ? ' yet' : ''}, and you follow {summary.following === 0 ? 'nobody' : summary.following}. Only you see that.
      </p>
      {failed && <Problem className="bleed-x mt-3">That did not go through. Try again.</Problem>}
      {summary.following > 0 && (
        <Action
          expanded={listOpen}
          icon={<Chevron open={listOpen} />}
          onClick={() => {
            setListOpen(!listOpen)
            if (!listOpen && people === null) loadList()
          }}
        >
          Who you follow
        </Action>
      )}
      {listOpen &&
        (people === null ? (
          listFailed ? (
            <Problem className="bleed-x" onRetry={loadList}>
              The list could not load.
            </Problem>
          ) : (
            <p role="status" className="t-body text-muted">
              One moment…
            </p>
          )
        ) : (
          <ul className="bleed-x">
            {people.map((p) => (
              <li key={p.userId} className="flex items-center pr-5">
                <button
                  type="button"
                  onClick={() => onOpenUser(p.userId)}
                  className="mp-row flex min-h-16 min-w-0 flex-1 items-center gap-3.5 py-1.5 pl-5 pr-3 text-left"
                >
                  <Avatar avatarKey={p.avatarKey} displayName={p.displayName} color={colorForUser(p.userId)} size={44} />
                  <span className="min-w-0">
                    <span className="t-row block break-words">{p.displayName}</span>
                    <span className="t-small block text-muted">{p.sharesRatings ? 'Shows what they rate' : 'Keeps ratings private'}</span>
                  </span>
                </button>
                <button type="button" disabled={unfollowing.has(p.userId)} onClick={() => void unfollow(p)} className="mp-chip shrink-0">
                  Unfollow
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}
