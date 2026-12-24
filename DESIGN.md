# Mash Potato — DESIGN.md

last-verified: 2026-12-24
register: product (mobile app UI; design serves the task)

The audience scene: a friend group on their couches, phones in hand, scoring a
movie blind and waiting for the Reveal to drop.

## House Lights (the look, chosen by the owner 2026-12-23)

The film brings the colour and the app keeps quiet. The page stays dim while
you score blind, and the lights come up at the Reveal. This replaced the dark
aubergine look with gold, teal and coral, hairline cards, pills and mono
micro-labels, which the owner called vibecoded.

1. **One film, two grounds.** Every page takes one hue from one poster. Lights
   DOWN is that hue dim, with light words. Lights UP is the same hue at full,
   with ink words. Nothing else on the page is coloured except people, groups,
   posters and the mascot.
2. **Up means revealed.** A lit ground is only ever a revealed night, or a block
   that quotes one (last night on Home, a row in the log). Blind, browsing,
   chat and settings are dim. If it is lit, somebody has seen the scores.
3. **Every score is a band of light**, as long as the number. Tap or drag
   anywhere on the row.
4. **Dark means split.** On a lit page the only dark shapes are where someone
   broke away.
5. **A number with a face is a person** (medium weight). **A number alone is
   Mashed** (black weight), and it always has the word Mashed beside it.
6. **Bands, not cards.** Flat, square, edge to edge, one colour each. No
   borders, no shadows, no gradients, no rounded corners, no box in a box.
   People are the only circles.
7. **Light is yours.** Where your number and someone else's could be confused,
   yours is the accent and theirs is ink: the chip on a poster, a row in a chat,
   the two ends of a band. The chip stands at the poster's top left.

### Which film

- A night, its Reveal and a title page: that film.
- Home: the round that needs you, else the last night.
- Everything else (Discover, Groups, Messages, You, settings, sheets): the
  HOUSE film, the last night any of your groups was part of. The app stays the
  colour of what you watched until the next one starts.
- A list's own page: the film on top of the list.
- No film yet, no poster, or signed out: the house teal, hue 188.
- A black-and-white poster is a black-and-white page: charcoal and silver.

`lib/filmColour.ts` reads the hue (pure, tested) and `lib/ground.ts` puts it on
the page. Skin and orange grading are discounted when the hue is read, or two
films in three come out brown. The pairs around the wheel are hand-set, and a
test holds every one of the 361 palettes to its contrast floors, so a poster can
never make the app unreadable. Never write a colour by hand in a component.

## The mascot (brand mark, 2026-10-01)

Mash Potato's mark is an **angry potato**: shouting, brows down, pointing. It
argues about films the way the groups do, which is the product's whole premise.
The drawing is the brand. Do not redraw it or tidy it into a flat glyph.

- **The app icon is the sliced potato (2026-10-03), and only the app icon.**
  The iOS and Android app icons, the icons the web app and the website get
  when someone saves them to a home screen (apple-touch-icon, the manifest's
  install icons), and the browser-tab favicons. Never inside the UI. Its source
  is `assets/icon/mash-potato-icon.svg`: one lopsided potato cut into three
  slices by two parallel seams at -30 degrees, each slice displaced along the
  seam, the middle one AGAINST the outer two (that counter-motion is the mark;
  if it reads as sliding, a sign got flipped). Ink shows through all three
  gaps, so the outline simply steps where the slices pull apart. It sits on
  the July icon's dark tile, with that icon's teal and gold glows toned down
  25%; that top glow is where the brand teal lives now. The seam angle, the uneven
  cuts and the offsets are deliberate: don't "balance" them. (The angry face,
  `brand/mascot-face.webp`, was the icon from 2026-10-01; it is kept, unused.)
- **Everywhere else, the logo is the WHOLE mascot**: the sticker cut out of its
  paper, white border kept (`<Mascot>`). It is large and it stands on something:
  the launch splash (sized to match the native one, so launch reads as one
  screen), the signed-out pitch, the terms, sign-in and setup pages, a sealed
  night while you wait, the foot of a Reveal, Home with nothing on it, the
  website hero and close, the social card, and the share card's footer.
- **It points at the thing that matters.** `<Mascot flip>` turns it to point
  left. Flip it when the words it belongs to sit on its left (the signed-out
  pitch, the website hero, `og.png`). Never flip it to point away from them.
- **Decoration, not content.** `<Mascot>` is `alt=""`; the words beside it
  carry the meaning.
- **Stickers (2026-10-01): fifteen poses, three in use.** `<Sticker name>`
  bundles the whole set: shouting, cool, cheering, skeptical, grumpy,
  heart-eyes, popcorn, wink, crying, pizza, running, confused, rock-on,
  sleeping, trophy. The art comes from `brand/mascot-stickers.webp`, with a
  white die-cut rim so the dark outlines read on any ground. Each one in use
  names a feeling:
  - **popcorn**, watching: no group yet, a group with no nights, an empty list,
    nothing scored yet.
  - **shouting**, debate: a talk waiting for its first take, a chat with nothing
    in it, an empty inbox.
  - **skeptical**, doubt: a search with no matches, too few nights to say
    anything honest, a round that was called off, and the load-error screen.
- **Where stickers may go.** Only on empty, waiting or failed moments, and at
  most one per view. Never on scores, scorecards, the Reveal, or anything the
  group made. They are `alt=""`, and sized by height (80px beside a line of
  text, 112 to 144px over a headline), because the poses differ in width. A new
  use names its feeling first; if no sticker matches it, the moment doesn't
  get one.
- **The one exception: the share card (2026-10-02).** The card is the brand
  speaking OUTSIDE the app, so its mascot reacts to the night: shouting when
  the group split (spread 3 or more), skeptical when the Mashed is under 5,
  popcorn otherwise. It echoes the group's verdict; it never grades the film
  on its own. Inside the app the rule above stands.
- **It is one of the few coloured things on the page**, with people and posters.
  Don't introduce its brown or tongue-pink as UI colours.
- **Assets are generated.** The sources are `assets/icon/mash-potato-icon.svg`
  (the app icon) and `brand/mascot.webp` (the logo). `scripts/brand-assets.mjs`
  writes everything else: the iOS icon and launch images, Android launcher
  icons and splashes, the web app's favicon and install icons, the website's
  copies, and the bundled `src/assets/brand/` art. Run it with sharp installed
  temporarily (the command is in the file). `web/og.png` is laid out in
  `web/og.html`.
- **Icon rules it follows.** Every icon file is opaque and square: iOS rejects
  an alpha channel, and each platform cuts its own shape. The one exception is
  Android's legacy round icon, which is round by definition. Masks that crop
  keep the tile full bleed: the potato reaches 36% of the width from the
  centre, inside the web "maskable" 40% circle as drawn, and Android's
  adaptive foreground scales it to 80% to fit its 66dp circle.

## Tokens (`src/index.css`)

Roles, and each one changes tone with the lights. `bg-bg text-text` is right on
both grounds, so a component never asks which one it is on.

| Role | Utility | Down | Up |
|---|---|---|---|
| The page | `bg-bg` | dim | lit |
| A band under it (fields, chips, tab bar, a pressed row) | `bg-surface` | deep | step |
| A band over it (score fills, disabled buttons) | `bg-surface-2` | raise | step |
| Words, quiet words | `text-text` `text-muted` | light | ink |
| The main action, a chosen chip | `bg-accent text-on-accent` | lit, ink words | light, ink words |
| Trouble in a line of text | `text-alert` | pale apricot | dark red |

`bg-ink text-light` is for trouble and for deleting: the same on any film. The
film's raw tones (`bg-dim`, `bg-deep`, `bg-raise`, `bg-lit`, `bg-step`) are only
for a block that sets its own lights. To put a block in another film's colour,
wrap it in `<Film posterPath>`; to give a screen its film, `useGround(poster,
lights)`.

Mixed tones (`color-mix`) are written inside the one `@supports` block in
`index.css`, each with a plain tone above it for iOS 15 to 16.1. Never inline:
those phones drop the whole declaration. Fade with `opacity` instead.

`text-accent` is a large-type colour (22px and up, bold). It is under 4.5:1 on
some grounds, so it is never body text.

## Type

Mona Sans and nothing else. Its width axis does the work: narrow and black says
it, wide and medium explains it.

| Class | For |
|---|---|
| `t-film` 64/.82 black narrow | A film's title over its still. `FitTitle` sets it as large as its words allow; a name written without spaces wraps |
| `t-mash` black narrow, sized in place | The Mashed number, 80 to 276px |
| `t-h1` 44 | The page's name, the Reveal's headline |
| `t-h2` 30 | A section's name |
| `t-h3` 22 | A film in a row, a question, a sheet's title |
| `t-row` 18 bold | A row's name |
| `t-body` 17, `t-small` 15 | Sentences, and the line under a name |
| `t-num` medium | A person's score |

Sentence case. Nothing under 14px, no capitals-with-tracking labels, no mono, no
label above a heading that only repeats it. Digits are proportional. The classes
sit in a CSS layer, so a Tailwind utility beside one wins; the `mp-*` parts do
not, so a utility cannot override what a part sets.

## Parts (`src/components/ui.tsx`, `Film.tsx`)

- **`CtaButton`**: a filled band, words on the left. `main` once per screen,
  `quiet` for the other way, `danger` for what cannot be undone. Disabled, all
  three go quiet: a button you cannot press never looks like one you can. `arrow` when it
  goes somewhere, `bleed` to reach the page's edges, `size="sm"` inside a line.
- **`Action`**: a quiet action as a full-width line of words with a mark at its
  end. Three secondary actions are three of these, never a cluster of pills. The
  arrow means "this goes on from here", to a page or to a question; something
  that simply happens has no mark (`icon={null}`).
- **`SettingLine`**: one thing you can set, as a line of words with how it stands
  now, opening in place under itself. One is open at a time, and the tapped line
  stays under your thumb (`lib/holdInPlace.ts`).
- **`Ask`**: the second step of anything hard to take back. What will happen, the
  band that does it, and the way out, in the place it was asked for. A keyboard
  goes to the question when it opens and back to where it was when it closes.
- **`ScoreRows`**: the one way to score anything. **`RubricRowsEditor`**: the one
  rubric editor, where a weight is a band as long as itself. Both are bands you
  tap or drag sideways, and both sit in pages people scroll with a thumb, so a
  thumb on its way past never changes one (`hooks/useBandDrag.ts`).
- **`Problem`**: what went wrong, beside the thing, with Try again. Ink on any
  film. `text-alert` only for a few words inside a line.
