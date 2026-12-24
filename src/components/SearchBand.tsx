import { useRef } from 'react'
import { CloseIcon } from './ui'

/**
 * The search a page is about: a band across the whole screen, set in the size
 * a film's name is, because that is what gets typed into it. The mark at its
 * end is a glass until there is something to clear.
 */
export function SearchBand({
  value,
  onChange,
  label,
  placeholder,
  autoFocus = false,
  className = '',
}: {
  value: string
  onChange: (next: string) => void
  /** Accessible name. */
  label: string
  placeholder: string
  /** Only when a tap asked for this search. */
  autoFocus?: boolean
  className?: string
}) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <form
      role="search"
      className={`bleed-x relative ${className}`}
      // Results are already there as you type: the keyboard's own search key
      // only has to get out of their way.
      onSubmit={(e) => {
        e.preventDefault()
        field.current?.blur()
      }}
    >
      <input
        ref={field}
        type="search"
        autoFocus={autoFocus}
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={200}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // the size is marked important because fields are held to 16px on touch
        // screens (index.css), which is a floor for iOS and not a wish
        className="mp-field t-h2 h-24 appearance-none !pl-5 !pr-[72px] !text-[clamp(28px,9.2vw,36px)] !font-black [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            onChange('')
            field.current?.focus()
          }}
          className="absolute inset-y-0 right-0 grid w-[68px] place-items-center"
        >
          <CloseIcon size={26} />
        </button>
      ) : (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 grid w-[68px] place-items-center">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 7 7" />
          </svg>
        </span>
      )}
    </form>
  )
}
