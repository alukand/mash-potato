import { useState } from 'react'
import type { WatchProvider, WatchProviders } from '../lib/api'
import { listNames } from '../lib/nightWords'
import { Action, Arrow, Chevron, JustWatchCredit, ProviderLogo, SectionTitle } from './ui'

/** Services standing in a line from the page's edge, like posters do. */
function Logos({ items, size }: { items: WatchProvider[]; size: number }) {
  return (
    <ul className="bleed-x flex gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((p) => (
        <li key={p.name} className="shrink-0">
          <ProviderLogo provider={p} size={size} />
        </li>
      ))}
    </ul>
  )
}

const names = (items: WatchProvider[]) => listNames(items.map((p) => p.name))

/**
 * Can we put this on tonight? What streams it comes first, by name and by logo.
 * Paying for it waits behind a word, unless paying is the only way.
 */
export function TitleWatch({ watch }: { watch: WatchProviders }) {
  const [open, setOpen] = useState(false)
  const { stream, rent, buy, link } = watch
  if (stream.length + rent.length + buy.length === 0) return null

  const paid = rent.length > 0 ? rent : buy
  const answer =
    stream.length > 0
      ? `It is on ${names(stream)}.`
      : `Nothing streams it right now. You can ${rent.length > 0 ? 'rent' : 'buy'} it on ${names(paid)}.`
  // with nothing streaming, the first way to pay is already on the page
  const behind = [
    { label: 'Rent it', items: stream.length > 0 ? rent : [] },
    { label: 'Buy it', items: stream.length > 0 || rent.length > 0 ? buy : [] },
  ].filter((row) => row.items.length > 0)

  return (
    <section aria-labelledby="title-watch">
      <SectionTitle id="title-watch" note={answer}>
        Where to watch
      </SectionTitle>
      <Logos items={stream.length > 0 ? stream : paid} size={72} />
      <div className="mt-1.5">
        {behind.length > 0 && (
          <Action expanded={open} icon={<Chevron open={open} />} onClick={() => setOpen(!open)}>
            {behind.length === 2 ? 'Rent or buy' : behind[0].label}
          </Action>
        )}
        {open && (
          <div className="mp-rise flex flex-col gap-4 pb-3">
            {behind.map((row) => (
              <div key={row.label}>
                {behind.length === 2 && <h3 className="t-small mb-2 font-bold">{row.label}</h3>}
                <Logos items={row.items} size={52} />
              </div>
            ))}
          </div>
        )}
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="mp-act">
            <span className="min-w-0">Every way to watch it</span>
            <Arrow />
          </a>
        )}
      </div>
      <JustWatchCredit />
    </section>
  )
}
