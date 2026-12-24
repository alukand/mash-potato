import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  deleteMyAccount,
  fetchAmModerator,
  fetchMyBlocks,
  fetchMyEmail,
  fetchMyExport,
  fetchMyFollowSummary,
  setGroupVisibility,
  signOutLocal,
  unblockUser,
  updateMyAvatar,
  updateMyDisplayName,
  updateMyTasteMode,
} from '../lib/api'
import type { BlockedUser, FollowSummary, GroupInfo } from '../lib/api'
import { colorForUser } from '../lib/palette'
import { signOutWithPushCleanup } from '../lib/push'
import { TASTE_MODES } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'
import { Ask } from './Ask'
import { AVATAR_CATALOG, Avatar } from './avatars'
import { EmailSetting } from './EmailSetting'
import { FollowSettings } from './FollowSettings'
import { GenreRubrics } from './GenreRubrics'
import { PasswordSetting } from './PasswordSetting'
import { PersonalRubrics } from './PersonalRubrics'
import { SettingLine } from './SettingLine'
import type { LineState } from './SettingLine'
import { Action, Arrow, CheckIcon, CtaButton, GroupMark, Problem, Switch, TasteModePicker, fieldClass } from './ui'
import { saidWhy } from '../lib/saidWhy'

export type YouSetting =
  | 'name'
  | 'face'
  | 'score'
  | 'genres'
  | 'ratings'
  | 'groups'
  | 'blocked'
  | 'email'
  | 'password'
  | 'data'
  | 'help'
  | 'out'
  | 'delete'

interface YouSettingsProps {
  userId: string
  name: string
  /** Undefined while it is not known: that is not the same as "your initial". */
  avatarKey: string | null | undefined
  /** Null until it is known. */
  mode: TasteMode | null
  modeFailed: boolean
  groups: GroupInfo[]
  line: (key: YouSetting) => LineState
  onClose: (key: YouSetting) => void
  onRenamed: (name: string) => void
  onFace: (key: string | null) => void
  onMode: (mode: TasteMode) => void
  onRetryMode: () => void
  onGroupsChanged: () => Promise<void>
  onOpenUser: (userId: string) => void
  onReplayTour: () => void
  onRestartSetup: () => void
  onOpenModeration: () => void
}

/**
 * Everything about you that is not your films: a list of words, each with how
 * it stands now, opening in place one at a time. The same list a group has.
 */
