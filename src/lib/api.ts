// Data layer: every Supabase call the UI makes lives here. Screens never
// touch the client directly. All reads/writes go through RLS — the client
// only ever holds the anon key + the user's JWT.

import { supabase } from './supabase'
import { Capacitor } from '@capacitor/core'
import { NATIVE_AUTH_REDIRECT } from './authCallback'
import type { CategoryScores, MemberScorecard } from './scoring'
import { mashedScore, memberWeightedScore } from './scoring'
import { rubricFromJson, scorecardFromRow, scoresFromJson, weightsFromRubric } from './mapping'
import type { SessionRubricEntry } from './mapping'
// runtime-safe: rubricCatalog only type-imports from this module
import { CASUAL_WEIGHTS, DEFAULT_WEIGHTS, presetRowsFromJson, soloWeightsFor } from './rubricCatalog'
import type { TasteMode } from './rubricCatalog'
import { parseRewards } from './rewards'
import type { RewardsSummary } from './rewards'
import { partFromRow, partTitleName, tmdbIdFromRow } from './titleParts'
import type { TitlePart } from './titleParts'
import { parseRoundGames, takesModeFrom } from './roundGames'
import type { RoundGames, TakesMode } from './roundGames'
import type { TrophyCount } from './trophies'
import { genreRowsFromJson, genreRuleFrom, isGenreKey } from './genres'
import type { GenreKey, GenreRule } from './genres'
import type { StreamingFilter, StreamingService } from './streaming'
import { markKey, newestPerTitle } from './yardstick'
import type { Mark } from './yardstick'
import { parseRoundLines } from './roundLines'
import type { RoundLines } from './roundLines'
import { parseRoundGuesses } from './emptyChair'
import type { GuessSide, RoundGuesses } from './emptyChair'

export type { SessionRubricEntry } from './mapping'
export type { TitlePart } from './titleParts'

export interface GroupInfo {
  id: string
  name: string
  role: 'owner' | 'member'
  /** Whether YOUR membership in this group shows on your public profile. */
  isPublic: boolean
  /**
   * How this GROUP scores: 'casual' (Normies — three sliders, no rubric
   * editing) or 'buff' (Cinephiles — the full per-member rubric machinery).
   * Distinct from profiles.taste_mode, which governs solo/community ratings.
   */
  tasteMode: TasteMode
  /** A fight over the biggest split starts at the reveal (20261003120000). */
  fights: boolean
  /** Best take: off, written 'blind' with the scorecard, or 'after' the reveal. */
  takesMode: TakesMode
  /** Which genre leads a round: TMDB's first-listed, or our order (20261003150000). */
  genreRule: GenreRule
}

export interface MemberInfo {
  userId: string
  displayName: string
  /** Picked movie-archetype avatar; null = the classic initial circle. */
  avatarKey: string | null
  role: 'owner' | 'member'
}

export interface OpenGroup {
  id: string
  name: string
  tasteMode: TasteMode
  memberCount: number
  /** 'open': anyone joins at once. 'approval': people ask and the owner decides. */
  joinPolicy: 'open' | 'approval'
  /** An approval group's question for everyone who asks; null if none. */
  joinQuestion: string | null
  /** Signed in: already in the group, or already asked. Null otherwise. */
  myStatus: 'member' | 'pending' | null
}
export interface OnboardingProgress { completed: boolean; displayName: string; rubricId: string | null; rows: GroupRubricRow[] | null }

export async function browseOpenGroups(query = '', suggestedOnly = false): Promise<OpenGroup[]> {
  const { data, error } = await supabase.rpc('browse_open_groups', { p_query: query, p_suggested_only: suggestedOnly })
  if (error) throw new Error('Groups could not load. Please try again.')
  // A database from before join requests (20261002120000) sends no policy:
  // every searchable group was open then.
  return (data ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    tasteMode: g.taste_mode === 'casual' ? 'casual' : 'buff',
    memberCount: g.member_count,
    joinPolicy: g.join_policy === 'approval' ? 'approval' : 'open',
    joinQuestion: g.join_policy === 'approval' ? (g.join_question ?? null) : null,
    myStatus: g.my_status === 'member' || g.my_status === 'pending' ? g.my_status : null,
  }))
}

// ---- join requests (20261002120000): groups that review who joins ----

/** Ask to join an approval group; the answer is required when it has a question. */
export async function requestToJoin(groupId: string, answer: string): Promise<void> {
  const { error } = await supabase.rpc('request_to_join', { p_group_id: groupId, p_answer: answer })
  if (error) throw new Error(error.message)
}

export async function withdrawJoinRequest(groupId: string): Promise<void> {
  const { error } = await supabase.rpc('withdraw_join_request', { p_group_id: groupId })
  if (error) throw new Error(error.message)
}

export interface JoinSettings {
  searchable: boolean
  joinPolicy: 'open' | 'approval'
  joinQuestion: string | null
  pendingCount: number
}

/** Who can find and join a group, for its owner. */
export async function fetchJoinSettings(groupId: string): Promise<JoinSettings> {
  const { data, error } = await supabase.rpc('group_join_settings', { p_group_id: groupId })
  if (error) throw new Error(error.message)
  const row = data?.[0]
  return {
    searchable: row?.searchable === true,
    joinPolicy: row?.join_policy === 'approval' ? 'approval' : 'open',
    joinQuestion: row?.join_question ?? null,
    pendingCount: Number(row?.pending_count ?? 0),
  }
}

/** Owner only. A question is kept only for an approval group. */
export async function setJoinPolicy(
  groupId: string,
  policy: 'open' | 'approval',
  question: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('set_group_join_policy', {
    p_group_id: groupId,
    p_policy: policy,
    p_question: (question ?? '') as string,
  })
  if (error) throw new Error(error.message)
}

export interface JoinRequest {
  id: string
  userId: string
  displayName: string
  avatarKey: string | null
  /** The question as it was asked, and their answer; both null if none was asked. */
  question: string | null
  answer: string | null
  createdAt: string
}

/** The requests waiting on an owner, oldest first. */
export async function fetchPendingJoinRequests(groupId: string): Promise<JoinRequest[]> {
  const { data, error } = await supabase.rpc('pending_join_requests', { p_group_id: groupId })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    userId: r.user_id,
    displayName: r.display_name ?? 'Member',
    avatarKey: r.avatar_key ?? null,
    question: r.question ?? null,
    answer: r.answer ?? null,
    createdAt: r.created_at,
  }))
}

/** Approve (they become a member) or decline (they can ask again in a week). */
export async function decideJoinRequest(requestId: string, approve: boolean): Promise<void> {
  const { error } = await supabase.rpc('decide_join_request', {
    p_request_id: requestId,
    p_approve: approve,
  })
  if (error) throw new Error(error.message)
}

export async function joinOpenGroup(groupId: string): Promise<void> {
  const { error } = await supabase.rpc('join_open_group', { p_group_id: groupId })
  if (error) throw new Error(error.message)
}

export async function setGroupDiscoverable(groupId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_group_discoverable', { p_group_id: groupId, p_enabled: enabled })
  if (error) throw new Error(error.message)
}

export async function fetchOnboarding(): Promise<OnboardingProgress> {
  const { data, error } = await supabase.rpc('my_onboarding')
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Could not load your setup. Please try again.')
  return { completed: data.completed === true, displayName: typeof data.displayName === 'string' ? data.displayName : '', rubricId: typeof data.rubricId === 'string' ? data.rubricId : null, rows: Array.isArray(data.rows) ? presetRowsFromJson(data.rows) : null }
}

export async function saveOnboardingRubric(displayName: string, rows: GroupRubricRow[]): Promise<void> {
  const { error } = await supabase.rpc('save_onboarding_rubric', { p_display_name: displayName.trim(), p_rows: rows.map((r) => ({ ...r })) })
  if (error) throw new Error(error.message)
}

export async function completeOnboarding(groupId?: string): Promise<void> {
  const { error } = await supabase.rpc('complete_onboarding', groupId ? { p_group_id: groupId } : {})
  if (error) throw new Error(error.message)
}

// ---- auth -------------------------------------------------------------

/** Returns whether email confirmation is pending: with Confirm email ON
 *  there is no session until the 6-digit code is verified. */
export async function signUp(
  email: string,
  password: string,
  displayName: string,
): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    // Lands in raw_user_meta_data; the handle_new_user trigger copies it
    // into public.profiles.display_name.
    options: { data: { display_name: displayName } },
  })
  if (error) throw new Error(error.message)
  return { needsConfirmation: data.session === null }
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message)
}

export async function signOut() {
  const { error } = await supabase.auth.signOut()
  if (error) throw new Error(error.message)
}

/** Local sign-out, for when the server no longer knows this session (after
 *  account deletion, or a token it rejects): auth-js still asks the server
 *  first, and drops the stored session when the answer is 401, 403 or 404.
 *  With no connection it removes nothing, so it is NOT an offline sign-out:
 *  signing out needs the server (it also takes this device's push token). */
export async function signOutLocal() {
  try {
    await supabase.auth.signOut({ scope: 'local' })
  } catch {
    // the SIGNED_OUT event still fires; nothing to recover
  }
}

// ---- account management (email codes, password, deletion) ----------------
// Every email flow is CODE-based (verifyOtp with the 6-digit {{ .Token }}
// from the templates) — no deep links needed on mobile.

export async function verifySignupCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'signup' })
  if (error) throw new Error(error.message)
}

export async function resendSignupCode(email: string) {
  const { error } = await supabase.auth.resend({ type: 'signup', email })
  if (error) throw new Error(error.message)
}

export async function requestPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email)
  if (error) throw new Error(error.message)
}

/** One email entry for new and returning users. The terms gate precedes
 * this call; new users choose their display name in GuidedSetup. */
export async function requestSignInCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: Capacitor.isNativePlatform() ? NATIVE_AUTH_REDIRECT : `${window.location.origin}/auth/callback`,
    },
  })
  if (error) throw new Error(error.message)
}

/** Passwordless sign-in, step 2: the code from the email. */
export async function verifySignInCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
  if (error) throw new Error(error.message)
}

/** Recovery code + new password in one shot. verifyOtp signs the user in
 *  (App flips on SIGNED_IN), so the password set rides the same submit. */
export async function resetPasswordWithCode(email: string, token: string, newPassword: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' })
  if (error) throw new Error(error.message)
  const { error: pwError } = await supabase.auth.updateUser({ password: newPassword })
  // Already signed in at this point; a weak-password rejection here just
  // means the old password still stands — surface it, the app is open.
  if (pwError) throw new Error(pwError.message)
}

/**
 * The recovery code alone. A code works once, so a caller that may have to
 * ask for the new password again (the server refused it, the connection
 * dropped) checks the code with this, remembers that it passed, and retries
 * only updateMyPassword.
 */
export async function verifyRecoveryCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' })
  if (error) throw new Error(error.message)
}

export async function updateMyPassword(newPassword: string) {
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw new Error(error.message)
}

/** Re-checks the current password before sensitive changes. */
export async function verifyCurrentPassword(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (!error) return
  // Only a refused password is the user's mistake. A dropped connection or a
  // rate limit is not, and must not be reported as one.
  const wrong =
    error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)
  throw new Error(
    wrong ? 'Current password is incorrect' : 'Could not check your password. Try again.',
  )
}

export async function requestEmailChange(newEmail: string) {
  const { error } = await supabase.auth.updateUser({ email: newEmail })
  if (error) throw new Error(error.message)
}

/** The code lands at the NEW address (single-confirm change). */
export async function verifyEmailChange(newEmail: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({
    email: newEmail,
    token,
    type: 'email_change',
  })
  if (error) throw new Error(error.message)
}

export async function fetchMyEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getUser()
  return data.user?.email ?? null
}

/** Server-side account deletion (group handoff included — see the
 *  delete_my_account migration). The caller MUST sign out right after:
 *  the live JWT stays valid until expiry, mapped to a uid with no rows. */
export async function deleteMyAccount() {
  const { error } = await supabase.rpc('delete_my_account')
  if (error) throw new Error(error.message)
}

// ---- push notifications -------------------------------------------------

/**
 * Register this device for pushes. The RPC takes the token over if the device
 * changed accounts (possessing the token string is proof APNs issued it here).
 */
export async function registerDeviceToken(
  token: string,
  platform: 'ios' | 'android',
): Promise<void> {
  const { error } = await supabase.rpc('register_device_token', {
    p_token: token,
    p_platform: platform,
  })
  if (error) throw new Error(error.message)
}

/** Stop pushes to this device (sign-out cleanup; self-only by RLS). */
export async function removeDeviceToken(token: string): Promise<void> {
  const { error } = await supabase.from('device_tokens').delete().eq('token', token)
  if (error) throw new Error(error.message)
}

// ---- groups -----------------------------------------------------------

/** Every group the user belongs to, oldest membership first. */
export async function fetchMyGroups(userId: string): Promise<GroupInfo[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('role, is_public, groups(id, name, taste_mode, fights, takes_mode, genre_rule)')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter((row) => row.groups)
    .map((row) => ({
      id: row.groups!.id,
      name: row.groups!.name,
      role: row.role,
      isPublic: row.is_public,
      tasteMode: row.groups!.taste_mode === 'casual' ? 'casual' : 'buff',
      fights: row.groups!.fights,
      takesMode: takesModeFrom(row.groups!.takes_mode),
      genreRule: genreRuleFrom(row.groups!.genre_rule),
    }))
}

/**
 * Create a group; triggers add the owner membership + seed every member's
 * rubric from the group's mode. The mode rides the INSERT so the seed trigger
 * sees it — setting it afterwards would fire the re-seed trigger instead.
 */
export async function createGroup(
  userId: string,
  name: string,
  tasteMode: TasteMode,
): Promise<GroupInfo> {
  const { data, error } = await supabase
    .from('groups')
    .insert({ name, owner_id: userId, taste_mode: tasteMode })
    .select('id, name, taste_mode, fights, takes_mode, genre_rule')
    .single()
  if (error) throw new Error(error.message)
  return {
    id: data.id,
    name: data.name,
    role: 'owner',
    isPublic: true,
    tasteMode: data.taste_mode === 'casual' ? 'casual' : 'buff',
    fights: data.fights,
    takesMode: takesModeFrom(data.takes_mode),
    genreRule: genreRuleFrom(data.genre_rule),
  }
}

/**
 * Switch how a group scores (owner-only by RLS `groups_update_owner`). The
 * `on_group_taste_mode_changed` trigger re-seeds every member's rubric, so
 * tuned weights for this group are discarded — the caller confirms first.
 * Past rounds keep their own rubric snapshots.
 */
export async function setGroupTasteMode(groupId: string, mode: TasteMode): Promise<void> {
  const { error } = await supabase
    .from('groups')
    .update({ taste_mode: mode })
    .eq('id', groupId)
  if (error) throw new Error(error.message)
}

/**
 * Switch a group's games (owner-only by RLS `groups_update_owner`, which
 * matches no row for anyone else: hence the returned row is checked). A round
 * keeps the takes mode it started with; a fight follows the setting at the
 * reveal.
 */
export async function setGroupGames(
  groupId: string,
  games: { fights?: boolean; takesMode?: TakesMode },
): Promise<void> {
  const patch: { fights?: boolean; takes_mode?: TakesMode } = {}
  if (games.fights !== undefined) patch.fights = games.fights
  if (games.takesMode !== undefined) patch.takes_mode = games.takesMode
  const { data, error } = await supabase.from('groups').update(patch).eq('id', groupId).select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new Error('Only the group owner can change the games.')
}

/** Which genre leads this group's rounds (owner-only, like the games). */
export async function setGroupGenreRule(groupId: string, rule: GenreRule): Promise<void> {
  const { data, error } = await supabase
    .from('groups')
    .update({ genre_rule: rule })
    .eq('id', groupId)
    .select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new Error('Only the group owner can change this.')
}

export async function fetchMembers(groupId: string): Promise<MemberInfo[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('user_id, role, profiles(display_name, avatar_key)')
    .eq('group_id', groupId)
    .order('joined_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    displayName: row.profiles?.display_name ?? 'Member',
    avatarKey: row.profiles?.avatar_key ?? null,
    role: row.role,
  }))
}

