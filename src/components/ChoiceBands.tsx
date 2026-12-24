import { CheckIcon } from './ui'

/**
 * One choice among a few that need a sentence each: every option says what it
 * means, and the chosen one is lit. A tap saves at once, so these are buttons
 * rather than radios, which a keyboard would change just by passing over them.
 */
export function ChoiceBands<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
  className = '',
}: {
  /** What is being chosen, for screen readers. */
  label: string
  value: T
  options: readonly { value: T; name: string; note?: string }[]
  disabled?: boolean
  onChange: (next: T) => void
  className?: string
}) {
  return (
    <div role="group" aria-label={label} className={`bleed-x flex flex-col gap-0.5 ${className}`}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => !on && onChange(o.value)}
            className={`min-h-14 w-full px-5 py-3 text-left transition-colors ${
              on ? 'bg-accent text-on-accent' : 'bg-surface active:bg-surface-2'
            }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="t-row">{o.name}</span>
              {on && <CheckIcon />}
            </span>
            {o.note && <span className={`t-small mt-0.5 block ${on ? '' : 'text-muted'}`}>{o.note}</span>}
          </button>
        )
      })}
    </div>
  )
}
