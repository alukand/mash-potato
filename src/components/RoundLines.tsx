import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import { fetchRoundLines, saveRoundLine } from '../lib/api'
import type { MemberInfo } from '../lib/api'
import { colorForMember } from '../lib/palette'
import {
  LINE_SAMPLES,
  emptyStroke,
  extendStroke,
  finishStroke,
  lineFromStops,
  linePath,
  shapeVerdict,
  splitWedge,
  spreadEnds,
  stopsFromLine,
} from '../lib/roundLines'
import type { RoundLines as Lines, ShapeVerdict, Stroke } from '../lib/roundLines'
import { useKeepPlace } from '../hooks/useKeepPlace'
import { Avatar } from './avatars'
import { Action, CtaButton, Problem } from './ui'

/** The drawing's own units. The box stretches; the strokes do not. */
const W = 360
const H = 240
/** Room above and below the line for "Had me" and "Lost me". */
const HEAD = 40
const FOOT = 36
const STOPS = ['Opening', 'First half', 'Middle', 'Second half', 'Ending'] as const
/** An old night asks for a drawing only while it is still fresh in the mind. */
const FRESH_MS = 7 * 24 * 60 * 60 * 1000

interface RoundLinesProps {
  sessionId: string
  mediaType: 'movie' | 'tv'
  /** reveal_sessions.created_at: how old the night is. */
  createdAt: string
  members: MemberInfo[]
  userId: string
  revealed: boolean
  /** Bumped when the round reloads: somebody else may have drawn. */
  refreshKey?: number
}

/**
 * The Shape: everybody draws the film as one line, opening to credits. While
 * the round is blind yours is sealed with your card; once it is revealed,
 * drawing yours is what opens everyone else's (round_line_state decides).
 */
