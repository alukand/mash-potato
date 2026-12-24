import { useEffect, useId, useRef, useState } from 'react'
import { addMember, fetchMembers, fetchMyFriends, searchProfiles } from '../lib/api'
import type { GroupInfo, UserSearchResult } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { Avatar } from './avatars'
import { Problem, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

/** Shared by You and the group's page. Mount with key={group.id} to isolate each roster. */
export function AddGroupMembers({ group, userId, onAdded }: {
  group: GroupInfo
  userId: string
  onAdded: () => void
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [friends, setFriends] = useState<UserSearchResult[]>([])
  const [memberIds, setMemberIds] = useState<string[] | null>(null)
  const [results, setResults] = useState<UserSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const adding = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let stale = false
    setError(null)
    Promise.all([fetchMembers(group.id), fetchMyFriends(userId)])
      .then(([members, people]) => {
        if (stale) return
        setMemberIds(members.map((m) => m.userId))
        setFriends(people)
      })
      .catch(() => !stale && setError('Could not load people. Please try again.'))
    return () => { stale = true }
  }, [group.id, userId, retry])

  useEffect(() => {
    setResults([])
    const q = query.trim()
    if (q.length < 2 || memberIds === null) {
      setSearching(false)
      return
    }
    let stale = false
    setSearching(true)
    setError(null)
    const timer = setTimeout(() => {
      searchProfiles(q, [...memberIds, userId])
        .then((people) => !stale && setResults(people))
        .catch(() => !stale && setError('Search could not load. Please try again.'))
        .finally(() => !stale && setSearching(false))
    }, 350)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, memberIds, userId, retry])

  // The search used to autoFocus, which raised the keyboard over "Friends
  // from your other groups" the moment the disclosure opened. Decided once,
  // when the first load lands: focus only if there is nobody to suggest.
  const suggestions = friends.filter((friend) => !memberIds?.includes(friend.userId))
  const hasSuggestions = suggestions.length > 0
  const focusDecided = useRef(false)
  useEffect(() => {
    if (memberIds === null || focusDecided.current) return
    focusDecided.current = true
    if (!hasSuggestions) inputRef.current?.focus()
  }, [memberIds, hasSuggestions])

  async function add(person: UserSearchResult) {
    if (adding.current || group.role !== 'owner') return
    adding.current = true
    setBusyId(person.userId)
    setError(null)
    setNotice(null)
    try {
      await addMember(group.id, person.userId)
      setMemberIds((ids) => [...(ids ?? []), person.userId])
      setNotice(`${person.displayName} is in ${group.name} now.`)
      // The same search again would answer "nobody new by that name".
      setQuery('')
      onAdded()
    } catch (err) {
      setError(saidWhy(err, 'They could not be added. Try again.'))
    } finally {
      adding.current = false
      setBusyId(null)
    }
  }

  if (group.role !== 'owner') {
    return <p className="t-body text-muted">Ask the group owner to add friends to {group.name}.</p>
  }
  const searchingFor = query.trim().length >= 2
  const people = searchingFor ? results : suggestions
  return (
    <div className="mp-rise">
      <label htmlFor={inputId} className="t-h3 block">
        Who is missing?
      </label>
      <p className="t-body mb-3 mt-1 text-muted">Find them by name. They need a Mash Potato account first.</p>
      <input
        id={inputId}
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setNotice(null)
        }}
        placeholder="Their name on Mash Potato"
        className={fieldClass}
      />
      {error && (
        <Problem className="mt-0.5" onRetry={() => setRetry((n) => n + 1)}>
          {error}
        </Problem>
      )}
      {notice && (
        <p role="status" className="t-body mt-3 !font-bold">
          {notice}
        </p>
      )}
      {memberIds === null || searching ? (
        !error && (
          <p role="status" className="t-body mt-3 text-muted">
            {searching ? 'Looking…' : 'Getting your friends…'}
          </p>
        )
      ) : (
        <>
          {!searchingFor && hasSuggestions && <h3 className="t-row mt-5">From your other groups</h3>}
          <ul className="mt-1">
            {people.map((person) => (
              <li key={person.userId} className="flex min-h-16 items-center gap-3.5 py-1.5">
                {/* Two people can share a display name: the portrait tells them apart. */}
                <Avatar avatarKey={person.avatarKey} displayName={person.displayName} color={colorForUser(person.userId)} size={44} />
                <span className="t-row min-w-0 flex-1 break-words">{person.displayName}</span>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void add(person)}
                  aria-label={`Add ${person.displayName} to ${group.name}`}
                  className="mp-chip shrink-0"
                >
                  {busyId === person.userId ? 'Adding…' : 'Add'}
                </button>
              </li>
            ))}
          </ul>
          {!error && searchingFor && people.length === 0 && (
            <p className="t-body mt-3 text-muted">
              Nobody new by that name. Anyone already in the group is left out.
            </p>
          )}
        </>
      )}
    </div>
  )
}
