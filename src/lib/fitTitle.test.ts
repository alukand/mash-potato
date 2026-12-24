import { describe, expect, it } from 'vitest'
import { breakTitle } from './fitTitle'

// 50 wide per letter at 100px: close enough to a black narrow face
const fit = (title: string, maxHeight = 200) => {
  const words = title.split(' ')
  return breakTitle({ words, widths: words.map((w) => w.length * 50), space: 20, width: 350, maxSize: 148, maxHeight })
}

describe('breakTitle', () => {
  it('lets one short word fill the width, up to the ceiling', () => {
    expect(fit('Sinners')).toEqual({ lines: ['Sinners'], size: 100, wraps: false })
    expect(fit('Up').size).toBe(148)
  })
  it('stacks a longer name when that makes it bigger', () => {
    const dune = fit('Dune Part Two')
    expect(dune.lines.length).toBeGreaterThan(1)
    expect(dune.lines.join(' ')).toBe('Dune Part Two')
  })
  it('never lets a line run past the edge, or the stack past its height', () => {
    for (const t of ['Everything Everywhere All at Once', 'The Lord of the Rings The Fellowship of the Ring', 'Koyaanisqatsi']) {
      const { lines, size } = fit(t)
      for (const l of lines) {
        const letters = l.replace(/ /g, '').length * 50 + (l.split(' ').length - 1) * 20
        expect((letters * size) / 100).toBeLessThanOrEqual(350)
      }
      expect(lines.length * size * 0.8).toBeLessThanOrEqual(200)
      expect(lines.join(' ')).toBe(t)
    }
  })
  it('says so when a line cannot fit at any readable size', () => {
    // no spaces to break at: Japanese, Chinese, Thai, or one endless word
    expect(fit('千と千尋の神隠しと風立ちぬと魔女の宅急便ともののけ姫と天空の城').wraps).toBe(true)
    expect(fit('Everything Everywhere All at Once').wraps).toBe(false)
  })
  it('stays readable however long the name is', () => {
    expect(fit('Night of the Day of the Dawn of the Son of the Bride of the Return').size).toBeGreaterThanOrEqual(30)
  })
})
