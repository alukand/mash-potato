import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { colorForGroup, initialOf } from '../lib/palette'
import { fetchWatchProviders, posterUrl } from '../lib/api'
import type { WatchProvider, WatchProviders } from '../lib/api'
import { rubricRowsForMode, TASTE_MODES } from '../lib/rubricCatalog'
import type { TasteMode } from '../lib/rubricCatalog'

// The parts every screen is built from (DESIGN.md, "House Lights"). They name
// roles, never colours, so each one is right with the lights up or down.

/** The one text field: a dark band, a light edge while you are in it. */
export const fieldClass = 'mp-field'

/** The same field where it shares a line with a button. */
export const fieldClassSm = 'mp-field min-w-0 flex-1'

export function Arrow({ className = '' }: { className?: string }) {
  return (
    <svg className={`mp-arrow ${className}`} width="26" height="19" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="3.2" aria-hidden>
      <path d="M1 10h24M17 2l8 8-8 8" />
    </svg>
  )
}

interface CtaButtonProps {
  /** main: the one thing to do here. quiet: the other way. danger: it cannot be undone. */
  tone?: 'main' | 'quiet' | 'danger'
  /** sm sits inside a line; the default is a band the width of its container. */
  size?: 'sm'
  /** Runs to the edges of the page. */
  bleed?: boolean
  /** It takes you somewhere. */
  arrow?: boolean
  type?: 'button' | 'submit'
  disabled?: boolean
  onClick?: () => void
  /** Position only (margins, flex). Never size, colour or type. */
  className?: string
  children: ReactNode
}

/** A filled action: a band of the film's own light. One main per screen. */
export function CtaButton({
  tone = 'main',
  size,
  bleed = false,
  arrow = false,
  type = 'button',
  disabled,
  onClick,
  className = '',
  children,
}: CtaButtonProps) {
  const button = (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      data-tone={tone}
      data-size={size}
      className={`mp-btn ${bleed ? '' : className}`}
    >
      {typeof children === 'string' ? <span className="min-w-0">{children}</span> : children}
      {arrow && <Arrow />}
    </button>
  )
  return bleed ? <div className={`bleed-x ${className}`}>{button}</div> : button
}

/** A quiet action: a line of words the width of the page, and a mark at its end. */
export function Action({
  onClick,
  disabled,
  icon,
  expanded,
  className = '',
  children,
}: {
  onClick: () => void
  disabled?: boolean
  /** Defaults to the arrow. Null for none. */
  icon?: ReactNode
  expanded?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-expanded={expanded} className={`mp-act ${className}`}>
      <span className="min-w-0">{children}</span>
      {icon === undefined ? <Arrow /> : icon}
    </button>
  )
}

/** Something went wrong. Says what, next to the thing, with the way to try again. */
export function Problem({
  onRetry,
  retryLabel = 'Try again',
  className = '',
  children,
}: {
  onRetry?: () => void
  retryLabel?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div role="alert" className={`mp-problem ${className}`}>
      <div className="min-w-0 flex-1">
        {children}
        {onRetry && (
          <button type="button" onClick={onRetry} className="-mb-2 flex min-h-11 items-center font-bold underline decoration-2 underline-offset-4">
            {retryLabel}
          </button>
        )}
      </div>
    </div>
  )
}

/** A section's name, and optionally one line under it and one control beside it. */
export function SectionTitle({
  id,
  note,
  action,
  className = '',
  children,
}: {
  id?: string
  note?: ReactNode
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={`mb-3 ${className}`}>
      <div className="flex items-end justify-between gap-4">
        <h2 id={id} className="t-h2 min-w-0">{children}</h2>
        {action}
      </div>
      {note && <p className="t-body mt-1.5 text-muted">{note}</p>}
    </div>
  )
}