- **`SectionTitle`**, **`Chip`** (44px, chosen = accent), **`Switch`**,
  **`IconButton`** (44px), **`PosterImage`**, **`BackButton`**, **`PageHead`**.
- **Lists of films are one of four things.** `PosterShelf` (a row that runs off
  the page), `PosterGrid` (three across, edge to edge, your number printed on
  the poster if there is one), `TitleRow` (poster on the page's edge, the name,
  something at the far end) and `NightRow` (the same, in the film's own light,
  because it is a revealed night). `PlaylistCard` is a list as a row. Posters
  carry no captions: a poster is a picture of its own name.
- **What repeats has one shape.** `FilmScale` is your films standing on the
  numbers you gave them; `YouTwo` is two people as the ends of a band; `WeightBands`
  is a rubric to read; `NightStrip` is a night as one lit band; `LockBand` is the
  band that sticks to the foot of a card. A person keeps one colour everywhere
  (`lib/palette.ts`), and on a lit page a face wears a thin ink ring.
- **`Who`** is faces plus a sentence ("Theo and Priya have locked.");
  **`Faces`** is the faces alone. **`BigNumber`** is a Mashed that fills the
  width it is given. **`SheetHead`** is the first line of every sheet.
- **Fields**: `fieldClass`. A dark band; a light edge while you are in it. A page
  that is about one field (a search, a name, a code) sets it large:
  `SearchBand`, or `data-size="lg"`.
- **Rows**: full bleed, 64px and up, `mp-row` for the press. Two pixels of page
  between solid rows; nothing between bare ones. Never a divider line.
- **People** are `<Avatar>` circles in bright colours; **groups** are square
  `<GroupMark>`s. LAW: never ship copyrighted character imagery (App Review
  5.2); every portrait is from the movies, not from any movie.
- **Stills**: `<Still>` prints a film's image in the page's colour with the
  lights down, and shows it as a photograph with them up.
- **Tab bar**: five words, no icons. The one you are on is bold. Unread is a
  number beside Messages.
- **Sheets**: `Sheet.tsx`, a portalled native modal dialog. Focus containment,
  inert background, Escape, deliberate backdrop tap, focus restoration and
  safe-area padding live there. A drag from inside never counts as a backdrop
  tap. No swipe-to-dismiss gesture competes with the score rows.

## Copy rules

- No em dashes in UI copy (commas, colons, semicolons, periods, parentheses).
  The `—` glyph appears only as a null-data placeholder (missing year/score).
- No middle-dot separators anywhere; separate with commas, spacing + a
  type/color shift, or a `w-px` divider element.
- Numbered labels only for true sequences (the MashMath walkthrough).
- Voice: warm, direct, second person. Empty states teach the next step.
- Motion: controls respond in 140 to 250ms, entrances take 280ms, sheets
  260/180ms. The Reveal earns the one long beat: about a second for the lights
  to come up, once per night, and 1.6s for the group's lines to draw. Coming
  back to an old night does not replay it. No idle decoration, no scroll
  choreography. Reduced motion cuts straight to the end state.

## Screen composition

Every page answers one question. What answers it is at the top, at full size;
the rest follows in the order you would ask for it, and what is asked for least
waits behind a word. A page is a stack of bands and lists on one colour, with
40px between one section and the next. Nothing sits in a box.

**The top of a page**

- **A tab**: its name in `t-h1` on the left, at most one word on the right
  (Settings, New). Groups and You have better names than "Groups" and "You":
  the group's, and yours. So those two draw their own top.
- **A pushed page**: `PageHead`. Back in the left corner, its control across
  from it, then its name.
- **A film's page** (a night, a title): Back lies on the still.

**Home: what does movie night need from me?**
The round that needs you, as the film itself: the still in its colour, the
title across the whole width, who has locked, one light band to act on. Under
it the last nights as strips in their own light, then "What are we watching
next?", then the people you follow. With no round open the last night takes the
top of the page. A refresh that fails keeps what was on screen and says so.

**A night: blind, then lit**
- *Blind*: 164px of still with your number so far, then the rows at once. A row
  is a band as long as its number; the one you touch opens to 124px and shows
  the Yardstick. Lock sticks to the bottom of the screen; tapped early, it goes
  to the first empty row. Everything optional (one sentence, a take, extras,
  what the categories mean, sitting it out, calling it off) is below the lock.
- *Locked*: the mascot, "Sealed. Now we wait for Jonah.", then the drawing. The
  card itself folds away behind "Look at my card". Any member who scored can
  bring the lights up once every card is in; going without someone is the
  host's call and asks twice.
- *Lit*: the photograph, the Mashed at 276px, the headline, the faces with
  their numbers, the dark block where somebody broke away, "Talk it out", the
  Shape, who gave what, the sentences, then the mascot and the next round.
- *Sealed for you* (they went ahead): the rows, straight away. Never a teaser.
- One status line, one Reveal control. No other member's score is ever read to
  drive a motion or a word.

**Discover: what is there to watch?**
The search field is the first thing on the page and the largest. Under it one
line of choices: All, Films, Shows, and Filters at the far end. Then no more
than five shelves of posters: what is trending, one "Because you rated", what is
in theaters, what is coming. Every other shelf is a line in **More to browse**,
a programme set in big type: tap "Horror nights" and its posters open under the
words, one at a time. Nothing loads before it is opened. Every filter that is on
is a chip under the search, and a tap takes it off. A search answers in
rows (poster, name, year, film or show), because you are looking for a name;
filters answer in the poster grid, because you are looking for a mood. Filters
live in a sheet that ends in one band saying how to see the results. Discover
comes back as you left it, signed in or out.

**A title: do we want this one?**
The film's own colour. Its still, Back on the left, "Send to a chat" on the
right, the title across the width, one line of facts (2023, drama, 1h 46m, 7.7
on TMDB). If a group of yours has revealed it, those nights come next, lit. One
light band: "Score it with Sunday Couch". Under it two quiet halves: "Score it
alone" and "Save". Saving opens your lists right there, so "Add to a playlist"
is part of saving, not another button. Then what it is about, where to watch
(what streams first; renting and buying behind a word), what everyone gave it,
the cast, and the talk. While you are scoring it alone the page is only the
card.

**The group: what are we up to?**
The group's name in `t-h1`, and it is the switcher: tap it for your other groups
and for a new one. Under it the members' faces, with "Add" at the end. Then the
round (as on Home), or the way to start one. Then **Next up**: the vote if one
is open, the shared lists, "Put it to a vote". Then **the log**: every night, one
band each in its film's light, a paint chart of what you have watched together,
and "The story so far" at its foot. Trophies and "Because you loved" close the
page. How the group scores, who can find it, its name, its members and leaving
it are all in Settings, a list of words that open in place.

**The story so far**
Sentences in big type, not tiles. "10 nights. 7.8 on average.", each as wide as
the page. What you always argue about gets the dark block, because arguing is
the point. Then the best night, the roughest, the most divided and the closest
call, each in its own light. Your taste twin and your foil are you and them at
the two ends of a band: the longer the band, the further apart you are. The
nights themselves are the log's job. No table ever ranks people.

**Messages**
Rows edge to edge: a face (a square for a group), the name, the last line, when,
and how many are waiting as a light block. Requests come first, with what they
said in full. In a thread the words are blocks of colour: yours on the right on
the raised tone, theirs on the left on the deep one beside their face. A film
sent to a chat arrives as a band in its own colour. The composer sits at the
bottom edge of the screen, where the tab bar would be; the header stays up. A
reply quotes in a tinted block, never with a stripe. The thread opens at its
newest message once and then follows only if you are already at the end.

**You**
Your face and your name at full size, and one line of what you have done. Then
how you score, as bands as long as their weights. Then your scores (posters with
your number printed on them), what you saved, your lists, your friends as faces,
your groups. Settings is a word at the top: a list of words that open in place,
in the order Account, Scoring, Privacy, Help, and leaving last. Someone else's
page is the same page with Follow under the name, how close the two of you sit
over the nights you both scored, and Block as the last line on it.

**A list**: its name, what it says about itself, and the posters, three across.
Editing is one word in the corner and then happens on the posters.

**Before you are in**: the house teal, the mascot, one sentence, one band
("Start a group"), and the films under it: everything on Discover and a title
page is open. A link to a film opens that film. Terms and age come before an
account is made. Setup is one question to a page: what you are called, what
counts for you, who you score with. The tour is a sentence at a time over the tab
it is about.

**Laws that hold on every page**

- **Back keeps your place.** A pushed page remembers where the page under it was
  scrolled. A tap on a tab starts it at the top.
- **No answer is not an empty state.** What could not be reached says so beside
  itself (`Problem`) with a way to try again. "Nothing here yet" is only said
  about an answer that came. Sections load and fail one at a time; counts stay
  hidden until they are known.
- **Management happens in place**: disclosures and two-step confirms, never a
  detour page and never a `confirm()`. The second step names what will happen.
- **Settings are a focus view.** While they are open the page behind collapses
  but stays mounted, so a live card keeps its scores and a draft its words.
- **An empty place says what goes there** and offers the way to fill it.
- **Reading is free.** Everything on Discover and a title page works signed out;
  the account is asked for at the thing that needs one.

## Rubric cadence (product law, research-backed 2026-07-12)