export interface UserSearchResult {
  userId: string
  displayName: string
  /** Their picked portrait: two people can share a display name. */
  avatarKey: string | null
}

/**
 * Find people by display name to add to a group. Profiles are readable by any
 * signed-in user (RLS `profiles_select_authenticated`), so this is a directory
 * search; `exclude` filters out people already in the group.
 */
export async function searchProfiles(
  query: string,
  exclude: string[] = [],
): Promise<UserSearchResult[]> {
  const q = query.trim()
  if (q.length < 2) return []
  // Escape LIKE wildcards so a literal name is matched.
  const pattern = `%${q.replace(/[%_\\]/g, '\\$&')}%`
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_key')
    .ilike('display_name', pattern)
    .limit(12)
  if (error) throw new Error(error.message)
  const excluded = new Set(exclude)
  return (data ?? [])
    .filter((r) => !excluded.has(r.id))
    .map((r) => ({ userId: r.id, displayName: r.display_name, avatarKey: r.avatar_key }))
}

/** Add a member to a group (owner-only by RLS). No-op if already a member. */
export async function addMember(groupId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('group_members')
    .insert({ group_id: groupId, user_id: userId, role: 'member' })
  if (error && error.code !== '23505') throw new Error(error.message)
}

/** Rename a group (owner-only by RLS `groups_update_owner`). */
export async function renameGroup(groupId: string, name: string): Promise<void> {
  const { error } = await supabase.from('groups').update({ name }).eq('id', groupId)
  if (error) throw new Error(error.message)
}

/**
 * Remove a membership row: the owner removing someone, or a member leaving
 * (RLS `group_members_delete_owner_or_self`). The member's rubric goes with
 * them (FK cascade); their scores on past sessions stay in the history.
 */
export async function removeMember(groupId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/**
 * Delete a group and everything in it — sessions, scores, rubrics (owner-only
 * by RLS `groups_delete_owner`; FK cascades). Shared titles are untouched.
 */
export async function deleteGroup(groupId: string): Promise<void> {
  const { error } = await supabase.from('groups').delete().eq('id', groupId)
  if (error) throw new Error(error.message)
}

/** Update your display name (self-only by RLS `profiles_update_self`). */
export async function updateMyDisplayName(userId: string, displayName: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName })
    .eq('id', userId)
  if (error) throw new Error(error.message)
}

// ---- rubrics (per member, mashed into the group's) -----------------------

/** One row of a rubric configuration (see rubricCatalog.ts). */
export interface GroupRubricRow {
  key: string
  label: string
  weight: number
  enabled: boolean
  sort: number
}

/**
 * Every member's personal rubric for a group (RLS: members read the whole
 * group's). Mash them with rubricCatalog's mashRubrics for the effective
 * rubric a session is scored under.
 */
export async function fetchGroupRubrics(
  groupId: string,
): Promise<{ userId: string; rows: GroupRubricRow[] }[]> {
  const { data, error } = await supabase
    .from('member_rubrics')
    .select('user_id, category_key, label, weight, enabled, sort')
    .eq('group_id', groupId)
    .order('sort', { ascending: true })
  if (error) throw new Error(error.message)

  const byUser = new Map<string, GroupRubricRow[]>()
  for (const r of data ?? []) {
    const row: GroupRubricRow = {
      key: r.category_key,
      label: r.label,
      weight: r.weight,
      enabled: r.enabled,
      sort: r.sort,
    }
    const rows = byUser.get(r.user_id)
    if (rows) rows.push(row)
    else byUser.set(r.user_id, [row])
  }
  return [...byUser.entries()].map(([userId, rows]) => ({ userId, rows }))
}

/** Save MY rubric for a group (self-only by RLS; upserts every row). */
export async function saveMyRubric(groupId: string, userId: string, rows: GroupRubricRow[]) {
  const payload = rows.map((r) => ({
    group_id: groupId,
    user_id: userId,
    category_key: r.key,
    label: r.label,
    weight: r.weight,
    enabled: r.enabled,
    sort: r.sort,
  }))
  const { error } = await supabase.from('member_rubrics').upsert(payload)
  if (error) throw new Error(error.message)
}

// ---- sessions -----------------------------------------------------------

export interface SessionInfo {
  id: string
  state: 'blind' | 'revealed'
  createdBy: string | null
  createdAt: string
  /** Null while it is blind. */
  revealedAt: string | null
  titleId: string
  titleName: string
  titleYear: number | null
  /** Null for manual entries (no TMDB identity). */
  titleTmdbId: number | null
  mediaType: 'movie' | 'tv'
  /** A round on one season or episode of the show; null for a film or show. */
  titlePart: TitlePart | null
  posterPath: string | null
  /** The category set this session is scored under (snapshot at creation). */
  rubric: SessionRubricEntry[] | null
  /** How this round plays the best take, fixed when it started. */
  takesMode: TakesMode
  /** The genre the round was scored as ("Scored as Horror"); null before genre rubrics. */
  genre: GenreKey | null
}

export interface NewTitle {
  /** For a season or episode, the SHOW's name: the server composes the label. */
  name: string
  year: number | null
  mediaType: 'movie' | 'tv'
  /** Set when the title was picked from TMDB search; null for manual entry. */
  tmdbId: number | null
  posterPath: string | null
  /** A season or episode of the show, with TMDB's own name for it. */
  part?: (TitlePart & { partName: string | null }) | null
}

const sessionRows = () =>
  supabase
    .from('reveal_sessions')
    .select(
      'id, state, created_by, created_at, revealed_at, rubric, takes_mode, genre, titles(id, tmdb_id, show_tmdb_id, name, year, media_type, poster_path, season_number, episode_number)',
    )
type SessionRow = NonNullable<Awaited<ReturnType<typeof sessionRows>>['data']>[number]

function sessionFromRow(row: SessionRow | null | undefined): SessionInfo | null {
  if (!row?.titles) return null
  return {
    id: row.id,
    state: row.state,
    createdBy: row.created_by,
    createdAt: row.created_at,
    revealedAt: row.revealed_at,
    titleId: row.titles.id,
    titleName: row.titles.name,
    titleYear: row.titles.year,
    titleTmdbId: tmdbIdFromRow(row.titles),
    mediaType: row.titles.media_type,
    titlePart: partFromRow(row.titles),
    posterPath: row.titles.poster_path,
    rubric: rubricFromJson(row.rubric),
    takesMode: takesModeFrom(row.takes_mode),
    genre: isGenreKey(row.genre) ? row.genre : null,
  }
}

/** The group's most recent session (blind or revealed), or null. */
export async function fetchLatestSession(groupId: string): Promise<SessionInfo | null> {
  const { data, error } = await sessionRows()
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(error.message)
  return sessionFromRow(data?.[0])
}

/** The group's most recent Reveal, whatever has started since; or null. */
export async function fetchLastReveal(groupId: string): Promise<SessionInfo | null> {
  const { data, error } = await sessionRows()
    .eq('group_id', groupId)
    .eq('state', 'revealed')
    .order('revealed_at', { ascending: false, nullsFirst: false })
    .limit(1)
  if (error) throw new Error(error.message)
  return sessionFromRow(data?.[0])
}

/** One specific session (any past night from the log). RLS scopes to members. */
export async function fetchSessionById(sessionId: string): Promise<SessionInfo | null> {
  const { data, error } = await sessionRows().eq('id', sessionId).maybeSingle()
  if (error) throw new Error(error.message)
  return sessionFromRow(data)
}

/** What the group has already scored, or is scoring: "movie:123", films and shows. */
export async function fetchGroupSeen(groupId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('reveal_sessions')
    .select('titles(tmdb_id, show_tmdb_id, media_type)')
    .eq('group_id', groupId)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).flatMap((r) => (r.titles ? [`${r.titles.media_type}:${tmdbIdFromRow(r.titles)}`] : [])))
}

/**
 * Find-or-create the title row.
 *
 * Direct writes to `titles` are gone (20260727120000): the table accepted an
 * INSERT from any signed-in user with `check (true)`, and titles are globally
 * readable, so it was a way to put arbitrary text in front of other people.
 * `ensure_title` validates the name, year and poster path, holds MANUAL titles
 * to the same wordlist as comments, dedupes on (tmdb_id, media_type) and
 * settles insert races server-side — so the client no longer needs its own
 * pre-select or 23505 retry.
 */
async function ensureTitle(title: NewTitle): Promise<string> {
  // A season or an episode: its own RPC, which composes the row's label.
  if (title.part && title.tmdbId !== null) {
    const { data, error } = await supabase.rpc('ensure_tv_part', {
      p_tmdb_id: title.tmdbId,
      p_season: title.part.season,
      // null = the whole season (the generated types don't model nullable params)
      p_episode: title.part.episode as number,
      p_show_name: title.name,
      p_part_name: title.part.partName as string,
      p_year: title.year as number,
      p_poster_path: title.posterPath as string,
    })
    if (error) throw new Error(error.message)
    return data as string
  }
  const { data, error } = await supabase.rpc('ensure_title', {
    // generated types don't model nullable RPC params; null is valid for all
    // three — a manual entry has no TMDB id, year or poster.
    p_tmdb_id: title.tmdbId as number,
    p_media_type: title.mediaType,
    p_name: title.name,
    p_year: title.year as number,
    p_poster_path: title.posterPath as string,
  })
  if (error) throw new Error(error.message)
  return data as string
}

/**
 * Create (or reuse) the title + start a blind session for it. `rubric` is the
 * resolved category snapshot the session will be scored under (the group's
 * enabled categories plus genre add-ons — see resolveSessionRubric).
 */
export async function createSession(
  groupId: string,
  userId: string,
  title: NewTitle,
  rubric: SessionRubricEntry[],
  /** The genre the rubric was resolved for (lib/genres.ts), kept with the round. */
  genre: GenreKey | null = null,
): Promise<SessionInfo> {
  const titleId = await ensureTitle(title)

  const { data, error } = await supabase
    .from('reveal_sessions')
    .insert({
      group_id: groupId,
      title_id: titleId,
      created_by: userId,
      // plain-object snapshot for the jsonb column (interfaces lack the
      // index signature the generated Json type wants)
      rubric: rubric.map((e) => ({ key: e.key, label: e.label, weight: e.weight })),
      genre,
    })
    .select('id, state, created_by, created_at, takes_mode, genre')
    .single()
  if (error) throw new Error(error.message)

  // Starting a round means you're in it (non-fatal if it races).
  await respondToSession(data.id, userId, 'in').catch(() => {})

  return {
    id: data.id,
    state: data.state,
    createdBy: data.created_by,
    createdAt: data.created_at,
    revealedAt: null,
    titleId,
    // a part's row carries the server-composed label; mirror it until reread
    titleName: title.part ? partTitleName(title.name, title.part) : title.name,
    titleYear: title.year,
    titleTmdbId: title.tmdbId,
    mediaType: title.mediaType,
    titlePart: title.part ? { season: title.part.season, episode: title.part.episode } : null,
    posterPath: title.posterPath,
    rubric,
    // the server stamps the group's mode on the round; this reads it back
    takesMode: takesModeFrom(data.takes_mode),
    genre: isGenreKey(data.genre) ? data.genre : null,
  }
}

// ---- round games (20261003120000): the fight and the best take -----------

/** Everything this round's games show you. THE ONE RULE is applied server-side. */
export async function fetchRoundGames(sessionId: string): Promise<RoundGames> {
  const { data, error } = await supabase.rpc('round_game_state', { p_session_id: sessionId })
  if (error) throw new Error(error.message)
  return parseRoundGames(data)
}

// ---- the Shape and the Empty Chair (20261223120000) ------------------------

/** This round's lines, as far as you may see them. THE ONE RULE is applied server-side. */
export async function fetchRoundLines(sessionId: string): Promise<RoundLines> {
  const { data, error } = await supabase.rpc('round_line_state', { p_session_id: sessionId })
  if (error) throw new Error(error.message)
  return parseRoundLines(data)
}

/** Save your line: any number of times while blind, once after the reveal. */
export async function saveRoundLine(sessionId: string, points: number[]): Promise<void> {
  const { error } = await supabase.rpc('save_round_line', { p_session_id: sessionId, p_points: points })
  if (error) throw new Error(error.message)
}

/** Who you can guess about, and the guesses you may read. */
export async function fetchRoundGuesses(sessionId: string): Promise<RoundGuesses> {
  const { data, error } = await supabase.rpc('round_guess_state', { p_session_id: sessionId })
  if (error) throw new Error(error.message)
  return parseRoundGuesses(data)
}

/** Seal one guess about a member who missed the night. It cannot be changed. */
export async function sealRoundGuess(
  sessionId: string,
  targetId: string,
  categoryKey: string,
  side: GuessSide,
): Promise<void> {
  const { error } = await supabase.rpc('seal_round_guess', {
    p_session_id: sessionId,
    p_target_id: targetId,
    p_category_key: categoryKey,
    p_side: side,
  })
  if (error) throw new Error(error.message)
}

/** Save your take on a round; an empty body deletes it. */
export async function saveRoundTake(sessionId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('save_round_take', { p_session_id: sessionId, p_body: body })
  if (error) throw new Error(error.message)
}

/** A fighter's one argument: editable until the other side's is in. */
export async function saveFightArgument(sessionId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('save_fight_argument', { p_session_id: sessionId, p_body: body })
  if (error) throw new Error(error.message)
}

/**
 * Vote, or with a null choice take your vote back. A take vote names the
 * take's author; a fight vote names one of the two fighters.
 */
export async function castRoundVote(
  sessionId: string,
  game: 'take' | 'fight',
  choice: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('cast_round_vote', {
    p_session_id: sessionId,
    p_game: game,
    // null takes the vote back (the generated types don't model nullable params)
    p_choice: choice as string,
  })
  if (error) throw new Error(error.message)
}

/** Report a take or a fight argument; three reports hide it pending review. */
export async function reportRoundPost(postId: string, reason: string | null): Promise<void> {
  const { error } = await supabase.rpc('report_round_post', {
    p_post_id: postId,
    p_reason: reason as string,
  })
  if (error) throw new Error(error.message)
}

/** Each member's wins in a group, for the trophy shelf. */
export async function fetchGroupTrophies(groupId: string): Promise<TrophyCount[]> {
  const { data, error } = await supabase.rpc('group_trophies', { p_group_id: groupId })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    userId: r.user_id,
    takeWins: r.take_wins,
    fightWins: r.fight_wins,
  }))
}

// ---- session RSVPs ("who's in this round") --------------------------------

export type { RsvpStatus } from './rsvp'

export async function fetchSessionRsvps(
  sessionId: string,
): Promise<{ memberId: string; status: 'in' | 'pass' }[]> {
  const { data, error } = await supabase
    .from('session_rsvps')
    .select('member_id, status')
    .eq('session_id', sessionId)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    memberId: r.member_id,
    status: r.status as 'in' | 'pass',
  }))
}

/** Answer (or change your answer) for a session: in or pass. */
export async function respondToSession(
  sessionId: string,
  userId: string,
  status: 'in' | 'pass',
): Promise<void> {
  const { error } = await supabase
    .from('session_rsvps')
    .upsert(
      { session_id: sessionId, member_id: userId, status },
      { onConflict: 'session_id,member_id' },
    )
  if (error) throw new Error(error.message)
}

// ---- TMDB search (proxied through an Edge Function; key stays server-side) --

export interface TmdbResult {
  tmdbId: number
  name: string
  year: number | null
  posterPath: string | null
}

export async function searchTitles(
  query: string,
  mediaType: 'movie' | 'tv',
  /** Only hits on these services (Discover's "Where to watch"). */
  streaming: StreamingFilter | null = null,
): Promise<TmdbResult[]> {
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    // limit: a full TMDB page; each caller trims to what it shows. (The
    // function answers a request without one with its old short list.)
    body: { op: 'search', query, mediaType, streaming: streamingBody(streaming), limit: 20 },
  })
  if (error) throw new Error(error.message)
  return (data as { results: TmdbResult[] }).results ?? []
}

