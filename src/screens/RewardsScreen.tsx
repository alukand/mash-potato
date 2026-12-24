import { useEffect, useState } from 'react'
import { claimToday, refreshRewards, useRewards } from '../lib/rewardsStore'
import { entryLabel, isWaiting, nextClaimLabel, tokenCount } from '../lib/rewards'
import type { RewardsSummary, TokenKind } from '../lib/rewards'
import { TokenCoin } from '../components/Tokens'
import { CtaButton, PageHead, Problem, SectionTitle } from '../components/ui'
import { useFeatureFlag, useFeatureFlagsReady } from '../lib/flags'

// Your tokens: the balance, today's token, how to earn more, and every entry.
// Everything shown comes from the server's own rules (my_rewards), so the
// amounts and caps here can never disagree with what actually pays.
//
// Spending is deliberately unpromised: "ways to spend tokens are on the way",
// no gift cards, no dates, until redemption actually exists.

function EarnRow({ label, hint, amount, progress }: { label: string; hint: string; amount: string; progress?: string }) {
  return (
    <li className="flex items-center justify-between gap-5 py-3.5">
      <span className="min-w-0">
        <span className="t-row block">{label}</span>
        <span className="t-small mt-1 block text-muted">
          {hint}
          {progress && ` ${progress}`}
        </span>
      </span>
      <span className="t-num shrink-0" style={{ fontSize: 34 }}>
        {amount}
      </span>
    </li>
  )
}

function howToEarn(r: RewardsSummary) {
  const tokens = (k: TokenKind) => r.rules[k]?.tokens ?? 0
  const cap = (k: TokenKind) => r.rules[k]?.dailyCap ?? null
  const today = (k: 'rating_solo' | 'rating_group' | 'take') => {
    const c = cap(k)
    return c === null ? undefined : `${r.today[k] ?? 0} of ${c} today.`
  }
  const minChars = r.rules.take_bonus?.minChars ?? 300
  const hold = r.rules.take_bonus?.holdHours ?? 48
  return [
    { key: 'group', label: 'Rate a film with your group', hint: 'Lock your card in a movie night that reaches its Reveal.', amount: `+${tokens('rating_group')}`, progress: today('rating_group') },
    { key: 'solo', label: 'Rate a film solo', hint: 'Your first rating of a film.', amount: `+${tokens('rating_solo')}`, progress: today('rating_solo') },
    { key: 'take', label: 'Write a take on a film', hint: "Any length, on the film's page.", amount: `+${tokens('take')}`, progress: today('take') },
    { key: 'long', label: 'Write a long one', hint: `${minChars} characters or more, once it has stayed up for ${hold} hours.`, amount: `+${tokens('take_bonus')}` },
    { key: 'react', label: 'Get a reaction to your take', hint: 'The first one somebody else leaves.', amount: `+${tokens('take_reaction')}` },
    { key: 'daily', label: 'Open the app', hint: 'One to claim every day.', amount: `+${tokens('daily_claim')}` },
  ]
}

export function RewardsScreen({ userId, onBack }: { userId: string; onBack: () => void }) {
  const rewards = useRewards(userId)
  const rewardsOn = useFeatureFlag('rewards')
  const flagsReady = useFeatureFlagsReady()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  // The store keeps quiet when a read fails (tokens must never break the
  // screen they sit on), so here "the read is over and there is still
  // nothing" is the only sign of one. Only a read made with the flag on
  // counts: off, the store reads nothing at all.
  const [settled, setSettled] = useState(false)
  /** Bumped by "Try again" to read the tokens once more. */
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let stale = false
    setSettled(false)
    const done = () => {
      if (!stale && rewardsOn) setSettled(true)
    }
    void refreshRewards(userId).then(done, done)
    return () => {
      stale = true
    }
  }, [userId, rewardsOn, tries])

  // the countdown to the next daily token stays honest while you look at it
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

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
    <div className="px-5 pb-12">
      <PageHead onBack={onBack} note="Only you can see this.">
        Your tokens
      </PageHead>

      {!rewards &&
        (flagsReady && !rewardsOn ? (
          <p className="t-body">Tokens are not available right now. Anything you have earned is still yours.</p>
        ) : rewardsOn && settled ? (
          <Problem className="bleed-x" onRetry={() => setTries((n) => n + 1)}>
            Your tokens could not load.
          </Problem>
        ) : (
          <p role="status" className="t-body text-muted">
            Counting…
          </p>
        ))}

      {rewards && (
        <div className="flex flex-col gap-12">
          <section className="mp-rise">
            <p className="flex items-center gap-4">
              <TokenCoin size={72} />
              <span className="t-num" style={{ fontSize: 120, lineHeight: 0.8 }}>
                {rewards.balance}
              </span>
              <span className="sr-only">{rewards.balance === 1 ? 'token' : 'tokens'}</span>
            </p>
            {rewards.pending > 0 && (
              <p className="t-body mt-5">
                {tokenCount(rewards.pending, true)} on the way. The bonus for a long take comes after{' '}
                {rewards.rules.take_bonus?.holdHours ?? 48} hours.
              </p>
            )}
            {rewards.claimedToday ? (
              <p className="t-body mt-5 text-muted">
                You have today's. The next one is ready {nextClaimLabel(rewards.nextClaimAt, now)}.
              </p>
            ) : (
              <CtaButton bleed onClick={() => void claim()} disabled={busy} className="mt-7">
                {busy ? 'One moment…' : "Claim today's token"}
              </CtaButton>
            )}
            {failed && <Problem className="bleed-x">That did not go through. Try again.</Problem>}
          </section>

          {/* Straight from the server's rules, so it can never promise wrong. */}
          <section>
            <SectionTitle note="A film pays once for your rating and once for your take. What you say never changes what you earn.">
              How to earn them
            </SectionTitle>
            <ul>
              {howToEarn(rewards).map((row) => (
                <EarnRow key={row.key} label={row.label} hint={row.hint} amount={row.amount} progress={row.progress} />
              ))}
            </ul>
          </section>

          {/* Nothing promised until it exists. */}
          <section>
            <SectionTitle>What they are for</SectionTitle>
            <p className="t-body">Ways to spend them are on the way. Your balance carries over.</p>
          </section>

          <section>
            <SectionTitle>Where they came from</SectionTitle>
            {rewards.history.length === 0 ? (
              <p className="t-body text-muted">Nowhere yet. Claim today's token, or score a film.</p>
            ) : (
              <ul>
                {rewards.history.map((e) => {
                  const waiting = isWaiting(e, now)
                  const off = e.status === 'void'
                  return (
                    <li key={e.id} className="flex items-center justify-between gap-5 py-2.5">
                      <span className="min-w-0">
                        <span className={`t-body block break-words ${off ? 'text-muted line-through' : ''}`}>{entryLabel(e, now)}</span>
                        <span className="t-small block text-muted">
                          {new Date(e.createdAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
                          {waiting ? ', on the way' : ''}
                        </span>
                      </span>
                      <span className={`t-num shrink-0 ${off || waiting ? 'text-muted' : ''}`} style={{ fontSize: 26 }}>
                        {e.amount > 0 ? `+${e.amount}` : `−${Math.abs(e.amount)}`}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <p className="t-small text-muted">
            Tokens have no cash value. They cannot be bought, sold or transferred, and they are removed if you delete
            your account. How tokens work may change; see the{' '}
            <a href="https://mashpotato.app/terms" target="_blank" rel="noreferrer" className="underline decoration-2 underline-offset-4">
              Terms
            </a>
            .
          </p>
        </div>
      )}
    </div>
  )
}
