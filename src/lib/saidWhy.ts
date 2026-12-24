/**
 * A dead connection, a slip in the code ("TypeError: ..."), or the database
 * talking to itself: none of them is a sentence for a person.
 */
const NOT_FOR_PEOPLE =
  /^\w*error\b|fetch|network|load failed|offline|time(d )?out|edge function|violates|permission denied|jwt|schema|relation "|column "|syntax/i

/**
 * What went wrong, for a person. The server's own refusals are written for one
 * ("make this playlist public before sharing it"), so they come through, as a
 * sentence. For anything else, `plain` is said instead. Never print an error's
 * message without it.
 */
export function saidWhy(err: unknown, plain: string): string {
  const said = err instanceof Error && !(err instanceof TypeError) ? err.message.trim() : ''
  if (!said || NOT_FOR_PEOPLE.test(said)) return plain
  return `${said[0].toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}`
}
