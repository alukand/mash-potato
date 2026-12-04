import { useEffect, useState } from 'react'
import {
  deletePlaylist,
  duplicatePlaylist,
  fetchPlaylist,
  removeTitleFromPlaylist,
  updatePlaylist,
} from '../lib/api'
import type { GroupInfo, PlaylistDetail } from '../lib/api'
import { PosterGrid } from '../components/PosterGrid'
import { GroupMark, fieldClassSm } from '../components/ui'

interface PlaylistScreenProps {
  playlistId: string
  userId: string
  /** Your groups: destinations for Save a copy. */
  groups: GroupInfo[]
  onOpenTitle: (tmdbId: number, mediaType: 'movie' | 'tv') => void
  /** Open the owner's public profile (shown on lists that aren't yours). */
  onOpenUser: (userId: string) => void
  /** Open another playlist (the freshly saved copy). */
  onOpenPlaylist: (playlistId: string) => void
  onBack: () => void
  /** The playlist was deleted; pop this view. */
  onDeleted: () => void
  /** Go looking for titles (an empty list of yours offers this). */
  onFindTitles?: () => void
}

// Which control a failure belongs to, so its message prints beside it.
type ErrorPlace = 'load' | 'name' | 'visibility' | 'copy' | 'remove' | 'delete'

