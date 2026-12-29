# Notes for Claude

Context for future Claude sessions in this repo. Read `README.md` first for the big picture; this file covers things that are easy to get wrong.

## What this is

`ez-dubs-website` — personal site (brand: **EZ Dubs Analytics**) published via GitHub Pages at https://pjmerica.github.io/ez-dubs-website/ and the custom domain https://ezdubsanalytics.com/. Pages under the shared top nav:

- **Best Ball Price Differences** at `dashboards/best-ball-prices/`. Compares DK vs UD ADP. Frozen at 2026-09-04 as of that season's close (see "Best Ball is frozen" below). Two tabs: Table view and Chart view. Source picker was removed when only DK+UD remained — DK is always the left column, UD the right.
- **Best Ball History Risers/Fallers** at `dashboards/best-ball-history/`. Movers over a chosen lookback window, from `history.json` (a one-time build of the DK+UD history CSVs). Also frozen at 2026-09-04.
- **Today's Arbitrage Picks** at `dashboards/prediction-arbitrage/`. Password-gated. Shows a small free preview card above the gate for locked visitors.
- **Arb Calculator** at `dashboards/arb-calculator/`. Free tool. Accepts URL params (`?labelA=Kalshi&labelB=Polymarket&ayes=0.42&bno=0.55&...`) so the pred-mkt cards can hand off a prefilled setup.
- **Contact** at `/contact.html`. Formspree form.
- **Blog** — external link to Substack (`https://substack.com/@ezdubsanalytics`).
- **Politics > Forecast Map / Race by Race** at `dashboards/politics-map/` and `dashboards/politics-forecast/`. The user's election forecast, generated from polling-agg-2026 (see "Politics pages" below).
- **Politics > Next Races** at `dashboards/politics-upcoming/` (2026-12-27). The races coming up, with Kalshi and Polymarket odds and the public polls, refreshed daily (see "Next Races" below).


## Politics pages (2026-10-31)

The user's 2026 election forecast, under a **Politics** menu in the nav. The
user named it **"The EZ Dub Election Forecast"** (their wording, "EZ Dub"
without the s; it is the H1 on both pages, `TITLE` in the script). The model,
its data and the original pages live in **`pjmerica/polling-agg-2026`** (local
checkout: `Documents/Polling Agg/Polling agg and Prediction markets`), which
publishes them on its own Pages site; the user gave permission to edit that repo.

- **Both pages are generated. Do not hand-edit them.** `scripts/pull_politics.py`
  fetches upstream's published `map.html` and `predictions.html` and rebuilds
  `politics-map/index.html` and `politics-forecast/index.html` on every run:
  upstream's markup and inline script verbatim, upstream's own header dropped,
  the site nav and footer lifted from the arb calculator (as the NFL port does),
  upstream's CSS re-themed plus the overrides in `scripts/politics/*.css`. The
  look is changed in those CSS files and the colour tables in the script, then
  re-run. Upstream is under active development (several map changes a day), and
  rebuilding is what keeps the site's copy from drifting.
- **Colours in upstream's script** are swapped by `JS_HEX` (map shades to
  newsprint blues/reds), `PCOL_NEW` (party colours dark enough for text on
  paper), `INK_FN` (white-or-ink text by real WCAG contrast) and `PILL_NEW` (the
  map's rating pills are ink text beside a swatch: some continuous mid shades
  give neither white nor ink 4.5:1, which axe caught). A new hex upstream is
  reported in the run log and shows in upstream's colour until it is added.
- **It fails safe.** If upstream changes shape (an element id gone, the inline
  script missing, a required substitution not matching, a link to an upstream
  page the site doesn't have), that page is NOT rebuilt, the last good one stays
  live and the run goes red. The data files still update.
- **Data:** `dashboards/politics-data/` holds the four files the pages load
  (`forecast_data.js` ~2 MB, `data.js`, two map-shape files), byte for byte.
  They are `-text` in `.gitattributes`: upstream's carry CRLF, and the `*.js eol=lf`
  rule made every run look changed. Each page loads them with a content-hash
  `?v=`, so a data change rebuilds the page too and Pages' 10-minute cache cannot
  pair a new page with old data. A data file that fails to load shows the site's
  one `.load-error` notice (built into the page shell by the script).
- **Schedule: off since 2026-11-13.** `.github/workflows/politics-pull.yml` ran
  every two hours at :20 through the election (upstream refreshes markets every
  two hours and re-runs the model after its twice-daily poll refresh). After the
  lock each run only logged "nothing to do", so its `schedule:` block is
  commented out, like the ADP cron's; `workflow_dispatch` remains. For a future
  election, move or remove `LOCK_AT` first, then uncomment it. The politics
  pages still link `site.css?v=box-score-5`, the tag they were last built with;
  that is harmless (see "The look").
- **The forecast is locked at 6 p.m. Eastern on Election Day (user, 2026-11-03).**
  `LOCK_AT` in `pull_politics.py` (23:00 UTC Nov. 3): after it the script logs
  and writes nothing, so the pages, the four data files and `summary.json` are
  the final forecast. Upstream keeps updating its own pages; the site does not
  follow. The last copy came from a `politics-pull.yml` dispatch with
  `wait_until=2026-11-03T22:58:00Z` (the input sleeps before the checkout, in a
  concurrency group of its own). Both politics pages (`.pol-lock`, built into
  the page shell) said "locks at 6 p.m." and switched to "Locked at 6 p.m. ...
  final numbers" in the browser at that moment (the home page did too, until
  its election box became static copy on 2026-12-26).
  Don't move the lock or re-run the pull unless the user asks; a restyle after
  the lock means editing the generated pages' CSS some other way or lifting
  the lock on purpose (it would also pull post-lock data). Two copy fixes were
  made that way, by hand in both pages (2026-12-27): the `.pol-lock` line now
  carries the "Locked at 6 p.m. ..." text in the HTML (it said "locks at" until
  the data finished loading, ~5 s on a slow phone), and the map's notes no
  longer say it "updates with every model run". A re-run would revert both. The cron can be
  turned off once the user is done with the election pages.
