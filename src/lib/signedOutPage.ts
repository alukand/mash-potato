// Where a signed-out visitor is. App.tsx keeps the address in step with its
// tabs and stack; signed out there are neither, only pages one after another,
// so each is an entry in the browser's own history and says what it shows. A
// film has an address too, so a link to one opens it, account or not, and
// signing in from it carries on there.

import type { TitlePart } from './titleParts'
import { pathToState, stateToPath } from './urlState'

export type SignedOutView =
  | { kind: 'discover' }
  | { kind: 'groups' }
  | { kind: 'signIn' }
  | { kind: 'title'; tmdbId: number; mediaType: 'movie' | 'tv'; part?: TitlePart }

export interface SignedOutPage {
  view: SignedOutView
  /** How many of our own pages Back has under this one. */
  under: number
}

/** The page this history entry was written for. Null when it is not one of ours. */
export function signedOutPage(): SignedOutPage | null {
  return (window.history.state as { signedOut?: SignedOutPage } | null)?.signedOut ?? null
}

/** The page to show now: the entry's own, else what the address asks for, else the front page. */
export function currentPage(): SignedOutPage {
  const kept = signedOutPage()
  if (kept) return kept
  const [asked] = pathToState(window.location.pathname).stack
  if (asked?.kind !== 'title') return { view: { kind: 'discover' }, under: 0 }
  return { view: { kind: 'title', tmdbId: asked.tmdbId, mediaType: asked.mediaType, part: asked.part }, under: 0 }
}

/**
 * A page's address. Only a title has one: the rest keep the address they were
 * opened over, so a link that needs an account is still there at sign-in.
 */
export function pageAddress(view: SignedOutView, here: string): string {
  return view.kind === 'title' ? stateToPath('home', [view]) : here
}

/**
 * Where Back goes from a page a link opened, with nothing of ours under it: an
 * episode climbs to its season, a season to its show, and the rest to the front.
 */
export function pageAbove(view: SignedOutView): SignedOutView {
  if (view.kind !== 'title' || !view.part) return { kind: 'discover' }
  const { season, episode } = view.part
  return { ...view, part: episode === null ? undefined : { season, episode: null } }
}
