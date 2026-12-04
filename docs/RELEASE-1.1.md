# Releasing 1.1

1.1.0 is everything since 1.0, built from branch `release-1.1`. Mash Potato
Live (live shows, watch parties, giveaways) is not in it: it stays parked on
`live-shows`.

## What is in it

Already on `master` and on the hosted database since 2026-10-01:

- **The mascot rebrand** and the sticker set.
- **Tokens**, behind the `rewards` flag, which stays off until just before
  review (`docs/REWARDS.md`), and the feature-flag store that switches it.
- Cloudflare Web Analytics allowed on both sites and disclosed, and the Save
  Image fix (`NSPhotoLibraryAddUsageDescription`).

New in this build:

- **Seasons and episodes.** Rate any season or episode on its own, start a
  group round on one, and discuss it apart from the show
  (`20261001180000_tv_parts.sql` and `20261003130000_tv_parts_old_apps.sql`,
  CLAUDE.md "SEASONS AND EPISODES").
- **A bolder Reveal card** you can post or save to Photos. It still carries
  only the group's numbers (DESIGN.md "What a shared card may carry").
- **Groups that review who joins**, with an optional question for people who
  ask (`20261002120000_join_requests.sql`, CLAUDE.md "JOIN REQUESTS").
- **Following**, and ratings people choose to share with their followers
  (`20261002140000_follows.sql`, CLAUDE.md "FOLLOWS AND SHARED RATINGS").
- **Round games**: a fight over the most split category at the Reveal, and a
  vote for the best take, with badges on a group trophy shelf
  (`20261003120000_round_games.sql`, CLAUDE.md "ROUND GAMES").
- **The sliced-potato app icon** (`assets/icon/mash-potato-icon.svg`), on the
  home screen and in the browser tab. The mascot stays the logo everywhere
  else.
- **Genre rubrics.** Every genre has a standard rubric (horror adds Fear
  Factor, documentaries score Editing in place of Writing), Cinephiles can make
  their own per genre, and rounds say what genre they're scored as
  (`20261003150000_genre_rubrics.sql`, CLAUDE.md "GENRE RUBRICS").
- **Where to watch, in Discover.** Filter search, results and every shelf by
  the services you have, to stream or to rent or buy (`tmdb-search`'s
  `services` op and `streaming` filter, CLAUDE.md "WHERE TO WATCH FILTER").

## The order matters

Pushing `master` deploys the website and the web app at once (both Cloudflare
Pages projects build from it). So the database and the functions go first,
then the build and a TestFlight check, and the merge last of all, before you
submit.

1. **Database.** From the repo on branch `release-1.1`:

   ```
   npx supabase migration list --linked
   npx supabase db push --linked
   ```

   DONE: the first five went up on 2026-10-03 (`20261001180000` through
   `20261003130000`) and the last two on 2026-12-04 (`20261003150000` genre
   rubrics, `20261203120000` any member can reveal once everyone is in), with
   the anon probe below passing. The list should now show no local-only
   migration. Run it from the repo folder, never from another directory
   (there `npx` fetches a newer CLI that sees no local migrations and
   suggests a `migration repair` that must not be run). If Live's migrations
   (`20260928...`) appear, you are on the wrong branch.
   `db push` can end with a "failed to cache migrations catalog" certificate
   error and exit 255 AFTER the migrations land: check with `migration list`
   and do not run it again.

   Everything already in use keeps working against the new database: 1.0 on
   the App Store, the 1.1 builds testers have, and the web app on `master`.
   That is what `20261003130000` is for. A season or an episode has no TMDB id
   of its own, so the apps that look a title up by its TMDB id still find one
   row once people rate episodes. `20261003120000` also takes away direct
   client updates on a round's row, which no app version ever made.

   Then probe the new functions the way CLAUDE.md asks (the test suites cannot
   catch a missing `anon` revoke): an anon-key POST to
   `/rest/v1/rpc/round_game_state`, `cast_round_vote`, `group_trophies` and
   (recreated by the genre rubrics migration) `following_feed` must answer
   401, while `browse_open_groups` (the public catalogue) answers 200 and a
   made-up function name answers 404.