export type BrowseFeed = 'trending' | 'popular' | 'top_rated' | 'now_playing' | 'upcoming'

// Discover shelves change slowly; cache each (feed, mediaType) for the app
// session so tab revisits are instant. TTL keeps it from going stale mid-use.
const BROWSE_TTL_MS = 10 * 60 * 1000
const browseCache = new Map<string, { at: number; results: TmdbResult[] }>()

export async function fetchBrowse(
  feed: BrowseFeed,
  mediaType: 'movie' | 'tv',
): Promise<TmdbResult[]> {
  const key = `${feed}:${mediaType}`
  const hit = browseCache.get(key)
  if (hit && Date.now() - hit.at < BROWSE_TTL_MS) return hit.results

  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'browse', feed, mediaType },
  })
  if (error) throw new Error(error.message)
  const results = (data as { results: TmdbResult[] }).results ?? []
  browseCache.set(key, { at: Date.now(), results })
  return results
}

// Discover shelves (genre / era / acclaim browse rows) reuse the discover
// op, cached like the browse feeds so tab hops don't refetch. Keyed by the
// full filter recipe, so every shelf flavor caches independently.
const discoverShelfCache = new Map<string, { at: number; results: TmdbResult[] }>()

export async function fetchShelf(
  filters: DiscoverFilters,
  mediaType: 'movie' | 'tv',
): Promise<TmdbResult[]> {
  const key = `${mediaType}:${JSON.stringify(filters)}`
  const hit = discoverShelfCache.get(key)
  if (hit && Date.now() - hit.at < BROWSE_TTL_MS) return hit.results
  const results = await fetchDiscover(filters, mediaType)
  discoverShelfCache.set(key, { at: Date.now(), results })
  return results
}

// ---- where to watch (JustWatch data via TMDB) -------------------------------

export interface WatchProvider {
  name: string
  logoPath: string | null
}

export interface WatchProviders {
  /** TMDB's watch page for this title (the required attribution target). */
  link: string | null
  stream: WatchProvider[]
  rent: WatchProvider[]
  buy: WatchProvider[]
}

/** The viewer's storefront region from the device locale (en-US -> US). */
function watchRegion(): string {
  try {
    const region = new Intl.Locale(navigator.language).region
    return region && /^[A-Z]{2}$/.test(region) ? region : 'US'
  } catch {
    return 'US'
  }
}

const providersCache = new Map<string, WatchProviders | null>()

/** A streaming filter as tmdb-search takes it: with the viewer's region. */
function streamingBody(streaming: StreamingFilter | null | undefined) {
  return streaming && streaming.providerIds.length > 0 ? { ...streaming, region: watchRegion() } : undefined
}

// A region's services barely change: one list per region per app session.
const servicesCache = new Map<string, StreamingService[]>()

/** The streaming services in the viewer's region, in TMDB's order. */
export async function fetchStreamingServices(): Promise<StreamingService[]> {
  const region = watchRegion()
  const hit = servicesCache.get(region)
  if (hit) return hit
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'services', region },
  })
  if (error) throw new Error(error.message)
  const services = (data as { services?: StreamingService[] }).services ?? []
  servicesCache.set(region, services)
  return services
}

export async function fetchWatchProviders(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
): Promise<WatchProviders | null> {
  const key = `${mediaType}:${tmdbId}`
  const hit = providersCache.get(key)
  if (hit !== undefined) return hit
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'providers', tmdbId, mediaType, region: watchRegion() },
  })
  if (error) throw new Error(error.message)
  const raw = ((data as { providers: WatchProviders | null }).providers ?? null) as
    | WatchProviders
    | null
  // One logo per service: the lists are keyed by name on screen.
  const once = (list: WatchProvider[] | undefined) =>
    (list ?? []).filter((p, i, all) => all.findIndex((q) => q.name === p.name) === i)
  const providers = raw && {
    ...raw,
    stream: once(raw.stream),
    rent: once(raw.rent),
    buy: once(raw.buy),
  }
  providersCache.set(key, providers)
  return providers
}

// Recommendations barely change for a title; cache for the app session.
const recsCache = new Map<string, TmdbResult[]>()

/** TMDB's "more like this" for one title (drives the group's rec shelf). */
export async function fetchRecommendations(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
): Promise<TmdbResult[]> {
  const key = `${mediaType}:${tmdbId}`
  const hit = recsCache.get(key)
  if (hit) return hit

  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'recommendations', tmdbId, mediaType },
  })
  if (error) throw new Error(error.message)
  const results = (data as { results: TmdbResult[] }).results ?? []
  recsCache.set(key, results)
  return results
}

/** Full TMDB metadata for one title's detail page. */
export interface TitleDetail {
  tmdbId: number
  mediaType: 'movie' | 'tv'
  name: string
  year: number | null
  overview: string
  genres: string[]
  /** TMDB genre ids — drive the genre add-on categories in the rubric. */
  genreIds: number[]
  runtimeMinutes: number | null
  seasons: number | null
  tmdbRating: number | null
  voteCount: number
  posterPath: string | null
  backdropPath: string | null
  cast: { name: string; character: string; profilePath: string | null }[]
  /**
   * A show's seasons, specials last. Optional: a tmdb-search deployed before
   * 2026-10-01 does not send it, and the page then simply has no seasons list.
   */
  seasonList?: SeasonSummary[]
}

/** Full details for one TMDB title, or null if TMDB has no such id. */
export async function fetchTitleDetail(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
): Promise<TitleDetail | null> {
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'detail', tmdbId, mediaType },
  })
  if (error) throw new Error(error.message)
  return (data as { detail: TitleDetail | null }).detail ?? null
}

// ---- seasons and episodes (rated as titles of their own: lib/titleParts.ts) ----

export interface SeasonSummary {
  seasonNumber: number
  name: string
  posterPath: string | null
  episodeCount: number
  year: number | null
}

export interface EpisodeInfo {
  episodeNumber: number
  name: string
  overview: string
  airDate: string | null
  year: number | null
  runtimeMinutes: number | null
  /** A 16:9 frame from the episode (stillUrl), not a poster. */
  stillPath: string | null
  tmdbRating: number | null
}

export interface SeasonDetail {
  tmdbId: number
  seasonNumber: number
  name: string
  overview: string
  posterPath: string | null
  year: number | null
  episodes: EpisodeInfo[]
}

/** One season of a show with its episodes, or null if TMDB has no such season. */
export async function fetchSeasonDetail(tmdbId: number, season: number): Promise<SeasonDetail | null> {
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'season', tmdbId, season },
  })
  if (error) throw new Error(error.message)
  return (data as { season: SeasonDetail | null }).season ?? null
}

/**
 * The titles row for a film or show, or for one of a show's parts; null if
 * nobody has added it yet. A part has no TMDB id of its own: it is filed
 * under its show's in show_tmdb_id (20261003130000), so the two are found
 * differently, and a film or show lookup can never match an episode.
 */
async function findTitleId(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<string | null> {
  if (part) {
    let query = supabase
      .from('titles')
      .select('id')
      .eq('show_tmdb_id', tmdbId)
      .eq('season_number', part.season)
    query =
      part.episode !== null ? query.eq('episode_number', part.episode) : query.is('episode_number', null)
    const { data, error } = await query.maybeSingle()
    if (error) throw new Error(error.message)
    return data?.id ?? null
  }
  const { data, error } = await supabase
    .from('titles')
    .select('id')
    .eq('tmdb_id', tmdbId)
    .eq('media_type', mediaType)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.id ?? null
}

export interface TmdbGenre {
  id: number
  name: string
}

// The genre catalog changes ~never; cache per media type for the app session.
const genresCache = new Map<'movie' | 'tv', TmdbGenre[]>()

export async function fetchGenres(mediaType: 'movie' | 'tv'): Promise<TmdbGenre[]> {
  const hit = genresCache.get(mediaType)
  if (hit) return hit
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'genres', mediaType },
  })
  if (error) throw new Error(error.message)
  const genres = (data as { genres: TmdbGenre[] }).genres ?? []
  genresCache.set(mediaType, genres)
  return genres
}

export interface TmdbPerson {
  id: number
  name: string
  profilePath: string | null
  /** e.g. 'Acting' or 'Directing' — from TMDB's known_for_department. */
  department: string | null
}

/** Search people (actors + directors) for the filter picker. */
export async function searchPeople(query: string): Promise<TmdbPerson[]> {
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { op: 'person', query },
  })
  if (error) throw new Error(error.message)
  return (data as { people: TmdbPerson[] }).people ?? []
}

export interface DiscoverFilters {
  genreIds?: number[]
  personId?: number
  year?: number
  /** Inclusive release-year range (decade shelves). */
  yearFrom?: number
  yearTo?: number
  /** Default popularity; 'rating' should ride with minVotes. */
  sortBy?: 'rating' | 'newest'
  minVotes?: number
  maxVotes?: number
  minRating?: number
  /** ISO 639-1 original language ('ja' + genre 16 is the anime recipe). */
  language?: string
  /** Only titles on these services (Discover's "Where to watch"). */
  streaming?: StreamingFilter
  /** TV: an episode airs in the coming week (TMDB's "on the air"). */
  onTheAir?: boolean
}

/** Filtered discovery by genre / person / year (TMDB /discover). */
export async function fetchDiscover(
  filters: DiscoverFilters,
  mediaType: 'movie' | 'tv',
): Promise<TmdbResult[]> {
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: {
      op: 'discover',
      filters: { ...filters, streaming: streamingBody(filters.streaming) },
      mediaType,
    },
  })
  if (error) throw new Error(error.message)
  return (data as { results: TmdbResult[] }).results ?? []
}

/** Public TMDB CDN url for a poster/profile image (no key required). */
export function posterUrl(
  posterPath: string,
  size: 'w92' | 'w185' | 'w342' | 'w500' = 'w185',
): string {
  return `https://image.tmdb.org/t/p/${size}${posterPath}`
}

/** Public TMDB CDN url for a wide backdrop image. */
export function backdropUrl(backdropPath: string, size: 'w780' | 'w1280' = 'w780'): string {
  return `https://image.tmdb.org/t/p/${size}${backdropPath}`
}

/** Public TMDB CDN url for an episode still (16:9). */
export function stillUrl(stillPath: string, size: 'w185' | 'w300' = 'w300'): string {
  return `https://image.tmdb.org/t/p/${size}${stillPath}`
}

/** Flip a blind session to revealed (owner or creator; enforced in the RPC). */
export async function revealSession(sessionId: string) {
  const { error } = await supabase.rpc('reveal_session', { p_session_id: sessionId })
  if (error) throw new Error(error.message)
}

/**
 * Call off a BLIND round (owner or whoever started it). The round and every
 * scorecard on it are deleted — there is no undo, and a revealed round can
 * never be cancelled. Realtime carries the delete to the other members.
 */
export async function cancelSession(sessionId: string) {
  const { error } = await supabase.rpc('cancel_session', { p_session_id: sessionId })
  if (error) throw new Error(error.message)
}

// ---- scores -------------------------------------------------------------

export interface MyScore {
  scores: CategoryScores
  locked: boolean
  /** "In one sentence, what was it about?" — optional, drops at the reveal. */
  oneLiner: string | null
}

