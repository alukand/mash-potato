import { useEffect, useState } from 'react'
import { claimToday, takeUnshownEarnings, useRewards } from '../lib/rewardsStore'
import type { TokensEarnedDetail } from '../lib/rewardsStore'
import { tokenCount } from '../lib/rewards'
import { CtaButton, Problem } from './ui'

// Tokens' small pieces: the token itself, the "+3 tokens" moment, and Home's
// daily one. The balance is private (DESIGN.md "Reward loop law"): it appears
// only to its owner, never beside anyone else's name.

/** A token is a small potato, in whatever colour the words beside it are. */
export function TokenCoin({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M14.8 1.7c4.7.6 7.8 4.7 7.3 9.6-.6 5.8-5 11-10.8 11-5.2 0-9.3-3.5-9.3-8.4C2 7.8 8.2.9 14.8 1.7Zm-6 7.2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm6.7-2.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm-1.7 7.7a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z"
      />
    </svg>
  )
}

/**
 * "+3 tokens" and what earned them, for a few seconds, whenever the
 * rewards store finds something newly earned. Mounted once by the app.
 */
export function TokenToast() {
  const [shown, setShown] = useState<(TokensEarnedDetail & { key: number }) | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = (detail: TokensEarnedDetail | null) => {
      if (!detail || detail.total <= 0) return
      setShown({ ...detail, key: Date.now() })
      clearTimeout(timer)
      timer = setTimeout(() => setShown(null), 3600)
    }
    // anything earned while the app was still loading
    show(takeUnshownEarnings())
    const onEarned = () => show(takeUnshownEarnings())
    window.addEventListener('mp:tokens-earned', onEarned)
    return () => {
      window.removeEventListener('mp:tokens-earned', onEarned)
      clearTimeout(timer)
    }
  }, [])

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-50 mx-auto max-w-[480px]">
      {shown && (
        <div
          key={shown.key}
          className="mp-rise mp-up flex items-center gap-3 px-5 pb-3.5"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 14px)' }}
        >
          <TokenCoin size={24} />
          <span className="t-row shrink-0">{tokenCount(shown.total, true)}</span>
          <span className="t-body min-w-0 truncate">{shown.label}</span>
        </div>
      )}
    </div>
  )
}

/** Home's daily token: there while it's unclaimed, gone once it isn't. */
export function DailyTokenStrip({ userId }: { userId: string }) {
  const rewards = useRewards(userId)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!rewards?.enabled || rewards.claimedToday) return null

  async function claim() {
    setBusy(true)
    setFailed(false)
    try {
      await claimToday(userId)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mp-rise bleed-x">
      <div className="flex min-h-[72px] items-center gap-4 bg-surface py-3 pl-5 pr-3">
        <TokenCoin size={30} />
        <p className="t-row min-w-0 flex-1">Today's token is ready</p>
        <CtaButton size="sm" onClick={() => void claim()} disabled={busy}>
          {busy ? 'One moment…' : 'Claim it'}
        </CtaButton>
      </div>
      {failed && <Problem>That did not go through. Try again.</Problem>}
    </section>
  )
}
