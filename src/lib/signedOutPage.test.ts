import { describe, expect, it } from 'vitest'
import { pageAbove, pageAddress } from './signedOutPage'
import type { SignedOutView } from './signedOutPage'

const episode: SignedOutView = { kind: 'title', tmdbId: 95396, mediaType: 'tv', part: { season: 2, episode: 3 } }

describe('pageAbove', () => {
  it('climbs an episode to its season, its show, then the front page', () => {
    const season = pageAbove(episode)
    expect(season).toEqual({ kind: 'title', tmdbId: 95396, mediaType: 'tv', part: { season: 2, episode: null } })
    const show = pageAbove(season)
    expect(show).toEqual({ kind: 'title', tmdbId: 95396, mediaType: 'tv', part: undefined })
    expect(pageAbove(show)).toEqual({ kind: 'discover' })
  })
  it('takes everything else to the front page', () => {
    expect(pageAbove({ kind: 'signIn' })).toEqual({ kind: 'discover' })
    expect(pageAbove({ kind: 'title', tmdbId: 1, mediaType: 'movie' })).toEqual({ kind: 'discover' })
  })
})

describe('pageAddress', () => {
  it('gives a title the address the signed-in app uses', () => {
    expect(pageAddress(episode, '/')).toBe('/show/95396/season/2/episode/3')
    expect(pageAddress({ kind: 'title', tmdbId: 666277, mediaType: 'movie' }, '/')).toBe('/film/666277')
  })
  it('leaves the address alone for the rest, so a link still waits for sign-in', () => {
    expect(pageAddress({ kind: 'signIn' }, '/list/abc')).toBe('/list/abc')
    expect(pageAddress({ kind: 'groups' }, '/')).toBe('/')
  })
})
