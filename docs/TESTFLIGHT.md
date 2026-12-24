# Mash Potato → TestFlight: status & steps

The app is build-ready and a cloud-CI pipeline is wired, so no Mac is required.
What's left splits into: **done in the repo**, one **hosted-backend step we do
together**, and the **Apple / Codemagic account steps** only you can do.

## Done (in the repo)
- iOS project carries the current build (all features); Codemagic re-syncs on build.
- `codemagic.yaml` — cloud macOS → build → sign → **TestFlight** (no local Mac).
- `capacitor.config.ts`: bundle id `com.mashpotato.app`, name "Mash Potato".
- Portrait-locked (`Info.plist`); `viewport-fit=cover` for safe areas.
- Branded icon source at `resources/icon.svg` (see `resources/README.md`).
- `.env.production` points at the hosted Supabase project.

## Xcode version and the launch check (2026-12-04)

`codemagic.yaml` names an exact Xcode, `27.2`, never `latest`. Build 44 is
why: Codemagic moved `latest` to Xcode 27, the build passed every step, and
the app crashed the moment it was opened, because the iOS 27 SDK will not
launch an app without the UIScene lifecycle. The app has that lifecycle now
(`ios/App/App/SceneDelegate.swift`, the scene manifest in `Info.plist`,
Capacitor 8.6.3). Build 45 was the stopgap on Xcode 26.6, which Apple stops
accepting in April 2027.

There is a second workflow, **Mash Potato — iOS launch check (simulator)**.
It builds the app for a simulator, starts it, and fails unless it stays
running, loads the web app and receives an opened link. It uploads nothing,
and its log prints the text on the simulator's screen. Run it before a
TestFlight build whenever something under `ios/`, a `@capacitor/*` version
or the Xcode version has changed. It takes seven to fifteen minutes. What it
cannot check, and a phone must: opening an email sign-in link while the app
is closed, tapping a push notification, Save Image.

## Release versions (2026-09-08)

The next iOS release is **1.1.0**, set as `MARKETING_VERSION` in both Debug and
Release in `ios/App/App.xcodeproj/project.pbxproj`. On branch `redesign-1.2` it is
**1.2.0** (2026-12-24), so a build of the redesign is never taken for a 1.1.0 one
such as build 46. `Info.plist` reads that value
through `CFBundleShortVersionString`. Codemagic separately sets the build number
(`CFBundleVersion`) from `BUILD_NUMBER`; increasing that number does not increase
the app's release version.

Apple rejected the post-1.0 upload with error 90062 because 1.0 was already
approved. Before each subsequent App Store release, raise `MARKETING_VERSION`
in both configurations and commit it. Start a **new build of the latest master**
in Codemagic; retrying an older commit can package the old version again. For
App Store submission, create the matching version in App Store Connect and
select its uploaded build. TestFlight upload and App Store submission are
separate steps.

## What to check on a phone for 1.2.0, the redesign

A computer has pressed every page, a whole round with three people and the
smallest iPhone size. These are what only a phone can answer, most important
first. The build is 48; on its very first open the front page's headline may
show for a moment in a plain typeface that runs off the right edge (fixed after
that build).

- **Scrolling the scorecard never sets a score.** Start a thumb on a row and
  scroll, slowly and with a flick, then stop the page with a tap. No number may
  change. Then tap a number, and drag along a row: both must.
- The app opens on a flat teal screen that turns into the first page with no
  dark flash, and stays open.
- Drawing your line on a revealed night: the finger draws, and the page does not
  scroll under it.
- Type in a chat: the box sits right above the keyboard, and the newest message
  stays in view.
- Reveal a round with somebody else in the room: both phones light up.
- Close the app, then tap a push about a round: it opens that night, not the
  group page. Do the same with an email sign-in link.
- Share a night and tap Save Image: the picture lands in Photos.

## Hosted backend — 1 step you do, then I finish
The TestFlight app talks to the **hosted** project, which needs the current
`tmdb-search` Edge Function (search / browse / detail / genres / person /
discover) plus the TMDB key as a **secret** (never in code):