/** My scorecard for a session (always visible to me), or null. */
export async function fetchMyScore(sessionId: string, userId: string): Promise<MyScore | null> {
  const { data, error } = await supabase
    .from('member_scores')
    .select('scores, locked, one_liner')
    .eq('session_id', sessionId)
    .eq('member_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return { scores: scoresFromJson(data.scores), locked: data.locked, oneLiner: data.one_liner }
}

/** Write my scorecard. RLS: self-only, and only while the session is blind. */
export async function saveMyScore(
  sessionId: string,
  userId: string,
  scores: CategoryScores,
  locked: boolean,
  oneLiner: string | null,
) {
  const { error } = await supabase.from('member_scores').upsert(
    {
      session_id: sessionId,
      member_id: userId,
      locked,
      scores,
      one_liner: oneLiner?.trim() || null,
    },
    { onConflict: 'session_id,member_id' },
  )
  if (error) throw new Error(error.message)
}

/**
 * Everyone's scorecards. Before the reveal RLS returns only your own row;
 * after it, the whole group. The blind rule lives server-side.
 */
/**
 * Score a REVEALED session you never locked: a member who joined the group
 * later, or sat the round out. Constrained server-side (RPC): revealed
 * sessions only, group members only, keys validated against the snapshot,
 * locked cards never re-scored. The Mashed recomputes for everyone.
 */
export async function lateScoreSession(
  sessionId: string,
  scores: CategoryScores,
  oneLiner: string | null = null,
): Promise<void> {
  const { error } = await supabase.rpc('late_score_session', {
    p_session_id: sessionId,
    p_scores: scores,
    p_one_liner: oneLiner?.trim() || undefined,
  })
  if (error) throw new Error(error.message)
}

/**
 * Fill in ONE missing category on your locked card after the group's rubric
 * grew. Server-side: never overwrites an existing score; appends the category
 * to the session's rubric snapshot (current effective weight) the first time.
 */
export async function backfillCategoryScore(
  sessionId: string,
  categoryKey: string,
  score: number,
): Promise<void> {
  const { error } = await supabase.rpc('backfill_category_score', {
    p_session_id: sessionId,
    p_category_key: categoryKey,
    p_score: score,
  })
  if (error) throw new Error(error.message)
}

export async function fetchAllScorecards(sessionId: string): Promise<MemberScorecard[]> {
  const { data, error } = await supabase
    .from('member_scores')
    .select('member_id, locked, scores, one_liner')
    .eq('session_id', sessionId)
  if (error) throw new Error(error.message)
  return (data ?? []).map(scorecardFromRow)
}

/** Who has locked in (flags only — scores stay hidden while blind). */
export async function fetchLockStatus(
  sessionId: string,
): Promise<{ memberId: string; locked: boolean }[]> {
  const { data, error } = await supabase.rpc('session_lock_status', {
    p_session_id: sessionId,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({ memberId: row.member_id, locked: row.locked }))
}

// ---- saved titles ("my list") -------------------------------------------

export interface SavedTitle {
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  name: string
  year: number | null
  posterPath: string | null
  savedAt: string
}

/** The user's saved titles, most recently saved first. */
export async function fetchMySavedTitles(userId: string): Promise<SavedTitle[]> {
  const { data, error } = await supabase
    .from('saved_titles')
    .select('created_at, titles(id, tmdb_id, media_type, name, year, poster_path)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter((row) => row.titles)
    .map((row) => ({
      titleId: row.titles!.id,
      tmdbId: row.titles!.tmdb_id,
      mediaType: row.titles!.media_type,
      name: row.titles!.name,
      year: row.titles!.year,
      posterPath: row.titles!.poster_path,
      savedAt: row.created_at,
    }))
}

export interface ReviewedTitle {
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  /** A season or episode scored in a round; null for a film or show. */
  part: TitlePart | null
  name: string
  year: number | null
  posterPath: string | null
  /** How many sessions (across the user's groups) the user has scored it in. */
  sessionCount: number
  /** True once at least one of those sessions has been revealed. */
  anyRevealed: boolean
}

/**
 * Every title the user has scored — i.e. has their OWN member_scores row for,
 * in any session state. RLS `scores_select_own` returns only the user's rows;
 * the reveal_sessions embed is gated to their groups. Grouped by title, most
 * recently scored first.
 */
export async function fetchMyReviewedTitles(userId: string): Promise<ReviewedTitle[]> {
  const { data, error } = await supabase
    .from('member_scores')
    .select(
      'updated_at, reveal_sessions(state, titles(id, tmdb_id, show_tmdb_id, media_type, name, year, poster_path, season_number, episode_number))',
    )
    .eq('member_id', userId)
    .order('updated_at', { ascending: false })
  if (error) throw new Error(error.message)

  const byTitle = new Map<string, ReviewedTitle>()
  for (const row of data ?? []) {
    const title = row.reveal_sessions?.titles
    if (!title) continue
    const revealed = row.reveal_sessions!.state === 'revealed'
    const existing = byTitle.get(title.id)
    if (existing) {
      existing.sessionCount += 1
      existing.anyRevealed = existing.anyRevealed || revealed
    } else {
      byTitle.set(title.id, {
        titleId: title.id,
        tmdbId: tmdbIdFromRow(title),
        mediaType: title.media_type,
        part: partFromRow(title),
        name: title.name,
        year: title.year,
        posterPath: title.poster_path,
        sessionCount: 1,
        anyRevealed: revealed,
      })
    }
  }
  return [...byTitle.values()]
}

/**
 * The titles-row id for a TMDB title IF the user has saved it, else null.
 * Two hops: the title may not be cached yet (nobody has saved/scored it).
 */
export async function fetchSavedTitleId(
  userId: string,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<string | null> {
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return null

  const { data: saved, error: savedError } = await supabase
    .from('saved_titles')
    .select('title_id')
    .eq('user_id', userId)
    .eq('title_id', title.id)
    .maybeSingle()
  if (savedError) throw new Error(savedError.message)
  return saved ? title.id : null
}

/** Save a title to the user's list (idempotent). Returns the titles-row id. */
export async function saveTitle(userId: string, title: NewTitle): Promise<string> {
  const titleId = await ensureTitle(title)
  const { error } = await supabase
    .from('saved_titles')
    .insert({ user_id: userId, title_id: titleId })
  // Already saved — the (user_id, title_id) PK collides; treat as success.
  if (error && error.code !== '23505') throw new Error(error.message)
  return titleId
}

/** Remove a title from the user's list. */
export async function unsaveTitle(userId: string, titleId: string): Promise<void> {
  const { error } = await supabase
    .from('saved_titles')
    .delete()
    .eq('user_id', userId)
    .eq('title_id', titleId)
  if (error) throw new Error(error.message)
}

// ---- cross-group history for a title -------------------------------------

export interface TitleHistoryEntry {
  sessionId: string
  groupId: string
  groupName: string
  revealedAt: string | null
  scorecards: MemberScorecard[]
  /** The category snapshot the session was scored under. */
  rubric: SessionRubricEntry[]
}

/**
 * Every REVEALED session for this TMDB title across the caller's groups, with
 * the scorecards + rubric snapshot needed to compute each group's Mashed
 * score. RLS trims sessions to the caller's groups, and being revealed it
 * exposes the full scorecards — the blind rule is never bent, only revealed
 * history is read.
 */
export async function fetchTitleHistory(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<TitleHistoryEntry[]> {
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return []

  const { data: sessions, error: sessionsError } = await supabase
    .from('reveal_sessions')
    .select('id, group_id, revealed_at, rubric, groups(name)')
    .eq('title_id', title.id)
    .eq('state', 'revealed')
    .order('revealed_at', { ascending: false })
  if (sessionsError) throw new Error(sessionsError.message)
  const rows = sessions ?? []
  if (rows.length === 0) return []

  const scorecardsBySession = await Promise.all(rows.map((r) => fetchAllScorecards(r.id)))

  return rows.map((r, i) => {
    const scorecards = scorecardsBySession[i]
    // Snapshot should always exist (set at creation, backfilled by migration);
    // if it somehow doesn't, derive equal-weight entries from the scores.
    const rubric =
      rubricFromJson(r.rubric) ??
      [...new Set(scorecards.flatMap((s) => Object.keys(s.scores)))].map((key) => ({
        key,
        label: key,
        weight: 20,
      }))
    return {
      sessionId: r.id,
      groupId: r.group_id,
      groupName: r.groups?.name ?? 'Group',
      revealedAt: r.revealed_at,
      scorecards,
      rubric,
    }
  })
}

/**
 * Has this group already revealed a round on this title? Re-rate awareness:
 * the invite CTA becomes "Rate it again" and the old night stays in the log.
 * Manual entries (no TMDB id) never match.
 */
export async function hasGroupRatedTitle(
  groupId: string,
  tmdbId: number | null,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<boolean> {
  if (tmdbId === null) return false
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return false
  const { data, error } = await supabase
    .from('reveal_sessions')
    .select('id')
    .eq('group_id', groupId)
    .eq('title_id', title.id)
    .eq('state', 'revealed')
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data !== null
}

// ---- personal rubric presets ----------------------------------------------

export interface UserRubricPreset {
  id: string
  name: string
  rows: GroupRubricRow[]
  isFavorite: boolean
}

/** My saved rubric presets, favorite first then A–Z. */
export async function fetchMyRubricPresets(userId: string): Promise<UserRubricPreset[]> {
  const { data, error } = await supabase
    .from('user_rubrics')
    .select('id, name, rows, is_favorite')
    .eq('user_id', userId)
    .order('is_favorite', { ascending: false })
    .order('name', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    rows: presetRowsFromJson(r.rows),
    isFavorite: r.is_favorite,
  }))
}

/** Save (or overwrite, by name) one of my presets. Returns its id. */
export async function saveRubricPreset(
  userId: string,
  name: string,
  rows: GroupRubricRow[],
): Promise<string> {
  const { data, error } = await supabase
    .from('user_rubrics')
    .upsert(
      {
        user_id: userId,
        name,
        rows: rows.map((r) => ({ ...r })),
      },
      { onConflict: 'user_id,name' },
    )
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return data.id
}

/** Create or edit a saved rubric by identity, without overwriting namesakes. */
export async function savePersonalRubric(
  userId: string,
  presetId: string | null,
  name: string,
  rows: GroupRubricRow[],
): Promise<string> {
  const values = { name: name.trim(), rows: rows.map((row) => ({ ...row })) }
  // Editing keeps the id and favorite flag. Creating never overwrites a
  // same-named rubric; the unique constraint returns a recoverable error.
  const query = presetId === null
    ? supabase.from('user_rubrics').insert({ ...values, user_id: userId })
    : supabase.from('user_rubrics').update(values).eq('user_id', userId).eq('id', presetId)
  const { data, error } = await query.select('id').single()
  if (error) {
    if (error.code === '23505') throw new Error('You already have a rubric with that name. Choose another name.')
    throw new Error(error.message)
  }
  return data.id
}

/** Star one preset as my favorite (or pass null to clear). One favorite max. */
export async function setFavoriteRubricPreset(
  userId: string,
  presetId: string | null,
): Promise<void> {
  const { error: clearError } = await supabase
    .from('user_rubrics')
    .update({ is_favorite: false })
    .eq('user_id', userId)
    .eq('is_favorite', true)
  if (clearError) throw new Error(clearError.message)
  if (presetId === null) return
  const { error } = await supabase
    .from('user_rubrics')
    .update({ is_favorite: true })
    .eq('user_id', userId)
    .eq('id', presetId)
  if (error) throw new Error(error.message)
}

export async function deleteRubricPreset(userId: string, presetId: string): Promise<void> {
  const { error } = await supabase
    .from('user_rubrics')
    .delete()
    .eq('user_id', userId)
    .eq('id', presetId)
  if (error) throw new Error(error.message)
}

// ---- group log ------------------------------------------------------------

export interface GroupLogEntry {
  sessionId: string
  titleName: string
  titleYear: number | null
  mediaType: 'movie' | 'tv'
  posterPath: string | null
  tmdbId: number | null
  revealedAt: string | null
  mashed: number | null
}

/**
 * One revealed night with EVERY member's card still attached. The group log
 * throws this detail away (it only needs the Mashed number); the history
 * screen is built entirely out of it, which is why the two share a loader
 * instead of querying twice.
 */
export interface GroupHistoryNight {
  sessionId: string
  titleName: string
  titleYear: number | null
  mediaType: 'movie' | 'tv'
  posterPath: string | null
  tmdbId: number | null
  revealedAt: string | null
  /**
   * The night's OWN rubric snapshot, in order — a session predates any later
   * rubric edit, so history stays coherent. Carries labels, so nothing
   * downstream has to re-resolve category names.
   */
  rubric: SessionRubricEntry[]
  cards: MemberScorecard[]
}

/**
 * Every REVEALED session of the group, newest first, with each night's rubric
 * snapshot and every member's scorecard. One scorecards query covers all
 * sessions (RLS: revealed rows are member-visible).
 */
async function loadGroupHistory(groupId: string): Promise<GroupHistoryNight[]> {
  const { data: sessions, error } = await supabase
    .from('reveal_sessions')
    .select('id, revealed_at, rubric, titles(tmdb_id, show_tmdb_id, media_type, name, year, poster_path)')
    .eq('group_id', groupId)
    .eq('state', 'revealed')
    .order('revealed_at', { ascending: false })
  if (error) throw new Error(error.message)
  const rows = (sessions ?? []).filter((r) => r.titles)
  if (rows.length === 0) return []

  const { data: scoreRows, error: scoresError } = await supabase
    .from('member_scores')
    .select('session_id, member_id, locked, scores')
    .in(
      'session_id',
      rows.map((r) => r.id),
    )
  if (scoresError) throw new Error(scoresError.message)

  const bySession = new Map<string, MemberScorecard[]>()
  for (const row of scoreRows ?? []) {
    const card = scorecardFromRow(row)
    const cards = bySession.get(row.session_id)
    if (cards) cards.push(card)
    else bySession.set(row.session_id, [card])
  }

  return rows.map((r) => {
    const rubric = rubricFromJson(r.rubric) ?? []
    return {
      sessionId: r.id,
      titleName: r.titles!.name,
      titleYear: r.titles!.year,
      mediaType: r.titles!.media_type,
      posterPath: r.titles!.poster_path,
      tmdbId: tmdbIdFromRow(r.titles!),
      revealedAt: r.revealed_at,
      rubric,
      cards: bySession.get(r.id) ?? [],
    }
  })
}

/** A night you and one other person both scored, whichever group it was in. */
export interface NightTogether extends GroupHistoryNight {
  groupId: string
}

/**
 * Every night you and someone else both locked a card for, newest first. The
 * server hands over their card only once the night is revealed AND you have
 * locked your own (`scores_select_revealed`), so nothing blind comes through.
 */
export async function fetchNightsWith(userId: string, otherId: string): Promise<NightTogether[]> {
  const { data, error } = await supabase
    .from('member_scores')
    .select(
      'member_id, locked, scores, reveal_sessions!inner(id, group_id, state, revealed_at, rubric, titles(tmdb_id, show_tmdb_id, media_type, name, year, poster_path))',
    )
    .in('member_id', [userId, otherId])
    .eq('locked', true)
    .eq('reveal_sessions.state', 'revealed')
  if (error) throw new Error(error.message)
  const nights = new Map<string, NightTogether>()
  for (const row of data ?? []) {
    const s = row.reveal_sessions
    if (!s.titles) continue
    const card = scorecardFromRow(row)
    const night = nights.get(s.id)
    if (night) night.cards.push(card)
    else {
      nights.set(s.id, {
        sessionId: s.id,
        groupId: s.group_id,
        titleName: s.titles.name,
        titleYear: s.titles.year,
        mediaType: s.titles.media_type,
        posterPath: s.titles.poster_path,
        tmdbId: tmdbIdFromRow(s.titles),
        revealedAt: s.revealed_at,
        rubric: rubricFromJson(s.rubric) ?? [],
        cards: [card],
      })
    }
  }
  return [...nights.values()]
    .filter((n) => n.cards.length === 2 && n.rubric.length > 0)
    .sort((a, b) => (b.revealedAt ?? '').localeCompare(a.revealedAt ?? ''))
}

/** The group's memory, unabridged — see `GroupHistoryNight`. */
export async function fetchGroupHistory(groupId: string): Promise<GroupHistoryNight[]> {
  return loadGroupHistory(groupId)
}

export async function fetchGroupLog(groupId: string): Promise<GroupLogEntry[]> {
  const nights = await loadGroupHistory(groupId)
  return nights.map((n) => ({
    sessionId: n.sessionId,
    titleName: n.titleName,
    titleYear: n.titleYear,
    mediaType: n.mediaType,
    posterPath: n.posterPath,
    tmdbId: n.tmdbId,
    revealedAt: n.revealedAt,
    // No rubric snapshot means no defensible number, same as before.
    mashed: n.rubric.length > 0 ? mashedScore(n.cards, weightsFromRubric(n.rubric)) : null,
  }))
}

// ---- global (community) ratings ------------------------------------------
// A solo rating that feeds a title's community score — everyone's implicitly
// in one big pool. Individual rows are self-only; the aggregate below is the
// only way to see across users.

export interface CommunityScore {
  count: number
  mashed: number | null
}

/** Both crowds' numbers for a title, bucketed by each rater's CURRENT mode. */
export interface ModeScores {
  casual: CommunityScore
  buff: CommunityScore
}

const EMPTY_MODE_SCORES: ModeScores = {
  casual: { count: 0, mashed: null },
  buff: { count: 0, mashed: null },
}

/**
 * The community scores for a title, one per taste mode. Each rater is scored
 * under their OWN mode's weights (casuals by the enjoyment-heavy card, buffs
 * by the craft rubric), so both numbers mean what their crowd means by them.
 */
export async function fetchModeScores(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
  /** Each mode's standard card for the title's genre (genres.ts communityWeights). */
  weights?: { casual: Record<string, number>; buff: Record<string, number> },
): Promise<ModeScores> {
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return EMPTY_MODE_SCORES

  const { data, error } = await supabase.rpc('title_mode_scores', {
    p_title_id: title.id,
    p_casual_weights: weights?.casual ?? CASUAL_WEIGHTS,
    p_buff_weights: weights?.buff ?? DEFAULT_WEIGHTS,
  })
  if (error) throw new Error(error.message)
  const result: ModeScores = {
    casual: { count: 0, mashed: null },
    buff: { count: 0, mashed: null },
  }
  for (const row of data ?? []) {
    if (row.mode === 'casual' || row.mode === 'buff') {
      result[row.mode] = { count: row.rating_count, mashed: row.mashed }
    }
  }
  return result
}

/**
 * The community rating distribution for a title: a 10-slot array where index i
 * is how many users' weighted score rounded to (i + 1). Each rater is scored
 * under their own mode's weights; pass a mode to see one crowd, null for
 * everyone. Aggregate-only (the RPC never returns individual rows).
 */
export async function fetchModeHistogram(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  mode: TasteMode | null,
  part?: TitlePart | null,
  weights?: { casual: Record<string, number>; buff: Record<string, number> },
): Promise<number[]> {
  const empty = Array<number>(10).fill(0)
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return empty

  const { data, error } = await supabase.rpc('title_mode_histogram', {
    p_title_id: title.id,
    p_casual_weights: weights?.casual ?? CASUAL_WEIGHTS,
    p_buff_weights: weights?.buff ?? DEFAULT_WEIGHTS,
    p_mode: mode ?? undefined,
  })
  if (error) throw new Error(error.message)
  const bins = [...empty]
  for (const row of data ?? []) {
    if (row.bucket >= 1 && row.bucket <= 10) bins[row.bucket - 1] = row.n
  }
  return bins
}

/** My own solo rating for a title (always self-readable), or null. */
export interface MySoloRating {
  scores: CategoryScores
  /** The card it was given with; null for ratings from before genre rubrics. */
  rubric: SessionRubricEntry[] | null
}

export async function fetchMyGlobalRating(
  userId: string,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<MySoloRating | null> {
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return null

  const { data, error } = await supabase
    .from('global_ratings')
    .select('scores, rubric')
    .eq('user_id', userId)
    .eq('title_id', title.id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? { scores: scoresFromJson(data.scores), rubric: rubricFromJson(data.rubric) } : null
}

/** Save (or update) my solo rating for a title, which feeds the community score. */
export async function saveGlobalRating(
  userId: string,
  title: NewTitle,
  scores: CategoryScores,
  /** The card it is given with, kept with the rating (followers score it on this). */
  rubric: SessionRubricEntry[] | null = null,
  genre: GenreKey | null = null,
): Promise<void> {
  const titleId = await ensureTitle(title)
  const { error } = await supabase.from('global_ratings').upsert(
    {
      user_id: userId,
      title_id: titleId,
      scores,
      rubric: rubric ? rubric.map((e) => ({ key: e.key, label: e.label, weight: e.weight })) : null,
      genre,
    },
    { onConflict: 'user_id,title_id' },
  )
  if (error) throw new Error(error.message)
}

/** Remove my solo rating for a title (self-only by RLS). No-op if unrated. */
export async function deleteGlobalRating(
  userId: string,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<void> {
  const foundId = await findTitleId(tmdbId, mediaType, part)
  const title = foundId ? { id: foundId } : null
  if (!title) return
  const { error } = await supabase
    .from('global_ratings')
    .delete()
    .eq('user_id', userId)
    .eq('title_id', title.id)
  if (error) throw new Error(error.message)
}

export interface RatedTitle {
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  /** A rated season or episode; null for a film or show. */
  part: TitlePart | null
  name: string
  year: number | null
  posterPath: string | null
  ratedAt: string
}

/** Titles the user has solo-rated, most recent first (for the profile). */
export async function fetchMyGlobalRatings(userId: string): Promise<RatedTitle[]> {
  const { data, error } = await supabase
    .from('global_ratings')
    .select(
      'updated_at, titles(id, tmdb_id, show_tmdb_id, media_type, name, year, poster_path, season_number, episode_number)',
    )
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter((row) => row.titles)
    .map((row) => ({
      titleId: row.titles!.id,
      tmdbId: tmdbIdFromRow(row.titles!),
      mediaType: row.titles!.media_type,
      part: partFromRow(row.titles!),
      name: row.titles!.name,
      year: row.titles!.year,
      posterPath: row.titles!.poster_path,
      ratedAt: row.updated_at,
    }))
}

// ---- the yardstick ---------------------------------------------------------

/**
 * Every scorecard of yours, solo and locked group cards, for lib/yardstick.ts.
 * Your own rows only, so it is safe to read while a round is blind.
 */
export async function fetchMyMarks(userId: string): Promise<Mark[]> {
  const [solo, group] = await Promise.all([
    supabase
      .from('global_ratings')
      .select(
        'updated_at, scores, titles(id, tmdb_id, show_tmdb_id, media_type, name, poster_path, season_number, episode_number)',
      )
      .eq('user_id', userId),
    supabase
      .from('member_scores')
      .select(
        'updated_at, scores, reveal_sessions(titles(id, tmdb_id, show_tmdb_id, media_type, name, poster_path, season_number, episode_number))',
      )
      .eq('member_id', userId)
      .eq('locked', true),
  ])
  if (solo.error) throw new Error(solo.error.message)
  if (group.error) throw new Error(group.error.message)
  const rows = [
    ...(solo.data ?? []).map((r) => ({ at: r.updated_at, scores: r.scores, title: r.titles })),
    ...(group.data ?? []).map((r) => ({ at: r.updated_at, scores: r.scores, title: r.reveal_sessions?.titles })),
  ]
  return newestPerTitle(
    rows.flatMap(({ at, scores, title }) =>
      title
        ? [
            {
              key: markKey({
                titleId: title.id,
                tmdbId: tmdbIdFromRow(title),
                mediaType: title.media_type,
                part: partFromRow(title),
              }),
              name: title.name,
              posterPath: title.poster_path,
              scores: scoresFromJson(scores),
              at,
            },
          ]
        : [],
    ),
  )
}

// ---- your scale ------------------------------------------------------------

/** A film you have scored, and the number it came to on the card you used. */
export interface ScoredTitle {
  /** titles.id of the card that counts. */
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  part: TitlePart | null
  name: string
  year: number | null
  posterPath: string | null
  score: number
  /** ISO time of the card. */
  at: string
}

/**
 * Everything you have scored, alone or with a group, newest first. Scored
 * twice, a title counts once, at the number you gave it last. Your own locked
 * cards only, so it is safe to read while a round is blind.
 */
export async function fetchMyScale(userId: string, mode: TasteMode): Promise<ScoredTitle[]> {
  const [solo, group] = await Promise.all([
    supabase
      .from('global_ratings')
      .select(
        'updated_at, scores, rubric, titles(id, tmdb_id, show_tmdb_id, media_type, name, year, poster_path, season_number, episode_number)',
      )
      .eq('user_id', userId),
    supabase
      .from('member_scores')
      .select(
        'updated_at, scores, reveal_sessions(rubric, titles(id, tmdb_id, show_tmdb_id, media_type, name, year, poster_path, season_number, episode_number))',
      )
      .eq('member_id', userId)
      .eq('locked', true),
  ])
  if (solo.error) throw new Error(solo.error.message)
  if (group.error) throw new Error(group.error.message)
  const rows = [
    ...(solo.data ?? []).map((r) => ({ at: r.updated_at, scores: r.scores, rubric: r.rubric, title: r.titles })),
    ...(group.data ?? []).map((r) => ({
      at: r.updated_at,
      scores: r.scores,
      rubric: r.reveal_sessions?.rubric ?? null,
      title: r.reveal_sessions?.titles,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  const seen = new Set<string>()
  return rows.flatMap(({ at, scores, rubric, title }) => {
    if (!title) return []
    const t = {
      titleId: title.id,
      tmdbId: tmdbIdFromRow(title),
      mediaType: title.media_type,
      part: partFromRow(title),
      name: title.name,
      year: title.year,
      posterPath: title.poster_path,
    }
    const key = markKey(t)
    const score = ratingScore(scoresFromJson(scores), rubricFromJson(rubric), mode)
    if (score === null || seen.has(key)) return []
    seen.add(key)
    return [{ ...t, score, at }]
  })
}

// ---- playlists ------------------------------------------------------------

export interface PlaylistSummary {
  id: string
  name: string
  description: string | null
  isPublic: boolean
  /** Set = a group watchlist (shared, never public); null = personal. */
  groupId: string | null
  itemCount: number
  /** Up to three poster paths for the cover collage, newest first. */
  posters: string[]
}

export interface PlaylistItemEntry {
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  name: string
  year: number | null
  posterPath: string | null
  addedAt: string
}

export interface PlaylistDetail {
  id: string
  ownerId: string
  ownerName: string
  name: string
  description: string | null
  isPublic: boolean
  /** Set = a group watchlist; visibility implies membership (RLS). */
  groupId: string | null
  groupName: string | null
  items: PlaylistItemEntry[]
}

// One query: counts via the aggregate embed, covers via a second aliased
// embed limited server-side to the 3 newest items per playlist (a 500-item
// watchlist must not ship 500 rows for 3 posters).
const PLAYLIST_SUMMARY_SELECT =
  'id, name, description, is_public, group_id, playlist_items(count), covers:playlist_items(added_at, titles(poster_path))'

function toPlaylistSummary(row: {
  id: string
  name: string
  description: string | null
  is_public: boolean
  group_id: string | null
  playlist_items: { count: number }[] | null
  covers: { titles: { poster_path: string | null } | null }[] | null
}): PlaylistSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isPublic: row.is_public,
    groupId: row.group_id,
    itemCount: row.playlist_items?.[0]?.count ?? 0,
    posters: (row.covers ?? [])
      .map((c) => c.titles?.poster_path)
      .filter((p): p is string => Boolean(p)),
  }
}

/** The user's PERSONAL playlists, freshest first (group watchlists live on
 * the Group tab). */
export async function fetchMyPlaylists(userId: string): Promise<PlaylistSummary[]> {
  const { data, error } = await supabase
    .from('playlists')
    .select(PLAYLIST_SUMMARY_SELECT)
    .eq('owner_id', userId)
    .is('group_id', null)
    .order('updated_at', { ascending: false })
    .order('added_at', { referencedTable: 'covers', ascending: false })
    .limit(3, { referencedTable: 'covers' })
  if (error) throw new Error(error.message)
  return (data ?? []).map(toPlaylistSummary)
}

/** One group's shared watchlists, freshest first. */
export async function fetchGroupPlaylists(groupId: string): Promise<PlaylistSummary[]> {
  const { data, error } = await supabase
    .from('playlists')
    .select(PLAYLIST_SUMMARY_SELECT)
    .eq('group_id', groupId)
    .order('updated_at', { ascending: false })
    .order('added_at', { referencedTable: 'covers', ascending: false })
    .limit(3, { referencedTable: 'covers' })
  if (error) throw new Error(error.message)
  return (data ?? []).map(toPlaylistSummary)
}

/**
 * Every list the user can ADD a title to: their personal playlists plus all
 * their groups' watchlists (RLS trims group lists to memberships).
 */
export async function fetchAddablePlaylists(userId: string): Promise<PlaylistSummary[]> {
  const { data, error } = await supabase
    .from('playlists')
    .select(PLAYLIST_SUMMARY_SELECT)
    .or(`and(owner_id.eq.${userId},group_id.is.null),group_id.not.is.null`)
    .order('updated_at', { ascending: false })
    .order('added_at', { referencedTable: 'covers', ascending: false })
    .limit(3, { referencedTable: 'covers' })
  if (error) throw new Error(error.message)
  return (data ?? []).map(toPlaylistSummary)
}

export async function createPlaylist(
  userId: string,
  name: string,
  groupId: string | null = null,
  isPublic = true,
): Promise<string> {
  const { data, error } = await supabase
    .from('playlists')
    .insert({ owner_id: userId, name, group_id: groupId, is_public: isPublic })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return data.id
}

export async function updatePlaylist(
  playlistId: string,
  patch: { name?: string; description?: string | null; isPublic?: boolean },
): Promise<void> {
  const row: { name?: string; description?: string | null; is_public?: boolean } = {}
  if (patch.name !== undefined) row.name = patch.name
  if (patch.description !== undefined) row.description = patch.description
  if (patch.isPublic !== undefined) row.is_public = patch.isPublic
  const { error } = await supabase.from('playlists').update(row).eq('id', playlistId)
  if (error) throw new Error(error.message)
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  const { error } = await supabase.from('playlists').delete().eq('id', playlistId)
  if (error) throw new Error(error.message)
}

/** One playlist with its titles — yours, or anyone's public one (by RLS). */
export async function fetchPlaylist(playlistId: string): Promise<PlaylistDetail | null> {
  const { data, error } = await supabase
    .from('playlists')
    .select(
      'id, owner_id, name, description, is_public, group_id, groups(name), profiles(display_name), playlist_items(added_at, titles(id, tmdb_id, media_type, name, year, poster_path))',
    )
    .eq('id', playlistId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return {
    id: data.id,
    ownerId: data.owner_id,
    ownerName: data.profiles?.display_name ?? 'Someone',
    name: data.name,
    description: data.description,
    isPublic: data.is_public,
    groupId: data.group_id,
    groupName: data.groups?.name ?? null,
    items: (data.playlist_items ?? [])
      .filter((i) => i.titles)
      .map((i) => ({
        titleId: i.titles!.id,
        tmdbId: i.titles!.tmdb_id,
        mediaType: i.titles!.media_type,
        name: i.titles!.name,
        year: i.titles!.year,
        posterPath: i.titles!.poster_path,
        addedAt: i.added_at,
      }))
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
  }
}

/**
 * Copy a playlist you can see into one you own: personal (groupId null) or
 * one of your groups' watchlists. This is how lists are shared around —
 * a browsed public list, a groupmate's list, or your own gets duplicated
 * wholesale (name + every title). Returns the new playlist's id.
 */
export async function duplicatePlaylist(
  sourceId: string,
  userId: string,
  groupId: string | null,
): Promise<string> {
  const source = await fetchPlaylist(sourceId)
  if (!source) throw new Error('That playlist is private or gone')
  // Never more public than what it was copied from: a group's list, or a
  // private one, starts out seen only by you.
  const newId = await createPlaylist(userId, source.name, groupId, source.isPublic)
  if (source.items.length > 0) {
    const { error } = await supabase.from('playlist_items').insert(
      source.items.map((item) => ({ playlist_id: newId, title_id: item.titleId })),
    )
    if (error) {
      // A copy without its titles is not a copy. Take the empty list back
      // out (best effort) so a retry does not leave a second one behind.
      await deletePlaylist(newId).catch(() => {})
      throw new Error(error.message)
    }
  }
  return newId
}

/** Returns the title's row id so callers can patch their local state. */
export async function addTitleToPlaylist(playlistId: string, title: NewTitle): Promise<string> {
  const titleId = await ensureTitle(title)
  const { error } = await supabase
    .from('playlist_items')
    .insert({ playlist_id: playlistId, title_id: titleId })
  if (error && error.code !== '23505') throw new Error(error.message)
  // "freshest first" holds via the playlist_items_touch_playlist trigger.
  return titleId
}

export async function removeTitleFromPlaylist(
  playlistId: string,
  titleId: string,
): Promise<void> {
  const { error } = await supabase
    .from('playlist_items')
    .delete()
    .eq('playlist_id', playlistId)
    .eq('title_id', titleId)
  if (error) throw new Error(error.message)
}

/**
 * Which of MY playlists already hold this title (for the add-to sheet).
 * Maps playlist id -> the title's row id, so removal needs no extra lookup.
 */
export async function fetchMyPlaylistsContaining(
  userId: string,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from('playlist_items')
    .select(
      'playlist_id, title_id, playlists!inner(owner_id, group_id), titles!inner(tmdb_id, media_type)',
    )
    // lists the user can WRITE to: their personal ones + group watchlists
    // (RLS already trims group lists to their memberships)
    .or(`and(owner_id.eq.${userId},group_id.is.null),group_id.not.is.null`, {
      referencedTable: 'playlists',
    })
    .eq('titles.tmdb_id', tmdbId)
    .eq('titles.media_type', mediaType)
    // playlists hold films and shows, never one of a show's parts
    .is('titles.season_number', null)
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((r) => [r.playlist_id, r.title_id]))
}

// ---- friends + public profiles ---------------------------------------------

export interface FriendInfo {
  userId: string
  displayName: string
  avatarKey: string | null
  /** Names of the groups you share, for context under the name. */
  sharedGroups: string[]
}

/** Everyone you share a group with, deduped across groups. */
export async function fetchMyFriends(userId: string): Promise<FriendInfo[]> {
  const { data: mine, error: mineError } = await supabase
    .from('group_members')
    .select('group_id, groups(name)')
    .eq('user_id', userId)
  if (mineError) throw new Error(mineError.message)
  const groupIds = (mine ?? []).map((r) => r.group_id)
  if (groupIds.length === 0) return []
  const groupName = new Map((mine ?? []).map((r) => [r.group_id, r.groups?.name ?? 'a group']))

  const { data, error } = await supabase
    .from('group_members')
    .select('group_id, user_id, profiles(display_name, avatar_key)')
    .in('group_id', groupIds)
  if (error) throw new Error(error.message)

  const byUser = new Map<string, FriendInfo>()
  for (const row of data ?? []) {
    if (row.user_id === userId) continue
    const existing = byUser.get(row.user_id)
    const shared = groupName.get(row.group_id) ?? 'a group'
    if (existing) existing.sharedGroups.push(shared)
    else
      byUser.set(row.user_id, {
        userId: row.user_id,
        displayName: row.profiles?.display_name ?? 'Member',
        avatarKey: row.profiles?.avatar_key ?? null,
        sharedGroups: [shared],
      })
  }
  return [...byUser.values()].sort((a, b) => a.displayName.localeCompare(b.displayName))
}

export interface PublicProfile {
  displayName: string
  avatarKey: string | null
  groups: { id: string; name: string }[]
  playlists: { id: string; name: string; description: string | null; itemCount: number; posters: string[] }[]
}

/** Someone's public profile: name + the groups and playlists they chose to show. */
export async function fetchPublicProfile(userId: string): Promise<PublicProfile | null> {
  const { data, error } = await supabase.rpc('public_profile', { p_user_id: userId })
  if (error) throw new Error(error.message)
  if (!data || typeof data !== 'object') return null
  const raw = data as {
    displayName?: string | null
    avatarKey?: string | null
    groups?: { id: string; name: string }[]
    playlists?: PublicProfile['playlists']
  }
  if (!raw.displayName) return null
  return {
    displayName: raw.displayName,
    avatarKey: raw.avatarKey ?? null,
    groups: raw.groups ?? [],
    playlists: raw.playlists ?? [],
  }
}

// ---- follows (20261002140000): solo ratings, shared only by choice ----------
//
// Following shows you what someone CHOOSES to share: nothing at all until they
// turn sharing on. Who follows whom is private (you see your own counts and
// who you follow), and only solo ratings travel, never a group's blind card.

export interface FollowState {
  following: boolean
  /** Whether they share their ratings with followers. */
  sharesRatings: boolean
}

export async function fetchFollowState(userId: string): Promise<FollowState> {
  const { data, error } = await supabase.rpc('follow_state', { p_user_id: userId })
  if (error) throw new Error(error.message)
  const row = data?.[0]
  return { following: row?.following === true, sharesRatings: row?.shares_ratings === true }
}

export async function followUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('follow_user', { p_user_id: userId })
  if (error) throw new Error(error.message)
}

export async function unfollowUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unfollow_user', { p_user_id: userId })
  if (error) throw new Error(error.message)
}

export interface FollowSummary {
  followers: number
  following: number
  /** Your own choice: share your solo ratings with your followers. */
  shareRatings: boolean
}

export async function fetchMyFollowSummary(): Promise<FollowSummary> {
  const { data, error } = await supabase.rpc('my_follow_summary')
  if (error) throw new Error(error.message)
  const row = data?.[0]
  return {
    followers: Number(row?.followers ?? 0),
    following: Number(row?.following ?? 0),
    shareRatings: row?.share_ratings === true,
  }
}

export async function setShareRatings(on: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_share_ratings', { p_on: on })
  if (error) throw new Error(error.message)
}

export interface FollowedPerson {
  userId: string
  displayName: string
  avatarKey: string | null
  sharesRatings: boolean
  followedAt: string
}

/** The people you follow, newest first. */
export async function fetchMyFollowing(): Promise<FollowedPerson[]> {
  const { data, error } = await supabase.rpc('my_following')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name ?? 'Member',
    avatarKey: r.avatar_key ?? null,
    sharesRatings: r.shares_ratings === true,
    followedAt: r.followed_at,
  }))
}

/** One solo rating someone you follow chose to share. */
export interface FeedRating {
  userId: string
  displayName: string
  avatarKey: string | null
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  part: TitlePart | null
  titleName: string
  year: number | null
  posterPath: string | null
  /** Their number, on the card they rated with (or, for older ratings, their mode's). */
  score: number | null
  ratedAt: string
}

/**
 * Ratings from the people you follow who share them, newest first. With a
 * userId, just that person's (their profile page).
 */
export async function fetchFollowingFeed(limit = 30, userId?: string): Promise<FeedRating[]> {
  const { data, error } = await supabase.rpc('following_feed', {
    p_limit: limit,
    p_user_id: userId as string,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name ?? 'Member',
    avatarKey: r.avatar_key ?? null,
    titleId: r.title_id,
    tmdbId: r.tmdb_id,
    mediaType: r.media_type === 'tv' ? 'tv' : 'movie',
    part: partFromRow(r),
    titleName: r.title_name,
    year: r.year,
    posterPath: r.poster_path,
    score: ratingScore(
      scoresFromJson(r.scores),
      rubricFromJson(r.rubric),
      r.taste_mode === 'casual' ? 'casual' : 'buff',
    ),
    ratedAt: r.rated_at,
  }))
}

/** A solo rating's number on the card it was given with, else on the mode card. */
function ratingScore(
  scores: CategoryScores,
  rubric: SessionRubricEntry[] | null,
  mode: TasteMode,
): number | null {
  if (rubric && rubric.some((e) => typeof scores[e.key] === 'number')) {
    return memberWeightedScore(scores, weightsFromRubric(rubric))
  }
  return soloScore(scores, mode)
}

/**
 * Someone's solo number on their current taste mode's rubric, or on the other
 * one when they rated before switching (their categories would not overlap,
 * and the weighted score of nothing is 0, not "unknown"). Null if neither fits.
 */
function soloScore(scores: CategoryScores, mode: TasteMode): number | null {
  for (const m of [mode, mode === 'casual' ? 'buff' : 'casual'] as const) {
    const weights = soloWeightsFor(m)
    if (Object.keys(weights).some((k) => typeof scores[k] === 'number')) {
      return memberWeightedScore(scores, weights)
    }
  }
  return null
}

/** The signed-in user's own picked avatar key (null = initial circle). */
export async function fetchMyAvatarKey(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('avatar_key')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.avatar_key ?? null
}

/** Pick a movie-archetype avatar (or null to go back to the initial). */
export async function updateMyAvatar(userId: string, avatarKey: string | null): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ avatar_key: avatarKey })
    .eq('id', userId)
  if (error) throw new Error(error.message)
}

