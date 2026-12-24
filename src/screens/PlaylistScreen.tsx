import { useEffect, useState } from 'react'
import { deletePlaylist, duplicatePlaylist, fetchPlaylist, removeTitleFromPlaylist, updatePlaylist } from '../lib/api'
import type { GroupInfo, PlaylistDetail } from '../lib/api'
import { useGround } from '../lib/ground'
import type { OpenTitle } from '../lib/urlState'
import { Ask } from '../components/Ask'
import { FitTitle } from '../components/FitTitle'
import { LoadingCards } from '../components/Moments'
import { PosterGrid } from '../components/PosterGrid'
import { SettingLine } from '../components/SettingLine'
import { Sticker } from '../components/Sticker'
import { Action, BackButton, Chevron, CtaButton, GroupMark, Problem, SettingsButton, Switch, fieldClass } from '../components/ui'
import { useSettingLines } from '../hooks/useSettingLines'

interface PlaylistScreenProps {
  playlistId: string
  userId: string
  /** Your groups: somewhere a copy can go. */
  groups: GroupInfo[]
  onOpenTitle: OpenTitle
  /** Open the owner's page (shown on lists that aren't yours). */
  onOpenUser: (userId: string) => void
  /** Open another list (the freshly saved copy). */
  onOpenPlaylist: (playlistId: string) => void
  onBack: () => void
  /** The list was deleted; pop this view. */
  onDeleted: () => void
  /** Go looking for titles (an empty list of yours offers this). */
  onFindTitles: () => void
}

type Line = 'name' | 'copy' | 'delete'

/**
 * One list, in the colour of the film on top of it: your own (rename it, show
 * it, take films off, delete it), a group's (everyone in it adds and removes)
 * or someone's public one. Any list you can see can be copied, which is how
 * lists travel between people and groups.
 */
