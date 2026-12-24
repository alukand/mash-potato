import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createGroup, fetchMyTasteMode } from '../lib/api'
import type { GroupInfo } from '../lib/api'
import type { TasteMode } from '../lib/rubricCatalog'
import { OpenGroups } from '../components/OpenGroups'
import { CtaButton, PageHead, Problem, SectionTitle, TasteModePicker, fieldClass } from '../components/ui'

interface CreateGroupScreenProps {
  userId: string
  /** The groups you are in, so an open one you already joined says so. */
  groupIds: string[]
  onCreated: (group: GroupInfo) => void
  onJoined: (groupId: string) => Promise<void>
  onBack: () => void
}

/**
 * Name a group and say how it scores. Creating it also seeds membership
 * (owner) and a rubric, both in the database. People come next, on the group's
 * own page. Under it, the other way to have one more group: join one.
 */
export function CreateGroupScreen({ userId, groupIds, onCreated, onJoined, onBack }: CreateGroupScreenProps) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // null until your personal mode loads, so the picker never shows a guess
  // and then visibly flips under you.
  const [mode, setMode] = useState<TasteMode | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchMyTasteMode(userId)
      .then((m) => !cancelled && setMode(m))
      .catch(() => !cancelled && setMode('casual'))
    return () => {
      cancelled = true
    }
  }, [userId])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (mode === null || name.trim().length === 0) return
    setBusy(true)
    setFailed(false)
    try {
      onCreated(await createGroup(userId, name.trim(), mode))
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <div className="px-5 pb-12">
      <PageHead onBack={onBack}>What is your group called?</PageHead>
      <form onSubmit={handleSubmit}>
        <div className="bleed-x">
          <input
            type="text"
            required
            autoFocus
            maxLength={80}
            aria-label="Group name"
            placeholder="Friday Film Club"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-size="lg"
            className={fieldClass}
          />
        </div>
        <SectionTitle note="Everyone in it scores the same way. You can change this later." className="pt-9">
          How do you score?
        </SectionTitle>
        <TasteModePicker value={mode} onChange={setMode} disabled={busy} className="bleed-x" />
        {failed && <Problem className="bleed-x mt-3">The group could not be made. Try again.</Problem>}
        <CtaButton bleed arrow type="submit" disabled={busy || mode === null || name.trim().length === 0} className="mt-8">
          {busy ? 'Making it…' : 'Make the group'}
        </CtaButton>
        <p className="t-body mt-4 text-muted">Then you add people. They only need an account and a name you can find.</p>
      </form>
      <SectionTitle note="These are open to anyone." className="pt-14">
        Or join one
      </SectionTitle>
      <OpenGroups userId={userId} joinedIds={groupIds} onJoined={onJoined} />
    </div>
  )
}