/** Your taste mode: 'casual' scores the Normie card, 'buff' the Cinephile one. */
export async function fetchMyTasteMode(userId: string): Promise<TasteMode> {
  const { data, error } = await supabase
    .from('profiles')
    .select('taste_mode')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.taste_mode === 'buff' ? 'buff' : 'casual'
}

/** Switch sides. Changes your solo card and which community number is yours;
 *  group rubrics stay as they are (weights renegotiate at group boundaries). */
export async function updateMyTasteMode(userId: string, mode: TasteMode): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ taste_mode: mode })
    .eq('id', userId)
  if (error) throw new Error(error.message)
}

// ---- genre rubrics (20261003150000) -------------------------------------------

/** Which genre leads YOUR solo ratings: TMDB's first-listed, or our order. */
export async function fetchMyGenreRule(userId: string): Promise<GenreRule> {
  const { data, error } = await supabase
    .from('profiles')
    .select('genre_rule')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return genreRuleFrom(data?.genre_rule)
}

export async function setMyGenreRule(userId: string, rule: GenreRule): Promise<void> {
  const { error } = await supabase.from('profiles').update({ genre_rule: rule }).eq('id', userId)
  if (error) throw new Error(error.message)
}

/**
 * Every genre you have decided on: your own rows, or null for "the
 * standard". A genre missing from the map has not been asked about yet.
 */