export function RoundLines({ sessionId, mediaType, createdAt, members, userId, revealed, refreshKey }: RoundLinesProps) {
  const [state, setState] = useState<Lines | null>(null)
  const [redraw, setRedraw] = useState(false)
  const [draft, setDraft] = useState<number[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [now] = useState(() => Date.now())
  const seq = useRef(0)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = await fetchRoundLines(sessionId)
      if (mine === seq.current) setState(next)
    } catch {
      // nothing to draw on until it answers; the round itself is unaffected
    }
  }, [sessionId])
  useEffect(() => {
    void load()
    return () => {
      seq.current += 1
    }
  }, [load, refreshKey, revealed])

  async function save(points: number[]) {
    setBusy(true)
    setFailed(false)
    try {
      await saveRoundLine(sessionId, points)
      await load()
      setRedraw(false)
      setDraft(null)
    } catch {
      setDraft(points)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (!state) return null
  const waiting = state.waiting ?? 0
  const fresh = now - Date.parse(createdAt) < FRESH_MS
  if (revealed && !state.mine && waiting === 0 && !fresh) return null

  // ---- everyone's lines ----
  if (revealed && state.lines) {
    const drawn = state.lines.map((l) => ({
      ...l,
      name: l.memberId === userId ? 'you' : (members.find((m) => m.userId === l.memberId)?.displayName ?? 'someone'),
    }))
    return (
      <section className="pt-9">
        <LinesPlot
          lines={drawn}
          verdict={shapeVerdict(drawn, mediaType)}
          members={members}
          userId={userId}
          mediaType={mediaType}
        />
        {drawn.length === 1 && <p className="t-body mt-3">Only you so far. Theirs join yours as they draw.</p>}
      </section>
    )
  }

  // ---- yours is in, theirs are not yours to see yet ----
  if (state.mine && !redraw) {
    return (
      <section className="pt-10">
        <h2 className="t-h2">Your line is sealed.</h2>
        <Plot mediaType={mediaType} className="mt-4">
          <Line points={state.mine} />
        </Plot>
        <Action onClick={() => setRedraw(true)}>Draw it again</Action>
      </section>
    )
  }

  // ---- the drawing ----
  return (
    <section className="pt-10">
      <h2 className="t-h2">{revealed ? 'Draw yours to see theirs.' : 'While you wait, draw how it went.'}</h2>
      <p className="t-body mt-1.5 text-muted">
        {revealed && waiting > 0
          ? `${waiting === 1 ? '1 line is' : `${waiting} lines are`} waiting.`
          : 'One line, from the start to the end. Up when it had you, down when it lost you.'}
      </p>
      {draft ? (
        <>
          <Plot mediaType={mediaType} className="mt-4">
            <Line points={draft} />
          </Plot>
          {failed && <Problem className="bleed-x mt-2">Could not save your line. Try again.</Problem>}
          <div className="bleed-x mt-3 flex gap-0.5">
            <CtaButton
              tone="quiet"
              disabled={busy}
              onClick={() => {
                setDraft(null)
                setFailed(false)
              }}
            >
              Draw it again
            </CtaButton>
            <CtaButton disabled={busy} onClick={() => void save(draft)}>
              {busy ? 'Saving…' : revealed ? 'Show me theirs' : 'Save my line'}
            </CtaButton>
          </div>
        </>
      ) : (
        <DrawStrip
          mediaType={mediaType}
          disabled={busy}
          // Blind, a line can be redrawn, so it saves itself. After the Reveal
          // there is one chance, so that one is shown back first.
          onDrawn={(points) => (revealed ? setDraft(points) : void save(points))}
        />
      )}
    </section>
  )
}

/** The strip a line lives in: the scale's two ends inside it, time under it. */
function Plot({
  mediaType,
  bare = false,
  height = 240,
  className = '',
  children,
}: {
  mediaType: 'movie' | 'tv'
  /** No ground of its own: everyone's lines are drawn on the page. */
  bare?: boolean
  height?: number
  className?: string
  children: ReactNode
}) {
  return (
    <div className={`bleed-x ${className}`}>
      <div className={`relative ${bare ? '' : 'bg-surface'}`} style={{ height }}>
        <span aria-hidden className="mp-shape-word top-2">
          Had me
        </span>
        <span aria-hidden className="mp-shape-word bottom-2">
          Lost me
        </span>
        {children}
      </div>
      <div className="t-small flex justify-between px-5 pt-2 font-bold" aria-hidden>
        <span>{mediaType === 'tv' ? 'First episode' : 'Opening'}</span>
        <span>{mediaType === 'tv' ? 'Finale' : 'Credits'}</span>
      </div>
    </div>
  )
}

/** The part of the strip the lines use, clear of the words at its corners. */
const field: CSSProperties = { top: HEAD, bottom: FOOT }

function Line({ points }: { points: number[] }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mp-shape-lines absolute inset-x-0 w-full" style={{ ...field, height: `calc(100% - ${HEAD + FOOT}px)` }} aria-hidden>
      <path d={linePath(points, W, H)} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

const PLOT_HEIGHT = 330
const FACE = 32
/** Where the lines stop, from the right edge: half a face and the page's margin. */
const EDGE = 36
const SPAN = PLOT_HEIGHT - HEAD - FOOT
const RIDE_MS = 1600

/** Where the sentence fits beside the lines on the left; null puts it above them. */
function sentenceSpot(lines: number[][], text: string): CSSProperties | null {
  const left = lines.flatMap((l) => l.slice(0, 15))
  const y = (v: number) => HEAD + (1 - v / 100) * SPAN
  // about fifteen letters to a line of it, thirty pixels to a line
  const need = Math.ceil(text.length / 15) * 30
  const under = y(Math.min(...left)) + 14
  if (PLOT_HEIGHT - FOOT - under >= need) return { top: under }
  const over = PLOT_HEIGHT - y(Math.max(...left)) + 12
  if (PLOT_HEIGHT - HEAD - over >= need) return { bottom: over }
  return null
}

/**
 * Every line over the others, drawn left to right with a face riding the end of
 * each. The ground between the two sides of a split is dark, because on a lit
 * page dark is where somebody broke away. A face alone shows its own line.
 */
function LinesPlot({
  lines,
  verdict,
  members,
  userId,
  mediaType,
}: {
  lines: { memberId: string; name: string; points: number[] }[]
  verdict: ShapeVerdict | null
  members: MemberInfo[]
  userId: string
  mediaType: 'movie' | 'tv'
}) {
  const box = useRef<HTMLDivElement>(null)
  const seats = useRef(new Map<string, HTMLLIElement>())
  const [seen, setSeen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)

  // Faces sit at the ends of the lines, nudged apart so none hides another.
  const spots = spreadEnds(lines.map((l) => 100 - l.points[LINE_SAMPLES - 1]), ((FACE - 8) / SPAN) * 100)
  const ends = lines.map((l, i) => ({ id: l.memberId, y: spots[i] })).sort((a, b) => a.y - b.y)

  // It is drawn when it is looked at, not while it is still down the page.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.35 })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // The faces ride their own lines to the credits, in step with the drawing.
  const ride = useRef({ lines, ends })
  useLayoutEffect(() => {
    if (!seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const width = (box.current?.clientWidth ?? 0) - EDGE
    const rides = ride.current.lines.flatMap(({ memberId, points }) => {
      const end = ride.current.ends.find((e) => e.id === memberId)
      const seat = seats.current.get(memberId)
      if (!end || !seat) return []
      return seat.animate(
        points.map((v, i) => {
          const along = i / (LINE_SAMPLES - 1)
          // the nudge that keeps the faces apart eases in over the last stretch
          const at = 100 - v + (end.y - (100 - points[LINE_SAMPLES - 1])) * Math.max(0, (along - 0.75) * 4)
          return { transform: `translate(${(along - 1) * width}px, ${((at - end.y) / 100) * SPAN}px)` }
        }),
        { duration: RIDE_MS, easing: 'linear' },
      )
    })
    return () => rides.forEach((r) => r.cancel())
  }, [seen])

  /** Faces can overlap, so a finger means the one whose middle is nearest to it. */
  const nearestTo = (y: number) => {
    let nearest: { id: string; off: number } | null = null
    for (const [id, seat] of seats.current) {
      const r = seat.getBoundingClientRect()
      const off = Math.abs(y - (r.top + r.bottom) / 2)
      if (!nearest || off < nearest.off) nearest = { id, off }
    }
    return nearest?.id
  }

  const wedge = splitWedge(lines.map((l) => l.points), W, H)
  const text = verdict?.text ?? 'How it went'
  const spot = sentenceSpot(lines.map((l) => l.points), text)
  const sentence = (
    <h2 className="t-h2 text-left" style={{ fontSize: 31, lineHeight: 0.96, textWrap: 'wrap' }}>
      {text}
    </h2>
  )
  // yours last, so it is on top where lines cross
  const order = [...lines].sort((a, b) => Number(a.memberId === userId) - Number(b.memberId === userId))

  return (
    <>
      {!spot && <div className="mb-3">{sentence}</div>}
      <Plot mediaType={mediaType} bare height={PLOT_HEIGHT}>
        <div ref={box} className="absolute inset-0" data-seen={seen || undefined}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="mp-shape-lines mp-shape-play absolute left-0"
            style={{ top: HEAD, height: SPAN, width: `calc(100% - ${EDGE}px)` }}
            aria-hidden
          >
            {wedge && <path className="mp-shape-wedge" d={wedge} data-off={picked !== null || undefined} />}
            {order.map((l) => (
              <path
                key={l.memberId}
                d={linePath(l.points, W, H)}
                vectorEffect="non-scaling-stroke"
                data-loud={(picked ?? verdict?.memberId) === l.memberId || undefined}
                data-off={(picked !== null && picked !== l.memberId) || undefined}
              />
            ))}
          </svg>
          {spot && (
            <div className="absolute left-5" style={{ ...spot, width: 'calc(57% - 20px)' }}>
              {sentence}
            </div>
          )}
          <ul className="absolute" style={{ top: HEAD, height: SPAN, right: EDGE, width: 0 }}>
            {ends.map((e) => {
              const m = members.find((x) => x.userId === e.id)
              const whose = e.id === userId ? 'your' : `${m?.displayName ?? 'Member'}'s`
              return (
                <li
                  key={e.id}
                  ref={(el) => {
                    if (el) seats.current.set(e.id, el)
                    else seats.current.delete(e.id)
                  }}
                  className="mp-shape-seat absolute"
                  style={{ top: `${e.y}%`, left: -FACE / 2, marginTop: -FACE / 2, zIndex: picked === e.id ? 1 : undefined }}
                >
                  <button
                    type="button"
                    aria-pressed={picked === e.id}
                    aria-label={`Show only ${whose} line`}
                    onClick={(tap) => {
                      // a key press has no place of its own, and means the face it is on
                      const id = (tap.detail > 0 && nearestTo(tap.clientY)) || e.id
                      setPicked((p) => (p === id ? null : id))
                    }}
                    className="relative block rounded-full before:absolute before:-inset-1.5 before:content-['']"
                    style={{ boxShadow: '0 0 0 3px currentColor', opacity: picked !== null && picked !== e.id ? 0.45 : 1 }}
                  >
                    <Avatar
                      avatarKey={m?.avatarKey}
                      displayName={m?.displayName ?? 'Member'}
                      color={colorForMember(members, e.id)}
                      size={FACE}
                    />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </Plot>
    </>
  )
}

function DrawStrip({
  mediaType,
  disabled,
  onDrawn,
}: {
  mediaType: 'movie' | 'tv'
  disabled: boolean
  onDrawn: (points: number[]) => void
}) {
  const [stroke, setStroke] = useState<Stroke>(emptyStroke)
  const [short, setShort] = useState(false)
  const [stops, setStops] = useState<number[] | null>(null)
  const last = useRef<{ x: number; y: number } | null>(null)
  const live = useRef<Stroke>(emptyStroke())
  // Drawn, this gives way to the line, and a keyboard moves on to that.
  const box = useRef<HTMLDivElement>(null)
  useKeepPlace(box)

  // The finger may start on the words at the edges; the line stays clear of them.
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top - HEAD) / (r.height - HEAD - FOOT) }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!last.current) return
    const to = at(e)
    live.current = extendStroke(live.current, last.current, to)
    last.current = to
    setStroke(live.current)
  }
  function end() {
    if (!last.current) return
    last.current = null
    const line = finishStroke(live.current)
    if (line) {
      live.current = emptyStroke()
      setStroke(live.current)
      onDrawn(line)
    } else {
      // Kept, so lifting a finger halfway is not starting over.
      setShort(true)
    }
  }

  const pts = stroke.flatMap((v, i) =>
    v === null ? [] : [`${((i / (LINE_SAMPLES - 1)) * W).toFixed(1)},${((1 - v / 100) * H).toFixed(1)}`],
  )
  return (
    <div ref={box}>
      <Plot mediaType={mediaType} className="mt-4">
        <div
          // the strip alone refuses to scroll; the page around it still does
          className="absolute inset-0 cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            if (disabled || stops || e.button !== 0) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            last.current = at(e)
            live.current = extendStroke(live.current, null, last.current)
            setShort(false)
            setStroke(live.current)
          }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {pts.length === 0 && !stops && (
            <p className="t-row pointer-events-none absolute inset-0 grid place-items-center">
              Drag from one side to the other
            </p>
          )}
          {pts.length > 0 && (
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mp-shape-lines pointer-events-none absolute inset-x-0 w-full" style={{ ...field, height: `calc(100% - ${HEAD + FOOT}px)` }} aria-hidden>
              <polyline points={pts.join(' ')} vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {stops && <Line points={lineFromStops(stops)} />}
        </div>
      </Plot>
      {short && (
        <p role="status" className="t-row mt-3">
          Keep going to the end.
        </p>
      )}
      {stops ? (
        <div className="mt-3">
          {STOPS.map((label, i) => (
            <label key={label} className="t-body flex min-h-12 items-center gap-3">
              <span className="w-24 shrink-0">{label}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={stops[i]}
                disabled={disabled}
                // the button that asked for these has just gone
                autoFocus={i === 0}
                aria-valuetext={stops[i] >= 70 ? 'It had me' : stops[i] <= 30 ? 'It lost me' : 'In between'}
                onChange={(e) => setStops(stops.map((s, j) => (j === i ? Number(e.target.value) : s)))}
                className="mp-slider min-w-0 flex-1"
                style={{ '--fill': stops[i] } as CSSProperties}
              />
            </label>
          ))}
          <CtaButton bleed disabled={disabled} onClick={() => onDrawn(lineFromStops(stops))} className="mt-3">
            Use this line
          </CtaButton>
        </div>
      ) : (
        <Action
          icon={null}
          onClick={() => {
            const sofar = finishStroke(live.current)
            setStops(sofar ? stopsFromLine(sofar) : [50, 50, 50, 50, 50])
            live.current = emptyStroke()
            setStroke(live.current)
            setShort(false)
          }}
        >
          Use sliders instead
        </Action>
      )}
    </div>
  )
}