- **Usability hand edits to both locked pages (user's call, 2026-12-27).** Made
  in the generated `index.html` files (each block is marked "Hand edits,
  2026-12-27"), not in `pull_politics.py` or `scripts/politics/*.css`, so a
  re-run of the pull would drop them too. On the map: the race card sits beside
  the map at 1100px and up (sticky, with a hint when no race is picked) and
  under it below that, instead of a fixed panel that covered New England, the
  whole map on a phone and, at z-index 120, the site's menus; a **Find a race**
  list above the map holds every race on the ballot (the small states were a
  few pixels wide on a phone, and the map takes no keyboard focus); the 1 MB
  House shapes load only when the House tab opens (`needHouse`, same `?v=`
  URL; if they fail the House view falls back to the squares with the one
  `.load-error` notice), so the load check no longer requires `US_HOUSE`; the
  four control rows are real tablists (`aria-selected`, one tab stop, arrow
  keys); on a phone the race table scrolls in its own box with its header and
  race column pinned. On Race by Race: 30 races show at a time, with "Show 30
  more" and "Show all" (all 506 made the page ~177,000px tall on a phone, now
  ~17,600); a filter, sort or search starts again at 30, and a link or a summary
  tile shows as many as it takes to reach its race (a malformed `#` link is
  ignored instead of throwing). Each card is built once and reused, and
  the search waits 150ms for a pause (each keystroke rebuilt 506 cards); a
  linked race lands below the sticky nav and filter bar (`--ctl-h`, measured
  by a ResizeObserver because the bar wraps differently once the fonts load);
  the office buttons carry `aria-pressed`, the count is a status; on a phone
  each inputs table pins its header. On both: the explainer keeps Tab inside
  it while open, its Win chance/Margin buttons carry `aria-pressed`, and it is
  a `div role="dialog"` (axe does not allow that role on `aside`; CI audits the
  pages with the explainer closed, so it never saw this).
- **The forecast map's link preview is the current map (user, 2026-11-03).** A
  link shared on Reddit showed only the EDA logo. `pull_politics.py` runs
  `scripts/render_og_card.js` (puppeteer-core + Chrome; `CHROME_BIN` in CI,
  set up in politics-pull.yml) whenever `summary.json` changes, drawing
  `scripts/politics/og_card.html` (the home page's Senate map plus the Senate
  and House odds) to `politics-data/og-map.png`, 1200x630. Only the map page
  (`og_image` in `PAGES`) points `og:image` at it, with a content-hash `?v=`
  because sites cache previews by URL; without node or Chrome the old image
  stays. From 15 minutes before the lock the card says "Final forecast,
  locked 6 p.m. ET Nov. 3".
- **Start/Sit is the home page's lead story again (user, 2026-12-26).** The
  forecast led from 2026-11-02 (a Senate map shaded Safe/Likely/Lean/Tossup,
  control odds, the closest races, all from `politics-data/summary.json`; see
  git history before 2026-12-26 for that code). The lead is now Start/Sit: a
  Sleeper username box (it saves the name under `nflprops.sleeperUser`, the key
  Start/Sit's app.js restores, and opens Start/Sit already signed in), the
  top ten running backs by rushing line, and links to the four NFL pages. The
  forecast sits in the right column as **static** final copy (headline, the
  Senate and House odds, links); the home page no longer loads `summary.json`
  or the map shapes.
- **The explainer ("What's driving this prediction", 2026-11-01)** is built
  upstream, as one block shared by both upstream pages (polling-agg HANDOFF.md
  and `tests/test_explainer_shared.py` there). It reads `FORECAST.inputs`, the
  full catalogue of the models' 75 inputs, and the forecast page lists them all
  under `#inputs`. The site only styles it (`.xp-*` in `scripts/politics/common.css`,
  `.inputs` in `forecast.css`). On phones the forecast page's filter bar does not
  stick (it would cover a quarter of the screen).
- **Mirror, don't link.** The pages can't load from upstream's Pages site
  directly: that URL names the GitHub account, which `verify_no_identity` and the
  pseudonymous brand rule out. The account URL lives only in the script
  (`scripts/` is not published).
- Not mirrored (yet): upstream's dashboard, poll explorer, primaries and
  election-night pages. Adding one means a `PAGES` entry, a theme CSS file, and
  removing its name from the stray-link check's failures.
- The NFL port (AI_Agent_work) needs no change for the new menu: it rewrites
  only the NFL dropdown on each page and copies the rest of the nav from the
  calculator, which carries Politics.


## Next Races (2026-12-27)

The user asked to track the races that are coming, and picked a page for the
upcoming elections over a calendar or a watch list. `dashboards/politics-upcoming/`
is first in the Politics menu: the 2027 races with markets open (Chicago mayor,
Wisconsin Supreme Court, Kentucky, Mississippi and Louisiana governor, the
Minnesota Senate special), each split into its contests (primaries, first round,
general), with each candidate's or party's price on Kalshi and on Polymarket
side by side and the Wikipedia polls, plus a calendar at the top.

- **The data is built upstream, in polling-agg-2026** (the user chose "built in
  polling-agg and mirrored like the forecast"): its `scripts/build_upcoming.py`
  writes `docs/upcoming.json` once a day (`upcoming-races.yml`, 11:17 UTC). The
  races are its `RACES` list: **to add a race, add it there** (each contest's
  date, Kalshi event ticker, Polymarket slug, the race's Wikipedia page) and it
  shows here after the next pull. A contest leaves the page the day after its
  date (`until` for one decided later, e.g. a runoff).
- **House and Senate specials appear by themselves**: upstream looks through
  every open Kalshi series and Polymarket event whose title says "special" and
  names a congressional district or a state's Senate seat (margin, turnout,
  "who will run" and state-legislature markets are left out), groups them by
  seat, and the page lists them under "Special elections". None had a market
  open on 2026-12-27, so that section says so.
- **The page is hand-made**, not generated (unlike the forecast pages): the
  data and its shape come from upstream, the markup is here. It builds every
  element with `textContent` and links only to kalshi.com, polymarket.com and
  en.wikipedia.org.
- **The mirror is `scripts/pull_upcoming.py`** (`politics-upcoming-pull.yml`,
  15:40 and 21:40 UTC, so a late upstream run still lands the same day). It
  copies the file byte for byte after a strict check (schema 1, prices 0 to 1,
  dates, list and name lengths, links only to those three sites, nothing naming
  the account); anything that fails is not written and the run goes red, so the
  last good copy stays live. `scripts/test_pull_upcoming.py` covers it (CI runs
  it). If upstream changes the file's shape, bump its `SCHEMA` and change the
  mirror and page together.
- **Prices are display prices, one rule for both venues**: the midpoint when the
  book is within 10 cents, else a last trade inside the book, else the midpoint
  of a book up to 30 cents wide; a longshot with only an ask is half the ask.
  Polymarket pads each event with inactive placeholder markets ("Candidate B",
  priced 50/50); they are dropped, and an empty 0/100 book shows no price.
- **Polls**: one average per Wikipedia table (one matchup), the newest poll from
  each pollster within 180 days of the table's newest, unweighted; tables under
  a "Hypothetical polling" box and generic-ballot questions are left out. Kentucky
  and Chicago had polls on 2026-12-27; the others say "No public polls yet".
- **Tested at the extremes** (the user asked): 66 upstream tests, a fuzz of
  1,000 random builds whose every output passed the site's check (it found two
  faults, fixed), and the page in Chrome with 404s, bad JSON, a wrong schema,
  hostile names and links, 120 candidates, 100 races, stale venues and specials,
  at 320 to 1366px with axe clean.

## NFL Redraft/In-Season pages (2026-10-01)

`dashboards/nfl-start-sit/`, `dashboards/nfl-rooting/`, (2026-11-05)
`dashboards/nfl-book-spread/` and (2026-11-17) `dashboards/nfl-projections/`,
ported from the `lineup/` page in `pjmerica/AI_Agent_work`. Full detail in
**`dashboards/NFL_REDRAFT.md`** -- read that before changing any of them.

**Vegas Projections** (user's request, 2026-11-17) lists every QB, RB, WR and
TE with a betting line this week: each stat's consensus line (Kalshi where no
book posted one) and the points those lines score in PPR, half PPR or
standard, by `pointsFromLines`, so a fully priced player's half-PPR number
matches Start/Sit. Market lines only: Start/Sit's season-projection fill for
touchdown-only players is dropped, and those players (277 of ~360 on a
Tuesday) are hidden behind a checkbox. The user asked for DraftKings scoring
too, then dropped it; don't add it back unasked. Positions come from an exact
projection match, then Sleeper's map, then the loose initials match
(`projPositionOf`). Since 2026-12-09 that is the pool's own order, shared by
Start/Sit, Book Spread (which now loads the map) and this page: the loose key
alone had called CJ Williams a QB and David Martin-Robinson a WR, and left 46
lined backups with no position, so none could be offered as a free agent.
`tests/positions.test.js` and `apps_agree` (upstream) cover it.

**Projections are the Vegas lines translated to fantasy points, nothing more
(user's rule, 2026-12-27).** Don't adjust a priced stat toward actual results:
a 2026-12-26 change that scored yardage lines at their measured average (line
+ 4.9 receiving, + 3.2 rushing) was removed at the user's request. Only what no
market prices is modelled: defenses and kickers (from the game line; the
defense model was refit 2026-12-26, score SD 8.5, yards allowed counted where a
league scores them) and stats a league scores that have no line (carries,
completions, interceptions, from the yardage lines). Book Spread divides out
each book's touchdown margin (from that week's lines alone, not results) and
can leave touchdowns out. Detail in NFL_REDRAFT.md.

**`data.json` is Sleeper's (RotoWire) season projections since 2026-12-05**,
not FantasyPros: FantasyPros now draws its table in the browser, and every
scrape from 10-18 on came back empty, leaving a 40-row file. Same file name and
schema, ~520 players. Since 2026-12-27 it and Clay are read for **positions
only** (exact name matches before loose ones in either file; the loose key had
Kyle Williams at RB).

**No season-projection fill (user, 2026-12-27).** A player whose only priced
stat is his touchdown is scored on that touchdown alone (Kamara's 0.14 TDs:
0.84 points, not the 5.6 the Clay/RotoWire fill gave him) and tagged "Only TD
priced". Don't bring the fill back. What the user chose to keep (same day):
the estimates of stats a league scores that no market prices (carries,
completions, interceptions from the yardage lines), the defense and kicker
models, and Book Spread's touchdown-margin scaling. Upstream's board
(nfl-props, not on this site) still has its own marked "P" fill in its This
Week view.

**A new NFL page needs its CSP added by hand once.** The port carries only the
`<meta http-equiv>` tags a page already has, so a new page starts without a
Content-Security-Policy. Book Spread went without one from 11-05 to 11-17.
Copy Start/Sit's tag into the new `index.html` after the first port;
`verify_nfl_pages.test.js` now fails if any NFL page lacks one.

**Book Spread** ranks players by how far apart the sportsbooks' projections are:
one dot per book (Kalshi hollow), each scored half-PPR from that book's own
lines with the consensus filling stats it did not price. Books are not given a
colour each (nine identities on one row cannot all stay distinguishable); a
"Highlight" picker paints one book red across every row instead. It needs no
sign-in; `verify_nfl_pages` runs it (and Vegas Projections) from the data
files without one since 2026-11-17.
Passing-TD and receptions quotes reach it, and Start/Sit, as **expected counts
from line and price** (`_count_mean` in AI_Agent_work's
`fetch_oddsapi_weekly_props.py`), not raw half-point lines: books post different
main lines at very different prices, which read as a 4-point disagreement that
wasn't one.

**Past lines and results live upstream (2026-11-10):** AI_Agent_work's
`nfl-props/archive/<season>/week-NN.json` holds every finished week's closing
lines (each book's line and price, Kalshi) beside Sleeper's actual stats and
ESPN's scores, and `scorecard.json` compares the sources. Built from git history
by `build_lines_archive.py` (`nfl-archive.yml`, Tuesday and Friday); its
`README.md` there explains the layout. Nothing on this site reads it yet.

Two things that look like mistakes and are not:

- **Both pages load the same `dashboards/nfl-shared/app.js`.** They are two URLs
  serving one application; each only sets `window.LINEUP_DEFAULT_VIEW` to pick its
  opening tab. Do not give each page its own copy -- duplicating that logic is how
  the source repo got two silent drift bugs.
- **Only `nfl-start-sit/` has a `data/` directory.** `nfl-rooting` points at it, so
  the ~950 KB of JSON is stored once.
- **Do not hand-edit the two NFL `index.html` files for copy or `<head>` tags.**
  `port_lineup_to_ezdubs.py` (in AI_Agent_work) regenerates them on every port and
  only carries `<meta http-equiv>` tags across, so anything else is silently
  reverted. Per-page heading, subtitle and description live in the `PAGES` dict
  in that script, the shared head tags in its `HEAD_TMPL`; edit them there and
  re-run the port. The `?v=` cache-bust tag is a content hash the port computes.
  The port also rewrites the nav on every page (the two Politics pages included
  since 2026-10-31), so check `git status` after running it (it should touch
  only the two NFL `index.html` files).
- **The NFL pages' look comes from the port, not from hand edits.**
  `nfl-shared/style.css` is a re-themed copy of the lineup template's
  stylesheet (`SITE_THEME` and `RGBA_THEME` in the port invert its purple
  and near-black palette into the site's newsprint one, and it squares off
  every corner), and the port adds an override block (`NFL_SITE_CSS`) and the
  site footer. To change how those pages look, edit the port and re-run it.
  From the calculator page (the nav/footer donor) it lifts only the `body` and
  `.site-footer` rules (`chrome_rules`, 2026-10-22); lifting its whole
  `<style>` once let the calculator's `.verdict` restyle lineup's verdict
  boxes, so don't widen that filter. (Since the redesign the calculator has
  neither rule; both live in `assets/site.css`, so nothing is lifted.)
- **`app.js` sets no colours inline** (2026-10-26). Its muted, good and warning
  text use the classes `c-dim`, `c-good` and `c-warn`, defined in the lineup
  stylesheet, so the port's re-theme reaches them. An inline `style="color:..."`
  in a future upstream change would show the old dark-theme colour here (and
  fail contrast on paper). Lineup player names are wrapped in `span.pname`
  (2026-10-27) so the port's phone CSS can put the name on line one and its
  tags and team on line two.
- **The projection tag reads "Only TD priced"** (2026-12-27; "Only TD priced ·
  rest projected" from 10-28 while a season projection filled the yardage,
  "TD ONLY" before). It marks a player scored on his touchdown line alone; a
  player with no line at all is left out of the lineup and listed under "No
  market projection". The homepage dek says exactly that, so keep the two in
  step.

The data **auto-refreshes** via `.github/workflows/nfl-data-pull.yml`, which
mirrors the upstream JSON (twice daily, more Thu-Sun, hourly on Sundays as a
backstop).

**Pre-kickoff refreshes, every game day (2026-10-20; every day since
2026-12-03).** Upstream refreshes lines *and the Sleeper injury map* 2 hours
and again 20 minutes before each kickoff window via AI_Agent_work's
`nfl-kickoff-refresh.yml` (`--lead 120,20`; the 2-hour one is the user's
request, 2026-12-03), and this repo's `nfl-kickoff-mirror.yml` copies each 3
minutes later (`--lead 117,17`), so Start/Sit is live ~1:55 and again ~0:15
before kickoff. Each lead is its own target with its own already-served check
in `kickoff_wait.py`, so the 2-hour refresh never stands in for the 20-minute
one. Until
2026-12-03 only Sunday started the chains; that Thursday GitHub dropped all
four of upstream's Thursday scrape slots, the injury map was two days old at
the Thursday night kickoff, and Start/Sit benched Kenneth Walker III (and ~35
others) on last week's "Out". Both chains now start daily and end in seconds
on a day with no game. Cron can't time this
(runs start 1.5-4.5 h late here, and some are dropped), so cron only *starts*
each chain; `scripts/kickoff_wait.py` sleeps to each target and the workflow
re-dispatches itself (workflow_dispatch starts in seconds; 6 h job cap, so a
long wait takes a few hops). A scheduled start skips itself while a chain is
live (a `guard` job, 2026-12-28; it used to queue and be cancelled, about once
a day in each repo). Kickoff times come from `gamelines.json`, so the
November clock change needs no edits. **`scripts/kickoff_wait.py` is a copy of
AI_Agent_work's; keep the two identical.** To test the chain on a non-game day,
dispatch either workflow with `test_kickoffs` (comma-separated ISO times).

**Books overrule a stale "not playing" (2026-12-03).** Sleeper keeps a game's
designation until the next week's report replaces it, so Out/IR can be days
stale. When enough sportsbooks have posted a player's props for his game
this week, before kickoff, Start/Sit ranks him anyway and his tag reads e.g.
"Out (Groin)? 8 books priced him" (`marketInjury` in app.js; lineup, league
chip count and free agents). Enough is **four books on a yardage, receptions
or passing prop, or seven on the touchdown alone** (`MARKET_OVERRULES_BOOKS`,
`_TD_BOOKS`; it was two books of anything until 2026-12-26). A weeks 1-15
backtest found 86% of players with only a touchdown price at two or three
books did not play; at four books on another prop it was 1.3%, at seven on
the touchdown 3.6%. Kalshi and projection fills never count. On a fresh map it
fires only for IR players the books expect to be activated.

**Open tabs pick up new lines (2026-12-26).** Each minute in view, or on
coming back to the tab, a page whose market files are over ten minutes old
re-reads `weekly.json`, `oddsapi.json` and `gamelines.json` (and, signed
in, Sleeper's stats and schedule for the week) and redraws only if one changed
(`refreshMarketData`). Before that a page opened Sunday morning never saw the
pre-kickoff refreshes, and a game that had kicked off could still be offered
as a swap.

**"Has stats" means kicked off, not over (2026-12-27).** Sleeper's weekly
stats fill in live. Start/Sit called a receiver "PLAYED ... final" at 2.3
points in the second quarter, and Root For/Against dropped every starter
from its lists at his first touch, mid-game. Both now read each game's state
from Sleeper's schedule (`api.sleeper.app/schedule/nfl/regular/<season>`,
not under `/v1`; `pre_game`/`in_game`/`complete`; `loadGameStatus` in
app.js): a starter whose game is on reads "PLAYING, in progress", the total
says "so far (N still playing)", and Root For/Against keeps him, tagged
"playing, N so far". If the schedule can't be read the labels say "slot
spent" without "final" and Root For/Against drops played starters as before.

**Best-ball leagues lock no slot (2026-12-27).** Sleeper keeps a best-ball
team's highest scorers, so Start/Sit lets everyone who has played compete for
the slots on his points (one still playing on the larger of his points so far
and his pre-kickoff projection) beside the projections of those still to
play. It had treated best ball like a managed league: an IR "starter" held QB
at zero while a bench back's 21 points were ignored. Vegas Projections shows
Sleeper's injury tag beside each player's lines since the same day (an Out
tight end with his lines still up read as a 6-point play). Root For/Against scores a best-ball matchup as each side's best lineup of
the points so far (Sleeper's live number counts only stale starters: 17.3
where the best lineup had 82) and lists who is still to finish in it.

**League scoring, as Sleeper scores it (2026-12-26).** Points already played
are the stats Sleeper recorded times the league's `scoring_settings`
(`playedPoints`; it matched Sleeper's own totals for all 170 rostered players
in a week-15 check); they used to be half PPR in every league. Projections
(`leaguePoints`) now also count the per-position reception bonuses and, where
a league scores them, carries, completions and interceptions estimated from
the yardage lines (0.26 carries per rushing yard, 0.090 completions and
0.0032 interceptions per passing yard, from the lines archive). Free agents
are suggested only for a gain of a point or more (two for a kicker), and a
player Sleeper lists with no NFL team gets his own "Not on an NFL roster"
section instead of "Not recognised".

**Injury statuses are read live from Sleeper at sign-in (2026-12-09).** The
mirrored `sleeper_players.json` was only rebuilt with upstream's props scrape
and pre-kickoff refreshes, and midweek GitHub starts those hours late or drops
them: on 12-09 the map was 28 hours old and 96 of 926 players differed from
Sleeper. Upstream now also rebuilds it daily on its own (`nfl-player-map.yml`,
10:00 UTC, mirrored by the 16:00 pull; user's OK, 2026-12-09), and the build
refuses to replace the map with an empty or half-size one. Start/Sit and Root
For/Against now fetch Sleeper's weekly projections
feed (`api.sleeper.com/projections/nfl/<season>/<week>`, ~240 KB gzipped,
CDN-cached 10 minutes, same statuses as the 15 MB player dictionary) beside the
map and lay its statuses, teams and new signings over it (`loadPlayerMap` in
app.js). If it fails, the map is used and the status line says "injuries as of
<time>" instead of "injuries live from Sleeper (<time>)"; each tag's tooltip
says the same. A tab left open re-reads them when shown again or each minute
in view, once they are over ten minutes old (`refreshLiveStatuses`), and
redraws if any changed, so Sunday's inactives reach a page opened that
morning. The read uses `cache: "no-cache"` (the feed's stale-while-revalidate
would otherwise let the browser answer from its own copy) and gives up after
8 s. That is why **those two pages'
CSP `connect-src` names `https://api.sleeper.com`** (added by hand; the port
keeps it). Don't strip it, and a new page that signs in needs it too.

Upstream freezes a game's lines at kickoff
(`scripts/kickoff_lock.py` in AI_Agent_work), so a refresh during a game can't
put live in-game numbers on the board; carried rows are marked `lockedAtKickoff`.

**Tuesday refresh (2026-10-27).** Upstream's props job used to skip Monday
and Tuesday, so the finished week's lines stayed up until Wednesday night.
It now also runs Tuesday at 10:00 UTC and the 16:00 mirror picks it up. If a
finished week lingers anyway, dispatch `nfl-props.yml` in AI_Agent_work, then
`nfl-data-pull.yml` here once upstream's Pages has redeployed (the mirror
reads Pages, not git). Upstream's automatic "mirror now" step needs an
`EZDUBS_DISPATCH_TOKEN` secret that has not been created yet. The homepage
running-back table hides games that have kicked off and, once all have, is
titled as that week's closing lines.

The site mirrors rather than scraping again on purpose: the Odds API bills per event per market, so a
second pipeline would double the credit burn for identical numbers, and no
`ODDS_API_KEY` needs to exist in this repo. Do not edit the files in
`nfl-start-sit/data/` by hand -- the next run overwrites them.

The nav gained a second level for this (`NFL > Best Ball / Redraft/In-Season`).
Since the nav is copy-pasted per page here, that markup and its `.nav-dd-sub` CSS
are in all eight pages. `port_lineup_to_ezdubs.py` in the source repo rewrites
them all idempotently -- use it rather than hand-editing eight files.

## Best Ball is frozen (2026-09-19)

The 2026 Best Ball drafting season closed on Sept 4. The two Best Ball dashboards were frozen at that snapshot:

- **CSV trim:** `dk_adp_history.csv` and `ud_adp_history.csv` were trimmed to rows dated `<= 2026-09-04`. All post-09-04 auto rows were dropped (they were noise — nobody drafts after the season closes).
- **`latest.json` is pinned to 2026-09-04.** Rebuilt from that day's rows. 429 players.
- **Risers/Fallers reads `dashboards/best-ball-history/history.json`, not the CSVs** (2026-10-15). It's a one-time build of the two history CSVs by `scripts/build_history_summary.js`, holding exactly what the page used to assemble on every visit: about 140 KB gzipped instead of 3.1 MB of CSV. The CSVs remain the record. `verify_history_summary.test.js` fails CI if the two ever disagree; rebuild with `node scripts/build_history_summary.js`. It is never rebuilt for a later season (see below). **Name spellings differ between the Google Sheet and the DK/UD site exports** used on manual-upload days (Marquise vs Hollywood Brown, Cameron vs Cam Skattebo, and three more). That split five players' 2026 history in two until `SAME_PLAYER` in the build script merged them. In 2027, carry that list forward or the same split recurs.
- **The daily ADP cron is disabled.** The `schedule:` block in `.github/workflows/daily-adp-pull.yml` is commented out; only `workflow_dispatch` remains, and `scripts/pull_adp.py` returns 1 without writing anything while `FROZEN_2026` is set, so a manual dispatch can't touch the frozen files.
- **Subtitle copy** on both Best Ball dashboards reads "2026 Best Ball Season" (past tense implicit).
- The **pred-mkt page + arb calculator run year-round** and are unaffected.

If a future session sees this file and doesn't understand why `pull_adp.py` looks partially dead, this is why. Don't reactivate the cron unless the user asks. Don't touch the frozen CSVs unless they specifically want to change the snapshot date or replace 09-04's rows.

**The 2026 Best Ball pages are frozen permanently (user decisions, 2026-10-14 and 2026-10-21).** The 2026 CSVs, `latest.json`, `history.json` *and both 2026 dashboards* are a closed record and will never change; the pages are not repointed at a later season. (Their *styling* is not frozen: the user had both restyled with the rest of the site in the 2026-10-26 redesign. What is frozen is the data and what the pages say.) If a 2027 season is ever tracked, it gets new per-season files and its own pages (new URLs), with `pull_adp.py` and the workflow's `git add` paths pointed at the new files and `FROZEN_2026` removed only then. Never append 2027 rows to `dk_adp_history.csv` / `ud_adp_history.csv`. Two reasons: the 2026 record stays intact, and the single growing CSV is what put about 120 MB into git history (each daily append stored a new 7 MB version). Per-season files are not the per-day files the "Storage model" section rules out.

## FFPC and Drafters were archived (2026-07-31)

The site used to track four sources (DK, UD, FFPC, Drafters). FFPC and Drafters were archived on 2026-07-31, but their numbers had already stopped moving before that: **FFPC last changed 2026-07-07** and **Drafters 2026-07-28**, so the final weeks in each file are carried-forward duplicates rather than market data. FFPC and Drafters were archived on 2026-07-31 — both had been byte-for-byte frozen upstream for 3+ months. The archived CSVs live in `dashboards/best-ball-prices/archive/`. Everything else (puller, dashboards, workflow YAML, docs, notebook) was cleaned up to only handle DK + UD.

If you're bringing them back: (1) restore `ffpc_adp_history.csv` and `drafters_adp_history.csv` from `dashboards/best-ball-prices/archive/`, (2) add their entries back to `SOURCES` / `SOURCE_COLORS` / `ADP_FLOORS` / `source_cols` / `_REQUIRED_COLS` across the touched files, (3) restore the source-picker UI on both dashboards from git history (~pre commit `bfc73fb`), (4) restore the "All 4 markets" tab from git history.

## Do not blind-pop the stash (noted 2026-10-02)

`git stash list` here shows one entry from 2026-06-27:

```
stash@{0}: WIP on main: Audit pass: fix stale copy after 4-source expansion
```

It holds ~960 lines of Best Ball ADP rows, including
`drafters_adp_history.csv` -- a source that was **archived on 2026-07-31** and
whose CSVs were deliberately moved to `dashboards/best-ball-prices/archive/`. The Best Ball CSVs were
also **trimmed and frozen at 2026-09-04**.

So popping it would resurrect an archived source and un-trim frozen history, both
of which were deliberate, user-approved decisions. Leave it alone unless the user
specifically asks, and read "Best Ball is frozen" and "FFPC and Drafters were
archived" above first.

## Line endings (.gitattributes, 2026-10-02)

`*.json` and `*.csv` are marked `-text`, so git stores and checks them out
byte-for-byte.

This is not cosmetic. `core.autocrlf=true` on a Windows checkout rewrote
committed LF data files to CRLF on disk, and `scripts/pull_nfl_data.py` decides
whether to write a file by comparing bytes -- so every file looked changed on
every local run and the skip never fired. The NFL workflow would have committed
on every single run.

Do not remove those rules without re-checking that a no-op `pull_nfl_data.py` run
leaves `git status` clean.

## The look: "Box Score" (redesign, 2026-10-26)

The site was a dark navy dashboard with a bright blue accent, pill buttons and
rounded cards, which read as AI-generated. The user picked a newsprint sports
page from three mockups: paper ground, ink text, one red accent, square
corners, rules and dotted row lines instead of boxes, no emoji in the UI.

- **Colours are tokens in `assets/site.css`** (`--paper`, `--ink`, `--ink-2`,
  `--muted`, `--red`, `--green`, `--amber`, the rules). Pages use `var(--...)`,
  never a hex. Every text token passes AA on `--paper` and on `--paper-2`;
  `--rule-soft` (#8a8478, 3.3:1) is for lines only, never text. YES is green and
  NO is red everywhere, including the calculator the picks page hands off to.
- **Type:** Barlow Condensed (headlines, nav, buttons, in capitals), Source
  Serif 4 (body), Roboto Mono (numbers, tables, labels). **Self-hosted** in
  `assets/fonts/`, because every page's CSP has `font-src 'self'`; don't
  switch to Google Fonts without changing the CSP on every page. 404.html can't
  link site.css (its CSP allows inline styles only), so it carries its own
  `@font-face` copies by absolute path.
- **site.css is linked as `site.css?v=box-score-9`** so a deploy does not pair
  new HTML with the 10-minute-cached old stylesheet. Bump the tag on the six
  hand-made pages after any site.css change and re-run the NFL port (it copies
  the link from the calculator). The two politics pages are locked and keep the
  tag they were built with; an older tag only means that page's visitors get a
  site.css change up to 10 minutes later.
- **The phone menu scrolls inside itself** (2026-11-13). Open, it is about
  860px tall, and the nav is sticky, so on most phones its last entries sat
  below the screen and could not be scrolled to. At 1180px and below
  `.site-nav` has `max-height: 100dvh; overflow-y: auto`, and
  `verify_nav.test.js` fails if that rule goes.
- **The nav's behaviour is `assets/nav.js` (2026-12-26)**, loaded by a
  `<script defer>` placed *inside* each page's `<nav>` so the NFL port and the
  politics build, which lift the nav from the calculator, carry it (it was
  added to the two locked politics pages by hand). It swaps the hidden
  checkbox's label for a real Menu button (the checkbox stays: the CSS opens
  the menu from `:checked`), sets `aria-expanded`/`aria-controls` on every menu
  button and `aria-current="page"` on the active link, closes the innermost
  menu on Escape, folds each phone section until opened (all but the one
  holding the page; the open menu was ~860px), and closes the phone menu when
  focus leaves it, on a tap outside it or on scrolling the page. A shut menu
  is `.dd-closed` in site.css. **On a desktop (2026-12-27)** the script adds
  `.js-nav` and a menu shows only while it has `.dd-open`: hover opens it, it
  shuts 300ms after the pointer leaves (a diagonal path to a submenu used to
  shut it), moving between a menu with a submenu and its neighbour waits
  200ms, Tab no longer opens menus (Enter or Space does; Tab used to walk
  every link), a click toggles (only after 350ms, as a tap hovers first) and
  a click outside shuts all. It also adds a "Skip to content" link before the
  nav. Without the script the CSS-only hover/focus nav still works.
  `verify_nav.test.js` fails if a page's nav lacks it. Linked as
  `nav.js?v=nav-2`; bump it as for site.css.
- **Shared page pieces** in site.css: `.kicker` (red label over a headline)
  and `.headline` (condensed capitals). Not `.num`: the NFL app has its own.
  `.load-error` is the one notice a page shows when its data file fails
  (2026-10-27): each page's `showLoadError()` fills it and hides the controls
  for the missing content. Don't add a second message elsewhere on the page.
- The home page fills its tables from `nfl-start-sit/data/weekly.json`,
  `oddsapi.json`, `sleeper_players.json` and `prediction-arbitrage/arbs.json`
  in the browser, so it never goes stale; each block keeps static copy if its
  file fails. Its running-back lines are the books' consensus where the books
  priced a stat and Kalshi's otherwise, as on the NFL pages (2026-12-27; it
  read Kalshi's alone, so Gibbs was 104.2 there and 107.5 one click away), and
  games are written as the NFL pages write them (`JAC@DAL`).
- **Best Ball Prices on a phone is two lines per player** (2026-12-26):
  rank, name, position and team, then DK ADP, UD ADP, Diff and % Diff. A line
  per cell made the default 50 players about 12,000px; they are ~4,300px. The
  phone labels the ADPs by source code (`data-short`); the data and the words
  are unchanged.
- **Every page has the new look, the 2026 Best Ball pages included** (the user
  asked for that, 2026-10-26; only their styling changed, not a single data row
  or number). On those two pages DraftKings is ink and Underdog is red
  (`SOURCE_COLORS` in each script), position badges are outlined text, and the
  Chart.js axes use the muted ink and the faint rule colour.
- **The old design is archived as the git tag `pre-box-score-2026-10-26`**
  (commit `63afeee`, the last commit before the redesign). `git checkout
  pre-box-score-2026-10-26` shows the whole old site; it is not published
  anywhere.

## Link previews are screenshots of each page (2026-11-03)

A shared link used to show the EDA logo on every page. The user asked for each
page's preview to show that page. `scripts/render_previews.js` (puppeteer-core
+ Chrome, its own local server) screenshots each page at 1440x756 scaled to
1200x630 into `assets/previews/<name>.png` and rewrites the page's `og:image`,
`og:image:width/height`, `twitter:card` (summary_large_image) and
`twitter:image` tags with a content-hash `?v=` (sites cache previews by URL).
Run it with no arguments after a visible change to a page, then commit the
PNGs and the pages. The generated pages build the same tags from the same file:
`pull_politics.py` (politics-forecast, and it re-shoots that page and the home
page whenever the forecast changes) and the NFL port (`preview_tags()` in
AI_Agent_work's `port_lineup_to_ezdubs.py`). The forecast map is the exception:
its preview is the drawn card `politics-data/og-map.png` (see "Politics
pages"). 404.html has none. The Tests workflow renders one preview as a smoke
test of the renderer in CI Chrome.

## UI and accessibility (audited 2026-10-08)

See `dashboards/UI_AUDIT.md` for the full run, which predates the redesign (its
colour values are the old theme's). What still holds:

- **Contrast is checked in CI** by `verify_a11y.test.js` (axe, real Chrome, every
  page at desktop and phone width), so a token that fails AA fails the build.
- **Shared CSS lives in one file, `assets/site.css`** (2026-10-19, widened
  2026-10-26): fonts, tokens, reset, base type, the nav, the phone menu, the
  NFL submenu and the footer. Each page links it **immediately before its own
  `<style>`**, so page rules still come after it; don't move the link.
  `verify_shared_css.test.js` fails if a page stops linking it or an inline copy
  creeps back. The nav and footer *markup* are still per page;
  `verify_nav.test.js` keeps the nav in sync: every menu label leads to one
  page from every page (the NFL and politics pages' "Arb Calculator" was the
  donor's own `./`, so it reloaded the page, until 2026-12-26), and 404.html
  links every page in `sitemap.xml`.
- `frame-ancestors` in a `<meta>` tag does nothing. Chrome ignores it there (and
  logged a console error about it on every page load until it was removed from
  the six pages that had it, 2026-10-20), and GitHub Pages cannot set response
  headers. Don't add it back.


## Storage model

Two long-format CSVs (one per market) hold all per-day ADPs:

- `dashboards/best-ball-prices/dk_adp_history.csv`
- `dashboards/best-ball-prices/ud_adp_history.csv`

Schema for both:

```
date,name,pos,team,adp,source
2026-05-07,Bijan Robinson,RB,ATL,1.5,auto
```

`source` is `manual` or `auto`. The dashboard prefers `manual` rows when both exist for the same date.

**Do not** reintroduce per-day CSV files (`dk_adp_2026-05-07.csv` etc.). We deliberately moved away from that.

**Append-only.** Never edit historical rows in place. The one exception was the 2026-09-19 freeze (trim rows dated after 09-04), and that was a deliberate, user-approved retention change.

## Merged snapshot: `latest.json`

The dashboard doesn't load the raw CSVs — it loads `dashboards/best-ball-prices/latest.json`, a pre-aggregated per-player snapshot. Shape:

```json
{
  "pulled_at": "2026-09-04T...",
  "date": "2026-09-04",
  "players": [
    {"name": "Jahmyr Gibbs", "pos": "RB", "team": "DET",
     "adps": {"DK": 1.1, "UD": 1.0}}
  ],
  "stale_sources": [],
  "stale_since": {}
}
```

- **`stale_sources`** — array of source labels the puller detected as frozen upstream. The dashboard renders a ⚠ next to those sources' names in dropdowns and column headers. Empty means all sources are fresh.
- **`stale_since`** — map from source label → ISO date when it last actually moved. Powers the hover tooltip ("Stale since 2026-06-22"). Only populated for stale sources.

Merge is keyed by `normalize_player_name()`:
- Lowercase, strip `.` and `'`.
- Strip trailing suffix tokens: `jr / sr / ii / iii / iv / v / 1st..5th` (case-insensitive, with or without period).
- Collapse whitespace.
- Apply first-name aliases from `_FIRST_NAME_ALIASES` (currently just `{"kenneth": "kenny"}` for the Kenny Gainwell case).

Display-name pick rules on merge:
1. If any variant's first name is an alias TARGET ("Kenny") and another is the alias SOURCE ("Kenneth"), the target wins.
2. Otherwise, the longest variant wins ("Marvin Harrison Jr." > "Marvin Harrison").

Three implementations of this must stay in sync:
- `scripts/pull_adp.py` (cron path)
- `scripts/manual_update.ipynb` (notebook path, in the setup cell) + the one-off script template
- `normalizeName()` inside the JS on `dashboards/best-ball-prices/index.html` (client-side lookups)

## The Google Sheet

- URL: https://docs.google.com/spreadsheets/d/1OMi92b1Glfb3Q8s48h4DotP6_9DQb5UwnwFELjpuccs/edit?gid=420942436
- Sharing: "anyone with the link can view." No credentials are stored anywhere. The puller fetches `…/export?format=csv&gid=420942436`.
- Schema (header row): `Name, Pos, Team, UD ADP, DK ADP, FFPC ADP, Drafters ADP, …`. The puller consumes `Name`, `Pos`, `Team`, `UD ADP`, `DK ADP` only. FFPC ADP and Drafters ADP columns are still in the sheet (they haven't been maintained upstream in months) but the puller no longer reads them. If the FFPC/Drafters headers ever disappear from the sheet entirely, nothing here breaks.

## The ADP cron (currently disabled)

`.github/workflows/daily-adp-pull.yml`:

- **Schedule is commented out** as of 2026-09-19 freeze. `workflow_dispatch` still works.
- When running: `scripts/pull_adp.py` fetches the sheet, writes a raw QC copy to `_local/adp-daily/sheet_YYYY-MM-DD.csv` (gitignored), appends today's `auto` rows to the two history CSVs, and rebuilds `latest.json`. The puller is idempotent — it skips the append per file if `(date=today, source=auto)` already exists.
- The puller has a **staleness detector** that compares today's fresh sheet to the previous auto pull per source. If a source is ≥95% identical, it's flagged in `stale_sources` and its values are carried forward from the prior `latest.json` instead of using today's sheet data. The exit code is 1 only if BOTH sources go stale — partial staleness is a normal state.

## The prediction-market arb pipeline

`.github/workflows/daily-pred-arbs-pull.yml` runs hourly at :41 (since 2026-12-27: GitHub dropped most of the two-hourly runs, leaving gaps of up to nine hours; every 2 hours at :45 on odd hours from 2026-07-05, daily at 14:00 before that) and on `workflow_dispatch`. A run whose data matches the file apart from `generated_at` writes and commits nothing (until 12-27 every run committed):

1. `python scripts/pull_pred_arbs.py`:
   - Fetches `https://pjmerica.github.io/pred-arbitrage/arb_data.js` (a JS file of the form `const ARB = {...};`). **polling-agg-2026's scanner was dropped as a source (user, 2026-12-27):** its feed had not updated since 2026-11-12 and had contributed no arbs since the election. `_display_probs()` still reads its row format if it is ever added back to `SOURCES`.
   - Filters to `arb_type == "guaranteed"` with `guaranteed_return_pct` in 1–25% (not display-gap — upstream returns are computed from real fillable asks since 2026-07-03/04, and display-gap filtering excluded book-driven arbs where the last trade is stale).
   - (While it was a source, polling-agg silently contributed zero until 2026-07-04: the puller required `implied_prob_a/b` fields polling-agg's schema never had; `_display_probs()` handles both schemas.)
   - Normalizes to `dashboards/prediction-arbitrage/arbs.json` containing `{generated_at, sources[], arbs[]}`. Sorted: non-suspicious first, then by `return_pct` desc.
   - `return_pct` is upstream's **after-fee** return on the real ask prices. Each row also carries those asks and the direction (2026-10-14): `yes_leg` (`"a"` = buy YES on A + NO on B), `ask_yes_a/ask_no_a/ask_yes_b/ask_no_b`. `prob_a/prob_b` are only display prices (last trade or mid). **Never build a trade, a return or a calculator handoff from `prob_*`**: that overstated every arb, e.g. 1.11% shown as 14.29%.
   - `days_to_settle` is derived from `settle_date` when upstream omits it (pred-arbitrage always does). `annualized_return_pct` is always computed here, compounded, and blank under 7 days out (2026-12-26: upstream's own figure was simple interest and set even for 6-day baskets, so cards showed 300-585%/yr).
   - **Pairs whose questions name different time windows are dropped** (`_windows_differ`, 2026-12-26), and `EXCLUDED_URL_PAIRS` matches URL prefixes, case-insensitively, so one entry covers a whole series. Kalshi "Who will Trump pardon **in** 2027?" paired with Polymarket "**before** 2027" was the site's top six "arbs" for a week: a 2027 pardon loses both legs.
     **A women's market paired with a men's one is dropped too** (`_gender_differs`, 2026-12-27): the scanner matches by club names, and Liga F/LaLiga, WSL/EPL and A-League Women/Men each got paired (Kalshi's question text never says "women"; its series code does). The Greek PM pair is in `EXCLUDED_URL_PAIRS`: Kalshi voids every name if a repeat election is called, Polymarket pays the repeat-election winner.
   - A failed source's `error` in `arbs.json` is only the kind of failure ("HTTP 404"); `str(e)` carried the upstream URL, which names the GitHub account.
   - **If every source fails it exits 1 and writes nothing**, so the last good file stays live and the job fails before committing. A feed that parses but is not the expected object counts as failed, and a row that cannot be read is skipped with a warning rather than failing the run (2026-12-27; fuzzing found a question that was a number threw). Covered by `scripts/test_pull_pred_arbs.py`, which CI runs.
2. Commits and pushes if changed.

Dashboard behavior:
- Fetches `arbs.json` client-side.
- "Prices as of" is the oldest `updated_at` among sources that contributed arbs, **not** `generated_at` (that's just when our puller ran). A yellow note shows when those prices are over 12h old or a source has `ok: false`. Only contributing sources count, so a second source added later that runs behind with no arbs does not age the stamp.
- Cards lead with "X% after fees" and "Buy YES/NO @ ask" per leg. Copy says "after fees", never "guaranteed" (the 2026-06-23 copy decision). Rows without `yes_leg` (an old `arbs.json`) fall back to the old display-price card.
- A Kalshi link opens the whole event (every candidate, every points band), so
  each Kalshi leg names the contract to pick and its ticker (`legPick`,
  2026-12-26), and each Open link has its own accessible name. No per-contract
  Kalshi URL was verified, so none is guessed.
- Password-gated (`obsession`, SHA-256 hash in source). Unlock stored in sessionStorage. Velvet-rope only — `arbs.json` is publicly fetchable. The typed password is trimmed and lowercased before hashing (phones capitalise it), and a line under the gate points to the Contact page for it (2026-12-27).
- Above the gate, a **free daily preview** picks one non-suspicious arb (deterministic per-UTC-day, from the middle 60% of the non-suspicious list, or everything but the top pick under ten; FNV-1a with `Math.imul` since 2026-12-27, a plain `*` lost low bits and hit a few slots) so locked visitors see something real.
- Each arb card has a "Size this in the Calculator →" button that hands off to the Arb Calculator with all four **asks** (A YES, A NO, B YES, B NO) plus `net` (the after-fee return) prefilled via URL params, `feeA`/`feeB=kalshi` for a Kalshi side, and since 2026-12-27 `rate:0.05` for a Polymarket side plus `margin=0.005` (upstream's per-basket cushion), so the calculator lands within a few hundredths of the card. When the books hold less than $100 near the asks (`tradeable_*`), it also sends a capped `bankroll` and `fill`, and the card says how many contracts are on offer.
- **`fee_rate_a/b` in arbs.json are solved, not upstream's** (`_fee_rates` in the puller, 2026-12-27): upstream charges Polymarket each market's own rate (0.01 on some election markets, 0.05 on others) but does not export it, so the puller recovers it from upstream's return, `(1 - cost - fees - 0.005) / cost`, and keeps it only where the 0.01-point rounding of that return cannot move it off the nearest 0.01 (not near a price of 0 or 1). Unknown is `null`, and the handoff then leaves that side at No fee with a note saying so.
- **Flags:** upstream marks a row `suspicious` only for possible different-question reasons (`wide_gap`, `settled_one_side`, `window_mismatch`, `criteria_warn:*`, `basis_risk_direction`, `implausible_return`); `wide_spread_*` and `thin_depth_*` ride along on unflagged rows and show as a liquidity note on the card. The legend explains those eight codes.
- **One-way baskets** (2026-12-28): where the two markets are nested ranges of one count (Kalshi "10 to 19 Starship launches", Polymarket "10-14"), upstream prices only YES on the wider range and names that leg in `bucket_yes_leg`. The puller sets `one_way` when it is this row's YES leg, and the card says only this direction is a hedge and that it pays $2 if the result lands between the two ranges. The calculator needs nothing: its $1 floor is still right.
- **The calculator has a fee model since 2026-12-26**: per side, No fee, Kalshi taker 0.07 or a Polymarket rate (0.01, 0.04, 0.05, 0.07; Polymarket sets one per market, so the presets are plain rates, not categories), each charged as rate × price × (1 − price) per contract, the formula `utils/fees.py` in pred-arbitrage uses. A pick's own rate arrives as `rate:x` and is added to the list. With only one side's fee set the result says "after Kalshi's fee only", not "after fees". A link that carries any price clears all four boxes first (the example's 0.42/0.45 used to stay and change the trade). The result now updates as you type (errors wait for Calculate, Enter or leaving the field, and carry `aria-invalid`/`aria-describedby`), shows on load, "Copy link to these numbers" shares the inputs, and a link value that is not a number is named in the note instead of blanking the box.

**About the `suspicious` flag:** rows the upstream scanner thinks may be a data error (wide spread, thin depth, one-sided book, inferred price). Shown by default with human-labeled reasons on the pill; a "Suspicious: Hide / Include" chip toggle filters them.

## Manual-upload workflow (Best Ball only, currently dormant)

When the ADP cron was active and the upstream sheet froze, the user handled it by hand-uploading rankings exports from DK.com and underdogfantasy.com. That flow is documented in `docs/manual-upload-playbook.md` and `scripts/manual_update.ipynb`. It's dormant now that the season is frozen. If the season reopens for 2027 and the cron gets flakey again, that's the same procedure to follow.

Each manual day historically gets its own dated `scripts/one_off_manual_snapshot_YYYY_MM_DD.py`. Most recent one is `2026_08_23.py`.

## Local-only files

`_local/` is gitignored and exists for QC and archives. Do not commit anything under it. Do not "clean up" real state into `_local/`.

- `_local/adp-daily/` — raw sheet QC dumps written by the puller.
- `dashboards/best-ball-prices/archive/` — `ffpc_adp_history.csv` + `drafters_adp_history.csv` from before the 2026-07-31 archive cleanup.
- `_local/manual-snapshots/` — the raw drop CSVs from every manual upload day, prefixed by MMDD.

## Repo facts

- GitHub: https://github.com/pjmerica/ez-dubs-website
- Custom domain: https://ezdubsanalytics.com/ (CNAME in repo root).
- Pages source: `main` branch, root.
- Default branch: `main`.
- Git author for cron commits: `ezdubs-bot`.
- Legacy repo still exists at `c:/Users/pjmer/Documents/AI Testing/best-ball-adp-arbitrage-testing/`. Do not touch it from this repo's session.

## Things that are easy to get wrong

- **Don't reactivate the ADP cron** unless the user explicitly asks. It's disabled for a reason (season is over).
- **Don't edit history rows in place.** Append-only. The 09-19 freeze trim was a deliberate exception and doesn't reset the rule.
- **Don't `git add -A`.** Use targeted `git add <path...>` because the repo root is a common staging area for manual drop files (which are gitignored) and picks-log exports (which are not). Targeted staging avoids sweeping up stray files.
- **Don't bump `actions/checkout` or `actions/setup-python` versions** without verifying they still work — Node.js version warnings on cron runs are noise, not breakage.
- **GH Actions push needs `permissions: contents: write`** on the workflow. Don't strip it during cleanup.
- **Formspree endpoint is `mojzokrg`.** The user has decided to stay on the free tier and not set an allowed-domain restriction (documented decision — don't keep flagging it as a follow-up).
- **No em-dashes in user-visible prose.** Standing style rule from the user. Code comments can keep them.
- **Internal files are kept off the live site by `_config.yml`.** Pages publishes every file Jekyll isn't told to exclude. Until 2026-10-14 `/CLAUDE.md`, `/README.md` and `/scripts/*` were all live. A new internal doc or script must be added to its `exclude:` list; `scripts/verify_no_identity.test.js` (in CI) fails if anything published names the GitHub account or the email. Don't put the account's URLs in served data files either (`mirrored_at.json` used to).
- **The homepage reviews are the user's own joke testimonials and stay as written** (user decision, 2026-10-27): heading "What People Are Saying", five stars each, attributed to Hue Jackson, Duane "Dog" Chapman and Barack Obama. The 2026-10-14 audit swapped those names for invented fantasy-football ones and the redesign briefly renamed the section "Letters"; the user had both reverted. Don't anonymize, reword or restyle them into something else. The same goes for page headings: the redesign renamed three (Contact, the calculator, Risers/Fallers) and they were put back. A restyle changes how text looks, not what it says.
- **Pseudonymous brand.** The site never shows the user's real name. Cron commits use `ezdubs-bot`; hand commits from `pjmerica@umich.edu` are fine.

## Common tasks

**Trigger the workflow manually from the CLI (cron is disabled, so this is the only path):**
```
gh workflow run daily-adp-pull.yml -R pjmerica/ez-dubs-website
gh run list -R pjmerica/ez-dubs-website --limit 3
```

**Run the puller locally:**
```
py -m pip install requests   # one time
py scripts/pull_adp.py
```

**Inspect a history file's shape:**
```
py -c "import csv; r=list(csv.DictReader(open('dashboards/best-ball-prices/dk_adp_history.csv'))); print(len(r), 'rows'); print(set(x['source'] for x in r)); print(sorted({x['date'] for x in r})[-3:])"
```

**Inspect the current merged snapshot:**
```
py -c "import json; d=json.load(open('dashboards/best-ball-prices/latest.json')); print(d['date'], len(d['players']), 'players; stale:', d.get('stale_sources'))"
```

**Re-run today's manual-upload script (dormant, but if needed):** see `scripts/one_off_manual_snapshot_2026_08_23.py` as the template.
