import { useEffect, useState } from 'react'
import { fetchJoinSettings, setGroupDiscoverable, setJoinPolicy } from '../lib/api'
import type { GroupInfo, JoinSettings } from '../lib/api'
import { Ask } from './Ask'
import { ChoiceBands } from './ChoiceBands'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { CtaButton, Problem, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

/** The two things the server keeps (can it be found, and how you get in) as the one choice they make. */
type Reach = 'invite' | 'approval' | 'open'

const REACH: { value: Reach; name: string; note: string }[] = [
  { value: 'invite', name: 'Only by invite', note: 'You choose who to add. It does not show up in search.' },
  { value: 'approval', name: 'You approve each one', note: 'It shows up in search, and people ask to join.' },
  { value: 'open', name: 'Anyone can join', note: 'It shows up in search, and anyone with an account can walk in.' },
]

// Who can find this group, and once found, how they get in: at once, or by
// asking (with an optional question the owner reads). 20261002120000.
export function GroupDiscoverySettings({ group, ...line }: LineState & { group: GroupInfo }) {
  const groupId = group.id
  const [settings, setSettings] = useState<JoinSettings | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  /** The way of being found that is waiting for a yes. */
  const [asking, setAsking] = useState<Reach | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  /** What was saved, said beside the thing that saved it. */
  const [saved, setSaved] = useState<{ at: 'reach' | 'question'; note: string } | null>(null)
  useEffect(() => {
    let stale = false
    setSettings(null)
    setAsking(null)
    setLoadFailed(false)
    fetchJoinSettings(groupId)
      .then((s) => {
        if (stale) return
        setSettings(s)
        setQuestion(s.joinQuestion ?? '')
      })
      .catch(() => !stale && setLoadFailed(true))
    return () => {
      stale = true
    }
  }, [groupId, retry])

  const reach: Reach | null = settings && (settings.searchable ? settings.joinPolicy : 'invite')

  async function save(at: 'reach' | 'question', work: (now: JoinSettings) => Promise<{ next: JoinSettings; note: string }>) {
    if (busy || !settings) return
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      const { next, note } = await work(settings)
      setSettings(next)
      setQuestion(next.joinQuestion ?? '')
      setSaved({ at, note })
      setAsking(null)
    } catch (err) {
      setError(saidWhy(err, 'That did not change. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const change = (to: Reach) =>
    save('reach', async (now) => {
      if (to === 'invite') {
        await setGroupDiscoverable(groupId, false)
        return { next: { ...now, searchable: false }, note: 'Saved. Only people you add can get in.' }
      }
      let next = now
      // How people get in is settled before anyone can find it. The other way
      // round, a group meant for approval stands open for a moment.
      if (now.joinPolicy !== to) {
        const asked = to === 'approval' ? question.trim() || null : null
        await setJoinPolicy(groupId, to, asked)
        next = { ...next, joinPolicy: to, joinQuestion: asked }
        setSettings(next)
      }
      if (!now.searchable) {
        await setGroupDiscoverable(groupId, true)
        next = { ...next, searchable: true }
      }
      return { next, note: to === 'open' ? 'Saved. Anyone can join now.' : 'Saved. You approve each request.' }
    })

  const saveQuestion = () =>
    save('question', async (now) => {
      const asked = question.trim() || null
      await setJoinPolicy(groupId, 'approval', asked)
      return {
        next: { ...now, joinPolicy: 'approval', joinQuestion: asked },
        note: asked ? 'Saved. People who ask will answer it.' : 'Saved. There is no question now.',
      }
    })

  return (
    <SettingLine name="Who can find it" value={REACH.find((r) => r.value === reach)?.name} {...line}>
      {loadFailed ? (
        <Problem className="bleed-x" onRetry={() => setRetry((n) => n + 1)}>
          Could not load who can find this group.
        </Problem>
      ) : reach === null || settings === null ? (
        <p role="status" className="t-body text-muted">
          Checking who can find it…
        </p>
      ) : (
        <>
          <ChoiceBands
            label="Who can find this group"
            value={asking ?? reach}
            options={REACH}
            disabled={busy}
            onChange={(to) => {
              setError(null)
              setSaved(null)
              // Only being found at all is asked about: that is what opens the
              // chat and the lists to people you have not met.
              if (to === reach) setAsking(null)
              else if (reach === 'invite') setAsking(to)
              else void change(to)
            }}
          />
          {asking && (
            <div className="pt-5">
              <Ask
                tone="main"
                question={`Let people find ${group.name}?`}
                note="Its name and how many you are will show up in search. Whoever joins can read the chat and the lists. A Reveal still opens only to someone who has locked a card of their own."
                yes="Let people find it"
                no="Keep it invite only"
                busy={busy}
                busyLabel="Saving…"
                onYes={() => void change(asking)}
                onNo={() => setAsking(null)}
              />
            </div>
          )}
          {error && <Problem className="bleed-x mt-0.5">{error}</Problem>}
          {saved?.at === 'reach' && <Saved>{saved.note}</Saved>}
          {settings.searchable && settings.pendingCount > 0 && (
            <p className="t-body mt-3">
              {settings.pendingCount} {settings.pendingCount === 1 ? 'person is' : 'people are'} waiting for an answer, at the top of the
              group's page.
            </p>
          )}
          {reach === 'approval' && !asking && (
            <div className="pt-8">
              <label className="t-h3 block" htmlFor={`join-question-${groupId}`}>
                Ask them something
              </label>
              <p className="t-body mb-3 mt-1.5 text-muted">
                Only if you want to. Everyone who asks to join answers it, and you read that before you decide. Anyone browsing
                can see the question.
              </p>
              <div className="bleed-x">
                <input
                  id={`join-question-${groupId}`}
                  type="text"
                  maxLength={200}
                  value={question}
                  onChange={(e) => {
                    setQuestion(e.target.value)
                    setSaved(null)
                  }}
                  placeholder="What film would you defend to anyone?"
                  className={fieldClass}
                  style={{ minHeight: 60, paddingInline: 20 }}
                />
                {(settings.joinQuestion ?? '') !== question.trim() && (
                  <CtaButton disabled={busy} onClick={() => void saveQuestion()} className="mt-0.5">
                    {busy ? 'Saving…' : question.trim() ? 'Save the question' : 'Remove the question'}
                  </CtaButton>
                )}
              </div>
              {saved?.at === 'question' && <Saved>{saved.note}</Saved>}
            </div>
          )}
        </>
      )}
    </SettingLine>
  )
}

function Saved({ children }: { children: string }) {
  return (
    <p role="status" className="mp-save-confirm t-body mt-3 !font-bold">
      {children}
    </p>
  )
}