/** On or off. The label is the row it sits in, repeated here for screen readers. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className="mp-switch" />
  )
}

/** One choice among a few. */
export function Chip({
  on,
  onClick,
  disabled,
  label,
  className = '',
  children,
}: {
  on?: boolean
  onClick: () => void
  disabled?: boolean
  label?: string
  className?: string
  children: ReactNode
}) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} disabled={disabled} onClick={onClick} className={`mp-chip ${className}`}>
      {children}
    </button>
  )
}

/**
 * A poster. Where there is none, the title's first letter, or the whole title
 * when the poster is all there is to go by (`named`). Size it from outside.
 */
export function PosterImage({
  path,
  name,
  size = 'w185',
  named = false,
  className = '',
}: {
  path: string | null
  name: string
  size?: 'w92' | 'w185' | 'w342' | 'w500'
  /** Nothing beside the poster says what it is. */
  named?: boolean
  className?: string
}) {
  return (
    <span className={`mp-poster ${className}`} aria-hidden>
      {path ? (
        <img src={posterUrl(path, size)} alt="" loading="lazy" draggable={false} />
      ) : named ? (
        <span className="t-row flex h-full w-full items-end break-words p-2.5 text-left">
          <span className="line-clamp-5 min-w-0">{name}</span>
        </span>
      ) : (
        <span className="t-h2 grid h-full w-full place-items-center">{initialOf(name)}</span>
      )}
    </span>
  )
}

const LOCK = (
  <>
    <rect x="4" y="10" width="16" height="11" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </>
)

export function LockIcon({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className={`shrink-0 ${className}`} aria-hidden>
      {LOCK}
    </svg>
  )
}

export function CloseIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
      <path d="M4 4l16 16M20 4 4 20" />
    </svg>
  )
}

export function PlusIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="shrink-0" aria-hidden>
      <path d="M12 2v20M2 12h20" />
    </svg>
  )
}

export function CheckIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" className="shrink-0" aria-hidden>
      <path d="m3.5 12.5 6 6 11-13" />
    </svg>
  )
}

/** Points down; turn it with `open`. */
export function Chevron({ open = false, size = 20 }: { open?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden>
      <path d="m4 8 8 8 8-8" />
    </svg>
  )
}

interface VisibilityChipProps {
  isPublic: boolean
  /** When given, the chip is a toggle button; otherwise a static span. */
  onToggle?: () => void
  disabled?: boolean
  ariaLabel?: string
}

/** The one visibility vocabulary: a globe is public, a lock is private. */
export function VisibilityChip({ isPublic, onToggle, disabled, ariaLabel }: VisibilityChipProps) {
  const content = (
    <>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="shrink-0" aria-hidden>
        {isPublic ? (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
          </>
        ) : (
          LOCK
        )}
      </svg>
      {isPublic ? 'Public' : 'Private'}
    </>
  )
  if (!onToggle) {
    return <span className="t-small flex shrink-0 items-center gap-1.5 text-muted">{content}</span>
  }
  return (
    <button type="button" disabled={disabled} onClick={onToggle} aria-pressed={isPublic} aria-label={ariaLabel} className="mp-chip shrink-0">
      {content}
    </button>
  )
}

interface TasteModePickerProps {
  /** null while the default is still loading: nothing reads as chosen. */
  value: TasteMode | null
  onChange: (mode: TasteMode) => void
  disabled?: boolean
  className?: string
}

/**
 * The one recipe for choosing how a group scores: two bands, each showing its
 * own rubric at a glance so the difference is visible rather than described.
 */
