import { FitTitle } from './FitTitle'
import { Mascot } from './Mascot'
import { StatusStrip } from './StatusStrip'
import { Action, BackButton, CtaButton } from './ui'

// App Store guideline 1.2 requires a terms/EULA agreement carrying an explicit
// zero-tolerance stance on objectionable content and abusive users, and it must
// be presented BEFORE a user registers or logs in — not at first post, where
// this app used to gate it (that is what got 1.0 (36) rejected).
//
// It sits in front of the auth form, NOT in front of the app: browsing is not
// account based and must stay open (guideline 5.1.1(v), the previous
// rejection). So the order is: browse freely -> tap Sign in -> agree -> sign in.

export const TERMS_URL = 'https://mashpotato.app/terms'
export const PRIVACY_URL = 'https://mashpotato.app/privacy'

/** The two documents, wherever agreeing to them comes up. */
export function TermsLinks() {
  const link = 'font-bold text-text underline decoration-2 underline-offset-4'
  return (
    <>
      <a href={TERMS_URL} target="_blank" rel="noreferrer" className={link}>
        Terms of Use
      </a>{' '}
      and{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className={link}>
        Privacy Policy
      </a>
    </>
  )
}

const RULES: [string, string][] = [
  ['Checked before it posts', 'Every comment and message goes through a filter first.'],
  [
    'Report anything, block anyone',
    'Blocking hides them from you straight away and tells us about it.',
  ],
  [
    'Reviewed within 24 hours',
    'We read every report. What breaks these rules is removed, and the account that posted it is ejected.',
  ],
  // the age in the Terms of Use, section 1
  ['13 or older', 'And old enough to agree to these terms where you live.'],
]

interface TermsGateProps {
  onAgree: () => void
  /** Back to browsing: agreeing must never be the only way out. */
  onBack?: () => void
}

export function TermsGate({ onAgree, onBack }: TermsGateProps) {
  return (
    <main className="mp-column mx-auto flex min-h-dvh w-full max-w-[480px] flex-col px-5">
      <StatusStrip />
      <div className="mp-rise">
        <header className="pt-safe relative">
          <div className="min-h-11">{onBack && <BackButton onClick={onBack} />}</div>
          <div className="flex items-end justify-between gap-2">
            <h1 className="t-h1 relative z-10 pb-6" style={{ fontSize: 'clamp(46px, 14.8vw, 58px)' }}>
              Before you join
            </h1>
            <Mascot flip className="relative z-10 -mb-2.5 -mr-3 w-[clamp(136px,45vw,176px)] shrink-0" />
          </div>
        </header>

        <section className="bleed bg-surface pb-6 pt-6">
          <FitTitle as="h2" maxSize={64} maxHeight={260}>
            No tolerance for objectionable content or abusive users.
          </FitTitle>
          <p className="t-body mt-4">
            Hateful, harassing, threatening, sexually explicit and illegal content is not allowed anywhere in the app.
            That goes for comments, group chats and messages alike.
          </p>
        </section>
        <ul className="bleed-x mt-0.5 flex flex-col gap-0.5">
          {RULES.map(([name, note]) => (
            <li key={name} className="bg-surface px-5 py-3.5">
              <p className="t-h3">{name}</p>
              <p className="t-body mt-1 text-muted">{note}</p>
            </li>
          ))}
        </ul>
        <p className="t-body mt-5 text-muted">
          Agreeing accepts the <TermsLinks />.
        </p>
        {onBack && (
          <Action onClick={onBack} className="mb-3 mt-1">
            Keep browsing
          </Action>
        )}
      </div>
      <div className="mp-last bleed-x sticky bottom-0 z-20 mt-auto">
        <CtaButton onClick={onAgree}>I agree to these rules</CtaButton>
      </div>
    </main>
  )
}