// One playlist: your own (rename, visibility, manage items, delete) or
// someone's public one (browse only). Any list you can see can be saved as
// a copy — that is how lists travel between people and groups. Lives on the
// App view-stack.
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
  const [manage, setManage] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ at: ErrorPlace; message: string } | null>(null)
  // Save a copy: open picker -> pick personal or a group -> land on the copy.
  const [copyOpen, setCopyOpen] = useState(false)
  // Where a copy in flight is headed: a group id, or null for your own
  // playlists; undefined while idle. Only the chip that was tapped reads busy.
  const [copyingTo, setCopyingTo] = useState<string | null | undefined>(undefined)
  const copying = copyingTo !== undefined

  async function handleCopy(groupId: string | null) {
    if (copying) return
    setCopyingTo(groupId)
    setError(null)
    try {
      const newId = await duplicatePlaylist(playlistId, userId, groupId)
      setCopyOpen(false)
      onOpenPlaylist(newId)
    } catch (err) {
      setError({
        at: 'copy',
        message: err instanceof Error ? err.message : 'Could not save a copy',
      })
    } finally {
      setCopyingTo(undefined)
    }
  }

  useEffect(() => {
    let cancelled = false
    setDetail(undefined)
    setManage(false)
    setRenaming(false)
    setConfirmDelete(false)
    fetchPlaylist(playlistId)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        setNameDraft(d?.name ?? '')
      })
      .catch((err) => {
        if (cancelled) return
        setDetail(null)
        setError({
          at: 'load',
          message: err instanceof Error ? err.message : 'Could not load this playlist',
        })
      })
    return () => {
      cancelled = true
    }
  }, [playlistId])

  const mine = detail != null && detail.ownerId === userId
  // Group watchlists: seeing one means being in the group (RLS), and every
  // member curates the titles. Rename/visibility/delete stay with the creator.
  const canCurate = mine || (detail != null && detail.groupId !== null)
  // Any list you can see can be copied. On your own that is the rare intent,
  // so the control waits inside Manage instead of leading the page.
  const showCopy = !mine || manage

  async function handleRename() {
    if (!detail) return
    const name = nameDraft.trim()
    if (name.length === 0 || name === detail.name) {
      setRenaming(false)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updatePlaylist(detail.id, { name })
      // Patch what is on screen now, not the copy this handler closed over:
      // a title removed meanwhile must stay removed.
      setDetail((d) => (d ? { ...d, name } : d))
      setRenaming(false)
    } catch (err) {
      setError({
        at: 'name',
        message: err instanceof Error ? err.message : 'Could not rename the playlist',
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleVisibility() {
    if (!detail) return
    const isPublic = !detail.isPublic
    setBusy(true)
    setError(null)
    try {
      await updatePlaylist(detail.id, { isPublic })
      setDetail((d) => (d ? { ...d, isPublic } : d))
    } catch (err) {
      setError({
        at: 'visibility',
        message: err instanceof Error ? err.message : 'Could not change visibility',
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove(titleId: string) {
    if (!detail) return
    setError(null)
    try {
      await removeTitleFromPlaylist(detail.id, titleId)
      // Two quick removes each closed over the same `detail`, so the second
      // one put the first title back. Filter the list that is current.
      setDetail((d) => (d ? { ...d, items: d.items.filter((i) => i.titleId !== titleId) } : d))
    } catch (err) {
      setError({
        at: 'remove',
        message: err instanceof Error ? err.message : 'Could not remove that title',
      })
    }
  }

  async function handleDelete() {
    if (!detail) return
    setBusy(true)
    setError(null)
    try {
      await deletePlaylist(detail.id)
      onDeleted()
    } catch (err) {
      setError({
        at: 'delete',
        message: err instanceof Error ? err.message : 'Could not delete the playlist',
      })
      setBusy(false)
    }
  }

  // A failure prints beside the control that caused it. One slot above the
  // grid left remove and delete failing out of sight further down the page.
  function alertAt(at: ErrorPlace, spacing: string) {
    if (error?.at !== at) return null
    return (
      <p role="alert" className={`${spacing} text-[13px] leading-snug text-coral`}>
        {error.message}
      </p>
    )
  }

  return (
    <div className="px-5 pt-safe">
      <header className="mp-rise mb-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="grid h-11 w-11 place-items-center rounded-full border border-line/60 text-text transition-colors hover:text-teal"
          aria-label="Back"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m15 5-7 7 7 7" />
          </svg>
        </button>
        {canCurate && (
          <button
            type="button"
            onClick={() => {
              setManage((m) => !m)
              setConfirmDelete(false)
              // On your own list the copy picker lives inside Manage.
              if (mine) setCopyOpen(false)
              setError(null)
            }}
            className={`min-h-11 rounded-full border px-4 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition-colors ${
              manage
                ? 'border-teal/40 bg-teal/10 text-teal'
                : 'border-line text-muted hover:border-teal/50 hover:text-text'
            }`}
          >
            {manage ? 'Done' : 'Manage'}
          </button>
        )}
      </header>

      {detail === undefined && (
        <p className="mp-rise py-10 text-center text-[13px] text-muted">Loading…</p>
      )}
      {detail === null && (
        <p className="mp-rise py-10 text-center text-[13px] text-coral">
          {error?.message ?? 'This playlist is private or gone.'}
        </p>
      )}

      {detail && (
        <>
          <section className="mp-rise">
            {renaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  maxLength={80}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleRename()}
                  aria-label="Playlist name"
                  className={`min-h-11 flex-1 ${fieldClassSm}`}
                />
                <button
                  type="button"
                  disabled={busy || nameDraft.trim().length === 0}
                  onClick={() => void handleRename()}
                  className="min-h-11 shrink-0 rounded-full border border-teal/40 bg-teal/10 px-3.5 text-[12px] font-semibold text-teal disabled:opacity-50"
                >
                  {busy ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    // Leave without saving: the field goes back to the saved name.
                    setNameDraft(detail.name)
                    setRenaming(false)
                    setError(null)
                  }}
                  className="min-h-11 shrink-0 rounded-full border border-line px-3.5 text-[12px] font-semibold text-muted transition-colors hover:text-text disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <h1 className="min-w-0 truncate font-display text-[26px] font-semibold leading-tight">
                  {detail.name}
                </h1>
                {mine && (
                  <button
                    type="button"
                    onClick={() => setRenaming(true)}
                    aria-label="Rename this playlist"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line/60 text-muted transition-colors hover:border-teal/50 hover:text-teal"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    </svg>
                  </button>
                )}
              </div>
            )}
            {alertAt('name', 'mt-1.5')}

            <div className="mt-2 flex items-center gap-2.5">
              <p className="tabular font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                {detail.items.length} title{detail.items.length === 1 ? '' : 's'}
              </p>
              {detail.groupId ? (
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  <GroupMark groupId={detail.groupId} name={detail.groupName ?? 'G'} size={16} />
                  {detail.groupName ?? 'Group'} watchlist
                </span>
              ) : mine ? null : (
                <button
                  type="button"
                  onClick={() => onOpenUser(detail.ownerId)}
                  className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-teal"
                >
                  by {detail.ownerName}
                </button>
              )}
            </div>
            {detail.groupId ? (
              <p className="mt-1.5 text-[12px] leading-snug text-muted">
                Everyone in the group can add and remove titles. It never leaves the group.
              </p>
            ) : (
              mine && (
                // One labelled row in place of a 9px chip and the caption that
                // had to point at it: the label says the state, the switch
                // shows it, the whole row flips it.
                <button
                  type="button"
                  role="switch"
                  aria-checked={detail.isPublic}
                  aria-label="Public on my profile"
                  disabled={busy}
                  onClick={() => void handleToggleVisibility()}
                  className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 text-left disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium leading-tight">
                      {detail.isPublic ? 'Public on my profile' : 'Private'}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-muted">
                      {detail.isPublic
                        ? 'Anyone who opens your profile can see it.'
                        : 'Only you can see it.'}
                    </span>
                  </span>
                  {/* the same switch Profile's sharing setting draws */}
                  <span
                    aria-hidden
                    className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors ${
                      detail.isPublic ? 'border-teal/60 bg-teal/80' : 'border-line bg-surface-2'
                    }`}
                  >
                    <span
                      className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-text shadow transition-[left] ${
                        detail.isPublic ? 'left-[calc(100%-1.75rem)]' : 'left-1'
                      }`}
                    />
                  </span>
                </button>
              )
            )}
            {alertAt('visibility', 'mt-1.5')}

            {/* any list you can see travels: copy it to yourself or a group */}
            {showCopy && !copyOpen && (
              <button
                type="button"
                onClick={() => setCopyOpen(true)}
                className="mt-3 flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="9" y="9" width="12" height="12" rx="2.5" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                Save a copy
              </button>
            )}
            {showCopy && copyOpen && (
              <div className="mt-3 rounded-2xl border border-line/60 bg-surface-2/50 p-3">
                <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  Copy this list to
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={copying}
                    onClick={() => void handleCopy(null)}
                    className="min-h-11 rounded-full border border-line px-4 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text disabled:opacity-50"
                  >
                    {copyingTo === null ? 'Copying…' : 'My playlists'}
                  </button>
                  {groups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      disabled={copying}
                      onClick={() => void handleCopy(g.id)}
                      className="flex min-h-11 items-center gap-1.5 rounded-full border border-line pl-3 pr-4 text-[12px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text disabled:opacity-50"
                    >
                      <GroupMark groupId={g.id} name={g.name} size={18} />
                      {copyingTo === g.id ? 'Copying…' : g.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setCopyOpen(false)
                      setError(null)
                    }}
                    aria-label="Close"
                    className="ml-auto grid h-11 w-11 place-items-center rounded-full font-mono text-[10px] uppercase text-muted hover:text-text"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
            {alertAt('copy', 'mt-2')}
          </section>

          <section className="mp-rise mt-6" style={{ animationDelay: '80ms' }}>
            {detail.items.length === 0 ? (
              <div className="px-1">
                <p className="text-[13px] leading-snug text-muted">
                  {canCurate
                    ? 'Nothing in here yet. Open any title and add it to this playlist.'
                    : 'Nothing in here yet.'}
                </p>
                {canCurate && onFindTitles && (
                  <button
                    type="button"
                    onClick={onFindTitles}
                    className="mt-3 min-h-11 rounded-full border border-line px-4 text-[13px] font-semibold text-muted transition-colors hover:border-teal/50 hover:text-text"
                  >
                    Find something to add
                  </button>
                )}
              </div>
            ) : (
              <PosterGrid
                items={detail.items}
                onOpenTitle={onOpenTitle}
                onRemove={canCurate && manage ? (titleId) => void handleRemove(titleId) : undefined}
              />
            )}
          </section>

          {/* the manage area: a remove or delete that failed says so here,
              beside the controls, even if Manage was closed meanwhile */}
          {((mine && manage) || error?.at === 'remove' || error?.at === 'delete') && (
            <section className="mp-rise mt-8">
              {alertAt('remove', 'mb-3')}
              {mine && manage && !confirmDelete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="flex w-full items-center justify-center rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:border-coral/50 hover:text-coral disabled:opacity-50"
                >
                  Delete this playlist
                </button>
              )}
              {mine && manage && confirmDelete && (
                <div className="rounded-2xl border border-coral/30 bg-coral/5 p-4">
                  <p className="text-[13px] font-semibold leading-snug">
                    Delete {detail.name}?
                  </p>
                  <p className="mt-1 text-[13px] leading-snug text-muted">
                    The titles stay in the app; only this list goes away.
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDelete(false)
                        setError(null)
                      }}
                      className="flex-1 rounded-full border border-line py-2.5 text-[12px] font-semibold text-muted transition-colors hover:text-text"
                    >
                      Keep it
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete()}
                      className="flex-1 rounded-full bg-coral/90 py-2.5 text-[12px] font-bold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
                    >
                      {busy ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              )}
              {alertAt('delete', 'mt-3')}
            </section>
          )}
        </>
      )}
    </div>
  )
}