export async function fetchMyGenreRubrics(
  userId: string,
): Promise<Map<GenreKey, GroupRubricRow[] | null>> {
  const { data, error } = await supabase
    .from('genre_rubrics')
    .select('genre, rows')
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
  const out = new Map<GenreKey, GroupRubricRow[] | null>()
  for (const r of data ?? []) if (isGenreKey(r.genre)) out.set(r.genre, genreRowsFromJson(r.rows))
  return out
}

/** Save your rubric for a genre; null means the standard (and stops the prompt). */
export async function saveMyGenreRubric(
  userId: string,
  genre: GenreKey,
  rows: GroupRubricRow[] | null,
): Promise<void> {
  const { error } = await supabase.from('genre_rubrics').upsert(
    {
      user_id: userId,
      genre,
      rows: rows
        ? rows.map((r) => ({ key: r.key, label: r.label, weight: r.weight, enabled: r.enabled, sort: r.sort }))
        : null,
    },
    { onConflict: 'user_id,genre' },
  )
  if (error) throw new Error(error.message)
}

/** These people's own rubrics for a genre (RLS: yours and your groupmates'). */
export async function fetchGenreRubricsOf(
  userIds: string[],
  genre: GenreKey,
): Promise<Map<string, GroupRubricRow[] | null>> {
  if (userIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('genre_rubrics')
    .select('user_id, rows')
    .eq('genre', genre)
    .in('user_id', userIds)
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((r) => [r.user_id, genreRowsFromJson(r.rows)]))
}

/** Show or hide one of YOUR group memberships on your public profile. */
export async function setGroupVisibility(groupId: string, isPublic: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_group_visibility', {
    p_group_id: groupId,
    p_public: isPublic,
  })
  if (error) throw new Error(error.message)
}

/**
 * Everything the user owns, as one portable object: solo ratings (with their
 * per-category scores) and the saved list. Your history is yours to take.
 */
/** Everything of yours, as JSON: solo ratings, saved titles, your group
 *  scorecards (scores + one-liner; only YOUR rows — groupmates' scores are
 *  theirs), your comments, your playlists, your rubric. RLS already scopes
 *  every query to self. */
export async function fetchMyExport(userId: string): Promise<Record<string, unknown>> {
  const [ratings, saved, cards, comments, playlists, rubrics, tokens, joinRequests, following, roundPosts, genreRubrics, roundLines, roundGuesses] = await Promise.all([
    supabase
      .from('global_ratings')
      .select('updated_at, scores, genre, titles(tmdb_id, media_type, name, year)')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false }),
    fetchMySavedTitles(userId),
    supabase
      .from('member_scores')
      .select(
        'updated_at, scores, one_liner, locked, reveal_sessions(state, groups(name), titles(tmdb_id, media_type, name, year))',
      )
      .eq('member_id', userId)
      .order('updated_at', { ascending: false }),
    supabase
      .from('title_comments')
      .select('created_at, body, deleted, titles(tmdb_id, media_type, name)')
      .eq('author_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('playlists')
      .select('name, is_public, created_at, playlist_items(titles(tmdb_id, media_type, name, year))')
      .eq('owner_id', userId)
      .is('group_id', null),
    supabase
      .from('user_rubrics')
      .select('name, is_favorite, rows')
      .eq('user_id', userId),
    // every token entry, not just the screen's newest 50
    supabase.rpc('my_rewards', { p_history_limit: 5000 }),
    // what you asked groups, and what you answered their questions
    supabase.rpc('my_join_requests'),
    // the people you follow
    supabase.rpc('my_following'),
    // your takes and fight arguments on group rounds
    supabase.rpc('my_round_posts'),
    // your own rubric for each genre you set one for
    supabase.from('genre_rubrics').select('genre, rows').eq('user_id', userId),
    // the lines you drew, and the guesses you sealed
    supabase.rpc('my_round_lines'),
    supabase.rpc('my_round_guesses'),
  ])
  for (const q of [ratings, cards, comments, playlists, rubrics, tokens, joinRequests, following, roundPosts, genreRubrics, roundLines, roundGuesses]) {
    if (q.error) throw new Error(q.error.message)
  }
  return {
    app: 'Mash Potato',
    exportedAt: new Date().toISOString(),
    soloRatings: (ratings.data ?? [])
      .filter((r) => r.titles)
      .map((r) => ({
        name: r.titles!.name,
        year: r.titles!.year,
        mediaType: r.titles!.media_type,
        tmdbId: r.titles!.tmdb_id,
        scores: scoresFromJson(r.scores),
        genre: r.genre,
        ratedAt: r.updated_at,
      })),
    savedTitles: saved.map((s) => ({
      name: s.name,
      year: s.year,
      mediaType: s.mediaType,
      tmdbId: s.tmdbId,
      savedAt: s.savedAt,
    })),
    groupScorecards: (cards.data ?? [])
      .filter((c) => c.reveal_sessions?.titles)
      .map((c) => ({
        title: c.reveal_sessions!.titles!.name,
        year: c.reveal_sessions!.titles!.year,
        mediaType: c.reveal_sessions!.titles!.media_type,
        tmdbId: c.reveal_sessions!.titles!.tmdb_id,
        group: c.reveal_sessions!.groups?.name ?? null,
        scores: scoresFromJson(c.scores),
        oneLiner: c.one_liner,
        locked: c.locked,
        revealed: c.reveal_sessions!.state === 'revealed',
        scoredAt: c.updated_at,
      })),
    comments: (comments.data ?? [])
      .filter((c) => !c.deleted && c.titles)
      .map((c) => ({
        title: c.titles!.name,
        mediaType: c.titles!.media_type,
        tmdbId: c.titles!.tmdb_id,
        body: c.body,
        postedAt: c.created_at,
      })),
    playlists: (playlists.data ?? []).map((p) => ({
      name: p.name,
      isPublic: p.is_public,
      createdAt: p.created_at,
      titles: (p.playlist_items ?? [])
        .filter((i) => i.titles)
        .map((i) => ({
          name: i.titles!.name,
          year: i.titles!.year,
          mediaType: i.titles!.media_type,
          tmdbId: i.titles!.tmdb_id,
        })),
    })),
    rubricPresets: (rubrics.data ?? []).map((r) => ({
      name: r.name,
      favorite: r.is_favorite,
      rows: r.rows,
    })),
    tokens: (() => {
      const t = parseRewards(tokens.data)
      return {
        balance: t.balance,
        pending: t.pending,
        history: t.history.map((e) => ({
          kind: e.kind,
          amount: e.amount,
          status: e.status,
          title: e.titleName,
          at: e.createdAt,
        })),
      }
    })(),
    joinRequests: (joinRequests.data ?? []).map((r) => ({
      group: r.group_name,
      question: r.question,
      answer: r.answer,
      status: r.status,
      at: r.created_at,
    })),
    following: (following.data ?? []).map((r) => ({ name: r.display_name, since: r.followed_at })),
    genreRubrics: (genreRubrics.data ?? []).map((r) => ({
      genre: r.genre,
      rubric: r.rows ?? 'the standard',
    })),
    roundTakesAndArguments: (roundPosts.data ?? []).map((r) => ({
      group: r.group_name,
      title: r.title_name,
      kind: r.kind,
      body: r.body,
      postedAt: r.created_at,
    })),
    linesDrawn: (roundLines.data ?? []).map((r) => ({
      title: r.title_name,
      points: r.points,
      drawnAt: r.created_at,
    })),
    sealedGuesses: (roundGuesses.data ?? []).map((r) => ({
      title: r.title_name,
      topCategory: r.category_key,
      overall: r.side,
      sealedAt: r.created_at,
    })),
  }
}

// ---- group polls (what's next?) ------------------------------------------

export interface PollOptionInfo {
  id: string
  titleId: string
  tmdbId: number | null
  mediaType: 'movie' | 'tv'
  name: string
  year: number | null
  posterPath: string | null
  sort: number
  /** Members currently on this option (live tally). */
  voterIds: string[]
}

export interface GroupPollInfo {
  id: string
  groupId: string
  status: 'open' | 'closed'
  createdBy: string | null
  winnerOptionId: string | null
  /** When the owner closed it; null while it is open. */
  closedAt: string | null
  options: PollOptionInfo[]
  myOptionId: string | null
}

/** The group's latest vote (open = live tally; closed = the pick). */
export async function fetchGroupPoll(
  groupId: string,
  userId: string,
): Promise<GroupPollInfo | null> {
  const { data, error } = await supabase
    .from('group_polls')
    .select(
      // FK hint: the winner FK is a second path between polls and options,
      // so the embed must name the poll_id relationship explicitly.
      'id, group_id, status, created_by, winner_option_id, closed_at, poll_options!poll_options_poll_id_fkey(id, title_id, sort, titles(tmdb_id, media_type, name, year, poster_path)), poll_votes(option_id, member_id)',
    )
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const votes = data.poll_votes ?? []
  // The composite winner FK makes the generated embed type ambiguous
  // (object vs array); at runtime PostgREST always returns an array here.
  const rawOptions = Array.isArray(data.poll_options)
    ? data.poll_options
    : data.poll_options
      ? [data.poll_options]
      : []
  return {
    id: data.id,
    groupId: data.group_id,
    status: data.status === 'closed' ? 'closed' : 'open',
    createdBy: data.created_by,
    winnerOptionId: data.winner_option_id,
    closedAt: data.closed_at,
    myOptionId: votes.find((v) => v.member_id === userId)?.option_id ?? null,
    options: rawOptions
      .filter((o) => o.titles)
      .map((o) => ({
        id: o.id,
        titleId: o.title_id,
        tmdbId: o.titles!.tmdb_id,
        mediaType: o.titles!.media_type as 'movie' | 'tv',
        name: o.titles!.name,
        year: o.titles!.year,
        posterPath: o.titles!.poster_path,
        sort: o.sort,
        voterIds: votes.filter((v) => v.option_id === o.id).map((v) => v.member_id),
      }))
      .sort((a, b) => a.sort - b.sort),
  }
}

/** Owner-only (enforced server-side): open a vote with 2-5 title options. */
export async function createGroupPoll(groupId: string, titleIds: string[]): Promise<void> {
  const { error } = await supabase.rpc('create_group_poll', {
    p_group_id: groupId,
    p_title_ids: titleIds,
  })
  if (error) throw new Error(error.message)
}

