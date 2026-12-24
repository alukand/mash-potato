import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MessageEntry } from '../lib/api'
import { atEnd, pageEnd } from '../lib/pageEnd'
import { CloseIcon } from './ui'

/** What was being typed, by person and chat, until the app closes. Opening a
 *  film someone sent takes the page away, and the words must not go with it. */
const drafts = new Map<string, string>()
const keep = (key: string, text: string) => (text === '' ? drafts.delete(key) : drafts.set(key, text))

/**
 * Where you write: the last band on the page. What is being typed lives here
 * and not in the thread, so a keystroke never redraws the conversation.
 */
export function Composer({
  draftKey,
  replyTo,
  replyName,
  onCancelReply,
  onSend,
  onTyping,
}: {
  /** Whose words, in which chat. */
  draftKey: string
  replyTo: MessageEntry | null
  replyName: string
  onCancelReply: () => void
  /** Resolves true once it is sent; false keeps the draft. */
  onSend: (text: string) => Promise<boolean>
  onTyping: () => void
}) {
  const [body, setBody] = useState(() => drafts.get(draftKey) ?? '')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const lastPing = useRef(0)

  useEffect(() => {
    keep(draftKey, body)
  }, [draftKey, body])

  // The field grows with the draft, up to its max height. Measuring means
  // collapsing it first, which can drag the page up under a reader at the
  // end, so the scroll position is put back afterwards.
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    const y = window.scrollY
    const wasAtEnd = atEnd()
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
    window.scrollTo(0, wasAtEnd ? pageEnd() : y)
  }, [body])

  async function send() {
    const draft = body
    const text = draft.trim()
    if (text.length === 0 || busy) return
    setBusy(true)
    const sent = await onSend(text)
    // The field stays live while sending, so keep anything typed since. The
    // kept copy too: by now you may have left the chat.
    const since = (cur: string) => (cur.startsWith(draft) ? cur.slice(draft.length) : cur)
    if (sent) {
      setBody(since)
      keep(draftKey, since(drafts.get(draftKey) ?? ''))
    }
    setBusy(false)
  }

  const ready = body.trim().length > 0
  return (
    <>
      {replyTo && (
        <div className="flex items-center bg-surface-2 pl-5">
          <span className="t-small min-w-0 flex-1 truncate">
            <b>To {replyName}</b>, {replyTo.body || replyTo.shareTitle?.name || replyTo.sharePlaylist?.name}
          </span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="grid h-11 w-12 shrink-0 place-items-center active:opacity-60">
            <CloseIcon size={18} />
          </button>
        </div>
      )}
      <div className="flex items-stretch">
        {/* Never disabled: that drops focus, which closes the keyboard between
            messages. */}
        <textarea
          ref={field}
          rows={1}
          maxLength={4000}
          value={body}
          aria-label="Write a message"
          placeholder="Say something"
          onChange={(e) => {
            setBody(e.target.value)
            // Throttled to one ping a second: this fires per keystroke.
            const now = Date.now()
            if (e.target.value.length > 0 && now - lastPing.current > 1000) {
              lastPing.current = now
              onTyping()
            }
          }}
          className="mp-field max-h-36 min-w-0 flex-1 resize-none"
          style={{ minHeight: 64, padding: '20px 12px 20px 20px' }}
        />
        <button
          type="button"
          // The tap must not take focus from the field, for the same reason.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void send()}
          disabled={busy || !ready}
          className={`t-h3 shrink-0 px-5 transition-colors ${ready ? 'bg-accent text-on-accent' : 'bg-surface text-muted'}`}
        >
          Send
        </button>
      </div>
    </>
  )
}
