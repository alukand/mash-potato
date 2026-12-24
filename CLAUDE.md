# Mash Potato — project instructions

Mobile movie/TV review app: a GROUP composes a weighted rubric (base seven —
Story, Acting, Writing, Cinematography, Pacing, Score & Soundtrack, Emotional
Impact — plus optional and genre-matched add-ons; Humor and Fear Factor land
HEAVY at 35 on comedy/horror nights), members
rate each category blind, the app mashes weighted scores into one group
"Mashed" score, then THE REVEAL drops everyone's scores at once and headlines
agreement vs. clash. Each session snapshots its rubric at creation
(`reveal_sessions.rubric`), so history survives rubric edits.

## Locked — do not redesign or rename

- The moat: weights live on the GROUP; one Mashed score per title (always the
  black condensed numeral, always labelled "Mashed"); the blind Reveal;
  disagreement-as-headline (most contested + most united category,
  per-category outlier).
- Stack: React + TS + Vite, Tailwind v4 (CSS-first `@theme` in
  `src/index.css` — no tailwind.config.js), Capacitor (android/ + ios/
  generated), Supabase (Auth + Postgres + Realtime + RLS), push via
  APNs-direct (FCM when Android ships), TMDB. Mobile-first single ~480px column. Ask before adding dependencies
  (including a router — deliberately absent so far). Capacitor plugins in use:
  push-notifications, plus share + filesystem (2026-07-25, for the shareable
  Reveal card — `navigator.share` with files is unreliable in WKWebView).
- The look is **House Lights** (the owner's pick, 2026-12-23; the system is
  `DESIGN.md`). A page is the colour of a film: dim everywhere, lit only for a
  night this viewer has seen revealed. `src/lib/filmColour.ts` turns a poster
  into a hue and a palette, `src/lib/ground.ts` puts it on the page. One font
  family (Mona Sans, weight + width axes, `index.html`); tokens in
  `src/index.css`. There is no score ramp: a score is a number, and a band as
  long as the number.

## THE ONE RULE THAT MUST NOT BE WRONG

