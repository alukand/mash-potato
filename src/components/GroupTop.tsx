import { useId, useState } from 'react'
import type { GroupInfo } from '../lib/api'
import { Chevron, GroupMark, PlusIcon, SettingsButton } from './ui'

/**
 * The top of a group's page. The name is the way to your other groups, because
 * it is what you look at to know which one you are in. The corner beside it
 * goes into Settings and, from there, back out.
 */
export function GroupTop({
  group,
  groups,
  settingsOpen,
  onToggleSettings,
  onSwitchGroup,
  onCreateGroup,
}: {
  group: GroupInfo
  groups: GroupInfo[]
  settingsOpen: boolean
  onToggleSettings: () => void
  onSwitchGroup: (groupId: string) => void
  onCreateGroup: () => void
}) {
  const [switching, setSwitching] = useState(false)
  const id = useId()
  // The chevron keeps the last word company: on a line of its own it would
  // point at nothing. A very long word is let go, so that it can still break.
  const cut = group.name.lastIndexOf(' ') + 1
  const last = group.name.slice(cut)
  // Eighty characters are allowed, and at full size that is half a screen of name.
  const long = !settingsOpen && group.name.length > 40

  return (
    <header className="pt-safe">
      <div className="flex items-start justify-between gap-3">
        <h1 className={`${long ? 't-h2 pt-1.5' : 't-h1'} min-w-0 flex-1 break-words`}>
          {settingsOpen ? (
            'Settings'
          ) : (
            <button
              type="button"
              aria-expanded={switching}
              aria-controls={switching ? id : undefined}
              onClick={() => setSwitching(!switching)}
              className="min-h-11 max-w-full text-left"
            >
              {group.name.slice(0, cut)}
              <span className={last.length <= 12 ? 'whitespace-nowrap' : undefined}>
                {last}
                <span className="ml-1.5 inline-block align-[-0.02em]">
                  <Chevron open={switching} size={24} />
                </span>
              </span>
              <span className="sr-only">, switch group</span>
            </button>
          )}
        </h1>
        <SettingsButton
          open={settingsOpen}
          onClick={() => {
            setSwitching(false)
            onToggleSettings()
          }}
        />
      </div>
      {/* an owner's first line in there is the name itself */}
      {settingsOpen && group.role !== 'owner' && <p className="t-body mt-1.5 break-words text-muted">{group.name}</p>}

      {switching && !settingsOpen && (
        <nav id={id} aria-label="Your groups" className="bleed-x mp-rise mt-4">
          <ul className="flex flex-col gap-0.5">
            {groups
              .filter((g) => g.id !== group.id)
              .map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => onSwitchGroup(g.id)}
                    className="flex min-h-16 w-full items-center gap-4 bg-surface pr-5 text-left active:bg-surface-2"
                  >
                    <GroupMark groupId={g.id} name={g.name} size={64} className="!h-auto min-h-16 self-stretch" />
                    <span className="t-h3 min-w-0 flex-1 break-words py-2">{g.name}</span>
                  </button>
                </li>
              ))}
            <li>
              <button
                type="button"
                onClick={onCreateGroup}
                className="flex min-h-16 w-full items-center gap-4 bg-surface pr-5 text-left active:bg-surface-2"
              >
                <span aria-hidden className="grid size-16 shrink-0 place-items-center bg-surface-2">
                  <PlusIcon size={26} />
                </span>
                <span className="t-h3">New group</span>
              </button>
            </li>
          </ul>
        </nav>
      )}
    </header>
  )
}