Weights live on the GROUP and never change per movie. Three layers, matching
how healthy group rituals set rules everywhere (fantasy leagues, Olympic
diving's published difficulty table, game-jam N/A opt-outs):

1. **Per group ("season")**: the mashed member rubrics — renegotiated at
   boundaries (new member, rubric retro), never at round time.
2. **Per genre (automatic)**: genre add-on categories resolve from TMDB
   genres via the catalog table; the group consented to the table once.
   Deliberate disables stick (configuredCategoryKeys). Animated titles
   (TMDB genre 16) swap two base categories for the round: Cinematography
   BECOMES Animation (same weight) and Acting becomes Voice Acting at
   0.85× — keys never change, so scores and history stay coherent; only
   labels and weights shift. The animation add-on only stands in when the
   group carries no Cinematography row to relabel.
3. **Per member, per card (2026-07-17)**: genre add-ons are EXTRAS — each
   member decides on their OWN scorecard whether to rate one ("Extras, if
   you want them" chips under the rows, `ExtraCategoryChips` in ui.tsx).
   A skipped extra simply isn't on that member's card: their weighted score
   is computed without its weight (never a phantom 0), the category row
   averages only its raters and wears an "(n/m)" partial marker, and the
   backfill nag only covers categories the member's own rubric carries
   (`splitRubricForMember`). Nobody decides for the table — the creator's
   old per-round opt-out chip is gone. NEVER weight sliders per movie:
   it's a studied manipulation vector that would bypass the blind moat,
   and per-event rule-setting kills group momentum.

The RubricReceipt is a PURE receipt, never a form: nothing on it can be
tapped, and it says in words which categories the film's genre added.
Scoring copy sets the intent-relative norm: "Score each part for what it's
trying to be."

**Genre rubrics (2026-10-03, the owner's call):** layer 2 grew from add-on
categories into full genre rubrics, app-wide, solo and in groups. Every genre
has a STANDARD: your usual rubric plus what the genre adds (the table is
`lib/genres.ts`: Horror adds Fear Factor 35, Comedy Humor 35, Action &
Adventure Spectacle, Fantasy & Sci-Fi Worldbuilding, Mystery & Thriller
Tension, Romance Chemistry, Music Music & Numbers; a Documentary scores
Editing in place of Writing and adds Insight; Animation relabels as before).
Documentary and Animation are formats: they change the card whatever genre
leads. Cinephiles can make their own rubric for any genre, used for their solo
ratings and in every group they're in. Which genre leads a title is TMDB's
first-listed by default, or our order: a personal setting for solo ratings,
the owner's setting for a group's rounds. The law holds:
- Rubrics are settled per genre ahead of time. A round blends its members'
  rubrics for its genre when it STARTS and freezes that in its snapshot
  ("Scored as Horror"). Nobody edits weights for one movie.
- The once-per-genre question ("Your first Horror round") counts from your
  NEXT round of that genre; solo, it applies at once, because nothing is
  frozen there. Only genres whose standard changes something ask. Normies get
  each standard automatically and are never asked.
- The lead genre's categories are now on everyone's card; a film's OTHER
  genres still offer theirs as opt-in extras (layer 3, unchanged).
- Community numbers weigh every rating on each mode's standard card for the
  title's first-listed genre. A solo rating keeps a snapshot of the card it was
  given with, so followers see the number its rater sees.

**One voice can't headline (2026-07-17):** THE REVEAL's most-united /
most-contested pick only considers categories at least TWO members rated
(`CategoryStat.raters`); a single-rater extra has range 0 by definition and
would otherwise always win "United on…". No qualifying category → no
headline block.

**Living reveals (2026-07-12):** a revealed Mashed is the score SO FAR, not a
frozen verdict. Members without a locked card (late joiners, round-sitters)
fold their scores in from the reveal panel; when the rubric grows, locked
members get a per-category backfill prompt ("The rubric grew"), and the
category joins the session snapshot append-only at the current effective
weight. Locked scores can NEVER be changed, only missing ones added — both
paths are constrained SECURITY DEFINER RPCs; direct inserts are blind-only.
Blind rounds stay fully blind: no running Mashed before the reveal, ever.

**Sealed reveals (2026-07-13):** the reveal opens PER MEMBER — you see the
group's scores only once your own card is locked (RLS-enforced), so late
scoring is genuinely blind. Sealed surfaces show a lock + "Sealed" (never a
bare dash): the night opens dim, straight on the rows, and locking them brings
the lights up; the log and Home keep the night's band dim, with the lock mark
where the Mashed would be.

**Re-rate rounds (2026-07-18):** locked scores never change, so a changed
mind gets a FRESH blind round on the same title. "Rate it again" sits on
every revealed panel (any member, any past night from the log) and the
invite sheet's CTA becomes "Rate it again with X" when the group has
mashed the title before. The new round snapshots the group's CURRENT
rubric, one blind round at a time still holds, the old night stays in the
log untouched, and the LATEST reveal is the group's current verdict:
TitleDetail marks older nights "an earlier round" and the Combined row
counts one Mashed per group. Discussion re-seals by itself while the new
round is blind (`comments_open_for_me` spans every session of the
group+title pair). Solo ratings are the editable side of the same coin:
one rating per person per title, edited in place.

**One-line takes (2026-07-17):** the blind card carries one optional
sentence — "In one sentence, what was it about?" (`member_scores.one_liner`,
140 max) — and the Reveal drops the sentences together in an "In one
sentence" strip (leaderboard order, quote rows, hidden when nobody wrote
one). Two 8s can hide opposite readings; this is where that shows. The
column rides the scorecard row, so THE ONE RULE seals it with no new
policies; late scorers pass it through `late_score_session`. Never required,
never a math input, no push/cred/reactions attached (reward-loop law).
Source idea: theme-compression from film analysis (reduce the movie to one
sentence to find what it's about) turned into a blind-then-reveal mechanic.

**Debrief seeds (2026-07-17):** "Talk it out" seeds the composer with a
category-aware ask-why prompt (DISCUSS_SEEDS in SessionPanel, keyed by
category KEY with the label interpolated so Animation / Voice Acting read
right — e.g. Pacing: "Where did it drag for you, and where did it fly?").
Generic "Defend your take…" stays as the fallback for unmapped categories.

## The Yardstick, the Shape, the Empty Chair (2026-12-23)

Three things that only work because scores are blind and the group is the point.
They came out of testing about thirty ideas against each other and against the
laws in this file.

**The Yardstick.** A 7 drifts: nobody remembers what their last 7 was. As you
move a row, your own past films stand on it at the numbers you gave them, so a
number means what it meant last time. Yours only, never the group's. It answers a
number you chose and never suggests one, and it says nothing until you have three
scores in that category.

**The Shape.** Two people can both say 7 and have watched different films: one
bored until the last act, one lost by it. After locking, you draw the film as one
line, from the opening to the credits, "Had me" at the top and "Lost me" at the
bottom. After the Reveal the lines lie over each other and one sentence says
where you parted: "Together until the ending. Then it lost Theo." The gap between
the two furthest lines is the dark shape on the page, because dark means split.
Draw yours to see theirs. An old night stops asking after a week. However many
lines there are, every face at their ends can still be touched.

**The Empty Chair.** Someone missed the night. Everyone who scored can seal one
guess about the missing card: what it will score highest, and whether it lands
above or below their own. The person who missed it sees who left an envelope,
never what is in it, and it opens when their card locks. That makes a late card
worth filling in. A chair stays empty for a week, then nobody is asked. When more
than two people missed it, you pick whose card first, from their faces: a form
for each would bury the night.

What holds for all three: your own first, then everyone else's (THE ONE RULE);
no free text; and no tallies. Nobody is ever told who guesses best, draws closest
or scores most consistently, because that is a ranking with a nicer name.

## Round games (2026-10-03)

Two games ride a group's rounds, switched by the owner in the group's
settings ("Round games"). Both open per member exactly when the scores do,
because both are part of the Reveal (THE ONE RULE, enforced server-side).

**The fight.** When a reveal splits 3+ points on its most contested category
(the headline's own pick) and has three locked cards, the highest and lowest
scorer each make ONE argument (280 characters). Arguments are sealed until
both are in, so neither side gets the rebuttal; then everyone else who played
judges for a day. Votes are sealed until the bell and anonymous for good;
once every judge has voted, the bell rings early and the result is final
(the last judge is told so before they tap). A late card can start the fight
the reveal could not, for a day. Fights are on by default; ties for a corner
go to whoever started their card first. Fighters get a push ("Fight! You and
Sam split over Pacing"); nobody else is pinged.
The fight is a dark block on the lit page, like the one above it that says who
broke away: dark is where you split. The two numbers stand at either end of it.

**Best take.** 'Blind': the take is written on the scorecard (500
characters), sealed with it, and everyone's drops at the reveal; with every
player voted, the vote closes early. 'After the reveal': takes are written
once the scores are out and the vote runs its full day (a take could still
be coming). A take with votes cannot be edited. Two takes make a contest;
ties share the win. In a takes round the take replaces the one-liner on the
card, so a card never asks for two pieces of writing.

**Words are UGC**: the wordlist, the terms sheet before the first post, a
rate limit, Report under every take and argument (three reports hide it),
blocks (a blocked writer's take disappears; a judge who blocked a fighter
watches instead of judging), and the moderation queue, labelled Take or
Fight argument.

## View state

Persist by default (localStorage, `mp.*` keys): active group
(`mp.activeGroupId`), Discover films/TV switch
(`mp.discoverMedia`), Discover's Where to watch picks (`mp.discoverStreaming`),
a blind scorecard in progress (`mp.scoreDraft.<sessionId>.<userId>`: scores,
one-liner and take, on this device only, cleared at the lock, pruned after 30
days), the house film (`mp.houseFilm`) and the hues already read off posters
(`mp.filmHues`). Ephemeral on purpose: unsaved rubric edits, open disclosures, in-flight
flags. Never stored: which tab you were on (the address says where you are, and
`/` is Home). In memory only, gone on a reload: Discover's search, filter picks,
results and loaded shelves (per account, fresh for 30 minutes), kept so Back
lands on the same page.

## Tried / rejected log

- 2026-12-23: two other whole-app directions were built as comps and passed
  over by the owner for House Lights. "Face Down": scores as printed cards on
  a tomato-red table (Rokkitt, ten marks per row); read as a board game, and a
  red page leaves no way to say something is wrong. "Crisp Packet": one flat
  loud colour per tab (Gasoek One); the Reveal carried seven strong colours at
  once and the display face closed up under 30px.
- 2026-12-23: reading the poster's most common colour rejected. It is usually a
  face: 34 of 50 posters came out orange, brown or grey.

- 2026-07-13: Fraunces (display) and Space Mono (mono) rejected — both sit on
  the fonts.md reflex-reject list (converged AI defaults), and the owner
  flagged the type system as "don't love it". Bebas-style cinematic condensed
  also rejected: "movie app → film-poster font" is the first-order category
  reflex. Landed on Bricolage Grotesque + Azeret Mono; Hanken Grotesk stays.

- 2026-07-12: PowerShell one-liner text replacement on source files corrupts
  UTF-8 (PS 5.1 ANSI default) — mangled em dashes/ellipses; restored from git.
  Use proper editor tooling only.
- 2026-07-12: "Group name · see the reveal →" sublines rejected (middle-dot
  ban + redundant affordance text); replaced with GroupMark + name.
- 2026-07-12: hover background washes on list rows removed app-wide
  (row-highlight ban); feedback moved onto row elements.

## Reward loop law (discussion, researched 2026-07-14)

Cred is PEER-GIVEN (reactions received on your group-thread comments, never
points for posting), GROUP-SCOPED, and COSMETIC: flair milestones only
(Seasoned 10, House Critic 50, Cult Classic 200 — `lib/cred.ts`), plus one
ephemeral per-thread "Top take" chip (most-reacted, 2+ reactions, recomputed
live, accumulates nowhere). Reactions are positive-only: 👍 Like, 😂 Funny,
🔥 Hot take. Disagreement's channel is the scores, not a dislike button.

DO NOT BUILD (documented failure modes: Snapstreaks, Duolingo guilt, Reddit
karma farming, Stack Overflow rep, YouTube dislike mobs): streaks of any
kind, global karma numbers or leaderboards, public dislike counts, credit
penalties, points-for-volume (one deliberate exception: tokens, below), guilt
notifications, paid restores.

**Tokens (2026-10-01): the owner's deliberate exception.** After weighing it
against this law, the owner chose to pay tokens for activity, so the system
is built to keep everything else here true:
- **Quality-weighted, not volume-weighted.** A movie night (your locked card
  in a revealed round with 2+ cards) pays the most. A solo rating pays least.
  A take pays once per film. The long-take bonus needs real writing (300+
  characters, varied words, not a copy) and 48 quiet hours. Another member's
  first reaction pays a token, so peers still grant the most valuable thing.
- **Capped and once per film**, so the Mashed score is never bought with
  careless ratings.
- **Still banned:** streak bonuses, "you missed it" pushes, public balances or
  leaderboards, penalties (only what reported content earned is clawed back,
  silently), and paid tokens. The balance is shown only to its owner.
- What a take says never changes what it earns. The public takes say so.
- Cred stays what it was: peer-given, group-scoped, and cosmetic.

Mechanics live in `supabase/migrations/20261001120000_rewards.sql`; the
runbook is `docs/REWARDS.md`.

**Trophies (2026-10-03): the owner's call.** Asked why the law bans
leaderboards, the owner wanted badges and tallies to collect inside groups.
That fits the law's own test, so it is an extension, not an exception: a
trophy is PEER-GIVEN (the group voted for it), GROUP-SCOPED (counted per
group, shown only there) and COSMETIC (nothing to spend, no tokens). The
round games' trophy shelf counts each member's best takes and fights won,
with three badge tiers per track (`lib/trophies.ts`: Quotable, Pull Quote,
Final Word; Contender, Heavyweight, Undisputed). Still banned:
- **A ranked table.** The shelf lists winners in the group's member order,
  never sorted by wins. Global or cross-group counts stay banned.
- **Trophies nobody voted for.** A forfeit wins the fight but earns nothing,
  and a draw earns nothing.
- **Counting entries.** Fights are entered by scoring at an extreme, so only
  fights WON count; a tally of fights fought would pay for exaggerated scores.

Discussion shapes: group threads are the DEBRIEF (they open with the
reveal; sealed per member while their card is open — the blind rule extends
to words); the public surface is GATED TAKES (post once you've rated,
Letterboxd shape, never a free-for-all forum — IMDb/RT precedent). The
"Talk it out" CTA on the reveal seeds the composer with the clash headline.
Compliance kit everywhere: report (3 hide), block (both ways), wordlist at
post time, ban switch, first-post house-rules sheet, support contact on the
Profile.

## Notification copy

Push notifications follow the copy rules (no em dashes, no middots, every
word earns its place) and the two-line shape: title = who did what
("Sam locked in scores"), body = what it means for you ("Dune is waiting on
the rest of Friday Film Club."). Score values NEVER appear in a notification;
the reveal happens in the app, not on the lock screen.

## Privacy model (public profiles, 2026-07-13; revised 2026-07-16)

PUBLIC BY DEFAULT, opt-out per item (the owner's call, 2026-07-14/16): a
public profile shows display name, avatar, group memberships, and personal
playlists — each group and each playlist can still be hidden with its own
toggle. Ratings, reviewed, and saved are NEVER auto-public; sharing scores
happens through the community number, never the profile. GROUP WATCHLISTS
never leave the group (structurally: they cannot be made public; an insert
trigger pins them private). Friends are your groupmates. Visibility chips
share one vocabulary: a globe is public, a lock is private.

**Follows (2026-10-02, the owner's call):** a one-way follow graph exists now,
and it changes nothing above by default. Your SOLO ratings reach anyone only
after you switch on "Show my followers what I rate", and then
only your followers, on Home ("Recently rated by people you follow") and on
your profile page. Group cards never travel. Who follows whom stays private:
you see your own counts and who you follow, nobody sees anyone else's, so
there is nothing to rank. A person's number is always the medium weight beside
their face, yours included; only a Mashed is black.

**What a shared card may carry (2026-07-25):** the group name, the title, the
MASHED score, the clash headline, and counts (`N scored`, `spread`). Never a
member name, never an individual score. Your group's number is yours to post;
your friend's 3/10 is not yours to publish, and they never agreed to it. This
is enforced by shape, not by care: `renderRevealCard` takes a
`RevealCardInput` of aggregates only, so there is no code path from a
scorecard to the image. Any future share surface must be built the same way —
never by screenshotting a DOM that has personal data in it.

**Onboarding (2026-09-09; new pages 2026-12-24):** signed-out Discover stays
open under a one-sentence pitch, with "Sign in" always in the corner. The terms
agreement precedes the single email form. Email links use PKCE and retain a
six-digit code fallback; password sign-in remains secondary.

New accounts get two real actions, persisted per account: choose a name and
save a favorite rubric, then automatically join the suggested starter group
and see a joined confirmation. Only the curated Test Group 1 is suggested.
Saving comes before joining so the favorite seeds the member's group rubric.
Skipping customization uses defaults and still joins the starter group.
Existing accounts keep their normal landing page. The tab tour remains
available under You; it no longer interrupts the first signed-in screen.

Group owners can make a group searchable in the group's Settings. Only the group
name, taste mode and member count are public. Joining is immediate for signed-in
users; private groups stay invite-only. Owner removal prevents self-rejoining.
This never changes the per-member blind Reveal boundary.

## Taste modes (Normies and Cinephiles, 2026-07-24)

Two scoring styles, one community. `profiles.taste_mode` stores neutral
values ('casual' | 'buff'); every display string lives in TASTE_MODES
(`rubricCatalog.ts`), so a rename never needs a migration. Casual is the
Normie card: Enjoyment 50, Acting 25, Writing 25 — enjoyment is deliberately
HALF the card, that's the mode's whole point. Buff is the Cinephile card:
the base-seven craft rubric at DEFAULT_WEIGHTS.

- New accounts default casual; the migration backfilled existing accounts to
  buff so nobody's card changed under them. Onboarding gained a picker slide
  where the miniature IS the choice (two mini scorecards, preselected
  Normie); Profile's "How you score" section switches anytime.
- **The mode lives in two places, and the split is the law (2026-07-24).**
  `profiles.taste_mode` is PERSONAL: your solo card, your community bucket,
  and the preselected choice when you CREATE a group. `groups.taste_mode` is
  AUTHORITATIVE for rounds. One group, one rubric.

  Why it moved: personal modes mashing inside one group INVERTED the mode
  they were supposed to express. With 1 Normie among 3 Cinephiles,
  mashRubrics averaged Enjoyment (50, counted 0 for the three) down to 12.5,
  making the Normie's heaviest category the LIGHTEST slider on their own
  card, while every Cinephile grew an `enjoyment` extras chip nobody asked
  for. Note what was NOT the problem: a Normie rating generously and pulling
  the Mashed up is DISAGREEMENT, which is the product — the Reveal exists to
  headline exactly that. The bug was rubric coherence, and a group running
  two rubrics is two definitions of "a good movie", which contradicts the
  moat.

- **Normie groups are a no-configuration surface.** Everyone carries the same
  three rows; the ★ preset and base-coverage union are skipped at seed time;
  GroupScreen hides the rubric editor and presets entirely; and the whole
  resolved rubric is core (`splitRubricForMember(..., allCore)`), so a genre
  night's Humor is a plain row rather than something to opt into. Cinephile
  groups keep the full per-member machinery, untouched. A Cinephile in a
  Normie group scores that group's three: the group's call, and the point.
  Switching a group's mode is owner-only and re-seeds every member (a DB
  trigger on the column, so no path can change the mode without re-seeding);
  the two-step confirm names the cost. Past rounds keep their snapshots.
- Every title shows BOTH crowds. `title_mode_scores` /
  `title_mode_histogram` bucket raters by their CURRENT mode and score each
  rater under their own mode's weights — your ratings follow you when you
  switch sides; "what does each crowd think" is asked at read time.
  Aggregate-only, grants-law compliant (anon executes neither).
- `seed_member_rubric` follows the GROUP's mode (casual three / base seven,
  with the ★ preset honoured in buff groups only). Suites: pgTAP 167
  (taste_modes_test 11 + group_taste_modes_test 12), twin 96 + 96b. The
  member-rubrics and user-rubrics tests pin taste_mode='buff' — they test
  the buff path; the casual path lives in the taste-mode files.

## Messaging (DMs, group chats, custom chats — 2026-07-26)

Three container kinds behind one `conversations` id, and the kind decides
where membership comes from:

- **`'group'`** — the built-in chat every Mash Potato group gets (created by
  a trigger, backfilled for existing groups). It has NO roster of its own:
  membership *is* `group_members`, so nothing syncs and leaving the group
  leaves the chat on the next statement.
- **`'dm'`** — the two uuid columns are the roster. `dm_key`, a generated
  column over the SORTED pair with a unique index, makes a second thread for
  the same two people structurally impossible.
- **`'custom'`** — an arbitrary roster in `conversation_participants`.

**One helper, and one line to defend forever.**
`is_conversation_member(uuid)` takes **no user id** — it reads `auth.uid()`
itself, exactly like `is_group_member`. Adding a `p_user_id` parameter would
turn a SECURITY DEFINER function into a membership *oracle* any signed-in
user could query about any conversation. Never add one.

**The request gate.** Strangers land `pending` and get exactly ONE message
(plus a cap of 10 pending requests per 24h); groupmates skip the gate via the
server-side `shares_group_with`. Replying IS accepting. **A decline is
invisible**: it writes a tombstone the requester cannot read, the thread
stays visible to them, and their next send fails with *the same string as
being blocked* — so neither the UI nor the error is an oracle for "they
declined you". `dm_request_declined` is sealed from `authenticated` for the
same reason. `create_group_chat`/`add_chat_participants` enforce
`can_message_directly` per invitee: that predicate is the whole
anti-harassment story, and loosening it re-opens the gate's back door.

**Blocking stops a DM but can only hide in a group chat** — both people
legitimately belong in the room. The UI must say "they can't message you"
for DMs and "you won't see their messages" for group chats, or people will
believe they are protected when they are not. `unblock_user` + `my_blocks`
finally exist (the delete policy shipped in 2026-07-14 with no client path).

**REALTIME IS THE PRIVACY BOUNDARY HERE**, not a convenience as it is for
comments — and two consequences are permanent:

- **DELETE events bypass RLS.** Postgres ships only replica-identity columns
  on delete and Realtime cannot evaluate a policy against them, so every
  subscriber to a published table receives every delete. Therefore messages
  are **soft-deleted only**, `conversation_participants` is **deliberately
  not published** (leave_chat deletes rows, which would broadcast the
  roster — roster changes ride a `'system'` message instead), and
  `REPLICA IDENTITY FULL` must never be set on `messages`.
- `messages_select_member` is what Realtime evaluates per subscriber, so it
  must be self-sufficient from the row alone. It is: everything derives from
  `conversation_id` + `sender_id`.

`search_my_messages` is deliberately **SECURITY INVOKER** so RLS stays the
single source of truth. `my_inbox` and `conversation_read_receipts` can't be
(they aggregate), which makes them the highest-risk future bug: **if
`messages_select_member` changes and their CTEs don't, previews and unread
counts will leak a blocked or removed message.** Change them together.

Suites: pgTAP 239 (messaging_test 72), twin adds 98b (12 assertions). New
guard `scripts/check-grants.ps1` lints migration TEXT for the GRANTS LAW —
neither suite can catch a missing `anon` revoke, because local `anon` has no
baseline function grant, which is exactly how an open endpoint shipped on
2026-07-25.

## Changelog

- 2026-12-24 (House Lights, the whole app): a new identity, not a tune-up. The
  owner called the old look vibecoded, saw three directions as comps and picked
  this one. Everything above "Rubric cadence" was rewritten; the product laws
  from there on were not touched. Replaced: the palette, the type, every card,
  pill, border, shadow and gradient, the score ramp, the ring, the slider thumb.
  Every screen and sheet was rebuilt on the parts listed above.
  Easier to get around: five words along the bottom, no More sheet, no icon to
  guess at. A night is a page of its own with an address, so every door to it
  opens the same place. You and a group's settings are the same list of lines.
  A title page has one main button instead of six. Discover opens on five
  shelves; the rest are words until you ask. A film link opens with no account.
  New: the Yardstick, the Shape and the Empty Chair (their own section above).
  A person can be blocked from their own page. A called-off round offers the way
  to the right film.
  The older law "a Mashed is always teal" went with the old look: a Mashed is
  always the black condensed number with its name beside it.
  Considered/rejected: tab icons (each one needed its word anyway); lighting a
  page for anything but a revealed night (light would stop meaning something);
  showing the Yardstick before a row is touched (it would suggest a number);
  letting a line be redrawn after the Reveal (everyone would drift to the
  group's); any tally of good guesses.
  Not part of this: the website and the App Store screenshots, which still wear
  the old look, and the app icon, which stays as it is. The launch screens are
  the house teal now, flat, so launch and the app's first screen are one.
  Requested vs delivered: a re-direction was asked for and a re-direction was
  built.
  Reviewed against the old version by three readers before release. The worst of
  what they found: scrolling the scorecard could set scores, a sealed night
  could wait for good on names that never loaded, the browser's Back left the
  solo card and its scores, and a first "Ask to join" or first message was
  refused with nothing to agree to. All fixed.
  Browser verify: headless at 390x844, 320x568, 768 and 1440 wide, and with
  reduced motion; every page and a whole round with three people; screenshots
  read. Not yet on a phone.

- 2026-12-04 (fresh eyes, parts 2 and 3: the rest of the app): the same pass
  carried through Discover, messages, playlists and the sheets, Profile, the
  group tools and the small screens. No token, font, colour-role or
  layout-system changes, and no new dependency.
  Discover comes back from a title as you left it (search, filters, open
  filter panel, results, loaded rows), signed in or out, and starts clean 30
  minutes after you leave it. A search shows a full page of results. A thread
  opens at its newest message and stops fighting the reader's scroll; its
  header stays up; reply quotes lost their side stripe. Profile's sections
  load and fail one at a time; Settings reads Account, Privacy, Your data,
  Help, Danger zone, with Follows directly under Privacy; the export button
  says what it does ("Copy my data as JSON"). A playlist's public switch is a
  labelled switch row and an empty list of yours points at Discover. The
  share sheet names every chat and confirms "Sent to {name}". The invite
  sheet links to a group's live round instead of a dead end. A poll with a
  tie or no votes says "No clear pick" instead of crowning the first option,
  a member reads a closed pick as one line, and a closed vote lapses after a
  week. The genre rule reads "The title's main genre" / "Our fixed order",
  and a member gets a sentence, not a switched-off control. One rule now
  holds everywhere: a load that got no answer says so, in coral, beside
  itself, with Try again; empty-state copy is only for an answer that came.
  Touch targets on the controls this pass changed are 44px.
  Considered/rejected: showing members "Could not load the vote" (a member
  with no vote sees nothing by design, and resume reloads it); deduping
  initials everywhere a title's first letter stands in for a poster (titles
  are catalogue data; names people type got `initialOf`); remembering
  Discover's search forever (a search from this morning is not where the tab
  should open tonight); keeping the reply quote's side stripe as a chat
  idiom (the ban is absolute: a tinted box with a hairline border reads as a
  quote without it).
  Requested vs delivered: same request as the entry below. Delivered for
  every remaining screen; nothing was restyled outside the locked identity.
  Browser verify: headless at 390x844: Discover search and shelves through a
  title and Back (signed in and out), a 95-message thread paged across
  timestamp ties with every message shown once, a send, Profile and its
  Settings, group Settings, the terms gate and the auth form; no console
  errors; screenshots read.

- 2026-12-04 (fresh eyes: bugs, noise, an easier Reveal): a whole-app pass
  on behaviour and copy. No token, font, colour-role or layout-system
  changes, and no new dependency.
  The Reveal: any member who has locked can reveal once nobody is left to
  wait for, in one tap; the confirm is kept only for the host going without
  someone. The scorer's status section says who the round is waiting on.
  Sliders, one-liner and take survive a reload, a tab switch and a background
  refresh (device-only draft). Home's heading and card order follow what each
  round asks of you. Group and Profile Settings are focus views with a way
  out at the foot. Back returns to where you were scrolled. A chat thread
  hides the tab bar. A new group lands on its own page with Add friends open.
  Noise removed: the More sheet's marketing heading, Home's "follow people"
  paragraph, the Reveal hero caption and footer note, the formula caption
  under the weighted score, the take field's second reassurance, the group
  page's duplicate name row and repeated mash explanations, "0 of 0 locked".
  Errors moved next to the control that failed, and a failed background
  refresh no longer replaces a loaded screen.
  Considered/rejected: keeping every tab mounted under pushed views (stale
  data, and every screen would need its own refresh); a "Message" button on
  public profiles and unread-dot colours (product decisions, not polish); a
  unique index for one blind round per group (hosted data risk, the client
  re-checks instead); collapsing long episode lists; moving the genre card.
  Requested vs delivered: asked for a comb through everything, less noise,
  an easier Reveal and a facelift. Delivered across the round, the Reveal,
  the group page, the title page, discussion, Home, the app shell and the
  rubric editors; the facelift is composition and copy inside the locked
  identity, not a new look.
  Browser verify: headless walkthrough at 390x844 of a full round (draft
  kept over a reload, lock, one-tap Reveal), Back from a title to a scrolled
  Discover, a thread, group Settings and the More sheet; screenshots read.

- 2026-10-04 (where to watch filter): Discover's filter panel gained "Where to
  watch", right under Type: a Stream / Rent or buy pill pair, a line saying
  what each shows, then the region's services as chips (the genre chip with
  the provider's logo at 26px), twelve shown and "More services" for the
  rest, and the JustWatch credit under them. A line under Filters says what
  is on. With a filter on, every shelf narrows to those services, the theater
  rows drop out and "Trending" reads "New and popular". No token, font, or
  layout-system changes.
  Considered/rejected: one service list under a separate Stream / Rent toggle
  (TMDB applies rent-or-buy to the title, so "Netflix + rent" listed Netflix
  titles other stores rent); availability badges on every poster (N titles is
  N lookups).

- 2026-10-03 (genre rubrics): every genre has a standard rubric, and
  Cinephiles can make their own per genre (Profile > Genre rubrics, an editor
  sheet on the one RubricRowsEditor). A gold first-time card asks once per
  genre ("Use the standard" / "Make my Horror rubric"), on the solo card and on
  a round's scorecard. Rounds, receipts and reveals say "Scored as Horror"; the
  solo card says "Your Horror card" with an "Edit my Horror rubric" link. Which
  genre leads is a two-pill setting in Profile and in a group's "How this group
  scores". Documentaries score Editing (a new catalog category) in place of
  Writing. No token, font, or layout-system changes.
  Considered/rejected: blending every genre a film has (long cards, and no way
  to say what you're scoring under); re-weighting a running round when someone
  makes a rubric (breaks the frozen-snapshot law).

- 2026-10-03 (round games): the fight over the biggest split and the
  best-take vote ("Round games" in group settings; owner switches, everyone
  reads). The Reveal gains a coral "The fight" card (corners with avatar and
  ramp-coloured score, sealed arguments, judge buttons, verdict) and a gold
  "Best take" list (pick as best, sealed tallies, a Best take chip). Blind
  rounds ask for the take on the scorecard in place of the one-liner. The
  group page gains a Trophy shelf after the log (badge chips: gold for takes,
  coral for fights; your own next badge as a goal). A shared HouseRulesSheet
  asks for the terms before anyone's first take or argument. The reward-loop
  law gained "Trophies" (above). No token, font, or layout-system changes.
  Considered/rejected: public voters (social pressure on small groups);
  tallies of fights fought (pays for extreme scores); voice notes (text first,
  the owner's call); tokens for wins.

- 2026-10-03 (the sliced potato icon): the app icon is a new mark, a potato
  cut into three slices pulling against each other, on the July icon's dark
  tile with its glows toned down 25%. It replaces
  the angry face everywhere the face was an icon, and also takes over the
  browser-tab favicons from the logo (the owner's call: the tab matches the app
  icon, and a simple mark reads at 32px). The mascot stays the logo everywhere
  else. Every icon file is now opaque and square, including the web install
  icons, which were rounded tiles; only Android's legacy round icon keeps
  transparency. The iOS file is new (`AppIcon-sliced-potato.png`), and the old
  one stays beside it so `Contents.json` can point back.
  Considered/rejected: teal in the middle gap (the first cut). The middle
  slice moves so little that the teal showed as a thin crescent on the rim,
  read as a separate bar, and was the loudest thing in the icon; a deeper teal
  still read as a rim. All three gaps are ink now.

- 2026-10-01 (tokens): a private, capped, quality-weighted token ledger (see
  the Reward loop law). Home has a daily-token strip that disappears once
  claimed, plus a gold Tokens tile in "Your collection" that opens the ledger
  like the other tiles. More has a Tokens row. `/rewards` shows the balance,
  today's token, how to earn (from the server's own rules), and the history.
  A "+N tokens" toast says what just paid, keeps a waiting bonus apart from the
  spendable total, and is never shown for a clawback. The public-take composer
  counts toward the 300-character bonus only while the film can still pay, and
  the public takes carry the "whatever their opinion" line. Spending is
  deliberately unpromised. Off by the `rewards` flag, everything disappears.
  No token, font, or layout-system changes.
  Considered/rejected: volume tokens with no caps (farmable once tokens are
  worth money); a toast for clawbacks (a penalty notification, banned here).

- 2026-10-01 (the mascot rebrand): the angry potato replaces the potato glyph
  with the teal sparkle. The FACE is the home-screen icon only: iOS, Android
  (until now Capacitor's placeholders, adaptive background included), and the
  web app's and website's home-screen and install icons. The WHOLE mascot is
  the logo everywhere else: every `<Logo>` (eleven call sites, one component,
  sized up for a full figure), the browser-tab favicons, the launch screens,
  the in-app `Splash`, the signed-out welcome, Home's empty card, the Reveal
  share card's footer, the landing page's mark, hero and close, the info pages,
  and `og.png`. No token, font, copy, or layout-system changes. The old
  `favicon.svg` is gone. (A first pass used the face as an in-app tile too;
  the owner asked for the face to stay on the home screen.)
  Requested/delivered magnitude: a new mark and character inside the locked
  identity, not a palette or voice change.
  Later the same day, the sticker set: all fifteen poses bundled, three in use
  (popcorn, shouting, skeptical) on seven empty, waiting or failed moments.
  The error screen swapped the logo for the skeptical sticker.
  Considered/rejected: mascot overlapping the landing scorecard's corners. It
  would cover either the teal Mashed number or "Your card · locked". It stands
  on the card's top edge, in the flow, so it can never slide under the sticky
  bar.

- 2026-09-10 (product-wide interaction and personality pass): clearer Home
  and Discover hierarchy, compact collection counts, poster navigation and
  wrapped titles, proportional rubric previews, guided-setup progress and
  joined-group confirmation. Sealed scorecards collapse into a confirmation
  with an explicit review control; Home's sealed round is now actionable.
  Four sheets share native modal behavior, keyboard support, safe-area spacing,
  and short enter/exit transitions. Save and lock feedback, a moving tab
  marker, and a brief fresh-Reveal accent add personality to real actions.
  Group selection ignores stale rubric responses; ScoreRing uses unique SVG
  gradient ids and updates from its current value instead of counting from
  zero again. No new dependency, schema, privacy boundary, scoring formula,
  brand token, or font changes.
  Requested/delivered magnitude: re-voice within the locked product identity.
  Tried/rejected: continuous decorative motion and page-wide choreography;
  they distract from reading scores and make a mobile utility feel slower.

  **Animation check — app interactions**
  Register: product

  | Layer | Status | Evidence |
  |---|---|---|
  | Entrance | ✓ | `index.css`: `.mp-rise` 280ms; `Sheet.tsx` / `.mp-sheet` 260ms in, 180ms out |
  | Hover | ✓ | `.mp-cta` lift, brightness, sweep; `.mp-poster-art` lift, shadow and border, `.mp-poster-title` color |
  | State | ✓ | `BottomNav.tsx` moving `.mp-nav-marker`; `GuidedSetup.tsx` progress tracks; slider thumb feedback |
  | Idle | N/A | Product surface; skeleton shimmer runs during loading, lazy shelves start it only near the viewport |
  | Scroll | N/A | User-controlled poster scrolling and snap only, no reveal/parallax choreography |
  | Micro-reward | ✓ | `Moments.tsx` teal success mark, glow, scale and drawn check; saved bookmark fill/glow; authorized fresh Reveal particles and ring |

  Reduced motion: ✓ — `index.css` component overrides plus existing global
  guard; `Sheet.tsx` dismisses immediately, `PosterShelf.tsx` scrolls instantly,
  `ScoreRing.tsx` settles directly and observes preference changes.
  Browser verified: skipped (not requested), code-level verification only.
  Validation: production build, source lint, 144 unit tests, whitespace check,
  and LunaCraft detector on all changed markup passed (zero findings).
  DESIGN.md: updated to match the shared components and interaction rules.

- 2026-09-08 (friends and rubric discoverability): visible Add friends actions
  on Profile and Rate, a shared member picker with existing-friend suggestions,
  and a Profile library for editing, renaming, copying, and favoriting personal
  rubrics. One category editor adds touch-friendly reordering and weight shares.
  Group loading and saving explicitly distinguish presets from group weights.
  No schema, scoring, blind-read, or signed-out access changes.

- 2026-07-27 (the landing page becomes a marketing page): `web/index.html`
  rebuilt from a one-screen pitch into a six-movement page. **Register note:
  this file's `register: product` governs the APP; `web/` is BRAND register**
  and takes brand permissions (display type to 57px, a signature interaction,
  long scroll) while staying inside the locked palette and the three fonts.
  Narrative spine is Journey: the page is one movie night, agree -> rate blind
  -> Reveal -> argue.
  - **Signature element:** the Reveal is *performed by the visitor* — a
    checkbox + label flips a sealed panel into five positioned member dots,
    the teal Mashed number and the united/split headline. Pure CSS, because
    `_headers` ships `script-src 'none'`; a real `<input>` also gets keyboard
    operation for free.
  - **Imagery is drawn, not screenshotted.** Real captures would ship a dev
    database (Anime Club, E2E Film Club) and go stale on the next UI change;
    the CSS artifacts are built from these tokens so they cannot drift.
  - **Tried and rejected:** hero eyebrow chip above the H1 (banned pattern,
    detect flagged it, removed); teal box-shadow glow on the CTA (AI-tell,
    swapped for a neutral shadow); all-caps mono on 30+ character strings
    (that is body copy in costume, set in sentence case); an invisible ghost
    em-dash holding the blind Mashed slot (1.1:1 is not a design, it is dead
    ink — the grid cell already reserves the height).
  - **Deviation from detect, argued not ignored:** five `low-contrast`
    findings pair `.dot b` (muted) with the dot's fill because `b` nests
    inside `.dot`. It is positioned `top:-20px`, i.e. OUTSIDE the circle on
    the card, where the real ratio is 5.87:1. Verified numerically rather
    than waved away.

- 2026-07-27 (the app gets an address): the browser build always existed —
  Capacitor only wraps `dist/` — so the work was the three things a web app
  needs and a wrapped one does not. **URLs**, via `lib/urlState.ts`: not a
  router, a serialiser, because the view model is already a stack and browser
  history is a stack. Every screen is now linkable, refresh keeps your place,
  and Back means back. This is also what makes the share card finish its job:
  a posted image with nowhere to click was a dead end. **A landing page**
  (`web/`, static, no build step, deliberately not the app bundle) at the apex
  with the app on `app.mashpotato.app`. **A social identity**: OG tags, a
  manifest, and `maximum-scale=1.0, user-scalable=no` removed from the
  viewport — blocking pinch-zoom is an accessibility failure on the web in a
  way it is not inside a native shell. Security headers ship with it
  (`public/_headers`), CSP verified in ENFORCING mode against a live session
  rather than assumed.

- 2026-07-27 (launch hardening — see `docs/SECURITY.md`): an audit of actual
  privileges on HOSTED, rather than of the migrations, found three write/read
  surfaces open and one missing ceiling. `titles` accepted an INSERT from any
  signed-in user with arbitrary `name`/`poster_path` and is globally readable
  (a route to put text in front of strangers, which is what App Store 1.2
  polices); it also had UPDATE granted on every column, inert only because no
  policy existed. `profiles` handed every signed-in user the whole row,
  including `banned` — an oracle for who has been sanctioned. And nothing put
  a ceiling on write volume. Title writes now go through `ensure_title`
  (validates shape, holds MANUAL titles to the comment wordlist); profiles
  keeps its permissive row policy but re-grants only the columns the app
  reads; and `consume_rate_limit` backs BEFORE INSERT triggers plus the TMDB
  proxy. The limiter FAILS OPEN, because a rate limiter that takes browsing
  down when it breaks is worse than the abuse it prevents. Suites: pgTAP 270,
  twin +9. Hosted advisors: 0 ERROR, and `rls_policy_always_true` is gone.

- 2026-07-25 (the group's whole run, availability, and a card you can post):
  three features drawn from a competitive read of Letterboxd and the
  group-picking category. (1) **Group history** — `lib/affinity.ts` computes
  agreement ACROSS nights: your taste twin, your foil, the category a pair
  always clashes on, and the group's recap. Third-party tools exist purely to
  compute Letterboxd compatibility, and all of them produce one blunt
  percentage because a star rating is all they have; per-CATEGORY scores on
  films watched together are the thing nobody else can copy. Every claim is
  floored — a pair needs three shared nights, a category needs two, the same
  discipline as `raters >= 2` in `mostUnitedCategory`. **No member standings
  table**, per the reward-loop law: the viewer sees their own tilt against the
  group and nobody else's. Costs nothing extra to fetch — `fetchGroupLog`
  already loaded every card and threw them away.
  (2) **Where to watch, at the decision point** — `WhereToWatchLine` on
  StartRound's picked card and on poll ballots, because "it's not on anything
  we have" is what actually kills movie night. Not on poster grids: N tiles
  would mean N calls, and a tile already leads to the title page.
  (3) **Share the Reveal** — a canvas-drawn 1080x1350 card. **Drawn, never
  screenshotted**, and that is the privacy design: the card is composed from
  an explicit `RevealCardInput` of aggregates, so member names and individual
  scores physically cannot reach the image. A preview sheet shows the real
  card before it leaves. See the privacy model below.

- 2026-07-26 (messaging, phases 2-6): the client, the message centre, share
  cards, moderation, and push. The envelope in the header carries an unread
  dot; the inbox shows requests first, then conversations by activity; threads
  render grouped bubbles, day separators, reactions, quote-replies, "Seen",
  and share cards that tap through to the title. `ShareToChatSheet` sends a
  film or playlist from TitleDetail. Moderation: block from a DM (with copy
  precise enough to be honest — a block STOPS a DM but only HIDES in a group
  chat), a **Blocked people** list with Unblock in Profile (closing a gap open
  since 2026-07-14), report-a-message, and a house-rules gate asked UP FRONT
  rather than caught from an error string. Push: `new_message` with an
  ID-only payload; the Edge Function resolves the text server-side and skips
  the sender, anyone who muted, and either side of a block. Suites: pgTAP 250
  (push_triggers 18, +4 asserting no message text and no body/preview field
  ever rides a payload).
  Closing the messaging work: **search** (Postgres FTS, debounced 300ms; hits
  REPLACE the inbox sections so "nothing matches" never reads as an empty
  inbox) and **typing indicators** — the app's first realtime that is not
  postgres_changes. Typing is broadcast on a PRIVATE channel
  `typing:<conversation_id>`, and privacy is not the topic name: two RLS
  policies on `realtime.messages` run `is_conversation_member` against the id
  parsed from `realtime.topic()`, proven both ways (a member subscribes, a
  non-member and a signed-out client both get `Unauthorized`). Keystrokes are
  never a table — a row each would be WAL traffic and dead tuples on the
  hottest path in the product. The twin stubs `realtime.messages` +
  `realtime.topic()` so the migration replays verbatim on vanilla Postgres
  and 98b can execute the predicate itself (messaging assertions 12 → 15).
- 2026-07-26 (a way out, and a defect sweep): **a mistaken round used to be a
  trap.** `reveal_sessions` has no delete policy (a client delete silently
  no-ops), both entry points are disabled while a round is blind, and the
  only exit was `reveal_session` — which needs TWO locked scorecards. So
  clearing a wrong title required two people to score a film they hadn't
  watched, or deleting the group. `cancel_session` (definer RPC, blind-only,
  owner-or-starter, hard delete with member_scores/session_rsvps cascading)
  plus a "Wrong title? Call off this round" control whose confirm counts the
  scorecards it will discard. Two limits stated in the copy and here: the
  round_started push is already sent and cannot be recalled, and cancelling
  reopens the title's discussion thread (comments_open_for_me reads session
  state) — correct, since the round never happened, but not obvious.
  Sweep from a full-app audit: **the reduced-motion guard killed duration but
  not animation-delay**, and with `fill-mode: backwards` that held the hidden
  from-state through every delay — one line repaired ~53 staggered sites
  where reduced-motion users watched blank space then a snap. Thirteen rows
  got a press background (see the amended List rows rule). **The JSON export
  could never work on iOS**: the clipboard write happened after an await, so
  it had lost user activation and threw in WKWebView every time. Confirms
  added to the two genuinely irreversible actions (Reveal, Rate it again) and
  to Close the vote; the preset "Delete?" finally got a Keep, and applying a
  preset now guards unsaved edits like its App-default sibling. Retry buttons
  on the Home and round errors (both used to blank the screen permanently).
  Real bugs fixed: the "N/M locked" counter was frozen while you were still
  scoring, reactions had no busy guard, `handleStartWinner` swallowed its own
  failure, add-a-friend could double-insert, and switching Discover's Type
  filter silently wiped every selected genre. Tap targets expanded on the
  worst offenders (onboarding dots were 6×6px). pgTAP 239 → 246.
- 2026-07-26 (messaging, phase 1 — the data layer): conversations /
  conversation_participants / conversation_state / messages /
  message_reactions / message_reports / dm_request_declines, with
  SELECT-only policies and ~24 SECURITY DEFINER RPCs carrying the
  post_comment validation ladder (signed-in → banned → terms → length →
  wordlist → scope → parent). See the law above. `delete_my_account` was
  re-issued: without an explicit custom-chat handoff a deleted user's
  participant row cascades away and leaves a conversation with ZERO
  participants — invisible to everyone and impossible to open, leave, or
  delete. Both suites green, plus the new grants lint.
- 2026-07-25 (findable settings, readable rubric, a tour that points): four
  discoverability fixes, no schema change.
  **Settings** got one home: the app header gained a right-hand slot
  (`HEADER_ACTION_ID` + the `HeaderAction` portal in ui.tsx) and both Rate and
  Profile render the same LABELLED `SettingsButton` into it. The Rate gear was
  an unlabelled 14px cog pinned to the end of the scrolling group-chip strip,
  where it read as one more chip, and it opened a panel ~1000px down the page;
  the cluster now sits directly under the header (flex `order`, same DOM).
  Profile had no settings control at all: How you score, Account, Your data,
  Sign out and Danger zone now live behind its gear, content stays in flow.
  The Members cog is "Manage", not a second "Settings". New shared recipes:
  `IconButton`, `GearIcon` (the cog path was duplicated verbatim).
  **The group log** rows always reopened that night's full Reveal, but nothing
  said so: hover-only teal never fires on iOS and a 5% poster shrink was the
  sole touch cue (absent on posterless rows). Added a chevron, a whole-row
  press state, and a "Tap any night to reopen its Reveal" caption. Sealed rows
  now read "Score to open" so a tap that lands on the scoring gate is expected.
  **The rubric editor** stopped hiding its own arithmetic: each row shows
  "you 30 → 18", the mashed card is badged Preview while your edits are
  unsaved, the copy names the divide-by-every-member rule and says only ratios
  matter, sliders got end caps, disabled rows keep their number, "Add
  categories" became rows with visible blurbs (the definition was a `title=`
  tooltip no touch device shows) and genre tags, and App-default / preset
  delete became two-step like every other destructive action here.
  **The tour** can now point at anything: steps carry a `data-tour` anchor,
  the scrim became a real spotlight (a transparent box at the measured rect
  with a 9999px shadow spread), and copy went directive. Profile gained
  "Replay the walkthrough" — `mp.toured` was write-only, so nobody could ever
  see it twice.
- 2026-07-24 (one group, one rubric): the taste mode moved onto the GROUP for
  rounds (`groups.taste_mode`, default buff so nothing changed under existing
  groups) — see the law above for the dilution bug that forced it. Group
  creation grew a mode picker (`TasteModePicker` in ui.tsx, one recipe shared
  with the group settings switcher); GroupScreen leads its settings cluster
  with "How this group scores" and hides the rubric editor in Normie groups;
  the invite sheet badges the mode. `splitRubricForMember` gained an `allCore`
  flag. Onboarding's pick is now HANDED to CreateGroupScreen rather than
  re-fetched (the profile write raced the fetch and preselected the stale
  mode). GRANTS LAW gotcha found by the twin: a new trigger internal needs
  `revoke ... from public, anon, authenticated` — `from public` alone leaves
  authenticated able to execute it.

- 2026-07-24 (taste modes): Normies and Cinephiles shipped (see the law
  above). New `enjoyment` catalog category (optional kind). TitleDetail's
  community card became the two-crowd grid (your crowd wears a gold "you"
  chip) with an Everyone / Normies / Cinephiles histogram filter; the solo
  card follows your mode (3 or 7 sliders). Onboarding grew the picker slide
  (TasteMock: selectable live miniatures); Profile grew "How you score".
  api.ts: fetchModeScores / fetchModeHistogram / fetchMyTasteMode /
  updateMyTasteMode replace the single-pool community fetches.
- 2026-07-18 (changed minds): re-rate rounds + editable solo ratings (see
  the "Re-rate rounds" recipe above). SessionPanel's revealed footer pairs
  "Rate it again" with "Start the next round" (guarded by the one-blind-
  round rule, works from any past night via the log, resolves genre extras
  fresh from TMDB); GroupInviteSheet detects a prior reveal
  (hasGroupRatedTitle) and swaps its CTA + reassurance copy; TitleDetail
  verdicts mark superseded nights "an earlier round" and Combined counts
  latest-per-group (two nights from one group no longer fake a second
  verdict). The solo chip now reads "Solo N · Edit" so editing is
  discoverable. Reveal headline edge: when one category wins BOTH crowns
  (all shared ranges equal — common with two members), the "United on X.
  Split over X." lie becomes "Same wavelength, every category." (range 0)
  or "Split by N, every category."
- 2026-07-18 (extras are yours to pick): genre add-ons stopped being the
  creator's call — the RubricReceipt is now a pure receipt (opt-out chips
  gone; the full resolved rubric always ships in the snapshot) and every
  scorer picks their own extras on their card via "Extras, if you want
  them" chips (ExtraCategoryChips in ui.tsx, add at 5 / remove drops the
  key). splitRubricForMember (rubricCatalog) splits the snapshot into your
  core vs extras from your member rubric rows; a skipped extra is simply
  absent — weighted score computed without its weight, category rows
  average raters only with an "(n/m)" marker, the backfill nag covers only
  categories YOUR rubric carries, and locking needs ≥1 scored category.
  THE REVEAL's united/contested headline gained a two-rater floor
  (CategoryStat.raters) so a single-voice extra can't crown "United on…".
  Blind, sealed, and open-late cards all share the same treatment.
- 2026-07-18 (sheets anchor to the viewport): mp-rise (and mp-grow-x /
  mp-pop) switched from fill-mode `both` to `backwards` — retained fills
  compute to an identity transform, which made every animated section the
  containing block for position:fixed, so overlay sheets (group invite,
  avatar picker, playlists) opened a page or two below the viewport.
  `backwards` keeps the pre-delay hidden state and releases at rest (the
  to-state equals natural style, so the release is invisible). LAW: any
  entrance animation wrapping a fixed overlay must not retain its fill.
  Push routing also scrolls to top so a notification tap visibly lands on
  the round even when already on that tab.
- 2026-07-18 (any night, anyone's color): log rows reopen THAT night's
  full reveal in the panel (SessionPanel viewSessionId + fetchSessionById,
  "An earlier night from the log" banner with Back to the latest) — which
  fixes late scoring being trapped on the newest reveal: the sealed card
  and late_score_session now reach every past round. The category dot
  plot colors every dot by member (colorForMember, your dot ringed) and
  the old you/others legend became a per-member name legend + group-mean
  marker. The reveal hero (poster/title) taps through to the title page.
- 2026-07-18 (onboarding): slides rebuilt as live product miniatures
  (see Onboarding recipe above) + the first-run tab tour (FirstRunTour,
  BottomNav highlight prop, mp.toured). New keyframes mp-grow-x, mp-pop,
  mp-tour-pulse in index.css, all under the reduced-motion kill.
- 2026-07-17 (anime + group votes): "Anime" joined Discover — not a TMDB
  genre, so it's the Animation+Japanese recipe (tmdb-search v13 discover
  filter `language` → with_original_language): Anime films / Anime series
  shelf rows plus a synthetic Anime chip in the filter panel (negative id,
  expands to 16 + 'ja'). Groups got "What's next?" votes: the owner lines
  up 2-5 titles (group-watchlist quick-picks + dual search), members cast
  one switchable vote with a live tally (realtime) and voter avatars, the
  owner closes it (majority wins, ties break by option order) and the
  winner rolls into GroupInviteSheet to start the round. Schema:
  group_polls / poll_options / poll_votes with composite FKs so votes and
  winners can only point at options of their own poll, one open poll per
  group, RPC-only poll writes, self-only open-only ballots. Suites: pgTAP
  144 (+14 group_polls_test), twin +14 (99-poll-test). PostgREST note:
  the winner FK creates a second polls↔options path — embeds must hint
  poll_options!poll_options_poll_id_fkey.
- 2026-07-17 (tab restructure + one search + passwordless): the Group tab
  merged INTO Rate — the third tab is now the whole ritual: switcher chips,
  the round in place (SessionPanel grew the blind scoring via RoundScorer;
  the Reveal flips in place instead of bouncing to Home), StartRound
  (search + invite) when there is no round or via "Start the next round",
  the log, recs, and watchlists; the group ADMIN (rubric + members +
  manage) hides behind the gear as a settings cluster. Profile replaced
  Group as the 4th tab (header avatar button removed; back button only
  when stack-pushed). Film/TV toggles are gone everywhere: one search box
  covers both (useTmdbSearch 'both', interleaved TaggedResults), narrowing
  moved into filters (Discover panel Type chips, StartRound inline chips,
  manual entries get a tiny Film/Show pair); Discover's stack became ONE
  mixed film+TV lineup (41 rows) and lost its intro copy. Auth gained
  passwordless "Email me a sign-in code" (signInWithOtp + magic_link
  template; Google/Apple documented as a credential-gated checklist in
  docs/SOCIAL-LOGIN.md). Home became an overview: stats strip
  (groups/rated/saved), "From your list" shelf, popular-shows tail.
- 2026-07-17 (accounts + hardening): full account management shipped.
  Signup now completes with a 6-digit emailed code (fixes the hosted
  stuck-signup; Confirm email stays ON), Forgot password = code + new
  password in one step, Profile gains an Account section (change email
  via code to the new address, change password with current-password
  check) and a Danger zone (type-DELETE account deletion; owned groups
  hand off to the longest-standing member, solo groups delete, App
  Review 5.1.1(v) satisfied). Export now covers group scorecards +
  one-liners, takes, playlists, and rubric presets. Security: all
  definer functions stripped from anon, trigger internals sealed from
  authenticated (push_notify is unforgeable), search_path pinned,
  future functions get no default PUBLIC execute (grant explicitly in
  every new migration!). App only resets navigation when the signed-in
  USER changes — token refreshes no longer yank the view. Suites: pgTAP
  130 (new account_test 15), twin +15 (98-account-test). Advisors 69→27
  findings (rest intentional or dashboard-only; see docs/DOMAIN.md).
- 2026-07-17 (Discover shelf stack): Discover browses like a streaming
  home. Per-side lineups (25 film rows / 16 TV rows) mixing TMDB lists
  (trending, popular, in theaters / on the air, coming soon, top rated),
  genre rows, era rows (90s, 80s), acclaim recipes (Hidden gems with an
  aged-two-years cutoff, Acclaimed thrillers) and a personalized "Because
  you rated {title}" row seeded from your latest rating on that side. Rows
  lazy-load via a rect-check LazyShelf (no IntersectionObserver: parked
  webviews can starve it and rAF), empty rows collapse, recipes cache 10min
  in api.ts (fetchShelf). tmdb-search v12: browse feeds top_rated /
  now_playing / upcoming + discover era/acclaim filters (yearFrom/To,
  sortBy rating|newest, minVotes/maxVotes/minRating).
- 2026-07-17 (one-line takes + debrief seeds): the blind card gains an
  optional one-sentence take ("In one sentence, what was it about?",
  `member_scores.one_liner`) that drops with the scores in a Reveal strip;
  sealed by the same row RLS, carried by `late_score_session` (new defaulted
  param, drop+recreate). "Talk it out" now seeds category-aware ask-why
  prompts (relabel-safe). Both suites extended (pgTAP 115, twin 32).
- 2026-07-16 (playlists travel): the add-to-playlist sheet's create row
  gains a destination picker (Personal or any group's watchlist), and every
  playlist you can see gets "Save a copy" (to your lists or a group) —
  duplication is how lists are shared between people and groups
  (duplicatePlaylist in api.ts; existing RLS covers every path).
- 2026-07-16 (playlists default public): personal playlists now default to
  public (existing ones backfilled); the per-list toggle stays, group
  watchlists stay pinned private via an insert trigger. Suites updated
  (pgTAP friends 25, twin 10). Profile copy updated.
- 2026-07-14 (group watchlists + public default): shared watchlists on the
  Group tab (playlists.group_id: every member curates, creator or group
  owner manages, never public — check-enforced), group lists ride the
  add-to-playlist sheet with a GroupMark, PlaylistScreen shows the group
  context. Group memberships now default to PUBLIC on profiles (existing
  rows backfilled); the per-group hide toggle stays. Suites updated (pgTAP
  friends 23, twin 9).
- 2026-07-14 (avatars): profile avatars shipped. Twenty original
  movie-archetype portraits (flat two-tone SVGs, `components/avatars.tsx`)
  + the initial-circle default; picker on the Profile identity block;
  `profiles.avatar_key` (self-editable column grant), avatars ride
  public_profile, members, friends, discussion bylines, the reveal outlier,
  and the lock-progress row (locked members' faces arrive). Both suites
  extended (pgTAP 103, twin +1).
- 2026-07-14 (discussion): per-title discussion shipped. Group threads
  (the debrief; sealed per member with the blind rule, "Talk it out" on the
  reveal) + public gated takes (rate first), 👍😂🔥 reactions, Mash Cred
  flair (peer-given, group-scoped, milestones only), Top take chip, and the
  full compliance kit (report/block/filter/ban/terms/support contact).
  Research-backed (Hooked, Contagious/STEPPS, IMDb/RT graveyard, Apple 1.2);
  both RLS suites extended (pgTAP 130, twin +14).
- 2026-07-14 (invite picker + settings): "Invite" never assumes the active
  group anymore. GroupInviteSheet (bottom-sheet dialog) opens from TitleDetail
  and Rate: recently engaged groups float to the top (mp.recentGroupIds MRU,
  touched on switch and round start), the list is searchable past 4 groups,
  and picking a group shows THAT group's rubric receipt (genre opt-outs,
  live-blind-round guard) before the round starts; starting switches the app
  to that group. Group settings got discoverable: a pinned gear next to the
  switcher opens the admin corner (rename, add/remove members, leave, delete)
  and the tiny "Manage" text became a gear-labelled Settings pill.
- 2026-07-13 (clarity pass): score readouts are "N/10" everywhere via the
  shared ScoreSliderRow (ui.tsx, one recipe for all five scoring surfaces).
  CategoryLegend disclosure ("What the categories mean", catalog blurbs) on
  Rate, the Group rubric, and the solo panel. TitleDetail's group verdicts
  gain an "All your groups / Combined" row (mean of visible Mashed, 2+
  verdicts). Notification taps deep-link to the group's round (ID-only
  routing keys in the APNs payload; send-push v6). Reading-copy floor
  raised one step (11→12, 12→13; mono micro-labels untouched). First run:
  five swipeable onboarding slides (state-driven transform carousel)
  replace the forced create-group gate; the app opens group-less with
  NoGroupYet cards on Rate and Group.
- 2026-07-13 (review pass): 8-angle code review over the uncommitted work,
  10 confirmed findings fixed. Reveal quorum is now RSVP-aware (a round
  everyone else passed on reveals with one card; unanswered invites hold it
  only while the 24h window is open — server + client). SessionPanel gained
  a real loading state (no more sealed-card flash), per-session state resets,
  and seeds late/sealed sliders from your unlocked blind draft. A base-six ★
  preset now gains missing base categories on join (server union + repair
  backfill), and the rubric editor offers missing base categories.
  TitleDetail history shows the Sealed lock (was a teal dash). VisibilityChip
  extracted to ui.tsx (3 sites); colorForUser joins the palette for friend
  avatars; the reveal headline swaps faux italic for true semibold + color.
  Playlists: covers fetched with per-list server limits, updated_at moved to
  a DB trigger, playlist toggles patch state locally, Enter-key double-create
  guards. Suites: pgTAP 70, twin 28 blind-rule assertions.
- 2026-07-13 (friends + playlists): public profiles (per-group visibility
  toggles, definer RPC), playlists with per-list visibility, add-to-playlist
  sheet on TitleDetail, Friends section, PlaylistCard/PosterGrid shared
  components. Suites extended (pgTAP +14, twin +5).
- 2026-07-13 (sealed): Reveals open per member — RLS hides everyone's scores
  until your own card is locked. Seal card with blind sliders on the panel;
  lock marks in the log and Home lists. Both suites extended (pgTAP 23,
  twin 25).
- 2026-07-13: Type system re-picked (Bricolage Grotesque / Hanken Grotesk /
  Azeret Mono). Emotional Impact joins the base seven at weight 25; Humor and
  Fear Factor become HEAVY genre add-ons (35) that carry their nights. Reveal
  now needs a second locked scorecard in multi-member groups. Group switching
  stays on the Group tab, which gains a "Because you loved X" rec shelf.
- 2026-07-12 (push): APNs notifications for group adds, round invites, and
  groupmate locks. Permission asked at sign-in; foreground alerts enabled
  (presentationOptions) since mid-round is when the app is open.
- 2026-07-12 (living reveals): Mashed scores stay open after the reveal —
  late scoring for members without a locked card, per-category backfill
  prompts when the rubric grows, snapshot grows append-only, partial-coverage
  markers in the category breakdown. Both RLS suites extended and green.
- 2026-07-12 (later): Rubric-cadence decision shipped after 3-track market
  research (fixed group rubric wins on psychology, friction, and integrity;
  per-movie weights rejected). Added RubricReceipt (creation + blind card),
  binary genre add-on opt-outs, intent-relative scoring copy; fixed the
  disabled-by-everyone genre re-add bug via configuredCategoryKeys.
- 2026-07-12: Enhance pass (lunacraft). Extracted `ui.tsx` primitives
  (fieldClass, CtaButton, GroupMark); group management shipped (rename,
  remove member, leave, delete — all RLS-backed, no schema changes); profile
  display-name edit + JSON export; Group tab reordered (round → log → rubric
  → members/manage), sign-out consolidated to Profile; score-anchor words on
  sliders; group log memory strip (avg + best); middle-dot and em-dash copy
  sweeps; tab + Discover media persistence. Market research (Letterboxd/IMDb/
  RT/Trakt/TV Time/Beli) drove: scale anchors, export-your-data, group-memory
  stats, no streaks/no invite-gating confirmed.
