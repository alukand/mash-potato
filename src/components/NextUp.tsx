import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addTitleToPlaylist,
  createPlaylist,
  fetchBrowse,
  fetchGroupPlaylists,
  fetchGroupSeen,
  fetchMySavedTitles,
  fetchPlaylist,
  removeTitleFromPlaylist,
} from '../lib/api'
import type { GroupInfo } from '../lib/api'
import type { OpenTitle } from '../lib/urlState'
import { Action, CheckIcon, PosterImage, Problem, SectionTitle } from './ui'

interface Pick {
  key: string
  tmdbId: number
  mediaType: 'movie' | 'tv'
  name: string
  year: number | null
  posterPath: string | null
}

const SHOWN = 12

/**
 * What to watch next, one tap from the group: your own saved films first, then
 * what is on everyone's mind. A tap puts the film on the group's shared list,
 * which is where its next vote starts from. With no group there is nobody to
 * put it to, so a poster opens the film instead.
 */
export function NextUp({
  group,
  userId,
  onOpenTitle,
  onOpenList,
}: {
  group: GroupInfo | null
  userId: string
  onOpenTitle: OpenTitle
  onOpenList: (playlistId: string) => void
}) {
  const groupId = group?.id ?? null
  const [picks, setPicks] = useState<Pick[] | null>(null)
  const [listId, setListId] = useState<string | null>(null)
  /** How many the list held when this loaded; taps are counted on top. */
  const [held, setHeld] = useState(0)
  /** Put there on this visit: pick key to the title's row id, once it is saved. */
  const [added, setAdded] = useState<ReadonlyMap<string, string | null>>(new Map())
  const [failed, setFailed] = useState(false)
  // Two quick taps on a group with no list yet must make one list, not two.
  const making = useRef<Promise<string> | null>(null)
  const busy = useRef(new Set<string>())

  useEffect(() => {
    let stale = false
    making.current = null
    const lineUp = groupId
      ? fetchGroupPlaylists(groupId)
          .then(async (lists) => (lists.length > 0 ? await fetchPlaylist(lists[0].id) : null))
          .catch(() => null)
      : Promise.resolve(null)
    Promise.all([
      lineUp,
      groupId ? fetchGroupSeen(groupId).catch(() => new Set<string>()) : new Set<string>(),
      fetchMySavedTitles(userId).catch(() => []),
      fetchBrowse('trending', 'movie').catch(() => []),
    ]).then(([list, scored, saved, trending]) => {
      if (stale) return
      // not a suggestion: what the group has scored, and what it has lined up
      const seen = new Set([...scored, ...(list?.items ?? []).map((i) => `${i.mediaType}:${i.tmdbId}`)])
      const out: Pick[] = []
      const offer = (t: Omit<Pick, 'key'>) => {
        const key = `${t.mediaType}:${t.tmdbId}`
        if (seen.has(key) || out.length >= SHOWN) return
        seen.add(key)
        out.push({ ...t, key })
      }
      for (const s of saved) if (s.tmdbId !== null) offer({ ...s, tmdbId: s.tmdbId })
      for (const t of trending) offer({ ...t, mediaType: 'movie' })
      setListId(list?.id ?? null)
      setHeld(list?.items.length ?? 0)
      setAdded(new Map())
      setPicks(out)
    })
    return () => {
      stale = true
    }
  }, [groupId, userId])

  const put = useMemo(() => (key: string, id: string | null | undefined) => {
    setAdded((prev) => {
      const next = new Map(prev)
      if (id === undefined) next.delete(key)
      else next.set(key, id)
      return next
    })
  }, [])

  // The list this page found none of may be there after all: the read failed, or
  // somebody in the group has just made it. Look again before making a second.
  async function listFor(id: string): Promise<string> {
    const [found] = await fetchGroupPlaylists(id)
    const list = found ? await fetchPlaylist(found.id) : null
    if (!list) return createPlaylist(userId, 'What to watch next', id)
    const there = new Map(list.items.map((i) => [`${i.mediaType}:${i.tmdbId}`, i.titleId]))
    const onIt = (picks ?? []).filter((p) => there.has(p.key))
    setHeld(list.items.length - onIt.length)
    setAdded((prev) => new Map([...prev, ...onIt.map((p) => [p.key, there.get(p.key)!] as const)]))
    return list.id
  }

  async function toggle(pick: Pick) {
    if (!groupId || busy.current.has(pick.key)) return
    busy.current.add(pick.key)
    setFailed(false)
    const was = added.get(pick.key)
    const on = added.has(pick.key)
    put(pick.key, on ? undefined : null)
    try {
      if (on) {
        if (listId && was) await removeTitleFromPlaylist(listId, was)
      } else {
        making.current ??= listId ? Promise.resolve(listId) : listFor(groupId)
        const id = await making.current
        setListId(id)
        put(
          pick.key,
          await addTitleToPlaylist(id, {
            name: pick.name,
            year: pick.year,
            mediaType: pick.mediaType,
            tmdbId: pick.tmdbId,
            posterPath: pick.posterPath,
          }),
        )
      }
    } catch {
      making.current = null
      put(pick.key, on ? was : undefined)
      setFailed(true)
    } finally {
      busy.current.delete(pick.key)
    }
  }

  if (picks === null || picks.length === 0) return null
  const lined = held + added.size

  return (
    <section>
      <SectionTitle note={group ? `Tap one to put it to ${group.name}.` : undefined}>
        {group ? 'What are we watching next?' : 'Worth arguing about'}
      </SectionTitle>
      <div className="bleed-x flex snap-x snap-proximity gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {picks.map((p) => {
          const on = added.has(p.key)
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={group ? on : undefined}
              aria-label={group ? `${p.name}, put it to ${group.name}` : p.name}
              onClick={() => (group ? void toggle(p) : onOpenTitle(p.tmdbId, p.mediaType))}
              className="mp-poster-button relative w-[31%] shrink-0 snap-start overflow-hidden"
            >
              <PosterImage path={p.posterPath} name={p.name} size="w342" className="aspect-[2/3] w-full" />
              <span
                aria-hidden
                className={`t-small absolute inset-x-0 bottom-0 flex h-10 items-center justify-center gap-1.5 bg-accent font-bold text-on-accent transition-transform duration-300 ${
                  on ? '' : 'translate-y-full'
                }`}
              >
                <CheckIcon size={16} /> On the list
              </span>
            </button>
          )
        })}
      </div>
      {failed && <Problem className="bleed-x">That did not reach the list. Try it again.</Problem>}
      {group && listId && lined > 0 && (
        <Action onClick={() => onOpenList(listId)}>
          {lined} lined up for {group.name}
        </Action>
      )}
    </section>
  )
}