1. **You:** Supabase dashboard → your project → **Edge Functions → Secrets** →
   add `TMDB_API_KEY` = your TMDB v3 key (kept locally in the gitignored
   `supabase/functions/.env`, never committed).
2. **Me:** redeploy the clean `tmdb-search` function (env-only) via MCP.

> Status (2026-07-07): the secret is set and `tmdb-search` v4 is deployed &
> verified live — this hosted step is already done.

(The `saved_titles` migration is already applied to hosted.)

## Your account steps
1. **Apple Developer Program** ($99/yr) — approval takes a few hours to a day.
2. **App Store Connect → Apps → + → New App**: iOS, name "Mash Potato", bundle
   `com.mashpotato.app`, any SKU. Note the app's numeric **Apple ID**.
3. **App Store Connect → Users and Access → Integrations → App Store Connect
   API** → generate an **App Manager** key (Key ID, Issuer ID, `.p8` download).
4. **Push to GitHub** (Codemagic's source; there's no `gh` on this machine):
   ```
   git remote add origin https://github.com/<you>/mash-potato.git
   git push -u origin master
   ```
5. **Codemagic** (codemagic.io — free macOS minutes):
   - Connect the GitHub repo.
   - Team → Integrations → App Store Connect: upload the `.p8`; name it, and put
     that name in `codemagic.yaml` → `integrations.app_store_connect`
     (replace `CHANGE_ME_ASC_KEY`).
   - Add variable group **`mashpotato_env`** with `VITE_SUPABASE_URL` +
     `VITE_SUPABASE_ANON_KEY` (values in `.env.production`).
   - Set `APP_APPLE_ID` in `codemagic.yaml` to the numeric Apple ID from step 2.
   - Run the **ios-testflight** workflow → builds, signs (automatic via the API
     key), and submits to TestFlight.
6. **TestFlight**: build appears after ~15 min → answer the export-compliance
   question (standard HTTPS → exempt) → add yourself to Internal Testing →
   install the TestFlight app → accept the invite.

## Recommended follow-ups (not blocking)
- **Self-host fonts** — `index.html` loads Google Fonts; bundle them (`@fontsource`)
  so the packaged app renders right offline. Needs a dependency, so I'll ask first.
- **Brand the icon** — rasterize `resources/icon.svg` → `icon.png` and run
  `npx @capacitor/assets generate` (see `resources/README.md`).

## User-generated content (discussion) — App Review checklist

The discussion feature triggers App Store guideline 1.2. The app already
ships the required kit; declare it when submitting:

- In App Store Connect, set the age rating questionnaire honestly:
  user-generated content + messaging/chat. Expect 13+ to 16+ (Letterboxd
  declares 16+ with the same profile — the safe choice for film talk).
- Review Notes: state that comments are filtered at post time (server
  wordlist), every comment has Report (three distinct reports auto-hide
  pending review) and Block (hides both directions), users agree to a
  zero-tolerance house-rules sheet before their first post, and reported
  content is actioned within 24 hours (remove + eject via the
  `profiles.banned` switch in the Supabase dashboard).
- Support contact is published in-app (Profile) and must also be on the
  App Store listing: support@mashpotato.app.
- Review reports in the Supabase dashboard: `comment_reports` joined to
  `title_comments`; set `removed = true` to take content down, flip
  `profiles.banned` to eject an account, extend `banned_terms` as needed.

## Account deletion (guideline 5.1.1(v)) — satisfied

Apps with account creation must offer in-app account deletion; Mash
Potato ships it under Profile → Danger zone (type-DELETE confirm →
`delete_my_account` RPC: owned groups transfer to the longest-standing
member, solo groups delete, all personal data cascades away). Nothing to
declare, but if Review asks, that's where it lives. Before shipping the
next build, also run the hosted dashboard checklist in `docs/DOMAIN.md`
(auth email templates with the 6-digit code, min password length 8,
single-confirm email change, leaked-password protection ON) — signup and
password reset emails need the code templates to be usable in-app.