export function YouSettings({
  userId,
  name,
  avatarKey,
  mode,
  modeFailed,
  groups,
  line,
  onClose,
  onRenamed,
  onFace,
  onMode,
  onRetryMode,
  onGroupsChanged,
  onOpenUser,
  onReplayTour,
  onRestartSetup,
  onOpenModeration,
}: YouSettingsProps) {
  const [email, setEmail] = useState<string | null>(null)
  const [follows, setFollows] = useState<FollowSummary | null>(null)
  const [followsFailed, setFollowsFailed] = useState(false)
  const [blocks, setBlocks] = useState<BlockedUser[] | null>(null)
  const [blocksFailed, setBlocksFailed] = useState(false)
  // Whether to show the door to the reports. A courtesy, not a gate: every
  // moderation call checks the role on the server.
  const [amModerator, setAmModerator] = useState(false)

  function loadFollows() {
    setFollowsFailed(false)
    fetchMyFollowSummary()
      .then(setFollows)
      .catch(() => setFollowsFailed(true))
  }
  function loadBlocks() {
    setBlocksFailed(false)
    fetchMyBlocks()
      .then(setBlocks)
      .catch(() => setBlocksFailed(true))
  }
  // Read when Settings first opens: nobody needs their block list on every
  // visit to their own page.
  useEffect(() => {
    void fetchMyEmail()
      .then(setEmail)
      .catch(() => {})
    void fetchAmModerator()
      .then(setAmModerator)
      .catch(() => {})
    loadFollows()
    loadBlocks()
  }, [])

  /** The account email, read again if the first read has not landed. */
  async function getEmail(): Promise<string | null> {
    if (email) return email
    const found = await fetchMyEmail().catch(() => null)
    if (found) setEmail(found)
    return found
  }

  const shown = groups.filter((g) => g.isPublic).length
  return (
    // see useSettingLines
    <div className="mp-rise flex flex-col gap-8 pt-4" style={{ overflowAnchor: 'none' }}>
      <div>
        <NameSetting name={name} userId={userId} onRenamed={onRenamed} {...line('name')} />
        <FaceSetting name={name} userId={userId} avatarKey={avatarKey} onFace={onFace} {...line('face')} />
      </div>

      <div>
        <ScoreSetting userId={userId} mode={mode} failed={modeFailed} onMode={onMode} onRetry={onRetryMode} {...line('score')} />
        <SettingLine keep name="Genre cards" {...line('genres')}>
          {/* Without a mode it would wait for one, and after a failed load that wait never ends. */}
          {modeFailed ? (
            <Problem className="bleed-x" onRetry={onRetryMode}>
              This could not load.
            </Problem>
          ) : (
            <GenreRubrics userId={userId} mode={mode} />
          )}
        </SettingLine>
      </div>

      <div>
        <SettingLine
          name="Who sees your ratings"
          value={follows ? (follows.shareRatings ? 'Your followers' : 'Only you') : undefined}
          {...line('ratings')}
        >
          {follows ? (
            <FollowSettings summary={follows} onSummary={setFollows} onOpenUser={onOpenUser} />
          ) : followsFailed ? (
            <Problem className="bleed-x" onRetry={loadFollows}>
              This could not load.
            </Problem>
          ) : (
            <Waiting />
          )}
        </SettingLine>
        {groups.length > 0 && (
          <SettingLine
            name="Groups on your page"
            value={shown === 0 ? 'None' : shown === groups.length ? 'All' : `${shown} of ${groups.length}`}
            {...line('groups')}
          >
            <GroupVisibility groups={groups} onGroupsChanged={onGroupsChanged} />
          </SettingLine>
        )}
        <SettingLine name="Blocked people" value={blocks ? (blocks.length === 0 ? 'Nobody' : blocks.length) : undefined} {...line('blocked')}>
          {blocks ? (
            <Blocked blocks={blocks} onUnblocked={(id) => setBlocks((prev) => prev?.filter((b) => b.userId !== id) ?? prev)} />
          ) : blocksFailed ? (
            <Problem className="bleed-x" onRetry={loadBlocks}>
              The list could not load.
            </Problem>
          ) : (
            <Waiting />
          )}
        </SettingLine>
      </div>

      <div>
        <EmailSetting email={email} onEmail={setEmail} {...line('email')} />
        <PasswordSetting getEmail={getEmail} {...line('password')} />
        <SettingLine name="Your data" {...line('data')}>
          <MyData userId={userId} />
        </SettingLine>
      </div>

      <div>
        {/* Almost nobody sees this. The server refuses everyone else
            regardless; this is just the door. */}
        {amModerator && (
          <button type="button" onClick={onOpenModeration} className="bleed-x mp-row flex min-h-16 w-[calc(100%+40px)] items-center gap-4 px-5 py-2.5 text-left">
            <span className="t-h3 flex-1">Reports</span>
            <Arrow />
          </button>
        )}
        <SettingLine name="Help and contact" {...line('help')}>
          <Action onClick={onReplayTour}>Show me around</Action>
          <Action onClick={onRestartSetup}>Set me up again</Action>
          <LinkRow href="mailto:support@mashpotato.app?subject=Mash%20Potato%20support">Write to support@mashpotato.app</LinkRow>
          {(['terms', 'privacy', 'support'] as const).map((page) => (
            <LinkRow key={page} href={`https://mashpotato.app/${page}`}>
              {{ terms: 'Terms', privacy: 'Privacy', support: 'Support' }[page]}
            </LinkRow>
          ))}
        </SettingLine>
        <SignOut {...line('out')} onStay={() => onClose('out')} />
        <DeleteAccount {...line('delete')} onKeep={() => onClose('delete')} />
      </div>
    </div>
  )
}

