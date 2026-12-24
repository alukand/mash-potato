import { describe, it, expect } from 'vitest'
import { pathToState, stateToPath, type StackView } from './urlState'
import type { TabId } from '../components/BottomNav'

/** Every view kind, so a new one added without a URL fails loudly here. */
const VIEWS: StackView[] = [
  { kind: 'title', tmdbId: 27205, mediaType: 'movie' },
  { kind: 'title', tmdbId: 1399, mediaType: 'tv' },
  { kind: 'title', tmdbId: 1399, mediaType: 'tv', part: { season: 2, episode: null } },
  { kind: 'title', tmdbId: 1399, mediaType: 'tv', part: { season: 0, episode: 7 } },
  { kind: 'user', userId: '442dc827-84b2-4afd-9804-931419042f78' },
  { kind: 'playlist', playlistId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
  { kind: 'groupHistory', groupId: 'fca59af2-507b-4abf-9ef9-738f6c275dde' },
  { kind: 'night', groupId: 'fca59af2-507b-4abf-9ef9-738f6c275dde', sessionId: 'b1' },
  { kind: 'thread', conversationId: 'eb3762e3-9653-4238-ba7d-fdd26737f2f6' },
  { kind: 'createGroup' },
  { kind: 'moderation' },
  { kind: 'rewards' },
]

describe('seasons and episodes', () => {
  it('nest under the show', () => {
    const show = { kind: 'title' as const, tmdbId: 95396, mediaType: 'tv' as const }
    expect(stateToPath('discover', [{ ...show, part: { season: 2, episode: null } }])).toBe(
      '/show/95396/season/2',
    )
    expect(stateToPath('discover', [{ ...show, part: { season: 2, episode: 3 } }])).toBe(
      '/show/95396/season/2/episode/3',
    )
  })

  it('refuse malformed parts instead of opening the show', () => {
    for (const bad of [
      '/show/95396/season',
      '/show/95396/season/x',
      '/show/95396/season/-1',
      '/show/95396/season/1000',
      '/show/95396/season/2/episode',
      '/show/95396/season/2/episode/1.5',
      '/show/95396/season/2/chapter/3',
      '/show/95396/season/2/episode/3/extra',
    ]) {
      expect(pathToState(bad), bad).toEqual({ tab: 'home', stack: [] })
    }
  })

  it('never put a part on a film', () => {
    expect(
      stateToPath('discover', [
        { kind: 'title', tmdbId: 27205, mediaType: 'movie', part: { season: 1, episode: null } },
      ]),
    ).toBe('/film/27205')
  })
})

describe('tokens', () => {
  it('has its own address under You, where its door is', () => {
    expect(stateToPath('home', [{ kind: 'rewards' }])).toBe('/rewards')
    expect(pathToState('/rewards')).toEqual({ tab: 'profile', stack: [{ kind: 'rewards' }] })
    expect(pathToState('/rewards/extra')).toEqual({ tab: 'home', stack: [] })
  })
})

describe('tabs', () => {
  const tabs: TabId[] = ['home', 'discover', 'rate', 'messages', 'profile']

  it('round-trip every tab with an empty stack', () => {
    for (const tab of tabs) {
      const path = stateToPath(tab, [])
      expect(pathToState(path)).toEqual({ tab, stack: [] })
    }
  })

  it('home is the root path', () => {
    expect(stateToPath('home', [])).toBe('/')
  })
})

describe('stack views', () => {
  it('round-trip every view kind', () => {
    for (const view of VIEWS) {
      const path = stateToPath('home', [view])
      const back = pathToState(path)
      expect(back.stack[back.stack.length - 1]).toEqual(view)
    }
  })

  it('names films and shows distinctly', () => {
    expect(stateToPath('home', [{ kind: 'title', tmdbId: 27205, mediaType: 'movie' }])).toBe(
      '/film/27205',
    )
    expect(stateToPath('home', [{ kind: 'title', tmdbId: 1399, mediaType: 'tv' }])).toBe(
      '/show/1399',
    )
  })

  it('the TOP of the stack names the location', () => {
    const stack: StackView[] = [
      { kind: 'groupHistory', groupId: 'g1' },
      { kind: 'thread', conversationId: 'abc' },
    ]
    expect(stateToPath('home', stack)).toBe('/messages/abc')
  })

  it('a thread sits on the Messages tab, so Back reaches the inbox', () => {
    expect(pathToState('/messages/abc')).toEqual({
      tab: 'messages',
      stack: [{ kind: 'thread', conversationId: 'abc' }],
    })
  })

  it('a night has its own address under its group', () => {
    expect(stateToPath('home', [{ kind: 'night', groupId: 'g1', sessionId: 's1' }])).toBe('/group/g1/night/s1')
    expect(pathToState('/group/g1/night/s1')).toEqual({
      tab: 'rate',
      stack: [{ kind: 'night', groupId: 'g1', sessionId: 's1' }],
    })
  })

  it("a group's history sits under the Groups tab, not Home", () => {
    expect(pathToState('/group/g1/history').tab).toBe('rate')
    expect(pathToState('/film/27205').tab).toBe('home')
  })

  it('the report queue sits under Profile, where its door is', () => {
    expect(pathToState('/moderation').tab).toBe('profile')
    // Reachable by anyone who types it — the screen and every RPC behind it
    // refuse a non-moderator, so the route needs no gate of its own.
    expect(pathToState('/moderation').stack).toEqual([{ kind: 'moderation' }])
  })

  it('leaves the discussion seed out of the URL', () => {
    // A shared link must not reopen someone else's half-written comment prompt.
    const path = stateToPath('home', [
      { kind: 'title', tmdbId: 27205, mediaType: 'movie', discussGroupId: 'g1', discussSeed: 'why?' },
    ])
    expect(path).toBe('/film/27205')
    expect(pathToState(path).stack[0]).toEqual({
      kind: 'title',
      tmdbId: 27205,
      mediaType: 'movie',
    })
  })

  it('escapes ids that would otherwise break the path', () => {
    const weird = 'a/b?c#d'
    const path = stateToPath('home', [{ kind: 'playlist', playlistId: weird }])
    expect(path).not.toContain('a/b')
    expect(pathToState(path).stack[0]).toEqual({ kind: 'playlist', playlistId: weird })
  })
})

describe('bad input falls back to Home rather than a dead end', () => {
  const bad = [
    '/nope',
    '/film/not-a-number',
    '/film/0',
    '/film/-3',
    '/film', // missing id
    '/u', // missing id
    '/group/g1', // missing /history
    '/group/g1/members', // wrong leaf
    '/group/g1/night', // missing round
    '/group/g1/night/s1/extra',
    '/new-group/extra',
  ]

  it.each(bad)('%s -> home', (path) => {
    expect(pathToState(path)).toEqual({ tab: 'home', stack: [] })
  })

  it('tolerates trailing and doubled slashes', () => {
    expect(pathToState('/discover/')).toEqual({ tab: 'discover', stack: [] })
    expect(pathToState('//film//27205//').stack[0]).toEqual({
      kind: 'title',
      tmdbId: 27205,
      mediaType: 'movie',
    })
  })

  it('treats the native shell root as home', () => {
    // capacitor://localhost/ arrives here as just "/"
    expect(pathToState('/')).toEqual({ tab: 'home', stack: [] })
    expect(pathToState('')).toEqual({ tab: 'home', stack: [] })
  })
})
