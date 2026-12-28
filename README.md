# EZ Dubs Analytics

Static site at **[ezdubsanalytics.com](https://ezdubsanalytics.com)**, served by
GitHub Pages from the root of this repo. No build step: every page is a
self-contained `index.html` with its CSS and JS inline.

Six dashboards, grouped the way the nav groups them.

## Best Ball

**Frozen permanently.** The 2026 Best Ball season closed on 2026-09-04 and these
two pages are a permanent record of that date; they will not be updated again.
The daily puller's cron is commented out in `.github/workflows/daily-adp-pull.yml`,
and `scripts/pull_adp.py` refuses to write to the 2026 files (`FROZEN_2026`), so a
manual dispatch changes nothing. A 2027 season would get new files and new pages.

| page | what it does |
|---|---|
| `dashboards/best-ball-prices/` | DraftKings vs Underdog ADP, with the biggest gaps surfaced |
| `dashboards/best-ball-history/` | how a player's ADP moved over the season, and the biggest risers and fallers |

Two committed history files, long-format `date,name,pos,team,adp,source`:

```
dashboards/best-ball-prices/dk_adp_history.csv
dashboards/best-ball-prices/ud_adp_history.csv
```

FFPC and Drafters were dropped on 2026-07-31 — their columns in the upstream
sheet had been byte-for-byte frozen for three months. Their CSVs are committed in
`dashboards/best-ball-prices/archive/`, with a README recording that FFPC's
numbers actually stopped moving on 2026-07-07 and Drafters' on 2026-07-28 even
though both files run to 07-31. `scripts/pull_adp.py` still knows how to write
them if those sources ever come back.

## Redraft / In-Season (NFL)

| page | what it does |
|---|---|
| `dashboards/nfl-start-sit/` | who to start this week, priced off betting markets rather than projections |
| `dashboards/nfl-rooting/` | which players to root for and against across all your Sleeper leagues |

Both read your Sleeper leagues in the browser; nothing is stored server-side.
They share one copy of the app — `dashboards/nfl-shared/app.js` and `style.css`
— so the two pages cannot drift apart. **Do not split that into two copies.**

Their data is mirrored from `pjmerica/AI_Agent_work`, which runs the scrapers.
See `dashboards/NFL_REDRAFT.md` for how that works and why it mirrors rather than
scraping again.

## Politics

| page | what it does |
|---|---|
| `dashboards/politics-map/` | the EZ Dub Election Forecast map: every 2026 race shaded by the model's win chance or margin, or by its gap with Kalshi / Polymarket |
| `dashboards/politics-forecast/` | the same forecast race by race, with each candidate's chance and the factors behind it |
| `dashboards/politics-upcoming/` | Next Races: the 2027 races and any House or Senate special with a market open, Kalshi and Polymarket odds side by side, the public polls |

Both are **generated**, not hand-made: `scripts/pull_politics.py` copies the
forecast's data files from `pjmerica/polling-agg-2026`'s Pages site and rebuilds
the two pages from that site's `map.html` and `predictions.html`, re-themed to
this site's look (`scripts/politics/*.css`). `politics-pull.yml` ran it every
two hours until the forecast locked on Election Day; its schedule has been off
since 2026-11-13 (manual dispatch only). It also writes `politics-data/summary.json`, the handful of numbers
the home page's election block shows. And `politics-data/og-map.png`, the forecast map's
link-preview image, drawn by `scripts/render_og_card.js`. Don't edit the two `index.html` files or `dashboards/politics-data/`
by hand; change the script or upstream. See CLAUDE.md, "Politics pages".

Next Races is hand-made; its data, `politics-upcoming/upcoming.json`, is built
daily by polling-agg-2026's `scripts/build_upcoming.py` and copied here by
`scripts/pull_upcoming.py` (`politics-upcoming-pull.yml`, twice a day) after a
strict check. A race is added upstream, in that script's `RACES`. See CLAUDE.md,
"Next Races".

## Prediction Markets

| page | what it does |
|---|---|
| `dashboards/prediction-arbitrage/` | where Kalshi and Polymarket disagree, refreshed hourly, priced at the asks after fees |
| `dashboards/arb-calculator/` | work out equal-payoff stakes across two markets |

`arbs.json` is pulled by `scripts/pull_pred_arbs.py` from the `pred-arbitrage`
scanner's Pages site (`polling-agg-2026`'s scanner was dropped on 2026-12-27; its
feed had stopped after the election). If it is down the puller keeps the last
good file rather than publishing an empty one.