/** Cast or switch your vote (one per member, open polls only — RLS). */
export async function voteInPoll(pollId: string, optionId: string, userId: string) {
  const { error } = await supabase.from('poll_votes').upsert(
    { poll_id: pollId, option_id: optionId, member_id: userId },
    { onConflict: 'poll_id,member_id' },
  )
  if (error) throw new Error(error.message)
}

/** Owner-only: close the vote; the server tallies and crowns the winner. */
export async function closeGroupPoll(pollId: string): Promise<void> {
  const { error } = await supabase.rpc('close_group_poll', { p_poll_id: pollId })
  if (error) throw new Error(error.message)
}

// ---- realtime -----------------------------------------------------------

/**
 * Fire `onChange` whenever one of the group's reveal sessions changes —
 * that's the Reveal drop. Returns an unsubscribe function.
 */
export function onSessionChange(groupId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`reveal-${groupId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'reveal_sessions',
        filter: `group_id=eq.${groupId}`,
      },
      onChange,
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

/**
 * Fire `onChange` when the group's vote moves: poll opened/closed, or a
 * ballot cast/switched (votes carry no group column, so that side is
 * unfiltered — realtime only delivers rows this member can see anyway).
 */
export function onPollChange(groupId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`poll-${groupId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'group_polls',
        filter: `group_id=eq.${groupId}`,
      },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'poll_votes' },
      onChange,
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

// ---- discussion (threads, reactions, the compliance kit) --------------------
//
// Words follow the blind rule: group threads are SEALED per member while any
// session for that (group, title) is not open for them; public "takes" are
// posted only by people who have rated the title. Both enforced server-side
// (RLS + the post_comment RPC), never by UI hiding.

export type ReactionKind = 'like' | 'funny' | 'fire'

export interface DiscussionComment {
  id: string
  authorId: string
  authorName: string
  authorAvatarKey: string | null
  parentId: string | null
  body: string
  createdAt: string
  deleted: boolean
  reactions: Record<ReactionKind, number>
  myReaction: ReactionKind | null
}

export interface DiscussionGate {
  /** Group scope: is the thread open for me right now (sealed otherwise)? */
  openForMe: boolean
  /** Have I rated this title (gates public posting)? */
  rated: boolean
  /** Community terms accepted (first-post gate)? */
  termsAccepted: boolean
}

/** The titles-row id for a TMDB title, or null if nobody has touched it yet. */
export async function fetchTitleRowId(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  part?: TitlePart | null,
): Promise<string | null> {
  return findTitleId(tmdbId, mediaType, part)
}

/** Find-or-create the title row (posting can precede any rating or round). */
export async function ensureTitleRow(title: NewTitle): Promise<string> {
  return ensureTitle(title)
}

export async function fetchDiscussion(
  titleId: string,
  groupId: string | null,
  userId: string,
): Promise<DiscussionComment[]> {
  let query = supabase
    .from('title_comments')
    .select(
      // author embed is FK-hinted: the self-referencing parent_id makes the
      // profiles relationship ambiguous to PostgREST otherwise
      'id, author_id, parent_id, body, created_at, deleted, profiles!title_comments_author_id_fkey(display_name, avatar_key), comment_reactions(user_id, kind)',
    )
    .eq('title_id', titleId)
    .order('created_at', { ascending: true })
  query = groupId === null ? query.is('group_id', null) : query.eq('group_id', groupId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => {
    const reactions: Record<ReactionKind, number> = { like: 0, funny: 0, fire: 0 }
    let myReaction: ReactionKind | null = null
    for (const r of row.comment_reactions ?? []) {
      const kind = r.kind as ReactionKind
      if (kind in reactions) reactions[kind] += 1
      if (r.user_id === userId) myReaction = kind
    }
    return {
      id: row.id,
      authorId: row.author_id,
      authorName: row.profiles?.display_name ?? 'Member',
      authorAvatarKey: row.profiles?.avatar_key ?? null,
      parentId: row.parent_id,
      body: row.body,
      createdAt: row.created_at,
      deleted: row.deleted,
      reactions,
      myReaction,
    }
  })
}

/** How this scope stands for the viewer (sealed / rated / terms). */
export async function fetchDiscussionGate(
  titleId: string,
  groupId: string | null,
): Promise<DiscussionGate> {
  const { data, error } = await supabase.rpc('discussion_gate', {
    p_title_id: titleId,
    // generated types don't model nullable RPC params; null is valid here
    p_group_id: groupId as string,
  })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  return {
    openForMe: Boolean(row?.open_for_me),
    rated: Boolean(row?.rated),
    termsAccepted: Boolean(row?.terms_accepted),
  }
}

export async function acceptDiscussionTerms(): Promise<void> {
  const { error } = await supabase.rpc('accept_discussion_terms')
  if (error) throw new Error(error.message)
}

/**
 * Have I accepted the community terms? One acceptance covers every UGC
 * surface (comments AND messages).
 *
 * Asked UP FRONT on purpose. DiscussionSection discovers the same gate by
 * string-matching `post_comment`'s exception text, which couples a UI branch
 * to an error message asserted in two test suites; messaging must not deepen
 * that. Checking the column means the composer can show the house rules
 * before you type, instead of after a rejected send.
 */