const Waiting = () => (
  <p role="status" className="t-body text-muted">
    One moment…
  </p>
)

function LinkRow({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className="mp-act">
      <span className="min-w-0 break-words">{children}</span>
      <Arrow />
    </a>
  )
}

function NameSetting({ userId, name, onRenamed, ...line }: LineState & { userId: string; name: string; onRenamed: (name: string) => void }) {
  const [draft, setDraft] = useState(name)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setDraft(name), [name])
  const next = draft.trim()

  async function save() {
    if (busy || next.length === 0 || next === name) return
    setBusy(true)
    setError(null)
    try {
      await updateMyDisplayName(userId, next)
      onRenamed(next)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(saidWhy(err, 'Your name did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine name="Name" value={name} {...line}>
      <form
        className="bleed-x flex flex-col gap-0.5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input
          type="text"
          maxLength={60}
          autoComplete="nickname"
          aria-label="Your display name"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setSaved(false)
          }}
          className={fieldClass}
          style={{ minHeight: 60, paddingInline: 20 }}
        />
        {error && <Problem>{error}</Problem>}
        {/* a way to save shows up with something to save */}
        {(saved || busy || next !== name) && (
          <CtaButton type="submit" disabled={saved || busy || next.length === 0}>
            {busy ? 'Saving…' : saved ? 'Saved' : 'Save my name'}
          </CtaButton>
        )}
      </form>
    </SettingLine>
  )
}

