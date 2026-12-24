import { describe, expect, it } from 'vitest'
import { cardSticker, nightLine } from './shareCard'

describe('the card mascot', () => {
  it('shouts when the group split, whatever the score', () => {
    expect(cardSticker(8.4, 3)).toBe('shouting')
    expect(cardSticker(2.1, 4.5)).toBe('shouting')
  })

  it('doubts a low Mashed, and otherwise brings popcorn', () => {
    expect(cardSticker(4.9, 1.2)).toBe('skeptical')
    expect(cardSticker(5, 1.2)).toBe('popcorn')
    expect(cardSticker(9.1, null)).toBe('popcorn')
    expect(cardSticker(null, null)).toBe('popcorn')
  })
})

describe('whose night it was', () => {
  it('counts the people and names none of them', () => {
    expect(nightLine('Sunday Couch', 4)).toBe('Sunday Couch scored it blind, 4 of them.')
    expect(nightLine('Sunday Couch', 1)).toBe('Sunday Couch scored it blind.')
  })
})