export function PlaylistScreen({
  playlistId,
  userId,
  groups,
  onOpenTitle,
  onOpenUser,
  onOpenPlaylist,
  onBack,
  onDeleted,
  onFindTitles,
}: PlaylistScreenProps) {
  const [detail, setDetail] = useState<PlaylistDetail | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState(false)
  const [removeFailed, setRemoveFailed] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  // Settled as the list loads: taking its first film off must not change the
  // colour of the page under your thumb.
  const [cover, setCover] = useState<string | null | undefined>(undefined)
  const { line, setOpenKey } = useSettingLines<Line>()
  useGround(cover)

  useEffect(() => {
    let cancelled = false
    setDetail(undefined)
    setFailed(false)
    setEditing(false)
    setCopyOpen(false)
    fetchPlaylist(playlistId)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        setCover(d?.items.find((i) => i.posterPath)?.posterPath)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [playlistId, retry])

  const mine = detail != null && detail.ownerId === userId
  // A group's list: seeing one means being in the group (RLS), and everyone in
  // it curates the titles. Its name and its end stay with whoever made it.
  const canCurate = mine || (detail != null && detail.groupId !== null)

  async function remove(titleId: string) {
    if (!detail) return
    setRemoveFailed(false)
    try {
      await removeTitleFromPlaylist(detail.id, titleId)
      // Two quick removes each closed over the same `detail`, so the second
      // one put the first title back. Filter the list that is current.
      setDetail((d) => (d ? { ...d, items: d.items.filter((i) => i.titleId !== titleId) } : d))
    } catch {
      setRemoveFailed(true)
    }
  }

  return (
    <div className="px-5 pb-12">
      <header className="pt-safe flex min-h-11 items-center justify-between gap-3">
        <BackButton onClick={onBack} />
        {canCurate && (
          <SettingsButton
            label="Edit"
            open={editing}
            onClick={() => {
              setEditing(!editing)
              setOpenKey(null)
              setCopyOpen(false)
              setRemoveFailed(false)
            }}
          />
        )}
      </header>

      {failed ? (
        <Problem className="bleed-x mt-4" onRetry={() => setRetry((n) => n + 1)}>
          This list could not load.
        </Problem>
      ) : detail === undefined ? (
        <LoadingCards />
      ) : detail === null ? (
        <>
          <h1 className="t-h1 mt-2">This list is private, or gone.</h1>
          <p className="t-body mt-2 text-muted">Whoever made it can say which.</p>
        </>
      ) : (
        <div className="mp-rise">
          <FitTitle maxSize={104} maxHeight={190} className="mt-3">
            {detail.name}
          </FitTitle>
          <p className="t-body mt-5">
            {detail.description && <span className="block">{detail.description}</span>}
            {detail.items.length} {detail.items.length === 1 ? 'title' : 'titles'}
            {detail.groupId
              ? ` for ${detail.groupName ?? 'the group'}. Everyone in it can add and remove.`
              : mine
                ? detail.isPublic
                  ? ', on your page.'
                  : ', just for you.'
                : '.'}
          </p>

          {!canCurate && (
            <div className="mt-3">
              <Action onClick={() => onOpenUser(detail.ownerId)}>By {detail.ownerName}</Action>
              <Action expanded={copyOpen} icon={<Chevron open={copyOpen} />} onClick={() => setCopyOpen(!copyOpen)}>
                Save a copy
              </Action>
              {copyOpen && <CopyTo playlistId={detail.id} userId={userId} groups={groups} onCopied={onOpenPlaylist} />}
            </div>
          )}

          {editing && (
            // see useSettingLines
            <div className="mp-rise pt-4" style={{ overflowAnchor: 'none' }}>
              {mine && (
                <SettingLine name="Name" value={detail.name} {...line('name')}>
                  <Rename
                    detail={detail}
                    // Patch what is on screen now, not the copy this closed
                    // over: a title removed meanwhile must stay removed.
                    onRenamed={(name) => setDetail((d) => (d ? { ...d, name } : d))}
                  />
                </SettingLine>
              )}
              {mine && !detail.groupId && (
                <OnYourPage detail={detail} onChanged={(isPublic) => setDetail((d) => (d ? { ...d, isPublic } : d))} />
              )}
              <SettingLine name="Save a copy" {...line('copy')}>
                <CopyTo playlistId={detail.id} userId={userId} groups={groups} onCopied={onOpenPlaylist} />
              </SettingLine>
              {mine && (
                <SettingLine danger name="Delete this list" {...line('delete')}>
                  <Delete detail={detail} onDeleted={onDeleted} onKeep={() => setOpenKey(null)} />
                </SettingLine>
              )}
            </div>
          )}

          <div className="mt-6">
            {removeFailed && <Problem className="bleed-x mb-0.5">That one did not come off. Try again.</Problem>}
            {detail.items.length > 0 ? (
              <PosterGrid items={detail.items} onOpenTitle={onOpenTitle} onRemove={editing ? (titleId) => void remove(titleId) : undefined} />
            ) : (
              <>
                <Sticker name="popcorn" className="mb-4 h-32" />
                <h2 className="t-h2">Nothing on it yet</h2>
                {canCurate && (
                  <>
                    <p className="t-body mb-4 mt-1.5 text-muted">Open any film or show and add it from there.</p>
                    <CtaButton bleed arrow onClick={onFindTitles}>
                      Find a film
                    </CtaButton>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Rename({ detail, onRenamed }: { detail: PlaylistDetail; onRenamed: (name: string) => void }) {
  const [draft, setDraft] = useState(detail.name)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [failed, setFailed] = useState(false)
  const next = draft.trim()

  async function save() {
    if (busy || next.length === 0 || next === detail.name) return
    setBusy(true)
    setFailed(false)
    try {
      await updatePlaylist(detail.id, { name: next })
      onRenamed(next)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="bleed-x flex flex-col gap-0.5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <input
        type="text"
        maxLength={80}
        aria-label="List name"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          setSaved(false)
        }}
        className={fieldClass}
        style={{ minHeight: 60, paddingInline: 20 }}
      />
      {failed && <Problem>The name did not save. Try again.</Problem>}
      {/* a way to save shows up with something to save */}
      {(saved || busy || next !== detail.name) && (
        <CtaButton type="submit" disabled={saved || busy || next.length === 0}>
          {busy ? 'Saving…' : saved ? 'Saved' : 'Save the name'}
        </CtaButton>
      )}
    </form>
  )
}

/** One switch, so it needs no line to open: the row says the state and flips it. */
function OnYourPage({ detail, onChanged }: { detail: PlaylistDetail; onChanged: (isPublic: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function flip(isPublic: boolean) {
    setBusy(true)
    setFailed(false)
    try {
      await updatePlaylist(detail.id, { isPublic })
      onChanged(isPublic)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex min-h-16 items-center justify-between gap-5 py-2.5">
        <span className="min-w-0">
          <span className="t-h3 block">On your page</span>
          <span className="t-small block text-muted">{detail.isPublic ? 'Anyone who opens your page sees it.' : 'Only you see it.'}</span>
        </span>
        <Switch checked={detail.isPublic} disabled={busy} onChange={(next) => void flip(next)} label="Show this list on your page" />
      </div>
      {failed && <Problem className="bleed-x">That did not change. Try again.</Problem>}
    </div>
  )
}

/** Where a copy goes: your own lists, or one of your groups. Lands on the copy. */
function CopyTo({
  playlistId,
  userId,
  groups,
  onCopied,
}: {
  playlistId: string
  userId: string
  groups: GroupInfo[]
  onCopied: (playlistId: string) => void
}) {
  // A group id, or null for your own lists; undefined while idle. Only the row
  // that was tapped reads busy.
  const [copyingTo, setCopyingTo] = useState<string | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const busy = copyingTo !== undefined

  async function copy(groupId: string | null) {
    if (busy) return
    setCopyingTo(groupId)
    setFailed(false)
    try {
      onCopied(await duplicatePlaylist(playlistId, userId, groupId))
    } catch {
      setFailed(true)
    } finally {
      setCopyingTo(undefined)
    }
  }

  return (
    <div className="mp-rise bleed-x flex flex-col gap-0.5">
      {failed && <Problem>The copy could not be made. Try again.</Problem>}
      <button type="button" disabled={busy} onClick={() => void copy(null)} className="mp-row flex min-h-16 w-full items-center bg-surface px-5 text-left">
        <span className="t-row">{copyingTo === null ? 'Copying…' : 'To your own lists'}</span>
      </button>
      {groups.map((g) => (
        <button
          key={g.id}
          type="button"
          disabled={busy}
          onClick={() => void copy(g.id)}
          className="mp-row flex min-h-16 w-full items-center gap-4 bg-surface pr-5 text-left"
        >
          <GroupMark groupId={g.id} name={g.name} size={64} />
          <span className="t-row min-w-0 flex-1 break-words">{copyingTo === g.id ? 'Copying…' : `To ${g.name}`}</span>
        </button>
      ))}
    </div>
  )
}

function Delete({ detail, onDeleted, onKeep }: { detail: PlaylistDetail; onDeleted: () => void; onKeep: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    setBusy(true)
    setFailed(false)
    try {
      await deletePlaylist(detail.id)
      onDeleted()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <div>
      <Ask
        question={`Delete “${detail.name}”?`}
        note={detail.groupId ? 'It goes for everyone in the group. What you scored stays.' : 'Only the list goes. What you scored and saved stays.'}
        yes="Delete the list"
        no="Keep it"
        busy={busy}
        busyLabel="Deleting…"
        onYes={() => void remove()}
        onNo={onKeep}
      />
      {failed && <Problem className="bleed-x mt-0.5">The list could not be deleted. Try again.</Problem>}
    </div>
  )
}
