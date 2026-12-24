import type { ReactNode } from 'react'
import { Still } from './Film'
import { FitTitle } from './FitTitle'
import { BackButton, IconButton } from './ui'

/** 400px of film under the clock: enough to know it, short enough that the way in is on the first screen. */
const HEIGHT = 'calc(400px + env(safe-area-inset-top))'

/** The top of a film's own page: its still with the lights down, its name across the width, its facts. */
export function TitleHero({
  title,
  facts,
  picturePath,
  posterPath,
  onBack,
  onSend,
  children,
}: {
  title: string
  facts: string
  /** The wide image: the film's, the show's, or the episode's own frame. */
  picturePath: string | null
  posterPath: string | null
  onBack: () => void
  /** Send it to a chat. Absent where there is nobody to send it as, or no card for it. */
  onSend?: () => void
  /** More to say about it tonight: who has locked. */
  children?: ReactNode
}) {
  return (
    <header className="relative">
      <Still backdropPath={picturePath} posterPath={posterPath} className="!absolute inset-0" />
      <div className="relative flex flex-col px-5 pb-4" style={{ minHeight: HEIGHT }}>
        <div className="pt-safe">
          <div className="flex min-h-11 items-center justify-between">
            <BackButton onClick={onBack} />
            {onSend && (
              <IconButton label="Send to a chat" onClick={onSend} className="-mr-2.5">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.7" aria-hidden>
                  <path d="M21.5 2.5 14.6 21l-3.9-7.7L3 9.4l18.5-6.9ZM21.5 2.5 10.7 13.3" />
                </svg>
              </IconButton>
            )}
          </div>
        </div>
        <div className="mt-auto pt-8">
          <FitTitle className="mb-4">{title}</FitTitle>
          {facts && <p className="t-body text-balance">{facts}</p>}
          {children}
        </div>
      </div>
    </header>
  )
}

/** The same shape while the details load: the way back works from the first frame. */
export function TitleHeroLoading({ onBack }: { onBack: () => void }) {
  return (
    <div role="status">
      <div className="relative" style={{ minHeight: HEIGHT }}>
        <div aria-hidden className="mp-skeleton" style={{ position: 'absolute', inset: 0 }} />
        <div className="pt-safe relative px-5">
          <BackButton onClick={onBack} />
        </div>
      </div>
      <span className="sr-only">Finding the details…</span>
      <div aria-hidden className="mt-0.5 flex flex-col gap-0.5">
        <div className="mp-skeleton h-[60px]" />
        <div className="flex gap-0.5">
          <div className="mp-skeleton h-[60px] flex-1" />
          <div className="mp-skeleton h-[60px] flex-1" />
        </div>
      </div>
    </div>
  )
}
