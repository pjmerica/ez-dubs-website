# NFL Redraft/In-Season pages

**Added:** 2026-10-01 · **Source repo:** `pjmerica/AI_Agent_work`

Four in-season NFL dashboards (two at first, in 2026-10), ported from the `lineup/` page in
[AI_Agent_work](https://github.com/pjmerica/AI_Agent_work). They project fantasy
points from betting markets rather than from a ranking model, and read a user's
real Sleeper leagues live in the browser.

| Page | URL | Opens on |
|---|---|---|
| Start/Sit | `dashboards/nfl-start-sit/` | the Sleeper Start/Sit tab |
| Root For/Against | `dashboards/nfl-rooting/` | the Root For/Against tab |
| Book Spread | `dashboards/nfl-book-spread/` | the Book Spread tab (2026-11-05) |
| Vegas Projections | `dashboards/nfl-projections/` | the Vegas Projections tab (2026-11-17) |

All four are in the top nav under **NFL → Redraft/In-Season**, and all four
load the same `nfl-shared/app.js` and the one `nfl-start-sit/data/`.

**Vegas Projections** is every priced QB, RB, WR and TE: each stat's consensus
line and the points those lines score in PPR, half PPR or standard. Market
lines only, so players with nothing but a touchdown price (most of the board)
are behind a checkbox rather than ranked on a season estimate. Sortable by any
column, with a position filter and a search box. A new NFL page needs
Start/Sit's Content-Security-Policy tag copied in once by hand; the port keeps
it after that (see CLAUDE.md).

## The thing to understand first

**These are four URLs serving one application.** Every page loads the same
`dashboards/nfl-shared/app.js`; each only sets which tab opens first:

```html
<script>window.LINEUP_DEFAULT_VIEW = "rooting";
        window.LINEUP_DATA_DIR = "../nfl-start-sit/data/";</script>
```

Do **not** copy `app.js` into each page directory to make them independent. That
logic — Sleeper rosters, league scoring, the projection merge — is the same for
every view, and duplicating it is how the source repo got two silent drift bugs
(a fix landed in one copy and not the other; see `tests/apps_agree.test.js`
there). A reader arriving at `nfl-rooting/` and finding no `app.js` is the
intended design, not a missing file.

The port strips the tab bar and every other view from each page, so each page
shows only its own view; the nav links them together.

## Where the data lives

`dashboards/nfl-start-sit/data/` — seven JSON files, about 950 KB:

| File | What it is |
|---|---|
| `weekly.json` | Kalshi per-game player props |
| `oddsapi.json` | multi-book props (DraftKings, FanDuel, BetMGM, Bovada, …) |
| `gamelines.json` | spreads and totals — this is what prices kickers and defenses |
| `sleeper_players.json` | trimmed Sleeper player map, plus injury status (sign-in replaces the statuses with Sleeper's live ones since 2026-12-09; this file is the fallback) |
| `clay.json`, `data.json` | season projections, read only for player positions since 2026-12-27: Mike Clay's preseason PDF (424 players) first, then Sleeper's RotoWire projections (data.json, ~520 players; FantasyPros until 2026-12-05). They used to fill in the yardage of touchdown-only players; no projection is scored now (the lines-only rule) |

The other three pages point at this same directory, so the payload is stored and
fetched once.

## Keeping the data fresh

**This is wired up and automatic.** `.github/workflows/nfl-data-pull.yml` runs
`scripts/pull_nfl_data.py`, which mirrors the seven JSON files from the source
repo's Pages site and commits them only when something actually changed.

It mirrors rather than re-running the scrapers, deliberately: The Odds API bills
per event per market, so a second pipeline would double the credit burn for
identical numbers, no `ODDS_API_KEY` has to exist in this repo at all, and both
sites cannot drift apart.

Cadence follows how the upstream data moves, which is uneven: sportsbooks do not
post most Sunday props until Thursday night, so a Wednesday pull legitimately has
a third of the slate unpriced. Once a day Monday through Wednesday, twice daily
Thursday through Sunday.

Upstream added a Tuesday 10:00 UTC props run on 2026-10-27 (AI_Agent_work
`7313c40`). Before it, nothing ran between Sunday night and Wednesday night, so
Start/Sit showed the finished week's lines for two days; the 16:00 mirror picks
the Tuesday run up. Upstream's "tell the site to mirror now" step does nothing
until its `EZDUBS_DISPATCH_TOKEN` secret exists (a fine-grained token for this
repo with Actions read/write), so until then the mirror's own schedule is the
only path.

### Two traps that were fixed here, do not reintroduce them

Both had the same symptom: an endless stream of empty auto-commits.

**The stamp file must not carry the run time.** `mirrored_at.json` records the
*upstream* `lastUpdated` values, not `datetime.now()`. An earlier version wrote
the run time, so the file differed on every run even when no data had moved, and
the workflow's "commit only if changed" check could never fire.

**`*.json` is `-text` in `.gitattributes`.** The puller decides whether to write a
file by comparing bytes. With `core.autocrlf=true` on a Windows checkout, every
committed LF file became CRLF on disk and so looked changed on every run, with the
same result.

If you touch either, re-check that a second `python scripts/pull_nfl_data.py`
reports `0 changed` and leaves `git status` clean.

Also: the commit-message week lookup is grep, not an interpreter, on purpose. It
runs *after* `git add`, so anything that can throw there would abort the step with
changes staged and nothing committed. (An inline multi-line `python -c` indented
inside a YAML block scalar is an `IndentationError` -- that version would have
labelled every commit `?`.)

### One upstream caveat (resolved 2026-10-26)

**Resolved:** the pages no longer read `dk_td.json`, the mirror no longer copies
it, and upstream no longer scrapes it on CI. The Odds API pull carries
DraftKings' anytime-TD quote for every game it covers (364 players on 10-25),
through the same expected-TD conversion, so the separate file added nothing but
a stale "DraftKings TD" book toggle and a banner note. History below.

`dk_td.json` only refreshes from a **local** run, because DraftKings blocks
GitHub Actions runners (403). It can therefore be staler than its siblings. The
page handles this -- it drops touchdown entries whose game is not on the current
board, and the coverage banner says when the whole file has aged out -- but the
mirror inherits whatever the source repo last committed.

**Updated 2026-10-10:** this no longer costs the board the stat. The Odds
API also carries `player_anytime_td` and runs fine on CI, so touchdown prices
now refresh unattended and DraftKings is preferred only when it has been run
locally. Both sources arrive as an expected touchdown count, not P(scores at
least one), through the same conversion.

## What the port changed in this repo

### The nav gained a second level

```
before                      after
Best Ball (NFL) ▾           NFL ▾
  Price Differences           Best Ball ▸
  History Risers/Fallers        Price Differences
                                History Risers/Fallers
                              Redraft/In-Season ▸
                                Start/Sit
                                Root For/Against
```

The nav is **copy-pasted into every HTML page** in this repo rather than
templated, and it was single-level. The port added a `.nav-dd-sub` rule set and
the matching markup to all eight pages. The existing rules were not touched, so
the Prediction Markets dropdown behaves exactly as before.

On screens under 760px the submenu cannot fly out sideways, so it renders
indented in place instead.

**Since 2026-10-19 that CSS lives in `assets/site.css`**, not in each page: the
reset, the nav, the phone menu and the `.nav-dd-sub` submenu rules. Each page
links it immediately before its own `<style>`. The port copies that link along
with the donor page's styles, and no longer pastes the submenu CSS into pages
that link the shared file.

Changing the nav means editing every page. `scripts/` in the source repo has
`port_lineup_to_ezdubs.py`, which does it idempotently — re-running it refreshes
the nav on every page rather than duplicating it.

### Files added

```
dashboards/nfl-shared/app.js        the application (one copy)
dashboards/nfl-shared/style.css     its styles
dashboards/nfl-start-sit/index.html + data/
dashboards/nfl-rooting/index.html
```

`nfl-shared/` holds no page of its own; it exists so the two pages cannot drift.

### Each page's head, heading and subtitle come from the port script

The port rebuilds both pages from `lineup/index.html` every run, so the
per-page text lives in the `PAGES` dict in `port_lineup_to_ezdubs.py`: the
`<h1>`, the subtitle, and the description used for the `<meta name="description">`
and link-preview (`og:`) tags. The favicon and preview image come from
`HEAD_TMPL` in the same file. **Edit them there, not in the destination
`index.html`** -- only `<meta http-equiv>` tags (the CSP) survive a re-port.

The `?v=` on `app.js` and `style.css` is a hash of those two files, computed
by the port, so it changes exactly when they do. (Until 2026-10-14 it was a
hand-set date that stayed at `2026-10-01-tdonly` through four changes.)

## How to re-port after an upstream change

From the source repo:

```sh
cd /path/to/AI_Agent_work
py scripts/port_lineup_to_ezdubs.py              # dry run, prints the plan
py scripts/port_lineup_to_ezdubs.py --write
```

It is idempotent: it rewrites the shared assets, both pages, and the nav on every
page. It aborts rather than shipping a page with no nav if it cannot find the
donor markup, and aborts if `app.js` no longer has the `DATA_DIR` line it needs
to rewrite — meaning the upstream page changed shape and the script needs
updating before it can be trusted.

## What the pages actually do

Worth knowing to answer questions about them:

- **Projections come from betting markets**, not rankings. A receiver's yardage
  line of 67.5 becomes 6.75 points. **Every priced stat is the line itself,
  translated to fantasy points (user's rule, 2026-12-27).** A 2026-12-26 change
  scored receiving and rushing lines at their measured average (line + 4.9 and
  + 3.2 yards, from weeks 1-15 results) and was removed the next day: the pages
  report what the markets say, not a calibration against outcomes. Don't add
  one back unasked.
- **Each league's own scoring** is read from Sleeper, so the same player scores
  differently across leagues — including D/ST, where one of these leagues pays 10
  for a shutout and another 5.
- **Kickers and defenses have no prop market anywhere**, so they are priced off
  the game line: a team's implied total is `total/2 − spread/2`, which drives the
  points-allowed buckets. Refit 2026-12-26 on 382 team-games of the lines
  archive: the score spread is 8.5 (it was 10.3), the sack, takeaway and
  rare-event rates are the season's, forced fumbles are their own stat, and
  yards allowed (142 + 8.56 per implied point, SD 72) now count in a league
  that scores them; they were ignored even in a league paying +6 to -6. On
  weeks 9-15, fit on 1-8, that league's defense error fell from 4.50 to 4.36
  points and its bias from +0.92 to +0.39.
- **Book Spread divides out each book's touchdown margin** (2026-12-26).
  BetRivers and BetOnline priced every scorer about 6% above the consensus,
  which put one of them at the top of almost every running back's row. Each
  source's touchdown numbers are divided by its median ratio to the consensus
  over the week's players (`tdMargins`, 20 players minimum), and a "Leave out
  touchdowns" box ranks on the other stats alone. On phones each row is two
  lines, with the strip the full width (dots about 24px to tap). Kalshi's
  passing-TD and receptions lines are ladder medians; the books' are expected
  counts, so Kalshi's dot uses its expected count where it gives one and
  otherwise takes the consensus for that stat (2026-12-27). The median sat
  9-12% low and made Kalshi the low end of most rows.
- **A starter whose game has kicked off holds his slot, played or not**
  (2026-12-27), as Sleeper locks it. The game lines drop a finished game, so
  a teammate with Sleeper stats is what says the team has played
  (`teamKickedOff`); a team on bye has none of the signs and its starter's
  slot stays open. An IR starter whose team had played used to leave his slot
  "open" and the page offered a swap into it.
- **What failed to load is said, not hidden** (2026-12-27). Sleeper down reads
  "could not be reached", not "no such user"; a league whose rosters or
  matchups failed is named; one missing line file, the game lines or the
  player list gets the page's one `.load-error` notice naming what is missing,
  with the views left up (both line files missing still hides them).
- **Vegas Projections on a phone** scrolls in its own box with the headings and
  the player column pinned (2026-12-26).
- **An "Only TD priced" tag** means a book priced that player's touchdown and
  nothing else, so his points are that touchdown alone (Alvin Kamara's 0.14
  expected touchdowns are 0.84 points). Until 2026-12-27 a season projection
  filled his yardage and the tag read "Only TD priced · rest projected"; the
  user dropped the fill (projections are the lines translated to points, and
  nothing else). 136 of 465 players were in that state in week 4, so the tag is
  common by design, mostly early in the week before books post yardage. A
  player with no line at all is not projected: he is left out of the lineup and
  listed under "No market projection".
- **An injury tag** next to a player is Sleeper's own status. When a player has no
  line at all, the page says whether an injury explains it — "IR (Hamstring)" is a
  different instruction from "no book has priced him yet".
  Vegas Projections carries the same tags beside the lines (2026-12-27), so a
  player ruled out with his lines still posted (Michael Mayer, Out, 6.2) does not
  read as a 6-point play. Sleeper's short codes are spelled out ("Not active",
  "Suspended", "PUP list"; `STATUS_WORDS`).
- **A game in progress is not "final"** (2026-12-27). Sleeper's stats fill in
  live, so the game state comes from Sleeper's schedule: a starter whose game is
  on reads "PLAYING, in progress", and Root For/Against keeps him, with his
  points so far.
- **Best-ball leagues** (2026-12-27): Sleeper keeps the highest scorers, so no
  slot is locked. Everyone who has played competes for the slots on his points
  (a player still playing on the larger of his points so far and his
  pre-kickoff projection), beside the projections of those still to play, and
  free agents are measured against that lineup. Before, an IR "starter" held a
  slot at zero while a bench back's 21 points were ignored. Root For/Against
  scores such a matchup as each side's best lineup of the points so far, since
  Sleeper's live score counts only whoever was last set, and lists the players
  still to finish in the best lineup.
- **A tag ending "? N books priced him"** (2026-12-03) is a sidelining status the
  sportsbooks contradict: four or more books posted a yardage, receptions or
  passing prop for this week's game, or seven his touchdown (two books of
  anything until 2026-12-26), which they do not do for a player who is ruled
  out. He is ranked rather than
  benched. Usually a status left over from last week (Kenneth Walker III read
  "Out" the night he played), or an IR player about to be activated.
- **Playoff weeks** (2026-12-27): a team with no opponent while others in its
  league are paired (out of the playoffs, or a bye) is told on Start/Sit that
  its lineup does not count (chip "no game"), and Root For/Against names the
  league. Sleeper lists a playoff week's rows with no matchup ids until the
  round before is final, so a league nobody is paired in yet is said to be not
  paired yet, never "out" (`idleReason`).
- **IDP slots** (DL, LB, DB, IDP_FLEX) say no market prices defensive players;
  the player map holds offense, kickers and team defenses only, so a league's
  defenders are listed under "Not recognised" with that reason.
- **Nothing is stored server-side.** The Sleeper username lives in
  `localStorage`; the API is public and needs no key.
- **Usability pass (2026-12-27).** Root For/Against lists each matchup under
  the combined total and names a row's leagues when there are several; its
  columns are "Proj" (in the first starting league's scoring, skill players
  included) and "Leagues". Vegas Projections says when a search matches
  players a checkbox hides, shows a number's source on a tap, and pins its
  headings up to 860px. Book Spread has a legend line, a search box shared
  with Projections (`queryMatcher`), and names every book at overlapping
  dots. Start/Sit's Kalshi checkbox counts only the lines Kalshi supplies
  (stats no book posted), free agents carry injury tags, and the signed-out
  prompt points to Vegas Projections (`a.view-link` opens the tab instead
  where the page has it). Table boxes are tab stops only while they scroll
  (`tidyTableWraps`).