Blind scores are enforced SERVER-SIDE by RLS on `public.member_scores`: a
member reads others' scores ONLY when the session is `revealed` AND their own
scorecard is locked (`has_locked_scorecard` — reveals open PER MEMBER, so
late scorers stay genuinely blind too). UI hiding is never the boundary. Write paths: direct INSERT is blind-only; post-reveal
writes exist ONLY via two constrained SECURITY DEFINER RPCs
(`late_score_session` for members with no locked card, and
`backfill_category_score` which can add a missing category but NEVER change a
locked score — it also grows the session's rubric snapshot append-only).
Any schema change touching this needs both test suites updated and passing:

- `npx supabase test db` — pgTAP, `supabase/tests/blind_read_test.sql`
  (690 assertions across 24 files as of 2026-12-24)
- `powershell -File scripts\verify-rls.ps1` — portable-Postgres twin
  (see `scripts/verify-rls/README.md`)
- `powershell -File scripts\check-grants.ps1` — the GRANTS LAW text lint

Never put the TMDB key or service_role key in client code — TMDB goes through
the `tmdb-search` Edge Function (`supabase/functions/`; local secret in
`supabase/functions/.env`, hosted via `supabase secrets set`). The anon key is
fine client-side.

**A COLUMN revoke is a no-op while a TABLE-level grant stands** (learned
2026-07-27): `revoke select (banned) on profiles from authenticated` changed
nothing because the table-level SELECT grant already covered every column. The
working shape is `revoke select on <table>` then `grant select (cols)`. The
same trap applies to the twin — `scripts/verify-rls/20-grants.sql` simulates
the platform's blanket grants and then re-applies every deliberate revoke, so
ANY new revoke in a migration must be mirrored there or the twin silently
tests an ungated schema.

GRANTS LAW (hardening migration 20260717160000): `public` functions get NO
default execute — every new function migration must grant explicitly.
**Always name `anon` in the revoke; never rely on default privileges.** The
one true pattern (see 20260717200000_group_polls.sql):

```sql
revoke all on function public.fn(args) from public, anon;
grant execute on function public.fn(args) to authenticated;   -- client RPCs + RLS helpers
-- trigger internals instead: revoke all ... from public, anon, authenticated;  (no grant)
```

**The suites do NOT catch a missing `anon` revoke (learned the hard way,
2026-07-25, fixed in 20260725120000).** `revoke execute ... from public`
alone passed pgTAP AND the twin locally, then shipped two functions that
answered 200 to the anon key on hosted: default privileges differ between a
local `db reset` and a hosted `db push`. After deploying any function
migration, probe hosted directly — an anon-key POST to
`/rest/v1/rpc/<fn>` with valid params must return 401, and two controls
confirm the probe itself is sound: `browse_open_groups` answers 200 (the
public catalogue, anon by design) and a made-up function name answers 404.
(`public_profile` is NOT a control: it has been signed-in only since
2026-07-13, so it answers 401 too.) The
twin's `20-grants.sql` mirrors the internals list; `account_test.sql` +
the twin's 98 file assert the local posture.

## UGC PRECAUTIONS ARE LOAD-BEARING (App Store 1.2)

**Apple REJECTED 1.0 (36) on 2026-08-12** under guideline 1.2. Five
precautions are required, and each maps to something that must not be quietly
removed or moved:

1. **Terms/EULA with an explicit zero-tolerance clause, shown BEFORE
   registering or logging in.** This is what was missing: the agreement was
   gated at first POST (`profiles.accepted_terms_at`), not before the account
   existed. `TermsGate` (components/) now fronts `AuthScreen` — you cannot
   reach the sign-in or create-account form without agreeing — and the
   agreement is restated under the CTA on both forms. Remembered per device as
   `mp.termsAgreed`. It must gate the AUTH FORM and never the app: putting it
   on launch would re-break 5.1.1(v) below. The first-post gate stays as a
   second layer. Full EULA at `web/terms.html` (`/terms`).
2. **Filtering** — the `banned_terms` wordlist, at post time, server side.
3. **Flagging** — comment + message reports.
4. **Blocking, which must ALSO notify the developer and remove content from
   the user's feed instantly.** Hiding was always instant; notifying was not.
   `block_user(p_user_id, p_conversation_id, p_reason)` (20260812120000) files
   a `message_reports` row for the blocked person's latest message in that
   conversation, so a block lands in `moderation_queue` under the same 24-hour
   clock. Membership is checked first — that is what stops it becoming a way
   to report messages you could never see. Callers pass the conversation when
   they have one (ThreadScreen does); without one `blockUserRpc` finds the last
   chat you heard from them in. Someone who never wrote to you has nothing to
   report, so only the block is kept. `review-notes.txt` says exactly that: do
   not let it claim that every block files a report.
5. **Acting within 24 hours** — the moderation queue, oldest first, overdue
   flagged.

`review-notes.txt` names where each one lives, in tap order. Keep it true: it
is the first thing the reviewer reads, and a path that does not match the
build is worse than no note at all.

## BROWSING IS NOT BEHIND AN ACCOUNT (App Store 5.1.1(v))

**Apple REJECTED 1.0 (34) on 2026-08-06** for exactly this: the app returned
`<AuthScreen />` for every signed-out visitor, so features that are not account
based sat behind registration. Do not re-gate them.

Signed out, `App.tsx` renders `SignedOutShell` (its own file, the whole
signed-out surface): Discover — the full TMDB lineup, search, filters — plus
title pages with synopsis, cast, runtime, rating and where-to-watch. It is
deliberately SELF-CONTAINED: the signed-in shell assumes a session everywhere
(groups, members, URL sync, push routing, tour), and threading `null` through it
would scatter sign-in branches across dozens of call sites.

The rule for any new feature: if it does not read or write *this user's* data,
it must work signed out. `DiscoverScreen` and `TitleDetailScreen` take
`userId: string | null` and, when null, fetch ONLY the public TMDB surface —
every account-scoped read would 401 and reject the whole `Promise.all`.
Account sections render behind `userId !== null`; every write handler carries a
`userId === null` guard so the compiler proves it. Verified signed out: the app
issues ONE `/rest/v1/` call, the launch-time `GET feature_flags` (public on
purpose: flags hold nothing per-user and load before anyone signs in), and
otherwise only `tmdb-search` (which the anon key may call — `verify_jwt`
accepts it, confirmed against hosted). Any other signed-out `/rest/v1/` call
is an account-scoped read that leaked in.

**Signed out, the address still works (2026-12-24, `lib/signedOutPage.ts`).**
There are no tabs or stack here, so every page is an entry in the browser's
own history and carries what it shows (`history.state.signedOut`). A link to a
film, a season or an episode opens it with no account. Everything else keeps
the address it was opened over, so a link that needs an account is still there
after sign-in: App reads the address again when someone signs in, and puts `/`
in its place when the person changes or signs out.

## FEATURE FLAGS (2026-09-29)

`public.feature_flags` (20260929120000) switches a feature on or off from the
server, with no app update. The laws:

- **Fail closed.** `lib/featureFlags.ts` reads every flag once per launch, and
  an error, the 3 s timeout, a missing row, or not-yet-loaded all read OFF.
- **Nobody writes flags through the API**, service_role included. They change
  in the SQL Editor only.
- A row the client does not list in `lib/flags.ts` does nothing. The app reads
  one flag today: `rewards`.
- The table also holds a `livestreaming` row, seeded off. It belongs to Mash
  Potato Live, which is parked on branch `live-shows` and is not in this
  codebase (see Current state).

## REWARDS: TOKENS (built 2026-10-01)

A private, capped, quality-weighted loyalty ledger. DESIGN.md's Reward loop law
records why it exists and what stays banned; `docs/REWARDS.md` is the runbook;
`supabase/migrations/20261001120000_rewards.sql` is the mechanism. The laws:

- **Server-authoritative.** No client role can touch a token table. Tokens are
  awarded ONLY by triggers on the activity itself (solo rating, reveal, late
  card, public take, reaction, moderation), through the single writer
  `award_tokens()`. The one client action is `claim_daily_tokens`. Never add
  an RPC that awards tokens on a client's say-so.
- **Idempotency is the rules.** Partial unique indexes make each award "earns
  once": a film pays one rating award and one take award per person, ever, so
  delete-and-redo never pays twice. A movie night after a solo rating tops up
  to the movie-night amount. Caps count per LOCAL day (`token_accounts.tz`,
  changeable once per 30 days).
- **Quality-weighted.** A movie night needs 2+ locked cards. The long-take
  bonus must pass `take_is_substantial`, must not be a copy of the author's
  own takes, and is PENDING for 48h. `reconcile_take` voids an unmatured
  bonus if the take is deleted, hidden or removed, and claws back what a
  hidden or removed take earned (restoring it if moderators dismiss).
- **Start fresh.** When `rewards` first flips on, `start_token_program`
  snapshots every (user, film) already rated or reviewed into
  `token_ineligible`. Those films never pay.
- **Fails closed** on `feature_flags.rewards` (seeded off): off means nothing
  earns, and every token surface disappears in the app.
- **Private and unpurchasable.** Only the owner reads their balance
  (`my_rewards`). No leaderboards, no public counts, no streak bonuses, no
  reminder pushes. Tokens can never be bought or transferred, never depend on
  what a take says, and never reward App Store ratings or reviews (3.2.2).
- Amounts and caps live in `token_rules` (SQL). The UI reads them from
  `my_rewards`, so it never disagrees with what actually pays.
- Spending does not exist yet. Before building it, read the redemption
  checklist in `docs/REWARDS.md` (fraud gates, tax reporting, program terms).

## SEASONS AND EPISODES (2026-10-02)

A season or an episode is a ROW IN `titles` with `season_number` (and
`episode_number`) set (20261001180000). Everything keyed on `title_id` works
on it unchanged: solo ratings, rounds and the blind rule, discussion, tokens
(each part is a title, so the daily caps bound it). The laws:

- **A part has NO `tmdb_id` of its own.** Its show's TMDB id is
  `show_tmdb_id` (20261003130000). Every app before 1.1 (1.0, and any web app
  still cached) looks a title up by `(tmdb_id, media_type)` with
  `.maybeSingle()`, so a part sharing its show's id would break the show's page
  for them the moment anyone rated an episode. An older app that meets a part
  sees a title with no TMDB identity, which it already treats as typed in.
- **A film or show is found by `tmdb_id`, a part by `show_tmdb_id`.** Use
  `findTitleId` in `lib/api.ts`, and read a row's TMDB id with
  `tmdbIdFromRow` (`lib/titleParts.ts`: a part answers with its show's).
  `ensure_title` only ever returns the film or show itself. The keys: the
  original unique `(tmdb_id, media_type)`, and `titles_part_key` on
  `(show_tmdb_id, season_number, coalesce(episode_number, -1))`.
- **Parts are created only by `ensure_tv_part`**, which composes the row's
  name ("Severance Season 2", "Severance S2E3", season 0 = "Specials") so
  every list that prints `titles.name` says which part it is. `part_name`
  keeps TMDB's own name. `lib/titleParts.ts` mirrors the label.
- Parts are never saved, put in playlists or sent as chat cards: those hold
  films and shows, and the title page hides the buttons on a part.
- URLs: `/show/:id/season/:n[/episode/:m]`. Links pass the part through the
  `OpenTitle` options (`lib/urlState.ts`), never positionally.
- `tmdb-search` serves `seasonList` on a TV detail and the `season` op. A
  deployed function older than this has neither; the app then shows no
  seasons list rather than failing, so deploy it with the release.

## JOIN REQUESTS (2026-10-02)

A searchable group has a `group_discovery.join_policy` (20261002120000):
'open' (anyone joins, `join_open_group`) or 'approval' (people ask with
`request_to_join`; the owner decides with `decide_join_request`). The laws:

- **Approval cannot be skipped.** `join_open_group` refuses an approval group,
  which matters most for older apps that never heard of approval.
- **The question and answers are UGC.** The question (200 chars, shown to
  anyone browsing) and each answer (500, owner only) pass `banned_terms`;
  asking needs accepted terms, is rate-limited (10 an hour), allows one
  pending request per person per group, and waits a week after a decline.
  Owner blocks (either way) and removals refuse with one generic message.
- `group_join_requests` is RPC-only. Approving is an ordinary membership
  insert, so the existing `group_added` push tells the applicant; the request
  itself pushes `join_requested` to the owner (send-push).
- A suggested (starter) group must stay open: `GuidedSetup` auto-joins only
  open ones. `group_discovery_settings` (a boolean) stays for the first 1.1
  TestFlight builds, which call it; the app reads `group_join_settings`.

## FOLLOWS AND SHARED RATINGS (2026-10-02)

20261002140000; DESIGN.md's privacy model has the product rule. The laws:

- **Nothing travels by default.** Solo ratings reach followers only after
  `profiles.share_ratings` is switched on (default false), and only through
  the definer `following_feed`. The column is excluded by omission from the
  profiles column grants, like `is_moderator`; `set_share_ratings` writes it.
- **The feed never reads `member_scores`,** so THE ONE RULE is untouched: a
  group's cards, blind or revealed, never travel this way.
- **Who follows whom is private.** `follows` is RPC-only; you get your own
  counts and list (`my_follow_summary`, `my_following`) and nothing about
  anyone else's. Blocks cut both ways; banned accounts neither follow nor
  appear.
- The number is computed in the app with `lib/scoring.ts` (`soloScore` in
  `lib/api.ts`) on the rater's rubric, never in SQL.

## ROUND GAMES: FIGHTS AND TAKES (2026-10-03)

`supabase/migrations/20261003120000_round_games.sql`; DESIGN.md "Round games"
has the product rules and the reward-loop law's "Trophies" amendment. The laws:

- **THE ONE RULE covers the games.** A fight names two members BY their
  scores, so it is part of the Reveal: `round_game_state` (the only read)
  shows a fight, the takes and any argument only when the round is revealed
  AND the viewer's card is locked; a blind take is its author's alone until
  then. The four tables (`round_fights`, `round_posts`, `round_votes`,
  `round_post_reports`) are RPC-only. Never add a policy or a grant that
  reads them directly.
- **The server decides every game.** The fight starts by trigger
  (`start_round_fight`, at the reveal or on a late card within a day) using
  the Reveal headline's pick: widest range, 2+ raters, ties to the earlier
  category (keep it in step with `mostContestedCategory` in lib/scoring.ts).
  It needs a range of 3+ and three locked cards. Phases, closing times and
  results are computed on read by `fight_status` / `take_results`; the
  only stored decisions are the early closes (`round_fights.decided_at`,
  `reveal_sessions.takes_decided_at`). The client never infers a result.
- **Votes are sealed and anonymous.** Tallies appear only once a game is
  closed; no function ever returns who voted for whom. Only PLAYERS count
  (a locked card in the round, still in the group, not banned); a judge is a
  player who is neither fighter and has no block with either.
- **A round's mode is a snapshot.** `reveal_sessions.takes_mode` is stamped
  from the group by the BEFORE INSERT trigger `stamp_new_session`, which
  also forces a client insert to start blind, unrevealed and timestamped now.
  It is INVOKER on purpose: `current_user` then tells a client insert
  (normalised) from a test fixture (left alone).
- **A round's row takes no client UPDATE.** The `sessions_update_owner_or_
  creator` policy is gone and UPDATE is revoked: an owner or starter could
  otherwise move a round's reveal time (the game clocks) or even its group.
  The reveal, late scoring and cancelling are definer RPCs. Any new
  reveal_sessions column is server-written.
- **Words are UGC** and follow the comment rules: `check_round_text`
  (length, control characters, `banned_terms`), accepted terms, the ban
  switch, `consume_rate_limit('round_post', 30, 3600)`, reports (three hide
  a post), blocks, and the moderation queue (kinds `take` and `argument`;
  `resolve_report` and `moderation_actions.target_kind` know both).
- **Trophies are counts, peer-given, per group.** `group_trophies` returns
  wins only (no session, category or score); a forfeit or a draw is not a
  win. The shelf (`TrophyShelf`, `lib/trophies.ts`) is never sorted by wins.
- Push: `fight_started` (ID-only payload, one per fighter); send-push names
  the category, never a score.
- Client: `lib/roundGames.ts` parses the document; `RoundGames` renders it
  after the Reveal headline; `RoundScorer` writes a blind take with the card
  (the take is saved BEFORE the lock, so a refused take never locks a card);
  `GroupGamesSettings` and `TrophyShelf` live on the group page;
  `HouseRulesSheet` asks for the terms up front.

## THE YARDSTICK, THE SHAPE, THE EMPTY CHAIR (2026-12-23)

Three things no other film app has; DESIGN.md has the product rules. The laws:

- **The Yardstick** (`lib/yardstick.ts`, `useMarks`) stands your own past films
  on the row you are moving. It reads YOUR scores only, answers a number you
  already chose and never suggests one, says nothing under 3 past scores in a
  category, and leaves out the title on the card (or "Rate it again" would
  anchor to your old answer).
- **The Shape** (`round_lines`) is 24 samples from opening to credits. **The
  Empty Chair** (`round_guesses`) is one sealed guess per absent member.
  `20261223120000_lines_and_guesses.sql`; both tables are RPC-only, hold no free
  text, and never get a policy or a grant that reads them directly.
- **THE ONE RULE covers both: your own first, then everyone else's.** While a
  round is blind you read your own line and nothing else, not even whether
  anyone drew one. After the Reveal you need a locked card AND a line of your
  own; until you draw you are told only how many are waiting. A guess is made by
  someone who has seen the scores, so the member it is about learns only WHO
  left one until their own card is locked.
- A blind line can be redrawn; a line drawn after the Reveal cannot, and
  `save_round_line` takes the round's row lock so a redraw can never land after
  its author saw the others. A chair can be guessed about for 7 days, by members
  who scored, about members who were in the group at the Reveal.
- **No tallies, ever.** Nobody is told who guesses best or draws closest. Both
  are in the export (`my_round_lines`, `my_round_guesses`), and the guesses about
  you are not: those are theirs.

## GENRE RUBRICS (2026-10-03)

`supabase/migrations/20261003150000_genre_rubrics.sql` stores what people chose;
`src/lib/genres.ts` (pure, tested) holds everything else; DESIGN.md "Rubric
cadence" has the product law. The laws:

- **The genre list lives in two places.** `GENRES` in lib/genres.ts and the
  check constraints in the migration (genre_rubrics, reveal_sessions.genre,
  global_ratings.genre). Change both together.
- **A round's rubric is resolved once, when it starts,** by
  `resolveGenreRound`: the group's rule picks the genre, each member brings
  their own rubric for it or the standard on their usual rows, and the blend
  plus the other genres' extras is frozen in `reveal_sessions.rubric` with
  `reveal_sessions.genre`. `GroupInviteSheet.handleStart` and
  `SessionPanel.handleRerate` are the only two starters; never re-resolve a
  running round. `roundRowsFor` splits a card into yours and the extras.
- **`genre_rubrics` is yours to write and your groupmates' to read**
  (`shares_group_with`), because a round blends them. Rows null means "chose
  the standard"; a missing row means "never asked". Labels are always the
  catalog's (`genreRowsFromJson`): a row's label is never anyone's own text.
- **The question asks once** (`needsGenrePrompt`): never Normies, only
  genres whose standard changes something, and never again once there is a
  row. In a round it counts from the next round; solo it applies at once.
- **Formats follow the title, not the lead genre.** A documentary scores
  Editing in place of Writing (`applyFormats`) and an animated title relabels
  (`relabelForAnimation`), whatever genre leads.
- **Numbers.** A solo rating saves its card (`global_ratings.rubric`,
  `genre`) and is read with `ratingScore` (snapshot, else the mode card). The
  community numbers pass `communityWeights` (each mode's standard card for
  the title's first-listed genre) to `fetchModeScores` and
  `fetchModeHistogram`, so they're the same for everyone.
- Settings: `profiles.genre_rule` (yours, for solo; column-granted like
  taste_mode) and `groups.genre_rule` (the owner's, for rounds); 'first' or
  'order'.

## WHERE TO WATCH FILTER (2026-10-04)

Discover's filter panel has "Where to watch": pick services, then Stream (a
subscription, or free) or Rent or buy. It narrows all three of Discover's
surfaces: search, the filtered grid, and every shelf. `src/lib/streaming.ts`
(pure, tested) holds the choices; `tmdb-search` does the filtering (the
`services` op lists a region's services, and `streaming` filters `search` and
`discover`). The laws:

- **The services you pick carry the meaning, not the mode.** TMDB's discover
  applies `with_watch_monetization_types` to the TITLE, not to the provider:
  Netflix + rent finds Netflix titles that someone else rents (checked
  2026-10-04). So `KNOWN_SERVICES` says how each well-known service sells,
  and each mode offers only its own kind (Netflix only under Stream, Apple TV
  Store only under Rent or buy). The two modes keep separate picks.
- **`KNOWN_SERVICES` also sets the order**, because TMDB's ranking buries big
  services (HBO Max is 119th in the US) and Prime Video is id 9 in some
  regions and 119 in others. Its ids were read from TMDB's lists for 13
  regions; add a service only with an id read from such a list.
- **Search checks its own hits.** TMDB's search takes no provider filter, so a
  filtered search checks the top 10 hits per side against their providers,
  all inside ONE edge call (the caller's rate limit counts it once). Shelves
  become discover queries on the services: list feeds map to their nearest
  recipe (trending becomes "New and popular"), the theater rows drop out, and
  "Because you rated" rests while a filter is on (TMDB's recommendations take
  no filter).
- **No list, no filter.** Until the region's list arrives, the stored picks
  apply. If there is none (an older `tmdb-search`, or it failed) the section
  hides and nothing filters unseen. A pick the region doesn't list drops out.
- The picks persist per device (`mp.discoverStreaming`), like the Type filter,
  and what is on always shows: every filter that counts is a chip under the
  search, and a tap on it takes it off. It works signed out: it reads no one's
  data.

## THE FRESH-EYES PASS (2026-12-04)

Behaviour the 2026-12-04 pass added. Each is a rule, not a nicety.

- **A scorecard in progress is never lost.** RoundScorer seeds its rows
  ONCE per round (the component is keyed by session id); a realtime ping, the
  5s lock poll or a background reload must never write over what is being
  typed. `src/lib/scoreDraft.ts` keeps a device-only draft in localStorage
  (`mp.scoreDraft.<sessionId>.<userId>`), written on the user's own edits,
  cleared at the lock, pruned at launch after 30 days. It never leaves the
  phone, so the round is exactly as blind as before. SessionPanel's late card
  seeds from the same draft.
- **A background reload never replaces a loaded screen.** Home, SessionPanel,
  the title page and the discussion show the full-screen error only while
  nothing has loaded; after that a failed refresh keeps the content and says
  so in a line. Loads carry a sequence guard so a slow old response cannot
  land over a newer one. Errors print beside the control that failed, and
  their words come from `saidWhy(err, plain)` (`src/lib/saidWhy.ts`): it passes
  on a sentence the server wrote for a person, and says `plain` for a dropped
  connection or anything technical. Never render `err.message` yourself.
- **Resume means reload.** Realtime does not replay what it missed while the
  phone slept. App bumps `refreshTick` when the page becomes visible again
  (15s throttle) and on a push tap, and refetches the group list; Home,
  GroupScreen, SessionPanel, the members list, the inbox, an open chat and the
  unread count reload on it, through a `seenTick` ref where a mount has already
  loaded. `refreshGroups`
  keeps the same array when nothing changed, because every screen keys its
  loads on `groups`.
- **Members travel with their group.** App holds `{ groupId, list }` and hands
  out a stable empty list while it belongs to another group, so a switch
  never counts the last group's locks under the new group's name.
  RoundScorer's `rosterReady` refuses to call a round "all in" on an empty
  roster, so NightScreen asks for the names until they arrive: without them a
  sealed card waits for nobody and the Reveal never comes up.
- **Back keeps your place.** `openTitle`/`pushView` record `window.scrollY`
  per stack depth; `popView` restores it, holding the offset until the
  remounted page is tall and steady (2.5s cap) and letting go on any touch.
  `selectTab` scrolls to the top. A thread on top hides BottomNav and drops
  the wrapper's `pb-32`.
- **Settings is a view.** GroupScreen and ProfileScreen collapse the rest of
  the page while Settings is open (`invisible h-0 overflow-hidden`, never
  unmounted and never `display: none`, which would replay every entrance).
- **Discover remembers, because Back restores an offset.** The scroll hold
  is `holdScroll` in `src/lib/scrollRestore.ts`, shared by App's view stack
  and SignedOutShell (Discover, a title, Back). An offset only lands if the
  first render after Back is the same page, and Discover unmounts on every
  round trip, so DiscoverScreen keeps a module-level memo per account
  (`memoFor`): the query, the filter picks, the last finished search, the last
  filtered grid, every loaded shelf and how far along it was, the "Because you
  rated" seeds and the open line under "More to browse", in memory only. It is read once at
  mount (`useMemo`), stamped `leftAt` on unmount, and a visit more than 30
  minutes after that starts from an empty memo. `useTmdbSearch` takes those results as its
  `seed` and fetches nothing. Never add scroll code to DiscoverScreen itself.
- **No answer is not "no matches".** `useTmdbSearch` returns `failed`,
  `retry` and `settled`; one side failing still shows the other, and nothing
  at all is a failure. Callers print "Search is not responding." with Try
  again (StartRound, Discover), and "No matches" only for a settled search.
  Discover's shelves do the same: the first one says it (`Problem`) with Try
  again, and the rest stay out of the way.
  The same law holds in the sheets: ShareToChatSheet and GroupInviteSheet show
  a failed load as a failure with Try again, never as an empty list, and the
  invite sheet renders no Start control on a rubric it could not read (a
  round started then would freeze the default rubric).
- **`tmdb-search` serves the 1.0 app too.** Its `search` op takes an optional
  `limit` (1 to 20). With none it returns 8, the length the shipped
  dropdowns were built for; the 1.1 client asks for 20 and trims per caller
  (`cap` in `useTmdbSearch`). Any change to a deployed function's response
  must keep the old request's answer as it was. The `discover` op applies
  the person filter to films only (TMDB's TV discover ignores it), and a
  title's Stream list is flatrate + free, then ads (the same three kinds the
  Stream filter matches), one entry per service name: TMDB files some
  services under both "free" and "ads", and the app keys logos by name. The
  client dedupes too (`fetchWatchProviders`).
- **A thread pages by `(created_at, id)`.** `fetchThread` takes
  `before: { createdAt, id }`, the same pair the query orders by, as a quoted
  PostgREST `or()` filter; a timestamp-only cursor skipped or repeated
  messages that share a timestamp at a page edge. ThreadScreen scrolls to the
  end ONCE on open; after that it follows a new newest message only when the
  reader is within 120px of the end, and loading earlier messages keeps the
  message that was on top where it was.
- **A section loads and fails on its own.** ProfileScreen holds a load state
  per section and retries only what failed; counts stay hidden until loaded.
  `verifyCurrentPassword` (api.ts) says "Current password is incorrect" only
  for `invalid_credentials`; any other failure is "Could not check your
  password. Try again." PublicProfileScreen takes `viewerId`: null (signed
  out) or your own id means no Follow, no Block and no request for either.
- **An emailed code works once.** `PasswordSetting` checks the recovery code
  with `verifyRecoveryCode` and remembers that it passed, so a retry after a
  refused password calls only `updateMyPassword`. Sending a fresh code or
  closing the form forgets it.
- **Signing out needs the server.** `signOutLocal` is not an offline
  sign-out: auth-js asks the server first and drops the stored session only
  on 401, 403 or 404 (which is what the delete-account path relies on).
  Offline, Profile says "Could not sign out. Check your connection and try
  again." Do not clear the stored session by hand: the device's push token
  would stay on the account.
- **`Sheet`'s `beforeClose`** guards every dismissal; the avatar picker uses
  it to stay open while a save is in flight, so the failure is reported in
  the sheet. The dialog's native `close` event is followed only when the
  dialog really is shut (`!open`): the effect's own cleanup also fires it,
  and under StrictMode that event used to close a guarded sheet as it opened.
- **Known limit, GroupPoll:** "No clear pick" is worked out from the votes
  still present, and a vote goes with its voter's account. A closed 2 to 1
  pick can read as a tie after a voter deletes their account. The real fix
  is in `close_group_poll` (store no winner on a tie), which is a migration.
- **A poll belongs to its group and to this week.** GroupScreen keys
  `GroupPoll` by group id. `fetchGroupPoll` returns the latest vote whatever
  its age; the component treats one closed more than `CLOSED_VOTE_DAYS` (7)
  ago as no vote. Closing always stores a winner (a tie goes to the first
  option), so the UI crowns one only when a single option holds the most
  votes and at least one vote was cast; otherwise "No clear pick". GroupPoll
  and JoinRequests reload on `refreshTick`, not on mount.
- **Names people type get `initialOf`** (`src/lib/palette.ts`): the first
  code point, because `charAt(0)` of an emoji is half a surrogate pair. Used
  by `Avatar`, `GroupMark` and the custom-chat marks.
- **The local edge runtime does not reliably hot reload on this machine.**
  After editing a function, `docker restart supabase_edge_runtime_mash-potato`
  then `docker restart supabase_kong_mash-potato` before trusting a local
  check; an unchanged answer usually means the old worker is still serving.
- **One tap, one send.** ShareToChatSheet sends once per open sheet (every
  row disables while a send is in flight and after it lands), names chats
  with people you share no group with from `public_profile`, and confirms
  "Sent to {name}" for a beat before `onSent`. GroupInviteSheet looks for a
  live blind round again right before `createSession`, with no fallback: a
  failed look is not "nothing live".

## Commands

- `npm run dev` — Vite on port 5180 (fixed; 5173/5174 belong to another project)
- `npm test` / `npm run lint` / `npm run build` (tsc -b + vite)
- `npm run sync` / `sync:ios` / `sync:android` — build + copy into native shells
- `npx supabase start|stop|db reset|test db` — local stack (Docker)
- Regenerate DB types (PowerShell — cmd wrapper avoids UTF-16 mangling):
  `cmd /c "npx supabase gen types typescript --local > src\lib\database.types.ts"`

## Architecture map

- `src/lib/scoring.ts` — ALL scoring math, pure, unit-tested. Categories are
  DYNAMIC (string keys); category-iterating functions take the session's
  ordered category list. Partial-tolerant BY DESIGN: a key absent from a
  member's card drops its weight from THEIR denominator; `CategoryStat.
  raters` counts who rated it, and the united/contested headline needs ≥2
  raters (one voice can't agree or clash).
- `src/lib/rubricCatalog.ts` — the category catalog (base/optional/genre),
  DEFAULT_WEIGHTS, `mashRubrics` (per-member rubrics → effective group rubric;
  absent/disabled counts as 0), `resolveSessionRubric[Tagged]` (effective
  rubric ∪ TMDB-genre add-ons; pass `configuredCategoryKeys(raw rubrics)` so
  a category the whole group disabled stays out), and `splitRubricForMember`
  (session snapshot → my core vs extras from my member-rubric rows; no rows
  or no overlap → everything core). Animated titles (genre 16)
  relabel `cinematography` → Animation (same weight) and `acting` → Voice
  Acting at 0.85× (keys unchanged for history coherence). PRODUCT LAW
  (researched 2026-07-12, per-member since 2026-07-18, see
  DESIGN.md "Rubric cadence"): weights never change per movie — per-round
  flexibility is PER MEMBER at scoring time: genre extras are opt-in chips
  on each scorer's own card (`ExtraCategoryChips` in ui.tsx; skipped =
  absent, never 0), the full resolved rubric always ships in the snapshot,
  and `RubricReceipt` is a pure read-only receipt.
- `src/lib/affinity.ts` — agreement math ACROSS nights (scoring.ts answers
  "how split were we tonight", this answers "who do I actually agree with").
  `pairAgreement` / `tasteTwins` / `sorestSpot` / `commonGround` /
  `groupRecap` / `myTilt`, all pure and unit-tested. Same partial-tolerance
  rule as scoring.ts (a category absent from a card DROPS OUT, never scores
  0), each night scored under its OWN rubric snapshot, and two floors:
  `MIN_NIGHTS_FOR_A_CLAIM` 3 for a pair, `MIN_NIGHTS_FOR_A_CATEGORY` 2 for a
  category — the cross-night twin of `raters >= 2` in `mostUnitedCategory`.
  **Never ranks members** (DESIGN.md reward-loop law): `myTilt` is the
  viewer's own average vs the group's, and a sorted per-member table would be
  a leaderboard wearing a different hat. Fed by `fetchGroupHistory`, which
  shares `loadGroupHistory` with `fetchGroupLog` — the log always loaded every
  member's card and discarded it, so history costs ZERO extra queries and no
  new RLS surface. UI: `GroupHistoryScreen` on the view-stack
  (`{kind:'groupHistory', groupId}`), "The story so far", entered from the foot
  of GroupLog (same 3-night floor, so the door never opens onto "not enough
  nights").
  Copy earns itself: `commonGround` returns the LEAST-BAD category, so below
  1.6 it reads "You agree on X" and above it "Closest you get is X" — 4.7
  points apart is not agreement.
- `src/lib/shareCard.ts` — the Reveal as a postable 1080x1350 PNG.
  **Drawn on canvas, never a DOM screenshot**, and that IS the privacy
  design: the card is composed from an explicit `RevealCardInput` of
  aggregates (group name, title, mashed, spread, rater COUNT, headline), so
  names and individual scores cannot reach the image. Poster needs
  `crossOrigin='anonymous'` (image.tmdb.org sends `ACAO: *`) or `toBlob`
  throws SecurityError at the last step; `await document.fonts.ready` or the
  card silently ships in a system font. Delivery: `@capacitor/share` +
  `@capacitor/filesystem` on native (navigator.share with files is unreliable
  in WKWebView), Web Share then download on web. `ShareRevealSheet` previews
  the real card before it goes. `lib/revealHeadline.ts` returns a
  DISCRIMINATED UNION that the night, Home's last night and the card all say:
  one source of truth for the branch that once produced "United on Story.
  Split over Story."
- `src/lib/urlState.ts` — the app's location AS A URL, and the owner of
  `StackView` / `stackKey` (moved out of App.tsx so a view kind with no URL
  fails to compile rather than silently becoming unlinkable). Deliberately NOT
  a router: the view model is already a stack and browser history is a stack,
  so `stateToPath` / `pathToState` are a serialiser between them (~80 lines, no
  dependency — CLAUDE.md's "ask before adding a router" answered by not
  needing one). Paths: `/` `/discover` `/rate` `/profile`, `/film|show/:tmdbId`,
  `/u/:userId`, `/list/:playlistId`, `/group/:id/history`,
  `/group/:id/night/:sessionId`, `/messages`, `/messages/:conversationId` (over
  the Messages tab, so Back reaches the inbox), `/moderation`, `/rewards`,
  `/new-group`; anything else
  falls back to Home. `discussGroupId`/`discussSeed` stay OUT of the URL: a
  shared link must not reopen someone else's half-written comment prompt.
  App.tsx syncs both ways and the two must not chase each other: it pushes only
  when the computed path DIFFERS, and uses `replaceState` when the path being
  left is non-canonical (unknown, or a stray trailing slash) — pushing over
  those leaves a history entry that parses to the same state, so Back would
  bounce the user straight forward again. `popstate` corrects a non-canonical
  URL itself, because popping onto an unknown path while already on Home
  changes no state and the effect would never run. The address is the only
  memory of where you were: signing in carries on from it, and signing out (or
  somebody else signing in) puts `/` in its place. One page-sized thing has no
  address, the solo card. While it is open it holds a history entry of its own
  (`src/lib/ownBack.ts`), so the browser's Back closes the card, asking first
  when scores would be lost, and App's `popstate` leaves the page under it alone.
- WEB (2026-07-27): the browser build was always there — Capacitor only wraps
  `dist/`, and all four Capacitor call sites are `isNativePlatform()`-guarded.
  Deploy topology is a static landing page at `mashpotato.app` (`web/`, hand
  written, no build step, so a visitor reading the pitch never downloads the
  app bundle) and the app at `app.mashpotato.app`. BOTH Cloudflare Pages
  projects are GIT-CONNECTED to github/alukand/mash-potato and deploy on push
  to master: `mash-potato` (build `npm run build`, output `dist`) and
  `mash-potato-site` (NO build command, output `web`, path filter `web/*`).
  The landing project used to be DIRECT-UPLOAD, so the repo and the live site
  drifted silently — the privacy page served `[LEGAL ENTITY]` for a fortnight
  after being fixed here. Moving a custom domain BETWEEN Pages projects costs
  ~40s of 522 while the cert re-provisions, so build and verify the new
  project on its own `.pages.dev` FIRST and move the domains last. The retired
  `mash-potato-web` is kept, domain-less, as a rollback.
  `public/_redirects` is the
  SPA fallback and is NOT optional now that URLs exist. `public/_headers`
  carries the CSP — it lives there and NOT in a meta tag, because index.html
  also ships inside the native app where the origin is `capacitor://localhost`.
  `style-src` needs `'unsafe-inline'` (React `style={{…}}` compiles to style
  attributes); `script-src` stays strict because the startup-crash net moved
  from inline into `public/boot.js` — a sha256 pin would have broken silently
  the first time anyone edited it. `connect-src` must list `wss:` or realtime
  is the first thing to die. Both Pages projects have Cloudflare Web Analytics
  on, which Cloudflare injects into the pages it serves: both CSPs allow its
  script (`static.cloudflareinsights.com`) and endpoint
  (`cloudflareinsights.com`), and `web/privacy.html` discloses it. The native
  app never loads it (2026-10-01).
- `src/lib/mapping.ts` — jsonb `scores` / `rubric` snapshot validators.
- `src/lib/api.ts` — every Supabase call; screens never import the client.
  Member ratings live in `member_scores.scores` (jsonb map) plus an optional
  one-sentence take (`member_scores.one_liner`, ≤140 — same row so THE ONE
  RULE seals it; revealed as the "In one sentence" strip, minus anyone you
  blocked, which SessionPanel leaves out itself;
  `late_score_session` carries it as a defaulted 3rd param); rubrics are PER
  MEMBER in `member_rubrics` (mashed client-side); personal presets in
  `user_rubrics` (one ★ favorite — it's what seed_member_rubric submits when
  the user joins/creates a group, else the app default); solo/community
  ratings in `global_ratings` (self-only RLS; aggregates SECURITY DEFINER
  count-only — the app uses the mode-bucketed `title_mode_scores` /
  `title_mode_histogram`; `title_community_score` / `title_community_histogram`
  remain as the legacy single-pool pair). TASTE MODES (2026-07-24, DESIGN.md
  law) live in TWO places and the split matters: 'casual' ("Normies":
  Enjoyment 50 / Acting 25 / Writing 25, `CASUAL_WEIGHTS`) | 'buff'
  ("Cinephiles": base seven), display names ONLY via `TASTE_MODES` in
  rubricCatalog.ts.
  **`profiles.taste_mode` is PERSONAL** — it drives your solo card, your
  community bucket (read-time: ratings follow a switch), and preselects the
  picker when you CREATE a group. New accounts default casual.
  **`groups.taste_mode` is AUTHORITATIVE for rounds** (20260724120000,
  default 'buff' so existing groups are unchanged): `seed_member_rubric`
  reads the GROUP's mode, not the joiner's profile, so one group always has
  one rubric. Casual groups are a NO-CONFIGURATION surface: the ★ preset and
  base-coverage union are skipped, GroupScreen hides the rubric editor and
  presets, and `splitRubricForMember(..., allCore=true)` makes genre add-ons
  plain sliders instead of opt-in extras. Switching a group's mode re-seeds
  every member via the `on_group_taste_mode_changed` trigger (`reseed_group_
  rubrics`, a trigger internal — sealed from anon AND authenticated; note
  `revoke ... from public` alone does NOT cover authenticated). Past sessions
  keep their rubric snapshots. Member/user-rubrics suites pin taste_mode='buff'.
  Per-round participation in `session_rsvps`
  (in/pass; unanswered expires 24h → pass, computed at read time in
  `src/lib/rsvp.ts` — scoring always counts as in; groups of 3+ only). The
  reveal quorum mirrors it server-side: `reveal_session` needs
  least(2, eligible) locks where eligible = in + scored + unanswered-window-
  open, so a round everyone else passed on still reveals. The `interval
  '24 hours'` in the RPC must stay in sync with RSVP_WINDOW_MS.
  WHO may reveal (`20261203120000_reveal_when_all_in.sql`): the owner or the
  round's starter with that quorum (going without someone is their call), and
  ANY member holding a locked card once nobody is left to wait for (every
  member who is in or still inside the invite window has locked). The
  starter is the host only while still a member, and a NULL `created_by`
  (the starter deleted their account) is never the host: the `coalesce`
  around `v_host` is load-bearing, because an unknown there skips the whole
  check and lets anyone force a reveal (caught in review, tests 12 to 14). A
  non-member, an unlocked draft and a former member's leftover card never
  reveal (`supabase/tests/reveal_by_member_test.sql`, twin
  `99l-reveal-by-member-test.sql`). RoundScorer mirrors it: one-tap "Reveal
  the scores" when all in, a two-step "Reveal without {names}" for the host,
  who gets both with or without a locked card of their own. A refused Reveal
  re-reads locks, RSVPs and (via `onRosterStale`) the member list.
- Discussion (`title_comments` + reactions/reports/blocks/banned_terms,
  migration 20260714120000): group threads are SEALED per member while
  their card is open (THE ONE RULE extends to words — `comments_open_for_me`
  reuses `has_locked_scorecard`); public "takes" post-gated on having rated
  (`has_rated_title`). Writes ONLY via `post_comment`/`delete_comment`
  definer RPCs (terms gate, wordlist, ban switch, depth cap). Cred =
  `group_cred` RPC (reactions received, group-scoped, flair via
  `src/lib/cred.ts` — see DESIGN.md "Reward loop law" + its DO-NOT-BUILD
  list). `profiles.banned` is dashboard-only (column-level grant).
  Client: `DiscussionSection` on TitleDetail; "Talk it out" on the reveal.
- MODERATION (20260727180000): reports had nowhere to GO until this — they
  piled up in `comment_reports`/`message_reports` and triage meant hand-written
  SQL, which cannot honour the 24-hour SLA App Store guideline 1.2 asks you to
  attest to. `profiles.is_moderator` is the role, and it is **neither readable
  nor writable by any client** — bootstrapping one is a dashboard/SQL act on
  purpose, because an app that can promote its own moderators has no boundary
  at all. Both report tables gained `resolved_at`/`resolved_by`/`resolution`
  (resolution is a property of the CONTENT, so acting closes EVERY report row
  for it — otherwise the queue redisplays finished work). `moderation_actions`
  is the append-only trail: `revoke all ... from public, anon, authenticated`,
  so no UPDATE or DELETE exists for anyone including the moderator who acted.
  Its `created_at` defaults to **`clock_timestamp()`, not `now()`** — `now()`
  is transaction-start time, so two actions in one transaction tie and the log
  loses its order. `moderator_id` is NULLABLE: `not null` alongside
  `on delete set null` is a contradiction that would have failed
  `delete_my_account` for a moderator. Four definer RPCs, each checking
  `is_moderator()` FIRST: `moderation_queue` (reported content only — that
  scope is the entire justification for a function that reads other people's
  DMs; ordered OLDEST first because the clock starts at the first report),
  `resolve_report` (dismiss / remove / ban; **dismiss UN-hides** an
  auto-hidden comment, take, argument or chat message, or three bad-faith
  reports become a permanent mute. The exception is a DM, where one report
  hides a message from its reporter alone: that is their wish and stays;
  20261224090000),
  `set_user_banned` (refuses self-moderation), `moderation_log`. Client:
  `ModerationScreen` on the view-stack (`{kind:'moderation'}`, `/moderation`,
  base tab Profile), reached from Profile's settings cluster when
  `fetchAmModerator()` is true — a COURTESY, not a gate; typing the URL gets a
  non-moderator a polite refusal and four 401s.
- ANON HOLDS NO WRITES (20260727190000): hosted had granted `anon`
  INSERT/UPDATE/DELETE/TRUNCATE on **all 21 public tables**, including
  `profiles.banned` and `is_moderator`. Inert — not one policy on any of them
  names anon, so RLS denied every row and both probes 401'd — but it is the
  latent form of the `titles` finding: the grant already said yes, and only an
  absence said no. Two lessons pinned: the twin never granted anon ANYTHING,
  so `hardening_test.sql`'s "anon cannot INSERT into titles" passed while
  hosted said otherwise; `20-grants.sql` now simulates the anon grants (and
  re-applies messaging's anon revokes) so the revoke is actually exercised.
  Both suites assert the CLASS — "no public table grants anon a write" — which
  is the only version that cannot go stale as tables are added.
- Avatars: `profiles.avatar_key` picks one of twenty ORIGINAL movie-archetype
  SVGs (`src/components/avatars.tsx`, one `<Avatar>` recipe app-wide, initial
  circle when null). Column-narrowed update grant (display_name, avatar_key —
  banned stays dashboard-only). NEVER ship copyrighted character imagery.
- Public profiles + playlists: `group_members.is_public` (per-member
  per-group, flipped via `set_group_visibility` RPC, DEFAULT TRUE since
  2026-07-14), `playlists` + `playlist_items` (visibility rides
  `playlists.is_public`, DEFAULT TRUE for personal lists since 2026-07-16;
  items readable iff the playlist is), GROUP
  WATCHLISTS via `playlists.group_id` (members curate, creator/group owner
  manage, never public — check constraint), and the `public_profile`
  definer RPC (name + avatar + shown groups + public PERSONAL playlists —
  the ONLY shape others see; ratings are never auto-public). Friends = your
  groupmates (fetchMyFriends dedupes across groups); PublicProfileScreen +
  PlaylistScreen live on the App view-stack.
- Accounts: Confirm-email is ON everywhere; every email flow is a 6-digit
  code entered in-app (verifyOtp; templates in `supabase/templates/` show
  `{{ .Token }}` — hosted templates must match, see `docs/DOMAIN.md`).
  AuthScreen: signup→code, Forgot password→code+new password in one step.
  Profile Account section: change email (code to the NEW address only),
  change password (current-password check via signInWithPassword — App
  resets navigation only when the signed-in USER changes, so re-auth and
  token refreshes never yank the view). Danger zone → `delete_my_account`
  RPC: owned groups hand off to the longest-standing member (solo groups
  delete), cascades wipe everything personal, client then signs out
  LOCALLY (`signOutLocal` — the server no longer knows the token).
  Export (`fetchMyExport`) = solo ratings + saved + own group scorecards
  (incl. one-liners) + takes + playlists + rubric presets.
- TABS (2026-12-23): Home, Discover, Groups, Messages, You. Five words, no
  icons, no More sheet. The ids are older than the names: Groups is `rate`
  (`/rate`), You is `profile` (`/profile`). Which tab you were on is not
  stored: `/` opens Home. Messages is a real tab
  (`/messages`) and carries the unread count. The bar is hidden on a night and
  in a thread, where the bottom edge belongs to Lock and to the composer. App
  draws the top of Discover, Messages and the empty Groups tab; the group page
  and You draw their own, because they have better names than the tab does.
- Every movie night is its own page, `/group/:id/night/:sessionId`, pushed on
  the view stack like a title. Home, the log and a push notification (its
  `session_id`) all open the same one.
- `src/screens/` (rebuilt 2026-12-24; DESIGN.md "Screen composition" says what
  each page is for, and every component opens with what it does):
  - **Home** — the live round that needs you as the film itself (`RoundHero`,
    with the RSVP on it), or the last night (`NightHero`); the other rounds and
    nights; what to watch next (`NextUp`); the people you follow. It is the one
    screen that sets the HOUSE film.
  - **Discover** — `SearchBand`, All / Films / Shows, the filters in a sheet
    (`DiscoverFilters`) and as chips once they are on, at most five open
    shelves (`LazyShelf`), and the rest as lines in `BrowseMore`. The shelves
    are data in `lib/discoverShelves.ts` (TMDB lists plus genre, era and
    acclaim recipes, film and show mixed); the Type choice persists as
    `mp.discoverMedia`.
  - **Group** (the Groups tab) — `GroupTop` (the name is the switcher),
    `GroupPeople`, `GroupRound` or `StartRound`, `GroupNext` (the vote, the
    lists), `GroupLog`, `TrophyShelf`. App mounts a fresh one per group.
    Everything about running the group is a line in `GroupSettings`.
  - **Night** — one night, whatever state it is in: `SessionPanel` owns the
    whole lifecycle (blind card in `RoundScorer`; sealed for a member with no
    locked card; revealed, with late scoring, backfill, the games, the Shape and
    the Empty Chair, which asks whose card first once more than two people
    missed it). A blind round carries "Call off this round"
    (`cancel_session`, 20260726150000: blind only, owner or starter, a HARD
    delete so the cards and RSVPs cascade, and the confirm counts the scorecards
    it discards). Without it a mistaken round is a trap: no second round can
    start while one is blind, and revealing needs two locked cards. "Rate it
    again" is a FRESH blind round on the same title (any member, current rubric,
    one blind round at a time, old night stays in the log; DESIGN.md "Re-rate
    rounds"); the LATEST reveal is the group's verdict, and `GroupInviteSheet`
    says so via `hasGroupRatedTitle`.
  - **TitleDetail** — `TitleHero`, the nights your groups had with it
    (`TitleNights`), "Score it with X", the solo card (`SoloCard`, one sitting,
    the page is only the card while it is open), `SaveLists`, `ShowParts` for a
    show, then `LongText`, `TitleWatch`, `TitleCrowd`, `CastRow` and
    `DiscussionSection`.
  - **Messages** and **Thread** (`InboxRow`, `ChatMessage`, `MessageSheet`,
    `ChatOptions`, `Composer`), **Profile** (You) and **PublicProfile**
    (`FilmScale`, `YouTwo`, `BlockThem`), **Playlist**, **GroupHistory**,
    **CreateGroup**, **Rewards**, **Moderation**, **Auth** and
    **SignedOutShell**.
  - Votes (`GroupPoll`): the owner lines up 2 to 5 films (`VoteBuilder` →
    `create_group_poll`), members cast one switchable ballot each (`poll_votes`,
    self-only and open-only RLS), the tally is live, and `close_group_poll`
    crowns the majority; the winner rolls into `GroupInviteSheet`. PostgREST
    embeds need `poll_options!poll_options_poll_id_fkey` because the winner FK is
    a second relationship.
  - First run is `GuidedSetup` (real actions, tracked server-side in
    `onboarding_progress`; You can restart it), then the app opens GROUP-LESS if
    there is no group: nothing forces one. `FirstRunTour` is replay-only (You →
    Settings → Help and contact). Each step names a `data-tour` anchor (the tabs
    carry `tab-<id>`, Settings carries `settings`) and lights that element; a
    missing anchor falls back to a plain dim.
- **Shared parts** live in `src/components/ui.tsx` (fields, `CtaButton`,
  `Action`, `Problem`, `SectionTitle`, `Chip`, `Switch`, `PageHead`,
  `HeaderAction`, the icons, `WhereToWatchLine`, `JustWatchCredit`) and beside
  it: `ScoreRows` is the one way to score anything, `RubricRowsEditor` the one
  rubric editor, `SettingLine` one thing you can set, `Ask` the second step of
  anything hard to take back (it takes the focus and hands it back,
  `hooks/useKeepPlace.ts`), `Sheet` every sheet.
  A THUMB SCROLLING PAST NEVER SCORES. `hooks/useBandDrag.ts` decides what
  counts as a touch on a score or a weight: a move, once it is more sideways
  than up or down; a tap, taken from the browser's `click`, because a finger
  that comes down to stop a moving page sends a `pointerup` and no `click`; and
  a gesture the page takes over puts the old value back. Setting a value on
  `pointerup` changed scores on every scroll (caught in review, 2026-12-24). `useTmdbSearch` takes 'movie',
  'tv' or 'both' and tags each result with its `mediaType`. The design system is
  `DESIGN.md`.
- WHERE TO WATCH: `fetchWatchProviders` is memoised per `mediaType:tmdbId`, so a
  repeated row is free, but TMDB has no batch endpoint: N titles is N edge calls.
  So availability sits only where a group COMMITS: `TitleWatch` on a title's page
  and the compact `<WhereToWatchLine>` on StartRound's picked film and the vote.
  Never on a grid or a shelf (a poster already leads to the title's page). The
  line leads with streaming and only falls back to rent or buy, because the
  question at a decision point is "can we put this on tonight". The JustWatch
  attribution is a provider REQUIREMENT and lives in one place
  (`JustWatchCredit`, which Discover's filter shows too), never re-typed.
- Push notifications (APNs-direct; FCM slots in when Android ships):
  `device_tokens` (self-only RLS; `register_device_token` RPC handles device
  hand-me-downs), `notification_config` (service-only singleton; EMPTY row =
  notifications off — local dev and the twins), and three triggers
  (group_added / round_started / member_locked) that `push_notify` ships via
  pg_net to the `send-push` Edge Function, which resolves names and delivers
  over APNs HTTP/2 (ES256 provider JWT). Payloads are ID-ONLY — score values
  never ride a notification (enforced in both test suites). Client wiring in
  `src/lib/push.ts` (native-only no-ops; sign-out via signOutWithPushCleanup).
- MESSAGING (20260726120000, DESIGN.md "Messaging" law): `conversations`
  holds THREE kinds behind one id — `'group'` (the built-in chat every group
  gets from a trigger; membership IS `group_members`, nothing syncs),
  `'dm'` (the two uuid columns are the roster; a generated `dm_key` over the
  SORTED pair + unique index makes a duplicate thread impossible), and
  `'custom'` (roster in `conversation_participants`). Plus
  `conversation_state` (self-only read watermark/mute/archive),
  `messages` (soft-delete ONLY, generated tsvector), `message_reactions`,
  `message_reports`, `dm_request_declines`.
  **`is_conversation_member(uuid)` takes NO user id** — it reads
  `auth.uid()`; a `p_user_id` parameter would make it a membership oracle.
  SELECT-only policies; every write is a definer RPC (`send_message`,
  `start_dm`, `accept_/decline_dm_request`, `create_group_chat`,
  `leave_chat`, `block_user`/`unblock_user`, `mark_conversation_read`, …).
  Strangers land `pending` with ONE message; groupmates skip via
  `shares_group_with`; a DECLINE IS INVISIBLE (tombstone + the same error
  string as a block, so neither is an oracle). Blocking STOPS a DM but only
  HIDES in group chats — the UI must say the right one.
  **Realtime is the privacy boundary**: DELETE events bypass RLS, so
  messages are never hard-deleted, `conversation_participants` is NOT
  published (roster changes ride a `'system'` message), and `messages` must
  keep default replica identity. `search_my_messages` is SECURITY INVOKER on
  purpose; `my_inbox` restates visibility and must change in lockstep with
  `messages_select_member`.
  CLIENT (the messaging block in api.ts): `fetchInbox` (one round trip,
  unread included), `fetchThread` (newest-first, keyset on
  `(created_at, id)`), send/delete/react/report, mark-read, prefs,
  start/accept/decline DM, create/rename/leave chat, `fetchGroupmates`,
  receipts, search, blocks + `unblockUser`, and `onThreadChange` /
  `onInboxChange`. TWO TRAPS, both hit while building this and both
  permanent: (1) a `.select()` string must be ONE STRING LITERAL —
  supabase-js parses it from its literal type at COMPILE time, so
  `'a' + 'b'` widens to `string` and every column silently degrades to
  `GenericStringError`; (2) the quoted parent is fetched with a second keyed
  query instead of a `reply_to:messages!...` embed, because the generated
  types cannot resolve a SELF-referencing embed and collapse the row the
  same way. Sending marks your own side read, so unread only ever counts the
  other person. **Realtime channel topics must be UNIQUE PER SUBSCRIBER**
  (`onThreadChange`/`onInboxChange` append a counter): supabase-js reuses a
  channel by topic and throws "cannot add postgres_changes callbacks after
  subscribe()". App watches the inbox for the envelope badge while
  MessagesScreen watches it too, which crashed the app until the topics
  diverged; the older scope-named channels only survive because exactly one
  component is ever mounted per scope.
  UI: Messages is a tab and `{kind:'thread', conversationId}` is a view over it
  (`MessagesScreen` / `ThreadScreen`). App counts the unread for the tab bar.
  Thread interactions: tapping a message opens `MessageSheet` (five reactions,
  Reply, and Delete it, or Report it and Block) — long-press is not reachable
  in a webview, so a plain tap carries it. Reply sets a quoted preview above the
  composer; "Seen" reads from `conversation_read_receipts`; "Options" in the
  header opens mute, archive, leave (custom chats only) and block (`ChatOptions`).
  `ShareToChatSheet` sends a title or playlist as a card, resolving the titles
  row only ON SEND so browsing never writes one; its optional note rides INSIDE
  the card (a share card must render `body` too, or the note vanishes).
  BLOCKING is offered on a message, in a chat's Options, on a take, and at the
  end of a person's page (`BlockThem`), always in two steps with the one
  sentence in `BLOCK_NOTE`. It also files a report on what they wrote (the take,
  the message, or the last thing they said to you, if anything). The note is PRECISE: a block stops a DM but only hides
  in a group chat, because you both belong in the room. You → Settings →
  Blocked people undoes it. The terms gate is checked UP FRONT via
  `fetchTermsAccepted`, wherever a server function refuses without it: a new
  message, a film sent to a chat, asking to join a group, a round's take or
  argument. `HouseRulesSheet` comes up first and then carries on with what you
  were doing. DiscussionSection instead string-matches `post_comment`'s exception text, coupling a UI branch to
  a message asserted in two suites; do not copy that.
  A message REQUEST comes from someone you share no group with, so
  `my_groupmates` cannot name them: both the inbox and the thread header fill
  those in via `fetchPeopleProfiles` (public_profile), or a request reads
  "Someone" and cannot be judged. It is answered in the chat as well as in the
  inbox (`RequestAnswer` stands where the composer would), and opening it does
  not mark it read until it is accepted. What you were writing is kept per chat
  until the app closes (`Composer`).
  PUSH (`new_message`, send-push v8): the trigger payload is ID-ONLY
  (message_id, conversation_id, actor_id) — the Edge Function resolves the
  sender name AND the message text with the service key, and picks recipients
  by restating `is_conversation_member`'s three branches minus the sender,
  minus anyone who muted, minus either side of a block. Two client traps that
  bit: the top-level validator rejected any event without `group_id`, which
  would have 400'd every DM (there is now a GROUPLESS set), and `push.ts`'s
  tap handler early-returned on unknown routing keys, silently dropping every
  message tap. A message tap lands on `[{messages}, {thread}]` so Back walks
  out to the inbox rather than Home.
  SEARCH is `search_my_messages` (Postgres FTS over the generated tsvector),
  debounced 300ms in MessagesScreen; a non-null result set REPLACES the
  requests/conversations sections rather than filtering them, so an empty hit
  list reads as "nothing matches", not as an empty inbox.
  TYPING is the app's only NON-postgres_changes realtime (20260726180000):
  broadcast on a PRIVATE channel `typing:<conversation_id>`, authorized by two
  RLS policies on `realtime.messages` that call `is_conversation_member` on
  the id parsed out of `realtime.topic()`. A row per keystroke would be WAL
  traffic and dead tuples on the hottest path, so typing is never a table.
  Only private channels evaluate those policies — every existing subscription
  (reveal-*, poll-*, discussion-*, thread-*, inbox-*) is public and untouched.
  The twin stubs `realtime.messages` + `realtime.topic()` in `00-stubs.sql`,
  which is what lets the migration replay verbatim AND lets 98b actually
  execute the predicate (assertions 13-15).
  REALTIME TOPICS MUST BE UNIQUE PER SUBSCRIBER: two components asking for
  the same topic throws "cannot add postgres_changes callbacks after
  subscribe()". `channelNonce()` (time+random) suffixes thread-/inbox- for
  that reason — a module-level counter looks equivalent and is NOT, because
  HMR re-evaluates the module and resets it while the client still holds the
  old channels. Typing keeps its FIXED topic; the policy parses it.
  TEST-DB HYGIENE: the pgTAP fixtures seed ana/ben/cara/dan@test.dev. Creating
  a real local user on one of those emails collides with EVERY file that seeds
  it (`users_email_partial_key`) and fails the whole suite — use names outside
  that set for manual E2E users.
- LAUNCH HARDENING (20260727120000, see `docs/SECURITY.md`): three surfaces
  found open on HOSTED by auditing privileges rather than reading code.
  (1) `titles` accepted an INSERT from any signed-in user (`with check
  (true)`) with arbitrary `name`/`poster_path`, and titles are globally
  readable — a way to put text in front of strangers. Writes now go only
  through `ensure_title`, which validates media type, name length, control
  characters, year range and poster-path SHAPE (it is interpolated into an
  image.tmdb.org URL), runs MANUAL titles through the comment wordlist, and
  is idempotent on (tmdb_id, media_type) so the client needs no 23505 retry.
  (2) `titles` also had UPDATE granted on every column — inert only because
  no UPDATE policy existed. (3) `profiles` handed every signed-in user the
  whole row including `banned`, an oracle for who has been sanctioned.
  RATE LIMITS: `rate_limits` (definer-only, like banned_terms) +
  `consume_rate_limit(bucket, limit, window_seconds)`. Enforced by BEFORE
  INSERT triggers on messages / title_comments / conversations rather than by
  re-issuing the RPCs — a trigger cannot drift from a body it does not live
  in. `'system'` messages and non-DM conversations are excluded, or leaving a
  chat and creating a group could hit a ceiling. `tmdb-search` calls the same
  RPC with the CALLER's JWT (120/min) and FAILS OPEN: a limiter that takes
  browsing down when it breaks is worse than the abuse it prevents.
- `supabase/migrations/` — schema + RLS as code (grants included — do not
  rely on platform default privileges). `powershell -File
  scripts\check-grants.ps1` lints migration TEXT for the GRANTS LAW (neither
  test suite can catch a missing `anon` revoke); migrations at or before
  20260725120000 are grandfathered.

## Current state

**2026-12-24: the House Lights redesign** is on branch `redesign-1.2`, off
`release-1.1`, as version 1.2.0. Every screen was rebuilt; the five tabs, a
page per night and the three features above came with it.

- Hosted is ready for it: `20261223120000_lines_and_guesses.sql` and
  `20261224090000_put_messages_back.sql` went up on 2026-12-24 and the anon
  probe passed (every function in them and both new tables answer 401), then
  `tmdb-search`, which now answers "no detail" for adult titles. Nothing older
  noticed: the first migration only adds, and the second changes two functions
  only a moderator can call.
- **Hosted is now AHEAD of `release-1.1` and `master`.** `db push` from either
  will say remote migrations are missing locally and suggest a
  `migration repair --status reverted`. Never run it: switch to this branch.
- **Build 48 (commit c1992af, version 1.2.0) is on TestFlight**, uploaded
  2026-12-24 with no errors, after `ios-launch-check` passed all four checks
  on the same commit. Its web bundle has the same hash as the one tried
  against hosted that day. It waits for the phone checks in
  `docs/TESTFLIGHT.md`, "What to check on a phone for 1.2.0". The newest build
  of the old look is 47 (1.1.0, 2026-12-14, the owner's own): the app in it is
  build 46's, only docs changed between them.
- **Mona Sans comes from Google Fonts, so the first open can paint without
  it.** The front page's headline was sized for that face alone and lost the
  ends of its lines until it arrived (in build 48; fixed on the branch after
  it, `Pitch` in `SignedOutShell.tsx`). Type set at a hand-worked size must
  measure itself, as `FitTitle` does. Try a new page with the font hosts
  blocked. Packing the font into the app needs the owner's yes (a dependency).
- `review-notes.txt` on this branch describes THIS build, not 1.1.
- `web/` still wears the old look: the landing page, its screenshots, and the
  App Store's.

**2026-10-04**

- 1.0 is live on the App Store (Apple ID 6788610092). 1.1.0 has not been
  submitted. It ships EVERYTHING since 1.0 except Live, from branch
  `release-1.1`, and `docs/RELEASE-1.1.md` is the release order:
  - Already on `master` and hosted: the mascot rebrand and sticker set,
    tokens (flag `rewards` off) and the feature-flag store, the Cloudflare
    Web Analytics CSP, and the Save Image fix.
  - Added 2026-10-03 (built on `next`, then moved into `release-1.1`):
    seasons and episodes, the redrawn share card, join requests, follows,
    round games, the sliced-potato icon, and genre rubrics. Added
    2026-10-04: Discover's Where to watch filter.
- **The iOS app uses the UIScene lifecycle, and Xcode is an exact version
  (2026-12-04).** Build 44 was the first made after Codemagic moved `latest`
  to Xcode 27.2, and it crashed at launch with nothing native changed: the
  iOS 27 SDK kills an app that has not adopted the UIScene lifecycle. Build
  45 went out on Xcode 26.6 as a stopgap (Apple refuses Xcode 26 uploads
  from April 2027, upload warning 90725). The fix proper, same day, follows
  Capacitor's 8.5 migration guide: `@capacitor/core`, `ios`, `android` and
  `cli` 8.6.3 (the four plugins did not need to move),
  `ios/App/App/SceneDelegate.swift` (Capacitor's own file), a
  `UIApplicationSceneManifest` in Info.plist with no `UISceneStoryboardFile`,
  and `configurationForConnecting` in AppDelegate. URL opens and universal
  links now arrive at SceneDelegate, which hands them to
  `SceneDelegateProxy`; that is how email sign-in links reach
  `src/lib/authLinks.ts`. AppDelegate keeps only the push-token callbacks.
  Do not put URL handling back in AppDelegate: iOS no longer calls it.
  `codemagic.yaml` names an exact Xcode (27.2) in both workflows, never
  `latest`: a toolchain change must be a commit. Build 46 (commit a7402d4)
  is the first on the new lifecycle; it uploaded clean on 2026-12-04, with
  no 90725 warning, and waits for the phone checks at the top of
  `docs/RELEASE-1.1.md`, "Checks on TestFlight". Build 45 is the fallback.
- **A green build says the app compiles. Only starting it says it starts.**
  The `ios-launch-check` workflow (`scripts/ios-launch-check.sh`) builds the
  Debug app for an iOS simulator, launches it, and fails unless it stays up,
  loads the web app, and receives a URL opened while it runs. It also prints
  the text on the simulator's screen (`scripts/ios-screen-text.swift`), so
  the build log shows the first screen without anyone opening a picture.
  Run it in Codemagic BEFORE a TestFlight build after any change under
  `ios/`, to a `@capacitor/*` version, or to an Xcode version in
  `codemagic.yaml` (raise the launch check's Xcode first, run it, then raise
  `ios-testflight`). On 2026-12-04 it failed on the old lifecycle with
  UIKit's own words ("UIScene life cycle is required for apps built with
  this SDK") and passed all four checks on the new one. Two things it taught:
  a simulator asks "Open in Mash Potato?" before handing over a custom-scheme
  URL that `simctl openurl` opened, so the script first writes the
  simulator's scheme approval (undocumented by Apple, the same preference
  Expo's tooling writes); without it the link check fails for a reason that
  has nothing to do with the app. And it costs seven to fifteen build
  minutes, most of it the simulator, which is why it is not a step of every
  TestFlight build. It cannot see a cold start from a link (app closed, link
  tapped), a push tap, or Save Image: those are phone checks. A launch crash
  straight after a clean build is the toolchain first, not the web bundle:
  `public/boot.js` turns a JavaScript failure into a "couldn't start"
  screen, never a crash.
- `master` still holds 1.1 without those additions; it deploys the website
  and the web app. The database and functions are ready for it, so it is
  fast-forwarded to `release-1.1` after the TestFlight check and before the
  review submission (App Review reads the privacy policy).
- Hosted Supabase has EVERY migration on `release-1.1`, through
  `20261203120000`. Five went up on 2026-10-03 with `tmdb-search` and
  `send-push`; the last two (`20261003150000` genre rubrics,
  `20261203120000` reveal when everyone is in) on 2026-12-04. The anon probe
  passed both times: on 2026-12-04 `reveal_session` and `following_feed`
  answered 401, `browse_open_groups` 200 and a made-up name 404. The push
  ended with the "failed to cache migrations catalog" certificate warning
  AFTER both migrations landed; `migration list --linked` is the check.
  Run every hosted command from the repo folder: from anywhere else `npx`
  fetches a newer CLI that finds no local migrations and suggests a
  `migration repair --status reverted` over the whole history, which must
  never be run. `tmdb-search` is current too: the owner deployed it from
  the repo on 2026-12-04 (the Where to watch filter and its `services` op,
  the `limit` on search, the films-only person filter, ads in a title's
  Stream list). Checked with the anon key: a search with no `limit` (what
  1.0 sends) returns 8, with `limit: 20` returns 20, and `services` answers.
  It was deployed once more the same day for the Stream list fix (one entry
  per service): the title that had listed a service twice now lists it once.
  Nothing on `release-1.1` is waiting on hosted.
- Mash Potato Live (live shows, watch parties, giveaways) is parked, dormant,
  on branch `live-shows`. It is NOT in `master` or `release-1.1` in any form:
  no code, migrations, Edge Function, packages or docs. Its three migrations
  (`20260928120000`, `20260928140000`, `20260928150000`) are dated before the
  hosted flags and tokens migrations, so before Live ships, rename them to
  timestamps after the latest hosted migration. `db push` otherwise refuses
  them, and `--include-all` would apply them out of order.
- Tokens launch (`docs/REWARDS.md`): the database and the website are done.
  What remains is shipping 1.1, then turning `rewards` on just before
  submitting for review.

**As of 2026-08-07** (history: true then, not necessarily now):

- Live on TestFlight (internal testing): repo on GitHub (alukand/mash-potato),
  Codemagic `ios-testflight` workflow builds + uploads (see `codemagic.yaml`
  + `docs/TESTFLIGHT.md`). App record Apple ID 6788610092.
- Hosted Supabase project ref: `lvmcwvhlfijvegxbqipc` (MCP config in
  `.mcp.json`) — all migrations applied (through 20260727200000
  moderation_log_target_user, verified 2026-08-07 with `migration list`;
  moderation + the anon revoke deployed 2026-07-27,
  messaging + cancel 2026-07-26, all via
  `npx supabase db push --linked`, which works here even though
  `supabase login` needs a TTY. Note db push ends with a pg-delta
  "failed to cache migrations catalog" cert error and exit 255 AFTER the
  migrations land — verify with list_migrations, do not re-run).
  Post-deploy probe passed: all 29 new/re-issued RPCs answer 401
  (`42501 permission denied`) to the anon key, with `GET /rest/v1/titles`
  → 200 and a nonexistent RPC → 404 proving the probe distinguishes
  outcomes. Advisors: 0 ERROR; the 54
  `authenticated_security_definer_function_executable` WARNs are this
  app's architecture (writes only via definer RPCs), not findings.
  `TMDB_API_KEY` set as a dashboard secret, `tmdb-search` deployed (ops: search/browse/detail/genres/person/
  discover/recommendations/providers — providers = where-to-watch, JustWatch
  data, attribution shown in the UI; v12 browse feeds also top_rated/
  now_playing/upcoming, discover filters also yearFrom/To, sortBy,
  min/maxVotes, minRating; v13 adds language — Anime = 16 + 'ja').
  `send-push` deployed + `notification_config` seeded on hosted. **PUSH IS
  LIVE** (verified 2026-07-27): all four APNs secrets hold real values,
  `PUSH_SHARED_SECRET` matches `notification_config.secret` (compared as
  sha256 digests — the Management API returns secrets hashed, which is what
  makes that check possible without printing one), and a probe got a 2xx from
  APNs for a real device while a junk token beside it was pruned. It had been
  listed as outstanding since 2026-07-12 purely because the TODO was copied
  between three files and never re-tested. `docs/PUSH.md` has the three
  no-phone checks; run them before believing push is broken.
- Dynamic rubric (M8) shipped: `rubric_categories` + jsonb `member_scores.
  scores` + `reveal_sessions.rubric` snapshots; blind-rule suites re-proven.

## Windows gotchas (this machine)

- Docker/Supabase CLI need a PATH refresh in each new shell:
  `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`
- `npx supabase functions serve` crashes (ENAMETOOLONG) — restart the stack
  instead; the built-in runtime picks up functions + `functions/.env`.
- After `supabase db reset`, the browser keeps a stale JWT — use the app's
  sign-out to recover.
- Repo must stay OUTSIDE OneDrive (Desktop is OneDrive-synced here).