export function TasteModePicker({ value, onChange, disabled = false, className = '' }: TasteModePickerProps) {
  return (
    <div className={`flex flex-col gap-0.5 ${className}`}>
      {(['casual', 'buff'] as const).map((mode) => {
        const picked = value === mode
        return (
          <button
            key={mode}
            type="button"
            disabled={disabled}
            onClick={() => onChange(mode)}
            aria-pressed={picked}
            className={`w-full px-5 py-4 text-left transition-colors disabled:opacity-60 ${
              picked ? 'bg-accent text-on-accent' : 'bg-surface text-text active:bg-surface-2'
            }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="t-h3">{TASTE_MODES[mode].plural}</span>
              {picked && <CheckIcon />}
            </span>
            <span className="t-small mt-1 block">{TASTE_MODES[mode].blurb}</span>
            <span className="t-small mt-2 block font-bold">
              {rubricRowsForMode(mode).map((r) => r.label).join(', ')}
            </span>
          </button>
        )
      })}
    </div>
  )
}

interface GroupMarkProps {
  groupId: string
  name: string
  /** Box size in px. */
  size?: number
  className?: string
}

/** A group's mark: its initial on a stable colour. People are circles, groups are squares. */
export function GroupMark({ groupId, name, size = 32, className = '' }: GroupMarkProps) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center font-black text-ink [font-stretch:75%] ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(13, Math.round(size * 0.62)), lineHeight: 1, backgroundColor: colorForGroup(groupId) }}
    >
      {initialOf(name)}
    </span>
  )
}

interface ExtraCategoryChipsProps {
  /** Session categories outside this member's own rubric (opt-in). */
  extras: { key: string; label: string; weight: number }[]
  /** Whether a key is currently on the member's card. */
  isOn: (key: string) => boolean
  disabled?: boolean
  onToggle: (key: string) => void
  className?: string
}

/**
 * The opt-in extras row: genre add-ons and groupmates' categories this
 * member does not carry. Tapping adds the category to their card (a row
 * appears); tapping again removes it. A skipped extra never lands on the
 * card, so its weight drops out of that member's personal denominator and
 * the group mean averages only the people who rated it.
 */
export function ExtraCategoryChips({ extras, isOn, disabled = false, onToggle, className = '' }: ExtraCategoryChipsProps) {
  if (extras.length === 0) return null
  return (
    <div className={className}>
      <h3 className="t-h3">Extras, if you want them</h3>
      <p className="t-small mb-3 mt-1 text-muted">
        Skip one and it is just not on your card. Your number is worked out without it.
      </p>
      <div className="flex flex-wrap gap-2">
        {extras.map((e) => {
          const on = isOn(e.key)
          return (
            <Chip key={e.key} on={on} disabled={disabled} onClick={() => onToggle(e.key)}>
              {on ? <CheckIcon size={16} /> : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" className="shrink-0" aria-hidden>
                  <path d="M12 3v18M3 12h18" />
                </svg>
              )}
              {e.label}
            </Chip>
          )
        })}
      </div>
    </div>
  )
}

/** The app header's right-hand slot. Screens portal their top-right control here. */
export const HEADER_ACTION_ID = 'mp-header-action'

/**
 * Renders its child into the app header's right slot, so a screen owns the
 * control (and its state) while it appears in one fixed, predictable place.
 * Nothing renders when there is no header (the pushed view-stack), which is
 * correct: those screens carry their own Back row.
 */
export function HeaderAction({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setHost(document.getElementById(HEADER_ACTION_ID))
  }, [])
  if (!host) return null
  return createPortal(children, host)
}

/** A button that is only a mark. Always 44px, whatever the mark's size. */
export function IconButton({
  label,
  onClick,
  active = false,
  expanded,
  disabled,
  className = '',
  children,
}: {
  /** Accessible name; this button shows an icon only. */
  label: string
  onClick: () => void
  /** On/selected state. */
  active?: boolean
  expanded?: boolean
  disabled?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-expanded={expanded}
      className={`grid h-11 w-11 shrink-0 place-items-center transition-colors disabled:opacity-50 ${
        active ? 'bg-accent text-on-accent' : 'active:bg-surface'
      } ${className}`}
    >
      {children}
    </button>
  )
}

/** The one way back. Every pushed page has it in the same corner, at the same size. */
export function BackButton({ onClick, className = '' }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label="Back" className={`mp-icon-btn ${className}`}>
      <svg width="28" height="20" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="3.2" aria-hidden>
        <path d="M27 10H3M11 2l-8 8 8 8" />
      </svg>
    </button>
  )
}

/**
 * The top of a page pushed over the tabs: the way back, at most one control
 * across from it, then what this page is. A film's own page opens on its still
 * instead (ScoringTop, the title page).
 */
export function PageHead({
  onBack,
  action,
  note,
  children,
}: {
  onBack: () => void
  action?: ReactNode
  note?: ReactNode
  /** The page's name. */
  children: ReactNode
}) {
  return (
    <header className="pt-safe pb-7">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <BackButton onClick={onBack} />
        {action}
      </div>
      <h1 className="t-h1 mt-2 break-words">{children}</h1>
      {note && <div className="t-body mt-2 text-muted">{note}</div>}
    </header>
  )
}

/**
 * The settings entry point, identical on every screen that has one: a WORD in
 * the header's top-right slot. A bare cog reads as decoration.
 */
export function SettingsButton({ open, onClick, label = 'Settings' }: { open: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={open ? `Close ${label.toLowerCase()}` : label}
      data-tour="settings"
      className="mp-chip shrink-0"
      data-on={open || undefined}
    >
      {open ? 'Done' : label}
    </button>
  )
}

// ---- where to watch --------------------------------------------------------
//
// One recipe for provider logos, because the JustWatch attribution is a
// data-provider REQUIREMENT: re-typing this markup per screen is how a surface
// eventually ships without it.

export function ProviderLogo({ provider, size = 40 }: { provider: WatchProvider; size?: number }) {
  return provider.logoPath ? (
    <img src={posterUrl(provider.logoPath, 'w92')} alt={provider.name} title={provider.name} loading="lazy" className="object-cover" style={{ width: size, height: size }} />
  ) : (
    <span title={provider.name} className="grid place-items-center bg-surface-2 font-black" style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}>
      {provider.name.charAt(0)}
    </span>
  )
}

/** The credit every surface that shows provider data carries. */
export function JustWatchCredit({ className = '' }: { className?: string }) {
  return <p className={`text-[14px] text-muted ${className}`}>Streaming data by JustWatch</p>
}

/**
 * The one-line answer, for the screens where a group is COMMITTING to a title
 * (starting a round, voting, curating a watchlist). Fetches its own providers;
 * `fetchWatchProviders` memoises per title, so a row that reappears is free.
 *
 * Deliberately answers only "can we put this on tonight", so it leads with
 * streaming and mentions rent/buy only when nothing streams. Rent-and-buy
 * grids belong on the title page, where you went to read about the film.
 */
export function WhereToWatchLine({ tmdbId, mediaType, className = '' }: { tmdbId: number | null; mediaType: 'movie' | 'tv'; className?: string }) {
  const [watch, setWatch] = useState<WatchProviders | null>(null)

  useEffect(() => {
    if (tmdbId === null) return
    let cancelled = false
    fetchWatchProviders(tmdbId, mediaType)
      .then((w) => !cancelled && setWatch(w))
      // Availability is a nicety; a provider outage must never break the row
      // it is decorating.
      .catch(() => !cancelled && setWatch(null))
    return () => {
      cancelled = true
    }
  }, [tmdbId, mediaType])

  if (!watch) return null
  const paidOnly = watch.stream.length === 0 && watch.rent.length + watch.buy.length > 0
  if (watch.stream.length === 0 && !paidOnly) return null

  return (
    <span className={`t-small flex min-w-0 items-center gap-2 text-muted ${className}`}>
      {paidOnly ? 'Rent on' : 'On'}
      <span className="flex min-w-0 flex-wrap items-center gap-1">
        {(paidOnly ? [...watch.rent, ...watch.buy] : watch.stream).slice(0, 4).map((p) => (
          <ProviderLogo key={p.name} provider={p} size={24} />
        ))}
      </span>
    </span>
  )
}
