import type { CategoryStat } from './scoring'

/**
 * Which headline a Reveal is making. ONE source of truth for the branching: the
 * night's page, Home's "last night" and the shareable card all say it. The
 * awkward case is real: when one category wins BOTH crowns, naming a united
 * AND a split category produces "United on Story. Split over Story.", so the
 * branch is decided once, here.
 */
export function revealHeadline(
  united: CategoryStat,
  contested: CategoryStat,
  labelFor: (key: string) => string,
): string {
  if (united.category === contested.category) {
    return contested.range === 0
      ? 'Same wavelength, every category.'
      : `Split by ${contested.range}, every category.`
  }
  // The words follow the size of the gaps: "United" on a 4-point range or
  // "Split" over a 1-point one would contradict the numbers under them.
  const lead = united.range >= 3 ? 'Closest on' : 'United on'
  const tail = contested.range <= 1 ? 'Barely apart, even on' : 'Split over'
  return `${lead} ${labelFor(united.category)}. ${tail} ${labelFor(contested.category)}.`
}
