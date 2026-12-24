import type { MemberInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import { Avatar } from './avatars'

export interface CategorySpread {
  id: string
  label: string
  weightPct: number
  mean: number
  min: number
  max: number
  dots: { memberId: string; score: number }[]
}

const STACK = 4

/**
 * Every category as a bar from its lowest score to its highest, with the faces
 * standing at the numbers they gave. A long bar is a disagreement; the longest
 * one is dark, because dark means split.
 */
export function WhoGaveWhat({
  categories,
  splitKey,
  members,
  userId,
  cards,
}: {
  categories: CategorySpread[]
  /** The most contested category, when there is a real split. */
  splitKey: string | null
  members: MemberInfo[]
  userId: string
  /** How many cards are in: a category fewer people scored says so. */
  cards: number
}) {
  const nameOf = (id: string) => (id === userId ? 'You' : (members.find((m) => m.userId === id)?.displayName ?? 'Member'))
  return (
    <ul className="bleed-x flex flex-col gap-2">
      {categories.map((c) => {
        const slots = c.max - c.min + 1
        const at = (score: number) => c.dots.filter((d) => d.score === score)
        return (
          // The bar keeps its true place on the 1 to 10 line. When a low score
          // leaves no room beside it for the name, the row wraps and the name
          // stands above.
          <li key={c.id} className="flex flex-wrap items-center">
            <div className="py-1 pl-5 pr-3">
              <p className="t-small whitespace-nowrap font-semibold">{c.label}</p>
              <p className="t-mash mt-1.5" style={{ fontSize: 38 }}>
                {c.mean.toFixed(1)}
              </p>
              {c.dots.length < cards && (
                <p className="t-small mt-1.5">
                  {c.dots.length} of {cards}
                </p>
              )}
            </div>
            <div className="ml-auto" style={{ width: `${(11 - c.min) * 10}%` }}>
              <div
                className={`flex min-h-[72px] items-end pb-1.5 pt-2 ${
                  c.id === splitKey ? 'bg-dim text-light' : 'bg-surface'
                }`}
                style={{ width: `${(slots / (11 - c.min)) * 100}%` }}
              >
                {Array.from({ length: slots }, (_, i) => c.min + i).map((score) => {
                  const here = at(score)
                  return (
                    <span key={score} className="flex min-w-0 flex-1 flex-col items-center">
                      {here.slice(0, STACK).map((d) => {
                        const m = members.find((x) => x.userId === d.memberId)
                        return (
                          <span key={d.memberId} className="-mb-px" aria-hidden>
                            <Avatar
                              avatarKey={m?.avatarKey}
                              displayName={m?.displayName ?? 'Member'}
                              color={colorForMember(members, d.memberId)}
                              size={24}
                            />
                          </span>
                        )
                      })}
                      {here.length > STACK && <span className="t-small leading-none">+{here.length - STACK}</span>}
                      {here.length > 0 && (
                        <>
                          <span aria-hidden className="t-num mt-1" style={{ fontSize: 18, fontWeight: 650 }}>
                            {score}
                          </span>
                          <span className="sr-only">
                            {here.map((d) => nameOf(d.memberId)).join(', ')}: {score}.
                          </span>
                        </>
                      )}
                    </span>
                  )
                })}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
