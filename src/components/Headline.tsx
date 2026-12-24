import { sentences } from '../lib/nightWords'

/** "United on Acting. Split over Pacing.", a sentence to a line. */
export function Headline({ children }: { children: string }) {
  return sentences(children).map((s, i) => (
    <span key={i} className="block">
      {s}{' '}
    </span>
  ))
}