2. **Functions.** DONE. Both went up on 2026-10-03. `tmdb-search` changed
   again on 2026-10-04 (the Where to watch filter) and on 2026-12-04 (search
   takes a `limit`, the person filter is films only, a title's Stream list
   includes ad-supported services) and was deployed again on 2026-12-04. If it
   changes once more, deploy it from the repo folder:

   ```
   npx supabase functions deploy tmdb-search
   ```

   What 1.1 needs from them: `tmdb-search` serves the seasons list, the
   `season` op, the `services` op and the `streaming` filter; `send-push`
   learns `join_requested` and `fight_started`, and opens a reply on an
   episode at its show (it reads a column the migrations add, so it always
   goes after the database). An app that meets an older `tmdb-search` hides
   the Where to watch filter rather than failing.

3. **Build** in Codemagic from `release-1.1`: pick that branch when you start
   the build, not `master`, which has none of the above. Build only after
   step 1: this build reads the genre rubrics columns, so against a database
   without them it stops at "Could not load your setup". `MARKETING_VERSION`
   is already 1.1.0 and Codemagic numbers the build. Test it on TestFlight
   (the checks below). The build uses Xcode 27.2, named exactly in
   `codemagic.yaml`. Build 44 crashed at launch on that Xcode because the
   app had not adopted the scene lifecycle its SDK requires; it has now
   (2026-12-04), and the `ios-launch-check` workflow starts a build in a
   simulator to prove it launches. Build 46 (commit a7402d4, uploaded
   2026-12-04) is the first on the new lifecycle and the one to test. Build
   45 (Xcode 26.6, old lifecycle) is the fallback if it misbehaves on the
   phone.

4. **Merge.** Set the Effective date in `web/privacy.html` and
   `web/terms.html` to the day, fast-forward `master` to `release-1.1`, and
   push. That deploys the website (the policies gain join requests, follows
   and round games) and the web app. Do it before submitting: App Review
   reads the privacy policy.

5. **Submit.** Turn `rewards` on just before (`docs/REWARDS.md`), so the
   reviewer sees tokens working. `review-notes.txt` is the App Review note,
   and "What's New" is below.

## Checks on TestFlight

- The app opens and stays open (build 44 did not).
- Email links still open the app. The native side of link handling changed
  with the scene lifecycle, and the simulator check only covers a link that
  arrives while the app is running. Close the app completely, ask for a
  sign-in link, and tap it in Mail: the app opens and signs you in. Repeat
  with the app left open in the background. If a link fails, the 6-digit
  code in the same email still works; note it and keep build 45.
- Tap a push notification while the app is closed: it opens the app on the
  right screen.
- The home-screen icon is the sliced potato.
- As a Cinephile, rate a horror film solo: "Your first Horror rating" asks
  once, and "Make my Horror rubric" changes the card at once. A documentary
  card scores Editing, not Writing.
- Start a round on a horror film: the receipt and the card say "Scored as
  Horror", and a member without a Horror rubric is asked, with the note that
  theirs counts from the next Horror round.
- A show page lists its seasons; a season lists its episodes; rating an
  episode creates a "Show S2E3" title, and the show's own page stays
  separate.
- In Discover, open Filters and pick a service under Where to watch: the line
  under Filters names it, every shelf narrows to it (no "In theaters now"),
  and a search finds only titles on it. Rent or buy offers only the stores.
- In a group set to "I approve each one", a request reaches the owner (push
  and the "Asking to join" card) and approving adds the member.
- Following someone who shares shows their ratings under "Recently rated by
  people you follow" on Home.
- Share a Reveal and tap Save Image: the card lands in Photos (the first
  time, iOS asks for permission to add photos).
- In a group of three, reveal a round where two people are 3+ points apart on
  one category: both get a "Fight!" push, each makes a case, the third person
  judges, and the winner lands on the trophy shelf.
- Switch a group's Best take to Blind: the next round's scorecard asks for a
  take, and the takes drop together at the reveal.

## For App Review

The review account's group ("Movie Night") has only rounds from before round
games, so nothing there shows a fight or a take. If you want the reviewer to
see the Report button on a take, play one round with the review account and
its second member before submitting, with Best take on.

## What's New (App Store text)

```
Rate any season or episode on its own, or score one with your group.

Round games: when your group splits on a category, the top and bottom
scorers each make their case and everyone else picks the winner. Turn on
Best take and the group votes for the sharpest take of the night. Wins
collect as badges on your group's trophy shelf.

Earn tokens: claim one a day, rate with your group, and write reviews.

Share a bolder Reveal card, or save it to Photos.

Searchable groups can ask a question and approve who joins.

Follow friends and see the ratings they choose to share.

Every genre gets its own rubric: horror nights add Fear Factor, documentaries
score Editing, and Cinephiles can make their own for any genre.

Find what's on your services: filter Discover by where you stream, rent or
buy.

And a new look: meet the potato.
```
