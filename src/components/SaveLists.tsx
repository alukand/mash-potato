import { useEffect, useState } from 'react'
import type { Dispatch, FormEvent, SetStateAction } from 'react'
import {
  addTitleToPlaylist,
  createPlaylist,
  fetchAddablePlaylists,
  fetchMyPlaylistsContaining,
  removeTitleFromPlaylist,
} from '../lib/api'
import type { GroupInfo, NewTitle, PlaylistSummary } from '../lib/api'
import { saidWhy } from '../lib/saidWhy'
import { Action, CheckIcon, Chevron, Chip, CtaButton, GroupMark, PlusIcon, Problem, fieldClassSm } from './ui'

interface SaveListsProps {
  userId: string
  groups: GroupInfo[]
  tmdbId: number
  mediaType: 'movie' | 'tv'
  /** The title, as a list keeps it. */
  title: NewTitle
  open: boolean
  onToggle: () => void
  /** It is saved: the lists are worth offering even while this is closed. */
  saved: boolean
  /** The lists it is on, by list id, each with the title's own id there. */
  holds: Map<string, string>
  onHolds: Dispatch<SetStateAction<Map<string, string>>>
}

/**
 * The rest of Save: your own lists and your groups' shared ones, one tap each,
 * and a new one. Stays mounted while it is closed, so opening it again does not
 * load the lists again.
 */
export function SaveLists({ userId, groups, tmdbId, mediaType, title, open, onToggle, saved, holds, onHolds }: SaveListsProps) {
  // null = not loaded yet
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null)
  // A failed load is not "you have no lists": they stay unknown, and it says so.
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  // Where a new list lives: yours (null), or one of your groups.
  const [home, setHome] = useState<string | null>(null)

  async function load() {
    setLoadFailed(false)
    try {
      const [mine, on] = await Promise.all([
        // your own lists, and every group's shared ones
        fetchAddablePlaylists(userId),
        fetchMyPlaylistsContaining(userId, tmdbId, mediaType),
      ])
      setLists(mine)
      onHolds(on)
    } catch {
      setLists(null)
      setLoadFailed(true)
    }
  }

  // The first time it opens. Later, the lists in hand are kept, and an old
  // failure is not restated.
  useEffect(() => {
    if (!open) return
    setError(null)
    if (lists === null) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function toggle(listId: string) {
    if (busyId !== null) return
    setBusyId(listId)
    setError(null)
    try {
      const titleId = holds.get(listId)
      if (titleId) {
        await removeTitleFromPlaylist(listId, titleId)
        onHolds((prev) => {
          const next = new Map(prev)
          next.delete(listId)
          return next
        })
      } else {
        const addedId = await addTitleToPlaylist(listId, title)
        onHolds((prev) => new Map(prev).set(listId, addedId))
      }
    } catch (err) {
      setError(saidWhy(err, 'Could not change that list. Check your connection and try again.'))
    } finally {
      setBusyId(null)
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    // Return in the name field lands here too; the busy check is the guard the
    // disabled button cannot provide.
    const wanted = name.trim()
    if (busyId !== null || wanted.length === 0) return
    setBusyId('new')
    setError(null)
    let created = false
    try {
      const id = await createPlaylist(userId, wanted, home)
      // The list exists from here on, whatever happens to the add: the name
      // clears and the lists reload, so a retry cannot make a second one.
      created = true
      setName('')
      setNaming(false)
      await addTitleToPlaylist(id, title)
    } catch (err) {
      setError(
        created
          ? 'The list is made, but this is not on it yet. Tap the list to add it.'
          : saidWhy(err, 'Could not make the list. Check your connection and try again.'),
      )
    } finally {
      if (created) await load()
      setBusyId(null)
    }
  }

  if (!open && !saved && holds.size === 0) return null

  return (
    <div>
      <Action expanded={open} icon={<Chevron open={open} />} onClick={onToggle}>
        {holds.size === 0 ? 'Put it on a list' : `On ${holds.size} ${holds.size === 1 ? 'list' : 'lists'}`}
      </Action>
      {open && (
        <div className="mp-rise pb-1">
          {lists === null ? (
            loadFailed ? (
              <Problem className="bleed-x" onRetry={() => void load()}>
                Could not load your lists.
              </Problem>
            ) : (
              <p role="status" className="t-body text-muted">
                Getting your lists…
              </p>
            )
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {lists.map((l) => {
                  const on = holds.has(l.id)
                  return (
                    <Chip key={l.id} on={on} disabled={busyId === l.id} onClick={() => void toggle(l.id)}>
                      {l.groupId && (
                        <GroupMark groupId={l.groupId} name={groups.find((g) => g.id === l.groupId)?.name ?? 'G'} size={22} />
                      )}
                      <span className="min-w-0 break-words">{l.name}</span>
                      {on && <CheckIcon size={16} />}
                    </Chip>
                  )
                })}
                <button type="button" aria-expanded={naming} onClick={() => setNaming((v) => !v)} className="mp-chip">
                  <PlusIcon size={16} />
                  New list
                </button>
              </div>
              {naming && (
                <form onSubmit={(e) => void create(e)} className="mp-rise mt-4">
                  <div className="bleed-x flex gap-0.5">
                    <input
                      type="text"
                      autoFocus
                      maxLength={80}
                      aria-label="Name the list"
                      placeholder="Name the list"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={fieldClassSm}
                      style={{ paddingInline: 20 }}
                    />
                    <CtaButton tone="quiet" size="sm" type="submit" disabled={busyId !== null || name.trim().length === 0}>
                      {busyId === 'new' ? 'Making it…' : 'Make it'}
                    </CtaButton>
                  </div>
                  {groups.length > 0 && (
                    <div role="group" aria-label="Whose list" className="mt-3 flex flex-wrap gap-2">
                      <Chip on={home === null} onClick={() => setHome(null)}>
                        Yours
                      </Chip>
                      {groups.map((g) => (
                        <Chip key={g.id} on={home === g.id} onClick={() => setHome(g.id)}>
                          <GroupMark groupId={g.id} name={g.name} size={22} />
                          {g.name}
                        </Chip>
                      ))}
                    </div>
                  )}
                  <p className="t-small mt-3 text-muted">
                    {home === null
                      ? 'New lists show on your page. You can change that on the list.'
                      : 'Everyone in the group can see it and add to it.'}
                  </p>
                </form>
              )}
              {error && <Problem className="bleed-x mt-3">{error}</Problem>}
            </>
          )}
        </div>
      )}
    </div>
  )
}