export async function fetchTermsAccepted(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('profiles')
    .select('accepted_terms_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.accepted_terms_at !== null && data?.accepted_terms_at !== undefined
}

export async function postComment(
  titleId: string,
  groupId: string | null,
  parentId: string | null,
  body: string,
): Promise<string> {
  const { data, error } = await supabase.rpc('post_comment', {
    p_title_id: titleId,
    // generated types don't model nullable RPC params; null is valid here
    p_group_id: groupId as string,
    p_parent_id: parentId as string,
    p_body: body,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function deleteComment(commentId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_comment', { p_comment_id: commentId })
  if (error) throw new Error(error.message)
}

/** Set (or switch) my reaction on a comment. */
export async function setReaction(
  commentId: string,
  userId: string,
  kind: ReactionKind,
): Promise<void> {
  const { error } = await supabase
    .from('comment_reactions')
    .upsert(
      { comment_id: commentId, user_id: userId, kind },
      { onConflict: 'comment_id,user_id' },
    )
  if (error) throw new Error(error.message)
}

export async function clearReaction(commentId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('comment_reactions')
    .delete()
    .eq('comment_id', commentId)
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/** Flag a comment for review; three distinct reports hide it pending review. */
export async function reportComment(
  commentId: string,
  userId: string,
  reason: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('comment_reports')
    .insert({ comment_id: commentId, reporter_id: userId, reason })
  // reporting twice is a no-op, not an error
  if (error && error.code !== '23505') throw new Error(error.message)
}

/** Hide someone's comments for good, both directions. */
export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const { error } = await supabase
    .from('user_blocks')
    .insert({ blocker_id: blockerId, blocked_id: blockedId })
  if (error && error.code !== '23505') throw new Error(error.message)
}

/**
 * Cred by member for one group: reactions RECEIVED on that group's threads.
 * Peer-given and group-scoped by design; there is no global number.
 */
export async function fetchGroupCred(groupId: string): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('group_cred', { p_group_id: groupId })
  if (error) throw new Error(error.message)
  const map = new Map<string, number>()
  for (const row of data ?? []) map.set(row.user_id, Number(row.cred))
  return map
}

/** Live refresh for an open discussion (RLS trims events per subscriber). */
export function onDiscussionChange(titleId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`discussion-${titleId}-${channelNonce()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'title_comments',
        filter: `title_id=eq.${titleId}`,
      },
      onChange,
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

// ---- messaging (DMs, group chats, custom chats) -----------------------------
//
// Every write is a SECURITY DEFINER RPC (20260726120000_messaging.sql), so the
// ban switch, terms gate, wordlist, request gate and blocking cannot be
// skipped from here. Reads go through RLS, and `my_inbox` is ONE round trip
// for the whole list (no N+1 across conversations).

export type ConversationKind = 'dm' | 'group' | 'custom'
export type MessageKind = 'text' | 'title' | 'playlist' | 'system'
export type MessageReactionKind = 'like' | 'funny' | 'fire' | 'love' | 'sad'

export interface InboxEntry {
  conversationId: string
  kind: ConversationKind
  /** Set for the built-in chat of a Mash Potato group. */
  groupId: string | null
  /** Group name or custom chat title; null for a DM (use otherUserId). */
  title: string | null
  otherUserId: string | null
  requestState: 'pending' | 'accepted'
  requestedBy: string | null
  lastMessageAt: string
  lastMessageId: string | null
  lastMessagePreview: string
  lastMessageKind: MessageKind | null
  lastSenderId: string | null
  /** Capped at 100 server-side; render the cap as "99+". */
  unreadCount: number
  muted: boolean
  archived: boolean
}

/** My conversations, most recently active first, unread counts included. */
export async function fetchInbox(archived = false): Promise<InboxEntry[]> {
  const { data, error } = await supabase.rpc('my_inbox', { p_archived: archived })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    conversationId: r.conversation_id,
    kind: r.kind as ConversationKind,
    groupId: r.group_id,
    title: r.title,
    otherUserId: r.other_user_id,
    requestState: r.request_state as 'pending' | 'accepted',
    requestedBy: r.requested_by,
    lastMessageAt: r.last_message_at,
    lastMessageId: r.last_message_id,
    lastMessagePreview: r.last_message_preview ?? '',
    lastMessageKind: (r.last_message_kind as MessageKind | null) ?? null,
    lastSenderId: r.last_sender_id,
    unreadCount: r.unread_count ?? 0,
    muted: r.muted ?? false,
    archived: r.archived ?? false,
  }))
}

export interface MessageEntry {
  id: string
  conversationId: string
  senderId: string
  senderName: string
  senderAvatarKey: string | null
  kind: MessageKind
  body: string
  createdAt: string
  deleted: boolean
  shareTitle: {
    titleId: string
    tmdbId: number | null
    mediaType: 'movie' | 'tv'
    name: string
    posterPath: string | null
  } | null
  sharePlaylist: { playlistId: string; name: string } | null
  /** Quoted parent, flattened for rendering above the bubble. */
  replyTo: { id: string; senderId: string; preview: string; deleted: boolean } | null
  reactions: Record<MessageReactionKind, number>
  myReaction: MessageReactionKind | null
}

const emptyMessageReactions = (): Record<MessageReactionKind, number> => ({
  like: 0,
  funny: 0,
  fire: 0,
  love: 0,
  sad: 0,
})

// The profiles embed is FK-HINTED: `messages` reaches `profiles` only through
// sender_id, but the SELF-reference on reply_to_id makes PostgREST see two
// candidate paths and refuse the plain form — the same ambiguity that bit
// discussion (parent_id) and polls (winner_option_id).
//
// The quoted parent is deliberately NOT embedded. `reply_to:messages!...` is
// valid PostgREST, but the generated types cannot resolve a self-referencing
// embed and collapse the whole row to GenericStringError, which would cost us
// type safety on every field. One extra keyed query is the cheaper trade.
// NOTE: ONE string literal, never a concatenation. supabase-js parses the
// select at COMPILE time from its literal type; `'a' + 'b'` widens to `string`
// and every column silently degrades to GenericStringError.
const MESSAGE_SELECT =
  'id, conversation_id, sender_id, kind, body, created_at, deleted, share_label, reply_to_id, profiles!messages_sender_id_fkey(display_name, avatar_key), titles(id, tmdb_id, media_type, name, poster_path), playlists(id, name), message_reactions(user_id, kind)'

/** PostgREST types a to-one embed as object OR array depending on how it
 *  resolved the relationship; normalise before reading. */
function embedOne<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

/**
 * One page of a thread, NEWEST FIRST. Pass the oldest message you already
 * hold as `before` to page backwards. The cursor is (created_at, id), the
 * same pair the query orders by, so two messages that share a timestamp at a
 * page edge are neither skipped nor repeated.
 */
export async function fetchThread(
  conversationId: string,
  userId: string,
  opts: { limit?: number; before?: { createdAt: string; id: string } } = {},
): Promise<MessageEntry[]> {
  let query = supabase
    .from('messages')
    .select(MESSAGE_SELECT)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(opts.limit ?? 40)
  if (opts.before) {
    // Quoted, because a timestamp carries ':' and '.', which PostgREST
    // reserves inside an or() filter.
    const { createdAt, id } = opts.before
    query = query.or(
      `created_at.lt."${createdAt}",and(created_at.eq."${createdAt}",id.lt."${id}")`,
    )
  }
  const { data, error } = await query
  if (error) throw new Error(error.message)
  const rows = data ?? []

  // Resolve quoted parents in one keyed query. A parent usually sits in the
  // same page, but not when someone replies to something far back.
  const parentIds = [...new Set(rows.map((r) => r.reply_to_id).filter((id): id is string => !!id))]
  const parents = new Map<
    string,
    { id: string; sender_id: string; body: string; share_label: string | null; deleted: boolean }
  >()
  if (parentIds.length > 0) {
    const { data: parentRows, error: parentError } = await supabase
      .from('messages')
      .select('id, sender_id, body, share_label, deleted')
      .in('id', parentIds)
    if (parentError) throw new Error(parentError.message)
    for (const p of parentRows ?? []) parents.set(p.id, p)
  }

  return rows.map((row) => {
    const reactions = emptyMessageReactions()
    let myReaction: MessageReactionKind | null = null
    for (const r of row.message_reactions ?? []) {
      const kind = r.kind as MessageReactionKind
      if (kind in reactions) reactions[kind] += 1
      if (r.user_id === userId) myReaction = kind
    }
    const profile = embedOne(row.profiles)
    const title = embedOne(row.titles)
    const playlist = embedOne(row.playlists)
    const parent = row.reply_to_id ? (parents.get(row.reply_to_id) ?? null) : null
    return {
      id: row.id,
      conversationId: row.conversation_id,
      senderId: row.sender_id,
      senderName: profile?.display_name ?? 'Member',
      senderAvatarKey: profile?.avatar_key ?? null,
      kind: row.kind as MessageKind,
      body: row.body ?? '',
      createdAt: row.created_at,
      deleted: row.deleted,
      shareTitle: title
        ? {
            titleId: title.id,
            tmdbId: title.tmdb_id,
            mediaType: title.media_type as 'movie' | 'tv',
            name: title.name,
            posterPath: title.poster_path,
          }
        : null,
      sharePlaylist: playlist ? { playlistId: playlist.id, name: playlist.name } : null,
      replyTo: parent
        ? {
            id: parent.id,
            senderId: parent.sender_id,
            preview: parent.deleted
              ? ''
              : (parent.body || parent.share_label || '').slice(0, 120),
            deleted: parent.deleted,
          }
        : null,
      reactions,
      myReaction,
    }
  })
}

export interface SendMessageInput {
  body?: string
  replyToId?: string | null
  /** Share a film/show (the titles row id) or a playlist, never both. */
  shareTitleId?: string | null
  sharePlaylistId?: string | null
}

/** Send into a conversation. Returns the new message id. */
export async function sendMessage(
  conversationId: string,
  input: SendMessageInput,
): Promise<string> {
  const kind = input.shareTitleId ? 'title' : input.sharePlaylistId ? 'playlist' : 'text'
  const { data, error } = await supabase.rpc('send_message', {
    p_conversation_id: conversationId,
    p_body: input.body ?? '',
    p_reply_to_id: input.replyToId ?? undefined,
    p_kind: kind,
    p_title_id: input.shareTitleId ?? undefined,
    p_playlist_id: input.sharePlaylistId ?? undefined,
  })
  if (error) throw new Error(error.message)
  return data as string
}

/** Soft delete: the row stays so replies keep their anchor. */
export async function deleteMessage(messageId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_message', { p_message_id: messageId })
  if (error) throw new Error(error.message)
}

/** The same kind twice removes it. */
export async function toggleMessageReaction(
  messageId: string,
  kind: MessageReactionKind,
): Promise<void> {
  const { error } = await supabase.rpc('toggle_message_reaction', {
    p_message_id: messageId,
    p_kind: kind,
  })
  if (error) throw new Error(error.message)
}

export async function reportMessage(messageId: string, reason: string | null): Promise<void> {
  const { error } = await supabase.rpc('report_message', {
    p_message_id: messageId,
    // p_reason has no SQL default, so it is required here. '' is equivalent
    // to null: the RPC stores nullif(trim(...), '').
    p_reason: reason ?? '',
  })
  if (error) throw new Error(error.message)
}

export async function markConversationRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: conversationId,
  })
  if (error) throw new Error(error.message)
}

/** An omitted preference is left alone. */
export async function setConversationPrefs(
  conversationId: string,
  prefs: { muted?: boolean; archived?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('set_conversation_prefs', {
    p_conversation_id: conversationId,
    p_muted: prefs.muted ?? undefined,
    p_archived: prefs.archived ?? undefined,
  })
  if (error) throw new Error(error.message)
}

// ---- opening conversations ---------------------------------------------------

/**
 * Get-or-create the DM with someone. A groupmate opens straight into an
 * accepted thread; a stranger's opens 'pending' and allows ONE message until
 * they answer. Idempotent: the same pair always resolves to the same id.
 */
export async function startDm(otherUserId: string): Promise<string> {
  const { data, error } = await supabase.rpc('start_dm', { p_user_id: otherUserId })
  if (error) throw new Error(error.message)
  return data as string
}

export async function acceptDmRequest(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_dm_request', {
    p_conversation_id: conversationId,
  })
  if (error) throw new Error(error.message)
}

/**
 * Declining is SILENT by design: the thread disappears for you, the sender
 * keeps seeing their own unanswered message, and their next send fails with
 * the same string a block produces. Nothing tells them which happened, so
 * the UI must not invent a "declined" state either.
 */
export async function declineDmRequest(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('decline_dm_request', {
    p_conversation_id: conversationId,
  })
  if (error) throw new Error(error.message)
}

/** The built-in chat for a group you belong to (created on demand). */
export async function fetchGroupConversation(groupId: string): Promise<string> {
  const { data, error } = await supabase.rpc('group_conversation', { p_group_id: groupId })
  if (error) throw new Error(error.message)
  return data as string
}

/** Every invitee must be someone you could already DM. */
export async function createGroupChat(title: string, userIds: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_group_chat', {
    p_title: title,
    p_user_ids: userIds,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function addChatParticipants(
  conversationId: string,
  userIds: string[],
): Promise<void> {
  const { error } = await supabase.rpc('add_chat_participants', {
    p_conversation_id: conversationId,
    p_user_ids: userIds,
  })
  if (error) throw new Error(error.message)
}

/** Custom chats only: a group chat follows the group, a DM is blocked or archived. */
export async function leaveChat(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_chat', { p_conversation_id: conversationId })
  if (error) throw new Error(error.message)
}

export async function renameChat(conversationId: string, title: string): Promise<void> {
  const { error } = await supabase.rpc('rename_chat', {
    p_conversation_id: conversationId,
    p_title: title,
  })
  if (error) throw new Error(error.message)
}

// ---- people, receipts, search, blocks ----------------------------------------

export interface GroupmateInfo {
  userId: string
  displayName: string
  avatarKey: string | null
  sharedGroups: string[]
}

/** The "new message" roster, server-side (blocked people are already gone). */
export async function fetchGroupmates(): Promise<GroupmateInfo[]> {
  const { data, error } = await supabase.rpc('my_groupmates')
  if (error) throw new Error(error.message)
  return (data ?? [])
    .map((r) => ({
      userId: r.user_id,
      displayName: r.display_name ?? 'Member',
      avatarKey: r.avatar_key,
      sharedGroups: r.shared_groups ?? [],
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
}

/**
 * Names and avatars for people who are NOT your groupmates. A message request
 * comes from a stranger by definition, so `my_groupmates` cannot name them and
 * the request would read "Someone" — undecidable. `public_profile` is the one
 * shape a non-friend is allowed to see, so it is exactly right here.
 * Failures are skipped rather than thrown: an unnamed row still beats none.
 */
export async function fetchPeopleProfiles(
  userIds: string[],
): Promise<Map<string, { displayName: string; avatarKey: string | null }>> {
  const unique = [...new Set(userIds)]
  const found = new Map<string, { displayName: string; avatarKey: string | null }>()
  await Promise.all(
    unique.map(async (id) => {
      try {
        const p = await fetchPublicProfile(id)
        if (p) found.set(id, { displayName: p.displayName, avatarKey: p.avatarKey })
      } catch {
        // leave them unnamed
      }
    }),
  )
  return found
}

/** Who has read up to when. Drives "Seen" without exposing anyone's mute. */
export async function fetchReadReceipts(
  conversationId: string,
): Promise<{ userId: string; lastReadAt: string }[]> {
  const { data, error } = await supabase.rpc('conversation_read_receipts', {
    p_conversation_id: conversationId,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({ userId: r.user_id, lastReadAt: r.last_read_at }))
}

export interface MessageHit {
  messageId: string
  conversationId: string
  senderId: string
  body: string
  createdAt: string
}

/** Full-text over the messages you can see (RLS decides, not the function). */
export async function searchMessages(query: string, limit = 50): Promise<MessageHit[]> {
  const { data, error } = await supabase.rpc('search_my_messages', {
    p_query: query,
    p_limit: limit,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    messageId: r.message_id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    body: r.body ?? '',
    createdAt: r.created_at,
  }))
}

export interface BlockedUser {
  userId: string
  displayName: string
  avatarKey: string | null
  createdAt: string
}

/** The list an unblock screen needs. There was no way to see this before. */
export async function fetchMyBlocks(): Promise<BlockedUser[]> {
  const { data, error } = await supabase.rpc('my_blocks')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name ?? 'Member',
    avatarKey: r.avatar_key,
    createdAt: r.created_at,
  }))
}

/** The conversation holding the last thing they said that you can still read. */
async function lastHeardIn(userId: string): Promise<string | undefined> {
  const { data } = await supabase
    .from('messages')
    .select('conversation_id')
    .eq('sender_id', userId)
    .eq('deleted', false)
    .neq('kind', 'system')
    .order('created_at', { ascending: false })
    .limit(1)
  return data?.[0]?.conversation_id
}

/**
 * Block, and tell us why. The RPC files a report for that person's latest
 * message in the conversation, so a block reaches the moderation queue under
 * the same 24-hour clock as any other report (guideline 1.2: "blocking should
 * also notify the developer of the inappropriate content"). Without one (their
 * page has no message on it) the last place you heard from them stands in. It
 * also declines any pending request from them.
 */
export async function blockUserRpc(
  userId: string,
  conversationId?: string,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.rpc('block_user', {
    p_user_id: userId,
    // looking it up may fail; the block may not
    p_conversation_id: conversationId ?? (await lastHeardIn(userId).catch(() => undefined)),
    p_reason: reason ?? undefined,
  })
  if (error) throw new Error(error.message)
}

/** Restores visibility and sending. Does NOT undo a decline: that is consent. */
export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId })
  if (error) throw new Error(error.message)
}

// ---- messaging realtime -------------------------------------------------------

// Channel topics must be UNIQUE PER SUBSCRIBER. supabase-js reuses a channel
// by topic, and adding a postgres_changes callback to one that has already
// subscribed throws ("cannot add callbacks ... after subscribe()"). The other
// subscriptions in this file get away with a scope name because only one
// component is ever mounted for that scope; the inbox is not so lucky, since
// App watches it for the unread badge while MessagesScreen watches it too.
//
// A module-level COUNTER is not enough: HMR re-evaluates this module and
// resets it to 0 while the supabase client (a different module) still holds
// the old channels, so the very next subscribe collides again. React
// StrictMode's double-mount is the same hazard. A random nonce survives both.
const channelNonce = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/**
 * Live updates for ONE open thread: messages and reactions. Reactions carry
 * conversation_id precisely so both sides can be filtered here.
 */
export function onThreadChange(conversationId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`thread-${conversationId}-${channelNonce()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      onChange,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'message_reactions',
        filter: `conversation_id=eq.${conversationId}`,
      },
      onChange,
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

/**
 * Live updates for the INBOX. There is no per-user column to filter on (a
 * message belongs to a conversation, not to you), so this listens unfiltered
 * and leans on RLS to trim events, the same reasoning as poll_votes above.
 * For DMs that is a PRIVACY BOUNDARY rather than a convenience: a non-member
 * fails messages_select_member, so no event is delivered to them at all.
 */
/**
 * Typing indicators: Realtime BROADCAST, never a table. A row per keystroke
 * would be a WAL record, a postgres_changes fan-out, and dead-tuple bloat on
 * the hottest path in the app, to carry something worthless a second later.
 *
 * The channel is PRIVATE (`config: { private: true }`), which makes Realtime
 * evaluate the RLS policies on realtime.messages added in
 * 20260726180000_typing_channels.sql — they check
 * `is_conversation_member(topic-suffix)`, so a non-member can neither send
 * nor receive. On a public channel the topic name would be the only secret.
 *
 * "Read" travels the same way and carries nothing: it only tells the others
 * to ask again who has read up to when (conversation_read_receipts decides
 * what they may know). Without it "seen" waited for the next message.
 *
 * Returns ping (on keystrokes; throttle at the call site), read (after marking
 * the chat read) and stop (on unmount).
 */
export function typingChannel(
  conversationId: string,
  userId: string,
  onTyping: (fromUserId: string) => void,
  onRead: () => void,
): { ping: () => void; read: () => void; stop: () => void } {
  const channel = supabase.channel(`typing:${conversationId}`, {
    config: { private: true, broadcast: { self: false } },
  })
  let joined = false
  // Marked read before the channel was up: said once it is.
  let owed = false
  const sayRead = () => void channel.send({ type: 'broadcast', event: 'read', payload: {} })
  channel
    .on('broadcast', { event: 'typing' }, (payload) => {
      const from = (payload.payload as { userId?: string } | undefined)?.userId
      // self:false should cover this; belt and braces for reconnects.
      if (typeof from === 'string' && from !== userId) onTyping(from)
    })
    .on('broadcast', { event: 'read' }, onRead)
    .subscribe((status) => {
      joined = status === 'SUBSCRIBED'
      if (joined && owed) {
        owed = false
        sayRead()
      }
    })
  return {
    ping: () => {
      void channel.send({ type: 'broadcast', event: 'typing', payload: { userId } })
    },
    read: () => {
      if (joined) sayRead()
      else owed = true
    },
    stop: () => {
      void supabase.removeChannel(channel)
    },
  }
}

export function onInboxChange(onChange: () => void): () => void {
  // One message touches all three tables below: that is one change, not three.
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = () => {
    clearTimeout(timer)
    timer = setTimeout(onChange, 150)
  }
  const channel = supabase
    .channel(`inbox-${channelNonce()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, soon)
    // Reading a chat, or putting it away, changes only my own marker.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_state' }, soon)
    .subscribe()
  return () => {
    clearTimeout(timer)
    void supabase.removeChannel(channel)
  }
}

// ---- moderation ---------------------------------------------------------------
//
// These are the only RPCs in the app that read other people's private content,
// so the server checks `is_moderator()` inside every one of them. Nothing here
// is a UI gate: hiding the screen from a non-moderator is a courtesy, and the
// four calls below would still be refused if it were bypassed.

/** What a report can be about (takes and fight arguments since 20261003120000). */
export type ModerationKind = 'comment' | 'message' | 'take' | 'argument'

export type ModerationItem = {
  kind: ModerationKind
  contentId: string
  body: string
  authorId: string
  authorName: string
  authorBanned: boolean
  reportCount: number
  reasons: string[]
  firstReported: string
  alreadyHidden: boolean
}

export type ModerationAction = {
  action: 'dismiss' | 'remove' | 'ban' | 'unban'
  targetKind: ModerationKind | 'user'
  /** What was acted on: a content id for comment/message, a person for user. */
  targetId: string
  /**
   * WHO was affected, which is not the same thing. Banning from the report
   * queue records the CONTENT as target_id and the author here — so this is
   * the only field that can address an unban for a ban taken that way.
   */
  targetUserId: string | null
  moderatorName: string
  targetName: string | null
  note: string | null
  createdAt: string
}

/** Whether the signed-in user can moderate. False for all but a handful. */
export async function fetchAmModerator(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_moderator')
  if (error) throw new Error(error.message)
  return data === true
}

/**
 * Everything awaiting a decision, OLDEST first — the 24-hour clock App Store
 * guideline 1.2 asks about starts at the first report, not the newest one.
 */
export async function fetchModerationQueue(): Promise<ModerationItem[]> {
  const { data, error } = await supabase.rpc('moderation_queue')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    kind: r.kind as ModerationKind,
    contentId: r.content_id,
    body: r.body ?? '',
    authorId: r.author_id,
    authorName: r.author_name ?? 'Member',
    authorBanned: r.author_banned ?? false,
    reportCount: r.report_count ?? 0,
    reasons: (r.reasons ?? []).filter((x): x is string => !!x),
    firstReported: r.first_reported,
    alreadyHidden: r.already_hidden ?? false,
  }))
}

/**
 * `dismiss` also UN-hides a comment that three reports auto-hid, so a
 * brigade cannot mute someone permanently. `ban` removes the content too.
 */
export async function resolveReport(
  kind: ModerationKind,
  contentId: string,
  action: 'dismiss' | 'remove' | 'ban',
  note?: string,
): Promise<void> {
  const { error } = await supabase.rpc('resolve_report', {
    p_kind: kind,
    p_content_id: contentId,
    p_action: action,
    p_note: note?.trim() || undefined,
  })
  if (error) throw new Error(error.message)
}

/** Lift (or apply) a ban on a person rather than on one piece of content. */
export async function setUserBanned(
  userId: string,
  banned: boolean,
  note?: string,
): Promise<void> {
  const { error } = await supabase.rpc('set_user_banned', {
    p_user_id: userId,
    p_banned: banned,
    p_note: note?.trim() || undefined,
  })
  if (error) throw new Error(error.message)
}

export async function fetchModerationLog(limit = 50): Promise<ModerationAction[]> {
  const { data, error } = await supabase.rpc('moderation_log', { p_limit: limit })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    action: r.action as ModerationAction['action'],
    targetKind: r.target_kind as ModerationAction['targetKind'],
    targetId: r.target_id,
    targetUserId: r.target_user_id,
    moderatorName: r.moderator_name ?? 'A moderator',
    targetName: r.target_name,
    note: r.note,
    createdAt: r.created_at,
  }))
}

// ---- feature flags -------------------------------------------------------------
//
// The one direct table read that also runs signed out: public.feature_flags is
// readable by anon on purpose (it gates what signed-out visitors see too) and
// holds nothing per-user. lib/featureFlags.ts decides what the rows mean, and
// it fails closed, so this just reports what the server said or throws.

export async function fetchFeatureFlagRows(): Promise<{ key: string; enabled: boolean }[]> {
  const { data, error } = await supabase.from('feature_flags').select('key, enabled')
  if (error) throw error
  return data ?? []
}

// ---- tokens ----------------------------------------------------------------------
//
// The server decides everything (supabase/migrations/20261001120000_rewards.sql):
// what earns, the caps, the holds, the clawbacks. These read the caller's own
// summary and claim the daily token; nothing here can grant one.

export async function fetchMyRewards(): Promise<RewardsSummary> {
  const { data, error } = await supabase.rpc('my_rewards')
  if (error) throw new Error(error.message)
  return parseRewards(data)
}

/** The daily token. The device's zone defines "today" (the server limits changes). */
export async function claimDailyTokens(): Promise<{ claimed: boolean; summary: RewardsSummary }> {
  let tz = ''
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    tz = ''
  }
  const { data, error } = await supabase.rpc('claim_daily_tokens', { p_tz: tz })
  if (error) throw new Error(error.message)
  return {
    claimed: (data as { claimed?: unknown } | null)?.claimed === true,
    summary: parseRewards(data),
  }
}

/** Whether a public take on this film (a titles row id) can still earn. */
export async function fetchTakeRewardOpen(titleId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('take_reward_open', { p_title_id: titleId })
  if (error) throw new Error(error.message)
  return data === true
}