function FaceSetting({
  userId,
  name,
  avatarKey,
  onFace,
  ...line
}: LineState & { userId: string; name: string; avatarKey: string | null | undefined; onFace: (key: string | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const color = colorForUser(userId)

  async function pick(key: string | null) {
    if (busy || key === avatarKey) return
    setBusy(true)
    setFailed(false)
    try {
      await updateMyAvatar(userId, key)
      onFace(key)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine
      name="Face"
      value={
        <span className="flex justify-end">
          <Avatar avatarKey={avatarKey} displayName={name} color={color} size={40} />
        </span>
      }
      {...line}
    >
      <p className="t-body mb-4 text-muted">Drawn for this app. From the movies, but not from any one of them.</p>
      {failed && <Problem className="bleed-x mb-4">That did not save. Try again.</Problem>}
      <ul className="bleed-x grid grid-cols-3 gap-0.5">
        {[{ key: null, label: 'Your initial' }, ...AVATAR_CATALOG].map((a) => (
          <li key={a.key ?? 'initial'}>
            <button
              type="button"
              disabled={busy}
              aria-pressed={avatarKey === a.key}
              onClick={() => void pick(a.key)}
              className={`flex h-full w-full flex-col items-center gap-2 px-1 py-4 ${
                avatarKey === a.key ? 'bg-accent text-on-accent' : 'bg-surface active:bg-surface-2'
              }`}
            >
              <Avatar avatarKey={a.key} displayName={name} color={color} size={80} />
              <span className="t-small text-center">{a.label.replace('The ', '')}</span>
            </button>
          </li>
        ))}
      </ul>
    </SettingLine>
  )
}

function ScoreSetting({
  userId,
  mode,
  failed,
  onMode,
  onRetry,
  ...line
}: LineState & {
  userId: string
  mode: TasteMode | null
  failed: boolean
  onMode: (mode: TasteMode) => void
  onRetry: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function change(next: TasteMode) {
    if (busy || mode === null || mode === next) return
    setBusy(true)
    setError(false)
    onMode(next)
    try {
      await updateMyTasteMode(userId, next)
    } catch {
      onMode(mode)
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingLine keep name="How you score" value={mode ? TASTE_MODES[mode].label : undefined} {...line}>
      {failed ? (
        <Problem className="bleed-x" onRetry={onRetry}>
          This could not load.
        </Problem>
      ) : (
        <TasteModePicker value={mode} onChange={(m) => void change(m)} disabled={busy || mode === null} className="bleed-x" />
      )}
      {error && <Problem className="bleed-x mt-0.5">That did not save. Try again.</Problem>}
      <p className="t-body mt-4 text-muted">
        This is the card you score alone with, the community number that counts as yours, and how a group you start will
        score. Every group keeps its own way.
      </p>
      <div className="mt-9">
        <PersonalRubrics userId={userId} />
      </div>
    </SettingLine>
  )
}

function GroupVisibility({ groups, onGroupsChanged }: { groups: GroupInfo[]; onGroupsChanged: () => Promise<void> }) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  /** What was saved here. The switch must never say a group is hidden when it
   *  is not, even if the list of groups then fails to load again. */
  const [set, setSet] = useState<ReadonlyMap<string, boolean>>(() => new Map())

  async function show(g: GroupInfo, next: boolean) {
    setBusyId(g.id)
    setFailed(null)
    try {
      await setGroupVisibility(g.id, next)
      setSet((prev) => new Map(prev).set(g.id, next))
      void onGroupsChanged().catch(() => {})
    } catch {
      setFailed(g.name)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <p className="t-body mb-3 text-muted">Anyone who opens your page sees these names. Never what happens inside.</p>
      <ul className="bleed-x flex flex-col gap-0.5">
        {groups.map((g) => (
          <li key={g.id} className="flex min-h-16 items-center gap-4 bg-surface pr-5">
            <GroupMark groupId={g.id} name={g.name} size={64} className="!h-auto min-h-16 self-stretch" />
            <span className="t-row min-w-0 flex-1 break-words py-2">{g.name}</span>
            <Switch checked={set.get(g.id) ?? g.isPublic} disabled={busyId !== null} onChange={(next) => void show(g, next)} label={`Show ${g.name} on your page`} />
          </li>
        ))}
      </ul>
      {failed && <Problem className="bleed-x mt-0.5">{failed} did not change. Try again.</Problem>}
    </div>
  )
}

function Blocked({ blocks, onUnblocked }: { blocks: BlockedUser[]; onUnblocked: (userId: string) => void }) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  async function unblock(id: string) {
    setBusyId(id)
    setFailed(false)
    try {
      await unblockUser(id)
      // Off the list here instead of fetching it again: a failed refetch used
      // to leave an unblocked person on it.
      onUnblocked(id)
    } catch {
      setFailed(true)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <p className="t-body text-muted">A block stops their messages to you, and hides what they write in a group's chat.</p>
      {failed && <Problem className="bleed-x mt-3">That did not go through. Try again.</Problem>}
      {blocks.length > 0 && (
        <ul className="mt-2">
          {blocks.map((b) => (
            <li key={b.userId} className="flex min-h-16 items-center gap-3.5">
              <Avatar avatarKey={b.avatarKey} displayName={b.displayName} color={colorForUser(b.userId)} size={44} />
              <span className="t-row min-w-0 flex-1 break-words">{b.displayName}</span>
              <button type="button" disabled={busyId === b.userId} onClick={() => void unblock(b.userId)} className="mp-chip shrink-0">
                {busyId === b.userId ? 'One moment…' : 'Unblock'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MyData({ userId }: { userId: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'gatherFailed' | 'copyFailed'>('idle')

  // Clipboard writes must keep the user-activation gesture. Awaiting the
  // fetch FIRST and calling writeText after loses it, which throws
  // NotAllowedError in WKWebView (iOS) every single time — the button read
  // "Could not copy, try again" forever on the target platform. Handing
  // ClipboardItem a pending promise keeps the write attached to the tap.
  // Safari-only API, so fall back to the plain path where it is absent.
  async function copy() {
    setState('busy')
    const json = fetchMyExport(userId).then((p) => JSON.stringify(p, null, 2))
    try {
      if (typeof ClipboardItem !== 'undefined' && 'write' in navigator.clipboard) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': json.then((t) => new Blob([t], { type: 'text/plain' })),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(await json)
      }
      setState('copied')
      setTimeout(() => setState((s) => (s === 'copied' ? 'idle' : s)), 2500)
    } catch {
      // The write rejects whether the fetch or the copy failed. They are
      // different problems, so ask the fetch which one it was.
      const gathered = await json.then(
        () => true,
        () => false,
      )
      setState(gathered ? 'copyFailed' : 'gatherFailed')
    }
  }

  return (
    <div>
      <p className="t-body text-muted">
        Everything you made here, to paste wherever you like: your scores, one-liners, takes, saved films, lists and
        rubrics, as JSON.
      </p>
      {(state === 'gatherFailed' || state === 'copyFailed') && (
        <Problem className="bleed-x mt-4">
          {state === 'gatherFailed' ? 'Your data could not be gathered. Try again.' : 'It could not be copied. Try again.'}
        </Problem>
      )}
      <CtaButton bleed tone="quiet" disabled={state === 'busy'} onClick={() => void copy()} className="mt-4">
        {state === 'busy' ? 'Gathering it…' : state === 'copied' ? 'Copied' : 'Copy my data'}
        {state === 'copied' && <CheckIcon />}
      </CtaButton>
    </div>
  )
}

function SignOut({ onStay, ...line }: LineState & { onStay: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function leave() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await signOutWithPushCleanup()
    } catch {
      // The server refused or could not be reached. signOutLocal covers the
      // first case (a session the server no longer accepts is dropped here);
      // with no connection nothing can be dropped, because signing out also
      // takes this device's push token off the account.
      try {
        await signOutLocal()
      } catch {
        // falls through to the message
      }
      // A sign out that worked takes this screen away with the session. Still
      // being here means neither attempt took, so say so and say what helps.
      setBusy(false)
      setFailed(true)
    }
  }

  return (
    <SettingLine name="Sign out" {...line}>
      <Ask
        question="Sign out of this device?"
        note="Everything you scored is here when you come back."
        yes="Sign out"
        no="Stay"
        tone="main"
        busy={busy}
        busyLabel="Signing out…"
        onYes={() => void leave()}
        onNo={onStay}
      />
      {failed && <Problem className="bleed-x mt-0.5">That did not go through. Check your connection and try again.</Problem>}
    </SettingLine>
  )
}

/** App Review 5.1.1(v): an account can be deleted from inside the app. */
function DeleteAccount({ onKeep, ...line }: LineState & { onKeep: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await deleteMyAccount()
      // The server no longer knows us; clear the local session and let App's
      // auth listener land on the sign-in screen.
      await signOutLocal()
    } catch (err) {
      setError(saidWhy(err, 'Your account could not be deleted. Try again.'))
      setBusy(false)
    }
  }

  return (
    <SettingLine danger name="Delete your account" {...line}>
      <p className="t-h3">This is for good.</p>
      <p className="t-body mt-1.5 text-muted">
        Your scores, one-liners, takes, lists and page are erased. A group you own passes to whoever has been in it
        longest; a group with only you in it goes too. A Reveal you were part of keeps the others' scores.
      </p>
      <div className="bleed-x mt-5 flex flex-col gap-0.5">
        <input
          type="text"
          placeholder="Type DELETE to go on"
          aria-label="Type DELETE to go on"
          // iOS capitalises only the first letter of a field, so "Delete"
          // never matched and the button stayed off with no hint why.
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          value={typed}
          disabled={busy}
          onChange={(e) => setTyped(e.target.value)}
          className={fieldClass}
          style={{ minHeight: 60, paddingInline: 20 }}
        />
        {error && <Problem>{error}</Problem>}
        <CtaButton tone="danger" disabled={busy || typed.trim() !== 'DELETE'} onClick={() => void remove()}>
          {busy ? 'Deleting…' : 'Delete my account'}
        </CtaButton>
        <CtaButton
          tone="quiet"
          disabled={busy}
          onClick={() => {
            setTyped('')
            setError(null)
            onKeep()
          }}
        >
          Keep my account
        </CtaButton>
      </div>
    </SettingLine>
  )
}
