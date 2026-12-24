import { useEffect, useState } from 'react'
import { Sheet, SheetHead } from './Sheet'
import {
  cardShareMode,
  downloadRevealCard,
  renderRevealCard,
  shareRevealCard,
} from '../lib/shareCard'
import type { RevealCardInput } from '../lib/shareCard'
import { formatScore } from '../lib/scoring'
import { CtaButton, Problem } from './ui'
import { saidWhy } from '../lib/saidWhy'

interface ShareRevealSheetProps {
  card: RevealCardInput
  onClose: () => void
}

/**
 * Preview-then-send for the shareable Reveal.
 *
 * The preview is not decoration. This is the one control in the app that sends
 * group data OUT, and the card is drawn rather than screenshotted precisely so
 * it carries no names or personal scores — showing the user the actual image
 * before it leaves is what makes that claim checkable instead of a promise.
 */
export function ShareRevealSheet({ card, onClose }: ShareRevealSheetProps) {
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  // Which buttons this device gets (see cardShareMode); null while asking.
  const [mode, setMode] = useState<'native' | 'webShare' | 'download' | null>(null)
  const safe = card.titleName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'reveal'
  const fileName = `mashed-${safe.toLowerCase()}.png`

  useEffect(() => {
    void cardShareMode()
      .then(setMode)
      .catch(() => setMode('download'))
  }, [])

  // Keyed on what the card says, not on the object: the panel hands over a
  // fresh literal on every render, and each one used to redraw the image.
  const { groupName, titleName, titleYear, mediaType, posterPath, backdropPath, mashed, spread, raters, headline } = card
  useEffect(() => {
    // the still is still being looked up; drawing now would only draw it twice
    if (backdropPath === undefined && posterPath) return
    let cancelled = false
    let url: string | null = null
    renderRevealCard({ groupName, titleName, titleYear, mediaType, posterPath, backdropPath, mashed, spread, raters, headline })
      .then((blob) => {
        if (cancelled) return
        url = URL.createObjectURL(blob)
        setPreview({ blob, url })
      })
      .catch((err) => {
        if (!cancelled) setError(saidWhy(err, 'The card could not be drawn.'))
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [groupName, titleName, titleYear, mediaType, posterPath, backdropPath, mashed, spread, raters, headline])

  async function handleShare() {
    if (!preview || busy) return
    setBusy(true)
    setError(null)
    try {
      const outcome = await shareRevealCard(preview.blob, fileName)
      if (outcome === 'downloaded') setDone('Saved to your downloads.')
      else onClose()
    } catch (err) {
      // A cancelled share sheet rejects too; that is not an error worth shouting.
      const message = err instanceof Error ? err.message : ''
      if (!/abort|cancel/i.test(message)) setError(saidWhy(err, 'The card could not be shared. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet label="Share this night" onClose={onClose}>
      <SheetHead note="The group's score and the split. No names, no one's own scores.">Share this night</SheetHead>

      {/* the card is the colour of this sheet: a dark band shows where it ends */}
      <div className="bleed-x flex justify-center bg-dim py-6 text-light">
        {preview ? (
          <img
            src={preview.url}
            alt={`Shareable card: ${card.titleName}, mashed ${
              card.mashed === null ? 'unscored' : formatScore(card.mashed)
            }`}
            className="mp-view-enter w-[62%]"
          />
        ) : (
          <div role="status" className={`grid aspect-[4/5] w-[62%] place-items-center ${error ? 'bg-surface' : 'mp-skeleton'}`}>
            <span className="t-row relative z-10">{error ? 'No card' : 'Drawing it…'}</span>
          </div>
        )}
      </div>

      {error && <Problem className="bleed-x mt-4">{error}</Problem>}
      {done && (
        <p role="status" className="t-row mt-4 text-center">
          {done}
        </p>
      )}

      <div className="bleed-x flex flex-col gap-0.5">
        {mode !== 'download' && (
          <CtaButton onClick={() => void handleShare()} disabled={!preview || busy || mode === null}>
            {busy ? 'Opening…' : mode === 'native' ? 'Share or save it' : 'Share it'}
          </CtaButton>
        )}
        {/* The phone's share sheet already saves to Photos (Save Image), so
            only the web gets a separate save. */}
        {mode !== 'native' && mode !== null && (
          <CtaButton
            tone={mode === 'download' ? 'main' : 'quiet'}
            disabled={!preview}
            onClick={() => {
              if (!preview) return
              downloadRevealCard(preview.blob, fileName)
              setDone('Saved to your downloads.')
            }}
          >
            Save the image
          </CtaButton>
        )}
      </div>
      {mode === 'native' && (
        <p className="t-small mt-3 text-muted">
          Post it to X or Instagram, or tap Save Image to keep it in Photos.
        </p>
      )}
    </Sheet>
  )
}