## Layout

```
index.html                     home
contact.html
404.html                       not-found page; root-relative links only
robots.txt, sitemap.xml        hand-maintained; add a URL when a page joins the nav
_config.yml                    keeps internal docs and scripts off the live site
assets/site.css                fonts, colour tokens, nav and footer; every page links it
assets/fonts/                  the three self-hosted typefaces (CSP blocks Google Fonts)
assets/previews/               each page's link-preview screenshot (scripts/render_previews.js)
dashboards/
  <six dashboards>/index.html
  politics-map/, politics-forecast/   generated by scripts/pull_politics.py
  politics-upcoming/           Next Races (hand-made) and its upcoming.json (mirrored)
  politics-data/               the forecast's data files, mirrored from polling-agg-2026
  nfl-shared/                  app.js + style.css, shared by the two NFL pages
  NFL_REDRAFT.md               how the NFL pages and their data pipeline work
  UI_AUDIT.md                  accessibility audit, what was measured and fixed
scripts/
  pull_adp.py                  Best Ball ADP (cron disabled; season over)
  pull_nfl_data.py             mirrors NFL market data from AI_Agent_work
  pull_pred_arbs.py            mirrors prediction-market arbs
  pull_politics.py             mirrors the election forecast and rebuilds its two pages
  pull_upcoming.py             mirrors the Next Races data, after checking it
  politics/                    the Box Score CSS that script puts on those pages
  build_history_summary.js     one-time build of best-ball-history/history.json
  verify_*.test.js             the checks CI runs; see below (verify_a11y = axe audit)
  test_pull_pred_arbs.py       offline tests for the arbs puller (CI runs it)
  test_pull_upcoming.py        offline tests for the Next Races mirror (CI runs it)
  one_off_manual_snapshot_*.py 33 dated scripts, Jun-Aug 2026
  backfill_history.py          one-shot migration, already run
docs/manual-upload-playbook.md the manual ADP process, from before the puller
docs/site-audit-2026-10-14.md  site audit: what was fixed, what is still open
_local/                        gitignored: QC dumps and archived CSVs
```

The `one_off_manual_snapshot_*.py` files look like clutter but are not
boilerplate: each embeds that day's actual ADP rows, 32 distinct shapes across
326 KB. They are historical data, not dead code. Deleting them loses the data.

## What CI checks

`.github/workflows/tests.yml` runs on every push that touches a page:

| check | needs a browser | catches |
|---|---|---|
| `verify_cdn_integrity.test.js` | no | a cross-origin script with no SRI, or one pinned to a CDN-generated file |
| `verify_nav.test.js` | no | nav drift between pages, a broken nav link, `target=_blank` without `rel=noopener` |
| `verify_nfl_pages.test.js` | jsdom | the NFL pages failing to render or sign in |
| `verify_csp.test.js` | Chrome | a CSP that blocks the page's own scripts |
| `verify_mobile_layout.test.js` | Chrome | sideways scroll or a clipped scroll container at 390/360/320px |

Run them locally with `npm install` then `node scripts/<name>.test.js`.

The two Chrome checks measure inside an iframe, because headless Chrome clamps
`--window-size` to a 500px minimum viewport — both layout bugs found so far were
invisible at 500px.

## Things worth knowing before editing

- **The nav and footer markup are independent copies on every page.** There is
  no template, so a nav change means editing every page's copy. The generated
  pages take their nav from the arb calculator's when rebuilt: the Politics pages
  on every `politics-pull.yml` run, the NFL pages when the NFL port is re-run
  (which also rewrites the NFL menu on every page).
  `verify_nav.test.js` asserts they stay in sync. Their *styles* are shared, in
  `assets/site.css`.
- **Colour rules.** Use the tokens in `assets/site.css` (`var(--ink)`,
  `var(--muted)`, `var(--red)` and so on), never a hex. Every text token passes
  AA on the paper background; `--rule-soft` is for lines only. The pre-redesign
  dark theme is archived as the git tag `pre-box-score-2026-10-26`.
- **`frame-ancestors` in a `<meta>` tag does nothing.** Chrome ignores it there
  and GitHub Pages cannot set response headers, so it is inert on this host.
- `CLAUDE.md` carries the fuller working notes, including which data is frozen
  and why, and the stash that must not be popped blind.
