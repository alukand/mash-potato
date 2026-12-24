export type TabId = 'home' | 'discover' | 'rate' | 'messages' | 'profile'

const TABS: { id: TabId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'discover', label: 'Discover' },
  // 'rate' is the id push links and stored tabs already use; the word on
  // screen is what the page is: your groups and their nights.
  { id: 'rate', label: 'Groups' },
  { id: 'messages', label: 'Messages' },
  { id: 'profile', label: 'You' },
]

interface BottomNavProps {
  active: TabId
  onSelect: (tab: TabId) => void
  /** Unread messages: the number, beside the word. */
  unread?: number
  /** First-run tour: this tab is the one being talked about. */
  highlight?: TabId | null
}

/** Five words. No icons: every one of them would need the word anyway. */
export function BottomNav({ active, onSelect, unread = 0, highlight = null }: BottomNavProps) {
  return (
    <nav aria-label="Main navigation" className="mp-tabs">
      {TABS.map(({ id, label }) => {
        const waiting = id === 'messages' && unread > 0 ? (unread > 99 ? '99+' : String(unread)) : null
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            aria-current={id === active ? 'page' : undefined}
            aria-label={waiting ? `${label}, ${waiting} unread` : undefined}
            // the first-run tour cuts its spotlight around these
            data-tour={`tab-${id}`}
            className={`mp-tab ${id === highlight ? 'mp-tour-pulse' : ''}`}
          >
            <span className="mp-tab-bold" aria-hidden>
              {label} {waiting}
            </span>
            <span>
              {label} {waiting && <b className="font-black text-accent">{waiting}</b>}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
