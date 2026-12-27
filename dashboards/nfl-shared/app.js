/* Lineup — Sleeper start/sit and waiver calls priced off the betting markets.
 *
 * Split out of the nfl-props draft board on 2026-09-20. That page answers a
 * preseason question (who to draft); this one answers a weekly question (who to
 * start), and the two had no reason to share a bundle: this ships 45 KB instead
 * of 147 KB and cannot be broken by an edit to the tier charts or ADP tables.
 *
 * The board itself keeps its own copies of these tabs, so nothing was removed
 * there. Data files are read from ../nfl-props/, which the scraper workflow
 * already refreshes -- there is one source of truth, not a second copy to drift.
 */
(function () {
  // Shared data cache, keyed by the file each view needs.
  const cache = {};

  const DATA_DIR = window.LINEUP_DATA_DIR || "data/";

  async function fetchJson(file) {
    const res = await fetch(DATA_DIR + file + "?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  // The board's global scoring toggle does not exist here; both views are
  // fixed-format (Start/Sit is half-PPR, My Leagues uses each league's own
  // settings), so this is only read by shared helpers that expect it.
  const fmt = "half";
  let search = "";

  // ── Sleeper session state ──────────────────────────────────────────────────
  // All declared here, before any renderer runs. These are read from view
  // functions that fire on tab entry, so a `const`/`let` further down leaves
  // them in the temporal dead zone.

  // Signed-in user and their leagues, once loaded.
  let sleeperLive = null;
  let sleeperBusy = false;

  // player_id -> {points} for players whose game has kicked off. Null until
  // loadSleeperPlayed fills it; every reader guards on that.
  let sleeperPlayed = null;
  let sleeperPlayedKey = null;
  // True when Sleeper's stats for the week could not be read (2026-12-27).
  let sleeperPlayedFailed = false;

  // Which league each tab is currently showing.
  let sleeperLeagueIdx = 0;

  // Roster picker state. Declared up here with the other shared state because
  // renderSitStart reads it, and a `const` further down leaves it in the
  // temporal dead zone for any synchronous caller.
  const rosterSelected = new Set();
  let suggIndex = -1;

  /* Which books the projections are priced from.
   *
   * An empty set means "no filter -- use everything", which is the right
   * default but made unticking the LAST book indistinguishable from unticking
   * none: activeBooks came back empty, every box redrew ticked, and the
   * numbers jumped back to the full consensus. The click did the opposite of
   * what it looked like. booksAllOff records that the user really did clear
   * the selection.
   */
  const activeBooks = new Set();
  let booksAllOff = false;

  const BOOK_LABEL = {
    draftkings: "DraftKings",
    fanduel: "FanDuel",
    bovada: "Bovada",
    betrivers: "BetRivers",
    betonlineag: "BetOnline",
    betmgm: "BetMGM",
    fanatics: "Fanatics",
    espnbet: "ESPN BET",
    hardrockbet: "Hard Rock",
    williamhill_us: "Caesars",
    pointsbetus: "PointsBet",
    // Showed as the raw key "circasports" in the toggles and dots (2026-12-26).
    circasports: "Circa",
  };

  const NONBOOK_SOURCES = { kalshi: "Kalshi" };

  const KALSHI_METHODS = new Set(
    ["interpolated", "fitted", "assumed-sigma", "expected", "sigma", "fit", "kalshi"]);

  const FIRST_NAME_ALIASES = {
    "ken": "kenneth",
    "kenny": "kenneth",
    "mike": "michael",
    "matt": "matthew",
    "nick": "nicholas",
    "chris": "christopher",
    "tony": "anthony",
    "rob": "robert",
    "bob": "robert",
    "dan": "daniel",
    "danny": "daniel",
    "joe": "joseph",
    "tom": "thomas",
    "will": "william",
    "billy": "william",
    "bill": "william",
    "ben": "benjamin",
    "alex": "alexander",
    "jon": "jonathan",
    "tj": "t j",
    "dj": "d j",
    "aj": "a j",
    "cj": "c j",
    "jk": "j k",
    "dk": "d k",
  };

  /* Whole-name fixes, for splits a first-name rule cannot safely make.
   *
   * A blanket cam -> cameron would merge every Cam with every Cameron, which is
   * wrong more often than it is right, so these are listed one by one. Each was
   * found by grouping the data files on surname and looking for first names
   * where one is a prefix of the other AND the two share a team -- see
   * tests/name_matching.test.js, which re-runs that search.
   *
   * Cost of missing one: Cam Ward is "Cam Ward" to Kalshi, the books and
   * Sleeper but "Cameron Ward" to DraftKings and Clay, so his touchdown line
   * and his projection both failed to join his market lines. Joshua Palmer is
   * priced only for a touchdown, so losing Clay's "Josh Palmer" row meant
   * losing the usage fill that would have made him rankable at all.
   */
  const FULL_NAME_ALIASES = {
    "cam skattebo": "cameron skattebo",
    "quishon judkins": "quinshon judkins",
    "cam ward": "cameron ward",
    "josh palmer": "joshua palmer",
    "chig okonkwo": "chigoziem okonkwo",
  };

  const STAT_LABELS = {
    pass_yds: "Pass Yds",
    pass_tds: "Pass TDs",
    rush_yds: "Rush Yds",
    rush_tds: "Rush TDs",
    rec_yds:  "Rec Yds",
    receptions: "Rec",
    rec_tds:  "Rec TDs",
    any_tds:  "xTD",
  };

  const WEEKLY_SOURCE_LABEL = {
    interpolated: "Kalshi ladder: interpolated 50% strike",
    fitted: "Fitted estimate: ladder never crosses 50%",
    expected: "Expected count: sum of P(X ≥ k) across the ladder",
    books: "Sportsbook consensus: median across books",
    "dk-td": "DraftKings anytime-TD price, de-vigged (P of 1+, so slightly low)",
    projected: "PROJECTION, not a market price: season estimate / 17",
  };

  const LINEUP_SLOTS = [
    { key: "QB", label: "QB", accepts: ["QB"] },
    { key: "RB1", label: "RB", accepts: ["RB"] },
    { key: "RB2", label: "RB", accepts: ["RB"] },
    { key: "WR1", label: "WR", accepts: ["WR"] },
    { key: "WR2", label: "WR", accepts: ["WR"] },
    { key: "TE", label: "TE", accepts: ["TE"] },
    { key: "FLEX1", label: "FLEX", accepts: ["RB", "WR", "TE"] },
    { key: "FLEX2", label: "FLEX", accepts: ["RB", "WR", "TE"] },
  ];

  const SLOT_ACCEPTS = {
    QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"],
    FLEX: ["RB", "WR", "TE"],
    WRRB_FLEX: ["RB", "WR"],
    REC_FLEX: ["WR", "TE"],
    SUPER_FLEX: ["QB", "RB", "WR", "TE"],
    K: ["K"], DEF: ["DEF"], DST: ["DEF"],
  };

  /* Short labels for Sleeper's slot names.
   *
   * Sleeper calls a superflex slot "SUPER_FLEX" and a receiver-flex
   * "REC_FLEX". Rendered raw, a ten-character badge forced the Slot column
   * nearly twice as wide as the four slots that actually need it, and read as
   * "SUPER_FLEXKyler Murray" once the name ran into it.
   */
  const SLOT_LABELS = {
    SUPER_FLEX: "SFLEX",
    WRRB_FLEX: "W/R",
    REC_FLEX: "W/T",
    DST: "DEF",
    IDP_FLEX: "IDP",
  };
  /* Defensive-player slots (2026-12-27). No market prices a linebacker, and
   * the player map holds offense, kickers and defenses only, so an IDP slot
   * read "nobody eligible" and the league's defenders "Not recognised ...
   * usually a very recent signing". Both now say what is really going on. */
  const IDP_SLOTS = new Set(["DL", "LB", "DB", "IDP_FLEX"]);
  const IDP_SLOT_TEXT = "defensive player: no market prices these, so set this slot yourself";

  function slotLabel(slot) {
    return SLOT_LABELS[slot] || slot;
  }


  const SLEEPER_API = "https://api.sleeper.app/v1";

  const SLEEPER_LS_KEY = "nflprops.sleeperUser";

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  }

  function normPlayerName(s) {
    if (!s) return "";
    let out = s.toLowerCase();
    out = out.replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, "");
    out = out.replace(/[^a-z0-9 ]/g, " ");
    out = out.replace(/\s+/g, " ").trim();
    // Canonicalize the first token if it's a known nickname
    const parts = out.split(" ");
    if (parts.length >= 2 && FIRST_NAME_ALIASES[parts[0]]) {
      parts[0] = FIRST_NAME_ALIASES[parts[0]];
      out = parts.join(" ");
    }
    return FULL_NAME_ALIASES[out] || out;
  }

  function altPlayerKey(s) {
    const n = normPlayerName(s);
    if (!n) return "";
    const parts = n.split(" ");
    if (parts.length < 2) return n;
    return parts[0][0] + " " + parts[parts.length - 1];
  }

  function buildProjLookup(data) {
    const byKey = new Map();
    const byAlt = new Map();
    if (!data || !Array.isArray(data.players)) return { byKey, byAlt };
    for (const p of data.players) {
      const k = normPlayerName(p.name);
      const a = altPlayerKey(p.name);
      if (k && !byKey.has(k)) byKey.set(k, p);
      if (a && !byAlt.has(a)) byAlt.set(a, p);
    }
    return { byKey, byAlt };
  }

  function lookupProj(lut, name) {
    return lut.byKey.get(normPlayerName(name)) || lut.byAlt.get(altPlayerKey(name)) || null;
  }

  /* Exact-name lookup, for when a wrong match would be worse than no match.
   *
   * lookupProj falls back to an initial-plus-surname key, which is wrong for
   * copying numbers: it handed CJ Williams (0.045 expected TDs, a deep bench
   * receiver) Caleb Williams's 16.7-point quarterback projection, and the same
   * key collides A.J. Brown with Amon-Ra St. Brown. It is not safe for a
   * position either, which is what projPositionOf is for.
   */
  function lookupProjExact(lut, name) {
    return lut.byKey.get(normPlayerName(name)) || null;
  }

  /* Sleeper's position for a name, exact match only, or null.
   *
   * The leagues live on Sleeper, so it decides which slot a player can fill.
   * A name two players share at different positions answers null rather than
   * guessing.
   */
  let sleeperPosCache = { pm: null, map: new Map() };
  function sleeperPositionOf(name) {
    const pm = (cache["sleeperPlayers"] || {}).players || null;
    if (!pm) return null;
    if (sleeperPosCache.pm !== pm) {
      const map = new Map();
      for (const e of Object.values(pm)) {
        if (!Array.isArray(e) || !["QB", "RB", "WR", "TE"].includes(e[1])) continue;
        const k = normPlayerName(e[0]);
        map.set(k, map.has(k) && map.get(k) !== e[1] ? "" : e[1]);
      }
      sleeperPosCache = { pm, map };
    }
    return sleeperPosCache.map.get(normPlayerName(name)) || null;
  }

  /* A player's position: an exact projection row, then Sleeper, then the
   * loose initial-plus-surname match (2026-12-09).
   *
   * The pool used to skip Sleeper and fall straight to the loose match for
   * players no projection lists, mostly backups priced only to score. That
   * called CJ Williams a QB (Caleb Williams's row) and David Martin-Robinson,
   * a Titans tight end, a WR; a free agent's position is the slot he is
   * offered for. Vegas Projections already read Sleeper here.
   */
  function projPositionOf(name, clayLut, fpLut) {
    const exact = lookupProjExact(clayLut, name) || lookupProjExact(fpLut, name);
    if (exact && exact.position) return exact.position;
    const s = sleeperPositionOf(name);
    if (s) return s;
    const loose = lookupProj(clayLut, name) || lookupProj(fpLut, name);
    return (loose && loose.position) || null;
  }

  function lineUnderFilter(stat) {
    if (!stat || stat.line == null) return null;
    // A projected fill is not a book, so the book filter has no opinion on it.
    // Dropping it here would make unticking one sportsbook silently delete a
    // projection that sportsbook never provided.
    if (stat.lineSource === "projected") return stat.line;
    if (booksAllOff) return null;
    if (!activeBooks.size) return stat.line;
    // Detect a multi-book stat by the presence of quotes rather than by
    // lineSource, which is added during the merge and absent on raw feed data.
    const quotes = stat.quotes || [];
    if (!quotes.length) {
      // Single-source stats are in or out wholesale. Kalshi records its
      // lineSource as the METHOD used to read its ladder -- interpolated,
      // fitted, assumed-sigma, expected -- not as the venue, so those all map
      // back to the one pseudo-book the checkbox offers.
      const venue = KALSHI_METHODS.has(stat.lineSource) ? "kalshi" : stat.lineSource;
      return activeBooks.has(venue) ? stat.line : null;
    }
    const kept = quotes.filter((q) => activeBooks.has(q.book));
    if (!kept.length) return null;
    const lines = kept.map((q) => q.line).sort((x, y) => x - y);
    const mid = lines.length % 2
      ? lines[(lines.length - 1) / 2]
      : (lines[lines.length / 2 - 1] + lines[lines.length / 2]) / 2;
    return Math.round(mid * 100) / 100;
  }

  // Half-PPR points from a set of market lines.
  //
  // This reads through the book filter. It did not, which meant the Manual
  // Roster tab's "price from these books" control did nothing at all: the pool
  // caches each player's points from here, so unticking Kalshi still left Josh
  // Allen with his xTD 0.75 and an unchanged 23.3. The Sleeper tab was fine
  // because it scores through leaguePoints, which always filtered.
  function weeklyPoints(stats, format) {
    const v = {};
    for (const k of ["pass_yds", "pass_tds", "rush_yds", "rec_yds", "any_tds", "receptions"]) {
      v[k] = lineUnderFilter(stats[k]);
    }
    return pointsFromLines(v, format);
  }

  // The scoring itself, from plain numbers ({stat: line}). weeklyPoints feeds
  // it the book-filtered lines; the Book Spread view feeds it one book's own
  // lines, so both score a line exactly the same way.
  function pointsFromLines(lines, format) {
    const g = (k) => {
      const v = lines[k];
      return v == null ? 0 : v;
    };
    let pts = 0;
    pts += g("pass_yds") * 0.04;
    pts += g("pass_tds") * 4;
    pts += g("rush_yds") * 0.1;
    pts += g("rec_yds") * 0.1;
    // any_tds is an EXPECTED count of rushing+receiving TDs, both worth 6.
    // Kalshi posts no split per-game rush/rec TD market, so this single number
    // carries all non-passing scoring. Passing TDs are separate and already
    // counted above, so there is no double count for a QB.
    pts += g("any_tds") * 6;
    if (format === "ppr") pts += g("receptions") * 1.0;
    else if (format === "half") pts += g("receptions") * 0.5;
    return Math.round(pts * 100) / 100;
  }


  function leaguePoints(stats, scoring, position) {
    // Same book filter Start/Sit uses, so a book unticked on either tab means
    // the same thing: re-derive the line from only the books still selected.
    const g = (k) => {
      const v = lineUnderFilter(stats[k]);
      return v == null ? 0 : v;
    };
    // Yardage and TD rates come from the league (2026-10-19). They were
    // hard-coded to Sleeper's defaults, so a league paying 1 point per 20
    // passing yards (0.05) or 4 for a receiving TD was projected as if it
    // were standard. Sleeper sends every rate in scoring_settings; a missing
    // one falls back to its default.
    const raw = scoring.raw || {};
    const rate = (k, dflt) => (typeof raw[k] === "number" ? raw[k] : dflt);
    // any_tds is one expected count for rushing + receiving, with no split
    // market to separate them. When a league scores the two differently,
    // use the rate for the way this position mostly scores.
    const rushTd = rate("rush_td", 6), recTd = rate("rec_td", 6);
    const anyTd = rushTd === recTd ? rushTd
                : (position === "QB" || position === "RB") ? rushTd : recTd;
    let pts = 0;
    pts += g("pass_yds") * rate("pass_yd", 0.04);
    pts += g("pass_tds") * (scoring.passTd != null ? scoring.passTd : 4);
    pts += g("rush_yds") * rate("rush_yd", 0.1);
    pts += g("rec_yds") * rate("rec_yd", 0.1);
    pts += g("any_tds") * anyTd;
    const rec = g("receptions");
    pts += rec * (scoring.rec || 0);
    // A TE premium is per reception on top of the base rate.
    if (position === "TE" && scoring.bonusRecTe) pts += rec * scoring.bonusRecTe;
    // Per-position reception bonuses some leagues add for backs and receivers.
    if (position === "RB") pts += rec * rate("bonus_rec_rb", 0);
    if (position === "WR") pts += rec * rate("bonus_rec_wr", 0);
    // Stats no book prices, estimated from the lines that imply them
    // (2026-12-26), each counted only where the league scores it. Ratios from
    // weeks 1-15 of the lines archive: 0.26 carries per rushing-yard line (QB
    // 0.257, RB 0.262), 0.090 completions and 0.0032 interceptions per
    // passing-yard line (0.71 a game at a 223-yard line). Leaving them out
    // put RBs 2.2 points low in a league paying 0.1 a carry and 0.1 a
    // completion, and every QB about 0.7 high on his interceptions, which
    // tilted superflex calls toward quarterbacks.
    const CARRIES_PER_RUSH_YD = 0.26, CMP_PER_PASS_YD = 0.090, INT_PER_PASS_YD = 0.0032;
    const rushYds = g("rush_yds"), passYds = g("pass_yds");
    pts += rushYds * CARRIES_PER_RUSH_YD * rate("rush_att", 0);
    pts += passYds * CMP_PER_PASS_YD * rate("pass_cmp", 0);
    pts += passYds * INT_PER_PASS_YD * rate("pass_int", 0);
    return Math.round(pts * 100) / 100;
  }

  // -- Defense and kicker scoring from the game line ---------------------------
  // Neither position has a prop market worth using. Kalshi posts team-sack,
  // team-turnover and D/ST-touchdown series but leaves every rung unquoted
  // (bid=None/ask=None across the board, checked 2026-09-23), and The Odds API
  // sells no D/ST or K props at all. What both positions DO reduce to is the
  // game line, which is quoted everywhere and is what the books themselves use
  // to price team props.
  //
  // The chain is: total and spread -> each team's implied points -> the fantasy
  // components. Sleeper's own scoring settings supply the rates, so a league
  // that pays 10 for a shutout and one that pays 5 get different numbers off
  // the same line.
  //
  // Backtested against weeks 1-2 of 2026 (63 team-games). The components line
  // up: sacks 2.33 modelled against 2.32-2.41 actual, takeaways 1.11 against
  // 0.91-1.35, points-allowed SD 10.8 against 10.3-11.0. The mean sits about a
  // point low, which is the defensive touchdowns it cannot foresee.
  //
  // What it cannot do is spread: model SD is ~1.4 where real D/ST scores swing
  // ~6. That is inherent -- a game line knows the expected game script and
  // nothing about the pick-six that decides the week -- so these numbers rank
  // defenses sensibly and should not be read as forecasts of an actual score.

  const DST_TEAM_ALIASES = { JAX: "JAC", WSH: "WAS", LAR: "LAR", LA: "LAR" };

  function teamKey(t) {
    const k = String(t || "").toUpperCase();
    return DST_TEAM_ALIASES[k] || k;
  }

  // The Odds API returns every game it has posted, which runs several weeks
  // ahead -- each team appears more than once. Take the team's SOONEST game
  // that has not already kicked off, so a defense is never scored off next
  // week's line.
  /* When this NFL week ends: the coming Tuesday, 08:00 UTC.
   *
   * The week rolls over on Tuesday (Monday night ends by ~04:00 UTC). Before
   * that cut it is this Tuesday; from Tuesday morning on, the next one, which
   * takes in the whole coming week. Shared by the coverage banner and the
   * game-line lookup, which both used to reach into the following week.
   */
  function weekEndAfter(now) {
    const d = new Date(now);
    let end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8) +
      ((2 - d.getUTCDay() + 7) % 7) * 86400000;
    if (end <= now) end += 7 * 86400000;
    return end;
  }

  function gameLineFor(team) {
    const gl = cache["gamelines"];
    if (!gl || !Array.isArray(gl.games)) return null;
    const t = teamKey(team);
    const now = Date.now();
    // A team on bye has no game this week. Without this cut its NEXT week's
    // game was taken instead: on 2026-10-26 Tyler Bass (Bills, bye) was offered
    // as a kicker pickup priced off BAL@BUF, a week away, and a starting
    // kicker or defense on bye would have been projected the same way.
    const weekEnd = weekEndAfter(now);
    let best = null, bestAt = Infinity;
    for (const g of gl.games) {
      if (!g.teams || !g.teams[t]) continue;
      const at = g.kickoff ? Date.parse(g.kickoff) : NaN;
      if (!isNaN(at) && at >= weekEnd) continue;
      // A game already under way is still this week's game: keep it rather
      // than skipping ahead, and let the played/locked check retire the slot.
      const score = isNaN(at) ? 0 : (at < now ? now - at : at - now);
      const future = isNaN(at) || at >= now - 4 * 3600 * 1000;
      if (!future) continue;
      if (score < bestAt) { bestAt = score; best = g; }
    }
    if (!best) return null;
    return { ...best.teams[t], matchup: best.matchup, total: best.total,
             kickoff: best.kickoff,
             opp: t === best.home ? best.away : best.home };
  }

  // Probability the opponent lands in each Sleeper points-allowed bucket.
  //
  // NFL team scores are roughly Poisson-ish in shape but overdispersed, and the
  // buckets are wide, so a normal approximation around the implied total is
  // close enough and far more stable than a discrete model fit to one number.
  // SD of a single team's score around its closing implied total. Refit
  // 2026-12-26 on 382 team-games of the lines archive (weeks 1-15 of 2026):
  // 8.12 in weeks 1-8, 8.56 in weeks 9-15, 8.36 pooled. Fitting on weeks 1-8 and
  // scoring 9-15, 8.5 had the best holdout likelihood (-322.9, against -327.3 at
  // the old 10.3). Was 9.7, then 10.8 and 10.3 on two and three weeks' data,
  // which is why it is not set from one slate.
  const SCORE_SD = 8.5;

  function normCdf(x) {
    // Abramowitz & Stegun 7.1.26 via erf.
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t -
                    0.284496736) * t + 0.254829592) * t *
              Math.exp(-x * x / 2);
    return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
  }

  function bucketProbs(mean) {
    // Bucket edges match Sleeper's pts_allow_* keys.
    const edges = [0, 6, 13, 20, 27, 34];
    const p = (v) => normCdf((v + 0.5 - mean) / SCORE_SD);
    const c = edges.map(p);
    return {
      pts_allow_0: c[0],
      pts_allow_1_6: c[1] - c[0],
      pts_allow_7_13: c[2] - c[1],
      pts_allow_14_20: c[3] - c[2],
      pts_allow_21_27: c[4] - c[3],
      pts_allow_28_34: c[5] - c[4],
      pts_allow_35p: 1 - c[5],
    };
  }

  // Expected sacks and takeaways scale with how much the opponent trails and
  // has to throw. Refit 2026-12-26 on 382 team-games (weeks 1-15 of 2026):
  // 2.42 sacks per team-game plus 0.061 per point of favouredness, and 1.19
  // takeaways (0.75 interceptions, 0.43 fumble recoveries). It was 2.20 and
  // 1.16 from weeks 1-3; sacks rose as the season went on.
  //
  // Each point of favouredness is worth a little of both, since trailing teams
  // pass more and pass worse.
  function dstVolume(spread) {
    const fav = -(spread || 0);              // +7 means a 7-point favourite
    return {
      sacks: Math.max(0.8, 2.42 + fav * 0.061),
      takeaways: Math.max(0.35, 1.19 + fav * 0.030),
    };
  }

  // Probability the defense allows yards in each of Sleeper's yds_allow_*
  // buckets. Yards allowed track the opponent's implied points: 142 + 8.56 per
  // implied point, residual SD 72 (382 team-games, weeks 1-15 of 2026). A
  // league that does not score yards allowed has none of these keys, so they
  // add nothing there. Until 2026-12-26 they were ignored even in leagues that
  // pay +6 to -6 for them.
  function yardsAllowedProbs(oppImplied) {
    const mean = 142.2 + 8.56 * oppImplied, sd = 72.4;
    const edges = [["yds_allow_0_100", 99], ["yds_allow_100_199", 199],
      ["yds_allow_200_299", 299], ["yds_allow_300_349", 349],
      ["yds_allow_350_399", 399], ["yds_allow_400_449", 449],
      ["yds_allow_450_499", 499], ["yds_allow_500_549", 549]];
    const out = {};
    let prev = 0;
    for (const [k, e] of edges) {
      const c = normCdf((e + 0.5 - mean) / sd);
      out[k] = c - prev;
      prev = c;
    }
    out.yds_allow_550p = 1 - prev;
    return out;
  }

  function dstPoints(team, scoring) {
    const line = gameLineFor(team);
    if (!line) return null;
    const sc = (scoring && scoring.raw) || {};
    const n = (k, d) => (sc[k] != null ? sc[k] : d);

    const probs = bucketProbs(line.oppImplied);
    let pts = 0;
    for (const k of Object.keys(probs)) pts += probs[k] * n(k, 0);
    const yds = yardsAllowedProbs(line.oppImplied);
    for (const k of Object.keys(yds)) pts += yds[k] * n(k, 0);

    const vol = dstVolume(line.spread);
    pts += vol.sacks * n("sack", 1);

    // Sleeper splits a takeaway into interception and fumble recovery: 63/37
    // over weeks 1-15. Forced fumbles are their own stat, 0.67 a game (more
    // than the 0.43 recoveries, since the offense recovers some); they were
    // scored as one per recovery until 2026-12-26.
    const ints = vol.takeaways * 0.63;
    const fums = vol.takeaways * 0.37;
    pts += ints * n("int", 2);
    pts += fums * n("fum_rec", 2);
    pts += vol.takeaways * 0.56 * n("ff", 0);

    // Rare events, per team-game over weeks 1-15 of 2026: 0.058 defensive
    // touchdowns, 0.024 special-teams touchdowns, 0.018 safeties and 0.058
    // blocked kicks (22, 9, 7 and 22 events).
    pts += 0.058 * n("def_td", 6);
    pts += 0.024 * n("def_st_td", 6);
    pts += 0.018 * n("safe", 2);
    pts += 0.058 * n("blk_kick", 2);

    return {
      points: Math.round(pts * 100) / 100,
      matchup: line.matchup,
      oppImplied: line.oppImplied,
      spread: line.spread,
      detail: { sacks: vol.sacks, takeaways: vol.takeaways, probs, yds },
    };
  }

  // A kicker's team total splits into touchdowns and stalled drives. Roughly,
  // a team scoring T points gets there via ~T/9.3 touchdowns and ~T/10.5 field
  // goals; the residual after TDs and FGs is two-point and defensive scoring,
  // which the kicker does not touch.
  // Share of field-goal attempts that are converted. Measured over 128
  // team-games of the 2026 season: 1.95 attempts and 1.69 makes per team-game.
  // This matters because `fgs` below is an ATTEMPT count -- the miss term needs
  // it to be -- while every scoring term pays a per-MAKE rate. Without this
  // factor each attempt was scored as though it converted, overstating kickers
  // by about 1.4 points a week and 1.9 in a high-total game.
  const FG_MAKE_RATE = 0.867;

  function kickerPoints(team, scoring) {
    const line = gameLineFor(team);
    if (!line) return null;
    const sc = (scoring && scoring.raw) || {};
    const n = (k, d) => (sc[k] != null ? sc[k] : d);
    const T = line.implied;

    const tds = Math.max(0, T / 9.3);
    // 11.6 from the 2026 season: 22.72 mean points scored / 1.95 attempts
    // per team-game. Was 10.5, which predicted 2.16 attempts against 1.95.
    const fgs = Math.max(0, T / 11.6);
    const xps = tds * 0.94;                  // conversion rate, net of 2-pt tries

    // FG distance mix, league-average: most attempts are 30-49 yards. Leagues
    // that pay per yard instead of per bucket are handled by fgm_yds.
    const mix = { fgm_0_19: 0.02, fgm_20_29: 0.17, fgm_30_39: 0.30,
                  fgm_40_49: 0.30, fgm_50p: 0.21 };
    let pts = 0;
    let bucketed = false;
    for (const k of Object.keys(mix)) {
      let rate = n(k, null);
      if (k === "fgm_50p" && rate == null) {
        // Some leagues split 50+ into 50-59 and 60+.
        const a = n("fgm_50_59", null), b = n("fgm_60p", null);
        if (a != null || b != null) {
          rate = (a || 0) * 0.85 + (b || 0) * 0.15;
        }
      }
      if (rate) { pts += fgs * FG_MAKE_RATE * mix[k] * rate; bucketed = true; }
    }
    // Flat per-make and per-yard scoring, for leagues that use them instead.
    pts += fgs * FG_MAKE_RATE * n("fgm", 0);
    pts += fgs * FG_MAKE_RATE * 38 * n("fgm_yds", 0);
    if (!bucketed && !n("fgm", 0) && !n("fgm_yds", 0)) {
      pts += fgs * FG_MAKE_RATE * 3;
    }

    pts += xps * n("xpm", 1);
    // Deliberately NOT multiplied by FG_MAKE_RATE: this term is about the
    // attempts that do NOT convert, so it needs the raw attempt count.
    // 1 - 0.867 = 0.133, close to the 0.16 already here; left as measured.
    pts += fgs * 0.133 * n("fgmiss", 0);

    return {
      points: Math.round(pts * 100) / 100,
      matchup: line.matchup,
      implied: T,
      detail: { fgs, xps },
    };
  }

  // One entry point so callers do not have to branch on position.
  function specialPoints(position, team, scoring) {
    if (position === "DEF") return dstPoints(team, scoring);
    if (position === "K") return kickerPoints(team, scoring);
    return null;
  }

  // -- Coverage / freshness ----------------------------------------------------
  // Sportsbooks do not post player props for Sunday games until roughly
  // Thursday night. Measured on week 2: a Saturday pull had 15 games and 206
  // player-games priced; a Wednesday pull of week 3 had the Thursday-night
  // game fully priced and four Sunday games with nothing at all.
  //
  // Without saying so, a midweek board looks like a confident projection of
  // zero for half the slate, which is how "my starter is missing" reads as the
  // page being broken. This measures how much of the slate is actually priced
  // and warns while it is still filling in.
  function coverageState() {
    const gl = cache["gamelines"];
    const wkd = cache["weekly"];
    if (!gl || !Array.isArray(gl.games) || !wkd) return null;

    const now = Date.now();
    /* This week's games only: those before the coming Tuesday, 08:00 UTC.
     *
     * "The next 16 games on the odds feed" stood in for this week, but the feed
     * also carries next week. Once most of a slate had kicked off, the 16 were
     * Sunday and Monday night plus fourteen week-8 games, and the banner said
     * "2 of 16 games have player props posted. Still waiting on: CARGB, ARIDAL,
     * ..." about games a week away (Sunday night, 2026-10-25). weekly.json's
     * day codes do not settle it either: Kalshi had already opened the next
     * Thursday game, so "26OCT29" was among them. An NFL week rolls over on
     * Tuesday -- Monday night ends by ~04:00 UTC -- so that is the cut. Before
     * it, the cut is this Tuesday; from Tuesday morning on, the next one, which
     * takes in the whole coming week.
     */
    const weekEnd = weekEndAfter(now);
    const upcoming = gl.games
      .filter((g) => g.kickoff && Date.parse(g.kickoff) > now - 4 * 3600 * 1000 &&
                     Date.parse(g.kickoff) < weekEnd)
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
      .slice(0, 16);
    if (!upcoming.length) return null;

    // A game counts as priced when books quote player props for it, which is
    // what the lineup optimizer actually needs. Kalshi alone is not enough --
    // it posts ladders for games the books have not opened yet.
    const byGame = new Map();
    const od = cache["oddsapi"];
    for (const pl of ((od && od.players) || [])) {
      const m = (pl.matchup || "").trim();
      if (m) byGame.set(m, (byGame.get(m) || 0) + 1);
    }
    let priced = 0;
    const thin = [];
    for (const g of upcoming) {
      const n = byGame.get(g.matchup) || 0;
      if (n >= 6) priced++;
      else thin.push({ matchup: g.matchup, n, kickoff: g.kickoff });
    }
    const nextKick = Date.parse(upcoming[0].kickoff);
    return {
      total: upcoming.length, priced, thin,
      games: new Set(upcoming.map((g) => g.matchup)),
      hoursToFirst: (nextKick - now) / 3600000,
    };
  }



  /* Is the prop data describing a slate that has already been played?
   *
   * These come apart between Monday night's game and the next props run (the
   * Odds API bills per request), so between runs weekly.json keeps describing a
   * finished week. On 2026-10-06 the board read "Week 4" while week 5 was being
   * played, with all 349 props for completed games and nothing saying so.
   *
   * Compared by date rather than week number: gamelines.json carries no per-game
   * week field, so this reads weekly.json's own kickoff day codes (26OCT05) and
   * asks whether the schedule still has kickoffs ahead of the last of them.
   */
  const KICK_MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
                        JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

  function parseKickCode(code) {
    // "26OCT05" -> Date(2026-10-05). Returns null on anything unexpected, so a
    // format change degrades to "no warning" rather than a wrong warning.
    const m = /^(\d{2})([A-Z]{3})(\d{2})$/.exec(String(code || "").trim());
    if (!m) return null;
    const mon = KICK_MONTHS[m[2]];
    if (mon === undefined) return null;
    return Date.UTC(2000 + Number(m[1]), mon, Number(m[3]));
  }

  function staleWeekState() {
    const wkd = cache["weekly"];
    const gl = cache["gamelines"];
    if (!wkd || !gl || !Array.isArray(gl.games)) return null;
    const now = Date.now();
    const ahead = gl.games
      .filter((g) => g.kickoff && Date.parse(g.kickoff) > now)
      .map((g) => Date.parse(g.kickoff));
    if (!ahead.length) return null;              // nothing scheduled: offseason

    // Group the props by game. A game is over 4h after its kickoff when
    // gamelines has the time, else 36h after the start of its kickoff day (a
    // game can run ~6h past midnight UTC).
    //
    // Judged per game, not by the last kickoff day, because Kalshi can open a
    // game's markets early with only its two defense lines: on 2026-10-27
    // weekly.json held week 7's 297 played rows plus CAR and GB D/ST for the
    // Thursday after, and the old last-day test read that as a live week. A
    // game still to come only counts as live if it prices a player.
    const kickAt = new Map(gl.games.filter((g) => g.matchup && g.kickoff)
      .map((g) => [g.matchup, Date.parse(g.kickoff)]));
    const games = new Map();
    for (const p of wkd.players || []) {
      const day = parseKickCode(p.kickoff);
      if (!day) continue;
      const key = p.game || (p.kickoff + ":" + (p.matchup || ""));
      let g = games.get(key);
      if (!g) {
        const at = kickAt.get(p.matchup);
        const end = isFinite(at) ? at + 4 * 3600 * 1000 : day + 36 * 3600 * 1000;
        g = { day, end, over: end <= now, rows: 0, players: false };
        games.set(key, g);
      }
      g.rows += 1;
      if (!/D\/ST$/i.test(String(p.name || "").trim())) g.players = true;
    }
    if (!games.size) return null;
    const all = [...games.values()];
    if (all.some((g) => !g.over && g.players)) return null;   // a live slate
    const played = all.filter((g) => g.over);
    if (!played.length) return null;
    return {
      dataWeek: Number(wkd.week) || null,
      lastPropDay: Math.max.apply(null, played.map((g) => g.day)),
      // When the last played game ended, for "finished yesterday". The day code
      // alone is midnight UTC, which made a Monday night game read as two days
      // ago by Tuesday evening.
      finishedAt: Math.max.apply(null, played.map((g) => g.end)),
      nextKickoff: Math.min.apply(null, ahead),
      lastUpdated: wkd.lastUpdated || null,
      // Defense lines for a game still to come, which the banner must not
      // call played.
      leftover: all.filter((g) => !g.over).reduce((n, g) => n + g.rows, 0),
    };
  }

  // When the newest line file was written, for the pages' meta lines. Vegas
  // Projections showed it; Start/Sit and Book Spread did not (2026-12-27).
  function linesAsOf() {
    const asOf = [cache["oddsapi"], cache["weekly"]]
      .map((f) => Date.parse((f && f.lastUpdated) || "")).filter(isFinite);
    return asOf.length ? new Date(Math.max(...asOf)).toLocaleString("en-US",
      { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  }

  // Sleeper's stats for the week did not load: say what that leaves unknown.
  function statsFailedBanner() {
    if (!sleeperPlayedFailed) return "";
    return '<div class="coverage-note"><strong>Sleeper\'s results for this week ' +
      "could not be loaded.</strong> Points already scored are not shown, and a " +
      "player whose game was earlier in the week may still be listed as to play. " +
      "Reload to try again.</div>";
  }

  function staleWeekBanner() {
    const s = staleWeekState();
    if (!s) return "";
    const days = Math.round((Date.now() - (s.finishedAt || s.lastPropDay)) / 86400000);
    return '<div class="coverage-note stale-week">' +
      "<strong>" +
      (s.dataWeek ? "These prices are from week " + s.dataWeek + ", whose games "
                  : "These prices are for games that ") +
      "finished " + (days <= 1 ? "yesterday" : days + " days ago") +
      ".</strong> " + (s.leftover
        ? "Apart from " + s.leftover + " defense line" + (s.leftover === 1 ? "" : "s") +
          " for a later game, every line below is for a game already played, " +
          "so none of it can set a lineup. "
        : "Every line below is for a game already played, so none of it " +
          "can set a lineup. ") +
      "The next scheduled refresh replaces these lines with the coming week's. " +
      "Until then this is a record of a past week, not a projection." +
      (s.lastUpdated
        ? ' <span class="coverage-sub">Last refreshed ' +
          escapeHtml(String(s.lastUpdated).slice(0, 16).replace("T", " ")) +
          " UTC.</span>"
        : "") +
      "</div>";
  }

  function coverageBanner() {
    const c = coverageState();
    if (!c || !c.thin.length) return "";
    // Close to kickoff a missing line is real information -- the book has
    // decided not to price him. Days out it is just early.
    const early = c.hoursToFirst > 20;
    const names = c.thin.map((t) => escapeHtml(t.matchup)).join(", ");
    return '<div class="coverage-note' + (early ? " early" : "") + '">' +
      "<strong>" + c.priced + " of " + c.total +
      " games have player props posted.</strong> " +
      (early
        ? "Books do not open most Sunday props until Thursday night, so the " +
          "board fills in over the next day or two. Players in an unpriced " +
          "game are listed under <em>No market projection</em> rather than " +
          "ranked: that is a missing line, not a low projection."
        : "Still waiting on: " + names + ". Players in those games are listed " +
          "under <em>No market projection</em> rather than ranked.") +
      (early ? " Waiting on " + names + "." : "") +
      "</div>";
  }

  /* Chips for the game-line positions.
   *
   * These used to read "opp 20.0sk 2.5to 1.2", which is three problems at
   * once: the class was stat-chip, which does not exist in the stylesheet, so
   * they rendered as unstyled text with no spacing or borders and ran into each
   * other; the abbreviations were opaque; and nothing said these come from the
   * game line rather than a player prop. Same markup as weeklyChips now, with
   * labels that read as words.
   */
  function specialChips(p) {
    const sp = p && p.special;
    if (!sp) return "";
    const chip = (label, value, title) =>
      '<span class="market-chip src-gameline" title="' + escapeHtml(title) + '">' +
      '<span class="mk-label">' + escapeHtml(label) + "</span> " +
      escapeHtml(value) + "</span>";

    const line = "Derived from the game line, not a player prop: no book " +
      "prices kickers or defenses directly.";
    const out = [];
    if (p.position === "DEF") {
      out.push(chip("Opp pts", sp.oppImplied.toFixed(1),
        "Points the opponent is expected to score, from the spread and total. " +
        "This is what drives the points-allowed buckets, which is most of D/ST " +
        "scoring. " + line));
      out.push(chip("Sacks", sp.detail.sacks.toFixed(1),
        "Expected sacks. Scales with how big a favourite this defense is, " +
        "since trailing teams pass more. " + line));
      out.push(chip("Takeaways", sp.detail.takeaways.toFixed(1),
        "Expected interceptions plus fumble recoveries. " + line));
    } else {
      out.push(chip("Team pts", sp.implied.toFixed(1),
        "Points this kicker's own team is expected to score, from the spread " +
        "and total. It splits into the field goals and extra points below. " +
        line));
      // detail.fgs is ATTEMPTS (see kickerPoints); the chip says made, so it
      // shows makes (2026-12-26: it showed 1.9 attempts as "made", 1.7 real).
      out.push(chip("FG", (sp.detail.fgs * FG_MAKE_RATE).toFixed(1),
        "Expected field goals made. " + line));
      out.push(chip("XP", sp.detail.xps.toFixed(1),
        "Expected extra points made. " + line));
    }
    return out.join("");
  }

  function weeklyChips(p) {
    const order = ["pass_yds", "pass_tds", "rush_yds", "receptions", "rec_yds", "any_tds"];
    const parts = [];
    for (const k of order) {
      const s = p.stats[k];
      if (!s || s.line == null) continue;
      const dec = k === "any_tds" ? 2
                : (k.endsWith("_tds") || k === "receptions") ? 1 : 0;
      const cls = s.lineSource === "fitted" ? "src-fit"
                : s.lineSource === "books" ? "src-fanduel"
                : s.lineSource === "dk-td" ? "src-bovada" : "src-kalshi";
      const mark = s.lineSource === "fitted" ? "~" : "";
      // Name each book and the number it posted, so a consensus is auditable
      // rather than a black box. Books that agree collapse to one line; the
      // interesting case is the one that disagrees.
      let detail;
      if (s.lineSource === "books") {
        const q = (s.quotes || []).slice()
          .sort((x, y) => x.line - y.line || x.book.localeCompare(y.book));
        detail = q.length
          ? q.map((x) => `${BOOK_LABEL[x.book] || x.book} ${x.line}` +
                         (x.odds != null ? ` (${x.odds > 0 ? "+" : ""}${x.odds})` : ""))
             .join("\n")
          : `${s.books} book${s.books === 1 ? "" : "s"}`;
        if (s.min !== s.max) detail += `\nspread ${s.min}–${s.max}`;
      } else if (s.lineSource === "dk-td") {
        detail = `DraftKings ${s.odds}`;
      } else {
        detail = `${s.rungs} strikes`;
      }
      // A line the book filter excluded still shows, struck through, so it is
      // obvious the number exists and why it is not counted -- rather than the
      // stat silently vanishing and the total dropping for no visible reason.
      const off = lineUnderFilter(s) == null;
      parts.push(
        `<span class="market-chip ${cls}${off ? " stat-off" : ""}" ` +
        `title="${escapeHtml(WEEKLY_SOURCE_LABEL[s.lineSource] || "")}\n${escapeHtml(detail)}">` +
        `<span class="mk-label">${escapeHtml(STAT_LABELS[k] || k)}</span> ` +
        `${mark}${s.line.toFixed(dec)}</span>`
      );
    }
    return `<div class="markets">${parts.join("")}</div>`;
  }

  function bookToggleHTML() {
    const counts = new Map();
    const oa = cache["oddsapi"];
    if (oa && Array.isArray(oa.players)) {
      for (const p of oa.players) {
        for (const v of Object.values(p.stats || {})) {
          for (const q of (v.quotes || [])) {
            counts.set(q.book, (counts.get(q.book) || 0) + 1);
          }
        }
      }
    }
    // Kalshi's count is the lines it actually supplies: those no sportsbook
    // posted (a books' stat ignores Kalshi). It was the number of players
    // Kalshi lists, ~300, so unticking it promised a big change and usually
    // moved nothing (2026-12-27).
    let kalshiUsed = 0;
    if (cache["weekly"]) {
      const booked = new Set();
      for (const p of ((oa && oa.players) || [])) {
        for (const [k, v] of Object.entries(p.stats || {})) {
          if (v && v.line != null && (v.quotes || []).length) booked.add(normPlayerName(p.name) + "|" + k);
        }
      }
      for (const p of (cache["weekly"].players || [])) {
        for (const [k, v] of Object.entries(p.stats || {})) {
          if (v && v.line != null && !booked.has(normPlayerName(p.name) + "|" + k)) kalshiUsed++;
        }
      }
      counts.set("kalshi", kalshiUsed);
    }

    // On a cold open nothing is cached yet, and returning "" left the box
    // blank until something forced a redraw -- which looked like the toggles
    // needing a click to appear. Fall back to the known sources with no counts
    // so the control is always present; real counts fill in on the redraw.
    if (!counts.size) {
      for (const b of ["fanduel", "draftkings", "bovada", "betonlineag",
                       "betrivers", "betmgm", "fanatics", "kalshi"]) {
        counts.set(b, 0);
      }
    }

    return [...counts.entries()].sort((x, y) => y[1] - x[1]).map(([book, n]) => {
      const label = BOOK_LABEL[book] || NONBOOK_SOURCES[book] || book;
      const on = booksAllOff ? false
               : (!activeBooks.size || activeBooks.has(book));
      const tip = book === "kalshi"
        ? "Kalshi's line is used only where no sportsbook posted one: " + n + " line" +
          (n === 1 ? "" : "s") + " this week. Unticking it leaves those stats unpriced."
        : n + " line" + (n === 1 ? "" : "s") + " from " + label + " this week.";
      return "<label title=\"" + escapeHtml(tip) + "\"><input type=\"checkbox\" data-book=\"" + escapeHtml(book) + "\"" +
        (on ? " checked" : "") + " /> " + escapeHtml(label) +
        (n ? ' <span class="book-count">' + n + "</span>" : "") + "</label>";
    }).join("");
  }

  function applyBookToggle(boxes) {
    const checked = boxes.filter((b) => b.checked);
    activeBooks.clear();
    booksAllOff = boxes.length > 0 && checked.length === 0;
    if (checked.length !== boxes.length) {
      for (const b of checked) activeBooks.add(b.dataset.book);
    }
    // The chip swap counts are derived from filtered projections, so they are
    // stale the moment the filter moves. Cleared here rather than at each call
    // site so a new toggle cannot forget to do it.
    clearSwapCounts();
  }

  /* A player with only a touchdown line is scored on that line alone.
   *
   * Until 2026-12-27 his yardage and receptions were filled from a season
   * projection (Mike Clay's, then Sleeper's RotoWire), a seventeenth of the
   * season, so a thin midweek board did not leave lineup slots empty. The
   * owner's rule since then is that every projection is the betting lines
   * translated to fantasy points and nothing else, so the fill is gone: such a
   * player is ranked on his touchdown alone, tagged "Only TD priced", and
   * rises when a book posts his yardage. The season files are still read, for
   * positions only (projPositionOf).
   */

  function buildSitStartPoolFull() {
    const wk = cache["weekly"], oa = cache["oddsapi"];
    const merged = new Map();
    if (wk && Array.isArray(wk.players)) {
      for (const p of wk.players) {
        merged.set(normPlayerName(p.name), { ...p, stats: { ...p.stats } });
      }
    }
    if (oa && Array.isArray(oa.players)) {
      for (const p of oa.players) {
        const k = normPlayerName(p.name);
        let rec = merged.get(k);
        if (!rec) { rec = { name: p.name, matchup: p.matchup, stats: {} }; merged.set(k, rec); }
        // The books' kickoff, for playerHasKickedOff when the game lines fail.
        if (p.kickoffTime && !rec.kickoffTime) rec.kickoffTime = p.kickoffTime;
        if (p.lockedAtKickoff) rec.lockedAtKickoff = true;
        for (const [statKey, v] of Object.entries(p.stats || {})) {
          if (v.line != null) {
            rec.stats[statKey] = {
              line: v.line, lineSource: "books", books: v.books,
              min: v.min, max: v.max, quotes: v.quotes || [],
            };
          }
        }
      }
    }
    /* DraftKings' anytime-TD file (dk_td.json) is no longer merged (2026-10-26).
     *
     * DraftKings blocks GitHub's runners, so that scrape only refreshed on a
     * local run and had sat since 10-01 contributing nothing. The Odds API
     * pull already carries DraftKings' anytime-TD quote for every game it
     * covers (364 players on 10-25), converted to expected TDs by the same
     * expected_tds() the DraftKings scraper used, so nothing is lost.
     */

    const fpLut = buildProjLookup(cache["data"]);
    const clayLut = buildProjLookup(cache["clay"]);
    const pool = new Map();
    // Next week's games are not this week's board. Kalshi opens the following
    // Thursday game early (CARGB on Sunday night, 2026-10-25), and a player
    // whose week-7 game was over would otherwise be ranked, and offered as a
    // pickup, on next week's line. The kickoff comes from gamelines, the one
    // feed with real times; a game it does not list is kept.
    const weekEnd = weekEndAfter(Date.now());
    const kickoffOf = new Map();
    for (const g of ((cache["gamelines"] || {}).games || [])) {
      if (g.matchup && g.kickoff) kickoffOf.set(g.matchup, Date.parse(g.kickoff));
    }
    for (const [key, p] of merged) {
      const ko = kickoffOf.get((p.matchup || "").trim());
      if (ko && ko >= weekEnd) continue;
      const priced = Object.values(p.stats).filter((s) => s.line != null);
      // A touchdown line alone is scored as it stands (see above).

      // Exact name matches first, then Sleeper (see projPositionOf). The loose
      // initial-plus-surname key called Kyle Williams an RB (Kyren Williams's
      // row), Josh Johnson a TE and CJ Williams a QB.
      pool.set(key, {
        name: p.name,
        matchup: p.matchup || "",
        position: projPositionOf(p.name, clayLut, fpLut),
        points: weeklyPoints(p.stats, "half"),
        stats: p.stats,
        statCount: priced.length,
      });
    }
    return pool;
  }

  function bestLineup(players) {
    let best = null;
    const n = players.length;
    const used = new Array(n).fill(false);
    const current = new Array(LINEUP_SLOTS.length).fill(null);

    function recurse(slotIdx, total) {
      if (slotIdx === LINEUP_SLOTS.length) {
        if (!best || total > best.total) best = { total, picks: current.slice() };
        return;
      }
      const slot = LINEUP_SLOTS[slotIdx];
      let filled = false;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const p = players[i];
        if (!p.position || !slot.accepts.includes(p.position)) continue;
        used[i] = true;
        current[slotIdx] = p;
        filled = true;
        recurse(slotIdx + 1, total + p.points);
        used[i] = false;
        current[slotIdx] = null;
      }
      // A slot with nobody eligible stays empty rather than aborting the search
      // -- a roster with no TE should still get its other seven slots filled.
      if (!filled) {
        current[slotIdx] = null;
        recurse(slotIdx + 1, total);
      }
    }
    recurse(0, 0);
    return best;
  }

  /* Exhaustive slot assignment, with a bound so it stays fast.
   *
   * Greedy is wrong here -- a flex slot means the best player for slot N
   * depends on what slots N+1.. still need -- so the search really does have
   * to consider combinations. But plain recursion is exponential, and a
   * dynasty roster is not small: 36 players over 11 slots with five flex spots
   * took over a minute of solid blocking, which on a page reads as a freeze.
   * Measured before the bound: 12 players 19ms, 16 players 1.0s, 20 players
   * 11s, 24 players 68s.
   *
   * The bound is the standard one. Precompute, for each slot index, the sum of
   * the best remaining points any slot from there on could contribute; if the
   * running total plus that ceiling cannot beat the best complete lineup found
   * so far, the branch is abandoned. Ordering candidates best-first makes a
   * strong incumbent appear immediately, which is what makes the bound bite.
   * This prunes only branches that provably cannot win, so the answer is still
   * the exact optimum -- verified against brute force on 5,500 random rosters.
   */
  function bestLineupForSlots(players, slots) {
    // Only slots.length players can ever be placed, so keeping more than that
    // many candidates per slot cannot change the answer.
    const eligible = slots.map((slot) => {
      const accepts = SLOT_ACCEPTS[slot] || [];
      return players
        .map((p, i) => ({ p, i }))
        .filter((x) => x.p.position && accepts.includes(x.p.position))
        .sort((a, b) => b.p.points - a.p.points)
        .slice(0, slots.length)
        .map((x) => x.i);
    });

    // Ceiling for slots si..end: the best single score each could add, summed.
    // Generous on purpose -- it ignores that one player cannot fill two slots,
    // which is what keeps it a valid upper bound.
    const bestPer = eligible.map((idxs) =>
      idxs.length ? Math.max(...idxs.map((i) => players[i].points), 0) : 0);
    const suffixMax = new Array(slots.length + 1).fill(0);
    for (let i = slots.length - 1; i >= 0; i--) {
      suffixMax[i] = suffixMax[i + 1] + Math.max(bestPer[i], 0);
    }

    let best = null;
    const used = new Array(players.length).fill(false);
    const current = new Array(slots.length).fill(null);

    function recurse(si, total) {
      if (si === slots.length) {
        if (!best || total > best.total) best = { total, picks: current.slice() };
        return;
      }
      // Cannot possibly catch the incumbent: stop.
      if (best && total + suffixMax[si] <= best.total) return;

      let filled = false;
      for (const idx of eligible[si]) {
        if (used[idx]) continue;
        used[idx] = true;
        current[si] = players[idx];
        filled = true;
        recurse(si + 1, total + players[idx].points);
        used[idx] = false;
        current[si] = null;
      }
      // An empty slot is legitimate: a roster with no kicker should still get
      // the rest of its lineup rather than failing outright.
      if (!filled) {
        current[si] = null;
        recurse(si + 1, total);
      }
    }
    recurse(0, 0);
    return best || { total: 0, picks: current.slice() };
  }

  function slotTable(rows, total, unpriced, unmatched, bench, started) {
    let html = "";
    if (rows.length) {
      html += '<table class="slot-table"><thead><tr>' +
        '<th>Slot</th><th>Player</th><th>Pos</th><th class="game-col">Game</th>' +
        '<th style="text-align:right">Proj</th>' +
        '<th class="col-markets">Market lines</th></tr></thead><tbody>';
      for (const r of rows) {
        const isFlex = r.slot === "FLEX";
        const badge = '<span class="slot-badge' + (isFlex ? " flex" : "") + '">' +
                      escapeHtml(slotLabel(r.slot)) + "</span>";
        if (!r.p) {
          html += '<tr class="bench-row"><td>' + badge +
                  '</td><td colspan="5"' + (IDP_SLOTS.has(r.slot) ? ' class="c-dim">' + IDP_SLOT_TEXT
                    : ">nobody eligible") + "</td></tr>";
          continue;
        }
        html += "<tr><td>" + badge + "</td>" +
          '<td class="player-name">' + '<span class="pname">' + escapeHtml(r.p.name) + '</span>' +
          projTag(r.p) + gameSub(gameLabel(r.p.matchup) || "-") + "</td>" +
          '<td><span class="pos-badge pos-' + escapeHtml(r.p.position || "?") + '">' +
          escapeHtml(r.p.position || "?") + "</span></td>" +
          '<td class="weekly-game game-col">' + escapeHtml(gameLabel(r.p.matchup) || "-") + "</td>" +
          '<td style="text-align:right">' + ptsHtml(r.p, halfPts, true) + "</td>" +
          '<td class="col-markets">' + (r.p.stats ? weeklyChips(r.p) : specialChips(r.p)) +
          "</td></tr>";
      }
      html += "</tbody></table>";
    }
    if (total != null) {
      html += '<div class="sitstart-total">Projected lineup total: ' +
              total.toFixed(1) + " half-PPR</div>";
    }
    if (bench && bench.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Bench</div><table class="slot-table"><tbody>';
      for (const p of bench) {
        html += '<tr class="bench-row"><td class="player-name">' +
          '<span class="pname">' + escapeHtml(p.name) + '</span>' + projTag(p) + gameSub(gameLabel(p.matchup) || "-") + "</td>" +
          '<td><span class="pos-badge pos-' + escapeHtml(p.position || "?") + '">' +
          escapeHtml(p.position || "?") + "</span></td>" +
          '<td class="weekly-game game-col">' + escapeHtml(gameLabel(p.matchup) || "-") + "</td>" +
          '<td style="text-align:right">' + ptsHtml(p, halfPts) + "</td>" +
          '<td class="col-markets">' + (p.stats ? weeklyChips(p) : specialChips(p)) + "</td></tr>";
      }
      html += "</tbody></table>";
    }
    if (unpriced && unpriced.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">No usage priced</div>' +
        '<div class="verdict" style="font-size:13px">' +
        escapeHtml(unpriced.map((p) => p.name).join(", ")) +
        '<br /><span class="c-dim">A book pricing a touchdown but no ' +
        "yardage usually means an unsettled role. Treat as start-at-your-own-risk, " +
        "not as a zero.</span></div>";
    }
    if (started && started.length) {
      // Their game is in progress or finished, so the lineup lock has passed and
      // ranking them as a start is advice nobody can act on. The projection is
      // still shown: it is what the market had before kickoff, which is useful
      // for reading the result, it is just not a decision any more.
      html += '<div class="sitstart-section" role="heading" aria-level="2">Game already under way</div>' +
        '<div class="verdict" style="font-size:13px">' +
        started.map((p) => escapeHtml(p.name) +
          '<span class="c-dim"> (' +
          escapeHtml(gameLabel(p.matchup) || "-") +
          (p.points ? ", " + p.points.toFixed(1) + " proj" : "") +
          ")</span>").join(", ") +
        '<br /><span class="c-dim">Kickoff has passed, so these are no ' +
        "longer start/sit decisions. The projection is what the market had " +
        "before the game began.</span></div>";
    }
    if (unmatched && unmatched.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Not recognised</div>' +
        '<div class="verdict" style="font-size:13px"><span class="unmatched">' +
        escapeHtml(unmatched.join(", ")) + "</span></div>";
    }
    return html;
  }

  function freeAgentsFor(lg, rosteredKeys, currentStarters, openSlots) {
    const pool = buildSitStartPoolFull();
    // Only the slots still open. A slot whose starter has already played is
    // spent, and that starter is not in currentStarters (only the unplayed are),
    // so measuring against every slot made the spent one look EMPTY: with Drake
    // Maye played on Thursday, every free-agent QB was offered as a gain for a
    // QB slot that could no longer change (2026-10-24).
    const slots = openSlots || lg.slots || [];

    // The honest question for a pickup is not "does he beat my worst flex
    // player" -- that compares a tight end against a running back and reads as
    // nonsense. It is "would adding him raise my optimal lineup total", so each
    // candidate is re-optimized into the actual roster and the gain measured.
    // This needs no per-position special cases and handles superflex, extra
    // flex slots and TE premiums for free.
    const baseLineup = bestLineupForSlots(currentStarters, slots);
    const base = baseLineup.total;

    // Re-optimizing for every unrostered player is wasteful: most of a 200-name
    // wire cannot possibly crack the lineup. A candidate can only help if he
    // beats the weakest starter in SOME slot he is eligible for, so that cheap
    // test prunes the list first -- it is a necessary condition for any gain,
    // so nothing that could help is discarded.
    let weakestStarter = Infinity;
    for (const p of baseLineup.picks) {
      if (p && p.points < weakestStarter) weakestStarter = p.points;
    }
    const emptySlot = baseLineup.picks.some((p) => !p);

    const candidates = [];
    const sidelined = sidelinedNames();
    for (const [key, p] of pool) {
      if (rosteredKeys.has(key)) continue;
      if (!p.position) continue;
      // A ruled-out free agent is no more a start than a ruled-out starter,
      // unless the books contradict the status (see marketInjury).
      if (sidelined.has(key + "|" + p.position) && !booksPricingUpcoming(p.name)) continue;
      // Nor can a free agent whose own game has kicked off be added and started.
      if (playerHasKickedOff(p)) continue;
      const pts = leaguePoints(p.stats, lg.scoring, p.position);
      if (pts <= 0) continue;
      // An unfilled slot means anyone eligible is a gain, so skip the prune.
      // Note this is why already-played players must NOT be dropped silently:
      // their absence would open a slot and make every pickup look free.
      if (!emptySlot && pts <= weakestStarter) continue;
      candidates.push({ p, pts });
    }

    /* Kickers and defenses, which the prop pool cannot supply.
     *
     * They were absent from the wire entirely: no kicker appears in the pool
     * at all, and Kalshi names a defense "ATL Falcons D/ST" where Sleeper says
     * "Atlanta Falcons", so the rostered-key check never matched and neither
     * did anything else. In a league with K and DEF slots that meant the
     * waiver list could not suggest one even with the slot empty.
     *
     * The game-line model prices both, and the Sleeper player map is the
     * authority on who exists and what they are called, so the candidates come
     * from there.
     */
    if (slots.includes("K") || slots.includes("DEF") || slots.includes("DST")) {
      const pmap = (cache["sleeperPlayers"] || {}).players || {};
      const kickedTeams = teamsWithStats();
      for (const pid of Object.keys(pmap)) {
        const e = pmap[pid];
        const pos = e[1] === "DST" ? "DEF" : e[1];
        if (pos !== "K" && pos !== "DEF") continue;
        if (!slots.includes(pos) && !(pos === "DEF" && slots.includes("DST"))) {
          continue;
        }
        if (rosteredKeys.has(normPlayerName(e[0]))) continue;
        // A player whose game has kicked off cannot be picked up and started.
        if (sleeperPlayed && sleeperPlayed.get(String(pid))) continue;
        if (teamKickedOff(e[2], kickedTeams)) continue;
        const sp = specialPoints(pos, e[2], lg.scoring);
        if (!sp || sp.points <= 0) continue;
        if (!emptySlot && sp.points <= weakestStarter) continue;
        candidates.push({
          p: { name: e[0], position: pos, matchup: sp.matchup,
               stats: null, special: sp },
          pts: sp.points,
        });
      }
    }

    const out = [];
    for (const { p, pts } of candidates) {
      const withHim = bestLineupForSlots(
        currentStarters.concat([{
          name: p.name, position: p.position,
          matchup: p.matchup, points: pts, wasStarter: false,
        }]), slots);
      const gain = Math.round((withHim.total - base) * 10) / 10;
      // A pickup has to be worth the move (2026-12-26). In weeks 1-15 the
      // higher-projected of two players outscored the other 53% of the time
      // under half a point apart and 58% at 0.5-1, so a +0.3 suggestion was a
      // coin flip shown to a decimal. Kickers need more: the kicker model
      // showed no measurable skill (r = 0.07 over 391 kicker-games). Filling
      // an empty slot is always a gain.
      const minGain = emptySlot ? 0 : p.position === "K" ? 2.0 : 1.0;
      if (gain <= 0 || gain < minGain) continue;

      // Name who he displaces, which is the part that makes the gain legible.
      const nowStarting = new Set(withHim.picks.filter(Boolean).map((x) => x.name));
      const dropped = baseLineup.picks.filter(
        (x) => x && !nowStarting.has(x.name));
      out.push({
        name: p.name,
        position: p.position,
        matchup: p.matchup,
        points: pts,
        stats: p.stats,
        special: p.special || null,
        upgrade: gain,
        replaces: dropped.length ? dropped[0] : null,
      });
    }
    out.sort((a, b) => b.upgrade - a.upgrade || b.points - a.points);

    /* Cap kickers and defenses at the best two each.
     *
     * Their projections cluster inside a couple of points of one another -- ten
     * kickers sat between +0.1 and +2.7 in one league -- so a list sorted
     * purely by gain filled with eight kickers and buried the skill-position
     * pickups that are actually worth a roster move. Two is enough to say "your
     * kicker is beatable and here is who by"; the rest is noise.
     */
    const capped = [];
    let nK = 0, nD = 0;
    for (const f of out) {
      if (f.position === "K") { if (nK >= 2) continue; nK++; }
      else if (f.position === "DEF") { if (nD >= 2) continue; nD++; }
      capped.push(f);
    }
    return capped;
  }

  function freeAgentTable(fas, lg) {
    const gains = fas.slice(0, 12);
    if (!gains.length) {
      return '<div class="sitstart-section" role="heading" aria-level="2">Free agents</div>' +
        '<div class="verdict c-dim" style="font-size:13px">' +
        "No free agent would add a point or more to your lineup this week " +
        "(two for a kicker, whose projections are the least reliable)." +
        (fas.length ? " (" + fas.length + " unrostered players do have lines.)" : "") +
        "</div>";
    }
    let html = '<div class="sitstart-section" role="heading" aria-level="2">Best available: ranked by ' +
      "how much they would add to your optimal lineup</div>" +
      '<div class="table-wrap" tabindex="0"><table class="slot-table"><thead><tr>' +
      "<th>Player</th><th>Pos</th><th class=\"game-col\">Game</th>" +
      '<th style="text-align:right">Proj</th>' +
      '<th style="text-align:right">Lineup gain</th>' +
      "<th>Would bench</th>" +
      // The lines behind Proj, as the lineup table shows them (user's
      // request, 2026-12-05): a pickup's number was the one projection on the
      // page you could not check.
      '<th class="col-markets">Market lines</th></tr></thead><tbody>';
    const leagueScore = (stats, pos) => leaguePoints(stats, lg.scoring, pos);
    for (const f of gains) {
      // A Questionable pickup said nothing of it (2026-12-27); a ruled-out one
      // is only here when the books overrule the status, and says that.
      const inj = marketInjury(injuryByName(f.name, f.position), f.name);
      html += '<tr><td class="player-name">' + '<span class="pname">' + escapeHtml(f.name) + '</span>' +
        projTag(f) +
        (inj ? ' <span class="injury-tag" title="' + escapeHtml(injuryTitle(inj)) + '">' +
          escapeHtml(injuryLabel(inj)) + "</span>" : "") +
        gameSub(gameLabel(f.matchup) || "-") + "</td>" +
        '<td><span class="pos-badge pos-' + escapeHtml(f.position) + '">' +
        escapeHtml(f.position) + "</span></td>" +
        '<td class="weekly-game game-col">' + escapeHtml(gameLabel(f.matchup) || "-") + "</td>" +
        '<td style="text-align:right">' + ptsHtml(f, leagueScore) + "</td>" +
        '<td style="text-align:right"><span class="c-good" style="font-weight:700">+' +
        f.upgrade.toFixed(1) + "</span></td>" +
        '<td class="weekly-game">' +
        (f.replaces ? escapeHtml(f.replaces.name) + " (" +
          f.replaces.points.toFixed(1) + ")"
          : '<span class="c-dim">fills an open slot</span>') +
        "</td>" +
        '<td class="col-markets">' + (f.stats ? weeklyChips(f) : specialChips(f)) +
        "</td></tr>";
    }
    html += "</tbody></table></div>";
    return html;
  }

  // Shown wherever a lineup would be, when the book filter excludes everything.
  // "nobody eligible" in every slot is technically true and tells you nothing.
  function noBooksNotice() {
    return '<div class="coverage-note early">' +
      "<strong>No books selected.</strong> Every line is filtered out, so " +
      "nothing can be ranked. Tick a book above, or use " +
      "<strong>all</strong> to go back to the full consensus.</div>";
  }


  /* Has this player's game already started?
   *
   * renderSleeper has its own teamIsLive() closure and renderSitStart had no
   * kickoff awareness at all, which meant the paste-a-roster tab would recommend
   * a player mid-game. Found on Sunday 2026-10-11 with the 1pm ET games two and
   * a half hours in: Rome Odunze came back as a recommended start.
   *
   * Returns false when the kickoff is unknown -- better to show a player than to
   * hide him on missing data.
   */
  /* Teams with a player Sleeper has recorded stats for this week, i.e. teams
   * whose game has kicked off. The game lines drop a game once it is over (a
   * Thursday or Saturday game is gone by Sunday), and a team with no line may
   * just be on bye, so a teammate's stats are the one sure sign (2026-12-27).
   */
  function teamsWithStats() {
    const s = new Set();
    if (!sleeperPlayed) return s;
    for (const pid of sleeperPlayed.keys()) {
      const e = pmapEntry(pid);
      if (e && e[2]) s.add(teamKey(e[2]));
    }
    return s;
  }

  /* Has this team's game this week kicked off? (2026-12-27)
   *
   * Sleeper locks a starter's slot at his game's kickoff whether or not he
   * plays. A starter on IR whose team had played still counted as an open
   * slot: in one league the page offered to swap a running back into Montgomery's
   * locked FLEX, counted a change that could not be made, and inflated every
   * free agent's gain. Answered from this week's game lines, then the books'
   * kickoff times (kept for a game's players at kickoff), then Sleeper's stats.
   * A team with none of these (on bye) has not kicked off.
   */
  function teamKickedOff(team, withStats) {
    if (!team) return false;
    const t = teamKey(team);
    if (withStats && withStats.has(t)) return true;
    const now = Date.now(), end = weekEndAfter(now), start = end - 7 * 86400000;
    const started = (at) => isFinite(at) && at >= start && at < end && at <= now;
    const inMatchup = (mu) => {
      const m = String(mu || "").toUpperCase();
      return m.startsWith(t) || m.endsWith(t);
    };
    for (const g of ((cache["gamelines"] || {}).games || [])) {
      if (g && g.teams && g.teams[t] && started(Date.parse(g.kickoff))) return true;
    }
    for (const p of ((cache["oddsapi"] || {}).players || [])) {
      if (p && p.kickoffTime && inMatchup(p.matchup) &&
          started(Date.parse(p.kickoffTime))) return true;
    }
    return false;
  }

  function playerHasKickedOff(p) {
    if (!p) return false;
    // Upstream marks a game's rows when it freezes them at kickoff.
    if (p.lockedAtKickoff) return true;
    // weekly.json carries a kickoff per player, which is the direct answer.
    // An earlier version of this took a team and called gameLineFor(), but pool
    // entries have no `team` field -- they carry name, game, kickoff, matchup
    // and stats -- so it received undefined and always said no.
    // Only trust `kickoff` when it is an ISO timestamp. weekly.json stores a DAY
    // CODE there -- "26OCT11" -- and Date.parse does NOT reject that: it returns
    // a date in 2011. Parsing it would mark every player as kicked off fifteen
    // years ago and sweep the whole board into "already under way".
    let t = NaN;
    if (typeof p.kickoff === "string" && /^\d{4}-\d{2}-\d{2}T/.test(p.kickoff)) {
      t = Date.parse(p.kickoff);
    }
    if (!isFinite(t) && p.matchup) {
      // gamelines carries the real kickoff time; a day code could not tell a 1pm
      // game from an 8pm one even if it were decoded.
      const gl = cache["gamelines"];
      const g = gl && Array.isArray(gl.games)
        ? gl.games.find((x) => x.matchup === p.matchup)
        : null;
      if (g && g.kickoff) t = Date.parse(g.kickoff);
    }
    // Without the game lines (a failed load), the books' kickoff time. Until
    // 2026-12-27 a failed gamelines.json left every finished game "still to
    // play", and Joe Burrow topped Vegas Projections after his game.
    if (!isFinite(t) && typeof p.kickoffTime === "string") t = Date.parse(p.kickoffTime);
    return isFinite(t) && t <= Date.now();
  }

  function renderSitStart() {
    const $out = document.getElementById("sitstart-output");
    if (!$out) return;
    if (booksAllOff) { $out.innerHTML = noBooksNotice(); return; }

    const pool = buildSitStartPoolFull();
    if (!pool.size) {
      $out.innerHTML = '<div class="empty">Market data has not loaded.</div>';
      return;
    }
    if (!rosterSelected.size) {
      $out.innerHTML = '<div class="empty">Add players to build a lineup.</div>';
      return;
    }

    const matched = [], unmatched = [], unpriced = [], started = [];
    for (const key of rosterSelected) {
      const p = pool.get(key);
      if (!p) { unmatched.push(key); continue; }
      // Game already under way: the lineup lock has passed, so ranking him as a
      // start is advice nobody can act on. Checked BEFORE the pricing tests,
      // because "his game started" is the more useful thing to be told.
      if (playerHasKickedOff(p)) { started.push(p); continue; }
      // A player whose only market is a touchdown price has no usage priced,
      // so ranking him against a fully-priced player would mislead.
      if (p.points <= 0 || !p.position) unpriced.push(p);
      else matched.push(p);
    }

    if (!matched.length) {
      $out.innerHTML = staleWeekBanner() + coverageBanner() +
        '<div class="verdict">No pasted player has a priced projection yet.' +
        (unmatched.length ? " Unrecognised: " + escapeHtml(unmatched.join(", ")) + "." : "") +
        "</div>" + slotTable([], null, unpriced, unmatched, null, started);
      return;
    }

    // A two-player question reads better as a verdict than as a lineup table.
    if (matched.length === 2 && !unpriced.length) {
      const pair = matched.slice().sort((x, y) => y.points - x.points);
      const a = pair[0], b = pair[1];
      const gap = a.points - b.points;
      const verdict = gap < 0.5
        ? "<strong>" + escapeHtml(a.name) + "</strong> by a hair: " +
          a.points.toFixed(1) + " to " + b.points.toFixed(1) +
          " in half-PPR. That gap is inside the noise; play the matchup you believe in."
        : "Start <strong>" + escapeHtml(a.name) + "</strong>. The market has him at " +
          a.points.toFixed(1) + " half-PPR against " + escapeHtml(b.name) + " at " +
          b.points.toFixed(1) + ": a " + gap.toFixed(1) + "-point edge.";
      $out.innerHTML = staleWeekBanner() + coverageBanner() +
        '<div class="verdict">' + verdict + "</div>" +
        slotTable([{ slot: "START", p: a }, { slot: "SIT", p: b }], null, unpriced, unmatched, null, started);
      return;
    }

    const best = bestLineup(matched);
    const startingNames = new Set(best.picks.filter(Boolean).map((p) => p.name));
    const bench = matched.filter((p) => !startingNames.has(p.name))
      .sort((a, b) => b.points - a.points);
    const rows = best.picks.map((p, i) => ({ slot: LINEUP_SLOTS[i].label, p }));
    $out.innerHTML = staleWeekBanner() + coverageBanner() +
      slotTable(rows, best.total, unpriced, unmatched, bench, started);
  }

  function renderSleeper() {
    const $out = document.getElementById("sleeper-output");
    const $meta = document.getElementById("sleeper-meta");
    if (!$out) return;
    if (booksAllOff) { $out.innerHTML = noBooksNotice(); return; }

    const sl = sleeperLive;
    if (!sl || !Array.isArray(sl.leagues) || !sl.leagues.length) {
      $out.innerHTML = '<div class="empty">Enter a Sleeper username to load your leagues.</div>';
      return;
    }
    const lg = sl.leagues[Math.min(sleeperLeagueIdx, sl.leagues.length - 1)];
    const pool = buildSitStartPoolFull();
    const wkd = cache["weekly"];
    if ($meta) {
      $meta.textContent = (wkd ? "Week " + wkd.week + " · " : "") +
        lg.teams + " teams · " +
        (lg.scoring.rec === 1 ? "full PPR" : lg.scoring.rec === 0.5 ? "half PPR"
          : lg.scoring.rec ? lg.scoring.rec + " PPR" : "standard") +
        (lg.scoring.bonusRecTe ? " · +" + lg.scoring.bonusRecTe + " TE" : "") +
        (linesAsOf() ? " · lines as of " + linesAsOf() : "");
    }

    // Teams still on this week's board. Kalshi purges a game once it kicks off,
    // so a rostered player whose team is absent has ALREADY PLAYED -- his points
    // are banked, not zero. Treating that as an empty slot made every free agent
    // look like a full-value pickup instead of a marginal one.
    const liveTeams = new Set();
    for (const p of pool.values()) {
      const mu = (p.matchup || "").trim();
      if (mu.length >= 4) liveTeams.add(mu);
    }
    // The prop pool alone is not proof of anything: a team with no priced
    // player at all -- SEA/WAS had two on the whole game in week 3 -- looked
    // to this check exactly like a team whose game had finished, and every
    // player on it was filed as already played. The game lines cover all 32
    // teams, so they answer "has this game kicked off" properly.
    // Absence from the board only means "already played" once this week's
    // games have started. Early in the week the board is thin -- lines not yet
    // posted, teams on bye -- and on Tuesday 2026-10-20 that filed Jayden
    // Daniels, Parker Washington and Stefon Diggs as "already played this week"
    // two days before the first kickoff. Sleeper's stats say whether anyone has
    // taken a snap yet; if none has, nobody has played. (If the stats call
    // failed this errs toward "no line yet" rather than locking a slot.)
    const weekStarted = !!(sleeperPlayed && sleeperPlayed.size);
    const teamIsLive = (team) => {
      if (!team) return false;
      const gl = gameLineFor(team);
      if (gl) {
        if (!gl.kickoff) return true;
        return Date.parse(gl.kickoff) > Date.now();
      }
      for (const mu of liveTeams) if (mu.includes(teamKey(team))) return true;
      return !weekStarted;
    };

    const scored = [], unpriced = [], noMarket = [], played = [],
          unresolved = [];
    const kickedTeams = teamsWithStats();
    for (const r0 of lg.roster) {
      const r = withMarketInjury(r0);
      // Kickers and defenses are scored off the game line rather than a player
      // prop, so they go through specialPoints() before the prop lookup. They
      // still take the same played/locked path as everyone else.
      if (r.unpriced) {
        const doneSp = sleeperPlayed && sleeperPlayed.get(r.playerId);
        if (doneSp) {
          played.push({ ...r, actual: playedPoints(doneSp, lg.scoring), locked: r.starter });
          continue;
        }
        if (teamKickedOff(r.position === "DEF" || r.position === "DST"
              ? (r.team || r.playerId) : r.team, kickedTeams)) {
          played.push({ ...r, actual: null, locked: r.starter });
          continue;
        }
        const sp = specialPoints(r.position === "DST" ? "DEF" : r.position,
                                 r.position === "DEF" || r.position === "DST"
                                   ? (r.team || r.playerId) : r.team,
                                 lg.scoring);
        if (sp && sp.points > 0) {
          scored.push({
            name: r.name,
            position: r.position === "DST" ? "DEF" : r.position,
            matchup: sp.matchup,
            points: sp.points,
            stats: null,
            special: sp,
            injury: r.injury,
            wasStarter: r.starter,
          });
        } else if (!teamIsLive(r.team)) {
          played.push({ ...r, actual: null });
        } else {
          noMarket.push(r);
        }
        continue;
      }

      // Already played is decided by Sleeper's own stats, not by whether a
      // betting line still exists: books keep markets up during a game, so the
      // line-based check only caught players whose game had fully settled.
      // A player who has taken a snap is locked -- his points are banked and
      // the decision is gone, so he must not compete for a slot.
      const done = sleeperPlayed && sleeperPlayed.get(r.playerId);
      if (done) {
        played.push({ ...r, actual: playedPoints(done, lg.scoring), locked: r.starter });
        continue;
      }

      // A roster id the Sleeper player map does not know: no name, no position,
      // no team. It used to fall through to the teamIsLive check below, which
      // answers false for a null team, so an unresolvable player was reported
      // as "already played this week" -- a claim about a game that has not
      // started, about a player we could not even name.
      if (!r.position && !r.team) { unresolved.push(r); continue; }

      // His game has kicked off and he has no stats: ruled out, inactive, or
      // not yet on the field. Sleeper has locked his slot either way, so a
      // starter here holds it (2026-12-27; see teamKickedOff).
      if (teamKickedOff(r.team, kickedTeams)) {
        played.push({ ...r, actual: null, locked: r.starter });
        continue;
      }

      // Out, IR, PUP, suspended: not playing, so not a start. These were scored
      // like anyone else whenever a line or a TD-only estimate existed, and the
      // optimizer said "David Montgomery, Out (Groin), SWAP IN" (2026-10-24).
      // They join the injured list, which already explains what the tags mean.
      if (r.injury && r.injury.sidelined) {
        if (!teamIsLive(r.team)) played.push({ ...r, actual: null });
        else unpriced.push(r);
        continue;
      }

      const p = pool.get(normPlayerName(r.name));
      if (!p || p.points <= 0 || !p.position) {
        // No line and no remaining game: treat as done even without stats,
        // which covers a player who never took a snap.
        if (!teamIsLive(r.team)) played.push({ ...r, actual: null });
        else unpriced.push(r);
        continue;
      }
      scored.push({
        name: r.name,
        position: r.position || p.position,
        matchup: p.matchup,
        points: leaguePoints(p.stats, lg.scoring, r.position || p.position),
        stats: p.stats,
        injury: r.injury,
        wasStarter: r.starter,
      });
    }

    const slots = lg.slots || [];
    const leagueScore = (stats, pos) => leaguePoints(stats, lg.scoring, pos);
    // Slots held by a player who has already played are spent -- the optimizer
    // fills only what is still changeable, so a locked starter is not counted
    // as an opening.
    /* Best ball (2026-12-27): Sleeper sets the lineup from results, so no
     * slot is held for a "starter" whose game has started, and everyone who
     * has played competes for the slots on the points he scored (so far, if
     * his game is on) beside the projections of those still to play. Before,
     * an IR quarterback held the QB slot at zero, a running back's 21 points
     * were ignored while a 0.4-point touchdown line filled his slot, and every
     * free agent's gain was measured against that lineup. A player whose game
     * is still on competes on the larger of his points so far and his own
     * lines' projection from before kickoff: his partial score alone would
     * lose his slot to anyone still to play.
     */
    const preKickoff = (r, pos) => {
      if (pos === "K" || pos === "DEF") {
        const sp = specialPoints(pos, r.team || r.playerId, lg.scoring);
        return sp ? sp.points : 0;
      }
      const p = pool.get(normPlayerName(r.name));
      return p && p.stats ? leaguePoints(p.stats, lg.scoring, pos) : 0;
    };
    const playedIn = lg.bestBall
      ? played.filter((r) => r.actual != null && r.position).map((r) => {
          const pos = r.position === "DST" ? "DEF" : r.position;
          const live = gameStatusOf(r) === "in_game";
          return { ...r, position: pos, matchup: null, stats: null,
            points: live ? Math.max(r.actual, preKickoff(r, pos)) : r.actual,
            wasStarter: r.starter, isPlayed: true };
        })
      : [];
    const candidates = scored.concat(playedIn);
    const { lockedBySlot, freeSlots } = spendSlots(slots,
      lg.bestBall ? [] : played.filter((r) => r.locked && r.position));

    const best = bestLineupForSlots(candidates, freeSlots.map((f) => f.slot));
    const startingNames = new Set(best.picks.filter(Boolean).map((p) => p.name));
    const bench = scored.filter((p) => !startingNames.has(p.name))
      .sort((a, b) => b.points - a.points);

    let html = staleWeekBanner() + coverageBanner() + statsFailedBanner() +
      '<div class="league-scoring">' +
      // Same labels as the slot badges below; raw, the summary read "WRRB_FLEX".
      escapeHtml(slots.map(slotLabel).join(" / ")) + "</div>";

    // No opponent this week while others in the league have one: out of the
    // playoffs or on a bye, so this lineup does not count (2026-12-27). Not
    // said when nobody is paired yet (see idleReason).
    if (idleReason(lg) === "benched") {
      html += '<div class="verdict"><strong>No matchup this week.</strong> Your team ' +
        "is out of the playoffs or on a bye in this league, so this lineup does " +
        "not count. The suggestions below are for reference only.</div>";
    }

    /* Best-ball leagues have no lineup to set.
     *
     * Sleeper scores each best-ball roster from its top performers once the
     * week is played, so SWAP IN and SITTING told the user to make moves that
     * do not exist; one league showed seven (2026-10-25). The projected best
     * lineup still says who the market likes, and pickups still matter, so
     * the table and the free agents stay and only the instructions go.
     */
    if (lg.bestBall) {
      html += '<div class="verdict bb-note"><strong>Best ball:</strong> Sleeper ' +
        "starts your highest scorers automatically once the games are played, " +
        "so there is no lineup to set here. Below is the best lineup from the " +
        "points already scored and the market's projections for those still " +
        "to play, and Best available is still worth a look.</div>";
    }

    html += '<div class="table-wrap" tabindex="0"><table class="slot-table"><thead><tr>' +
      "<th>Slot</th><th>Player</th><th>Pos</th><th class=\"game-col\">Game</th>" +
      '<th style="text-align:right">Proj</th>' +
      '<th class="col-markets">Market lines</th></tr></thead><tbody>';
    // Re-expand the optimizer's answer back over the full slot list, so locked
    // slots render in place rather than the lineup appearing to shift up.
    const fullPicks = new Array(slots.length).fill(null);
    freeSlots.forEach((f, k) => {
      const pk = best.picks[k] || null;
      fullPicks[f.i] = pk && pk.isPlayed ? { ...pk, isLocked: true } : pk;
    });
    for (const [idx, r] of lockedBySlot) {
      fullPicks[idx] = { ...r, points: r.actual != null ? r.actual : 0, isLocked: true };
    }

    let drawnSwaps = 0;
    fullPicks.forEach((p, i) => {
      const slot = slots[i];
      const isFlex = (SLOT_ACCEPTS[slot] || []).length > 1;
      const badge = '<span class="slot-badge' + (isFlex ? " flex" : "") + '">' +
                    escapeHtml(slotLabel(slot)) + "</span>";
      if (!p) {
        html += '<tr class="bench-row"><td>' + badge +
                '</td><td colspan="5"' + (IDP_SLOTS.has(slot) ? ' class="c-dim">' + IDP_SLOT_TEXT
                  : ">nobody eligible") + "</td></tr>";
        return;
      }
      if (p.isLocked) {
        // A locked starter with no stats has not played: say why when Sleeper
        // has him ruled out, otherwise only that his game has started.
        const state = gameStatusOf(p);
        const playing = p.actual != null && state === "in_game";
        const lockTag = playing ? "PLAYING" : p.actual != null ? "PLAYED"
          : p.injury && p.injury.sidelined ? injuryLabel(p.injury) + ", did not play"
          : "Game kicked off";
        html += '<tr class="locked-row"><td>' + badge + "</td>" +
          '<td class="player-name">' + '<span class="pname">' + escapeHtml(p.name) + '</span>' +
          ' <span class="injury-tag c-dim">' + escapeHtml(lockTag) + '</span>' +
          gameSub(p.team || "-") + "</td>" +
          '<td><span class="pos-badge pos-' + escapeHtml(p.position || "?") + '">' +
          escapeHtml(p.position || "?") + "</span></td>" +
          '<td class="weekly-game game-col">' + escapeHtml(p.team || "-") + "</td>" +
          '<td style="text-align:right"><span class="market-pts c-dim">' +
          (p.actual != null ? p.actual.toFixed(1) : "—") + "</span></td>" +
          '<td class="c-dim" style="font-size:12px">' +
          (playing ? "in progress: points so far"
            : p.actual != null
              ? (state === "complete" ? (lg.bestBall ? "final" : "final: slot spent")
                : (lg.bestBall ? "scored" : "slot spent"))
            : "slot locked at kickoff") + "</td></tr>";
        return;
      }

      // Flag a change from what is currently set in Sleeper — that is the
      // actionable part, not the lineup itself. Counted as it is drawn, so the
      // league chip cannot claim a different number.
      if (!p.wasStarter && !lg.bestBall) drawnSwaps++;
      const swap = p.wasStarter || lg.bestBall ? "" :
        ' <span class="injury-tag c-good">SWAP IN</span>';
      html += "<tr><td>" + badge + "</td>" +
        '<td class="player-name">' + '<span class="pname">' + escapeHtml(p.name) + '</span>' +
        projTag(p) +
        (p.injury ? ' <span class="injury-tag" title="' + escapeHtml(injuryTitle(p.injury)) + '">' +
          escapeHtml(injuryLabel(p.injury)) + "</span>" : "") +
        swap + gameSub(gameLabel(p.matchup) || "-") + "</td>" +
        '<td><span class="pos-badge pos-' + escapeHtml(p.position || "?") + '">' +
        escapeHtml(p.position || "?") + "</span></td>" +
        '<td class="weekly-game game-col">' + escapeHtml(gameLabel(p.matchup) || "-") + "</td>" +
        '<td style="text-align:right">' + ptsHtml(p, leagueScore, true) + "</td>" +
        '<td class="col-markets">' + (p.stats ? weeklyChips(p) : specialChips(p)) + "</td></tr>";
    });
    html += "</tbody></table></div>";
    // The chip badge is derived from this, not recomputed.
    swapCountCache.set(lg.leagueId, drawnSwaps);
    const pickedPlayed = best.picks.filter((p) => p && p.isPlayed);
    const bankedRows = [...lockedBySlot.values(), ...pickedPlayed];
    const banked = bankedRows
      .reduce((t, r) => t + (r.actual != null ? r.actual : 0), 0);
    const stillPlaying = bankedRows
      .filter((r) => r.actual != null && gameStatusOf(r) === "in_game").length;
    // best.total counts a best-ball lineup's played picks too, at the value
    // they competed on; what is left is the projection of those still to play
    const projectedRest = best.total - pickedPlayed.reduce((t, r) => t + r.points, 0);
    html += '<div class="sitstart-total">' +
      (banked > 0
        ? "Banked " + banked.toFixed(1) +
          (stillPlaying ? " so far (" + stillPlaying + " still playing)" : "") +
          " + projected " + projectedRest.toFixed(1) +
          " = " + (banked + projectedRest).toFixed(1)
        : "Projected starters: " + best.total.toFixed(1)) +
      " pts</div>";

    if (bench.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Bench</div>' +
        '<div class="table-wrap" tabindex="0"><table class="slot-table"><tbody>';
      for (const p of bench) {
        const swap = p.wasStarter && !lg.bestBall
          ? ' <span class="injury-tag">SITTING</span>' : "";
        html += '<tr class="bench-row"><td class="player-name">' +
          '<span class="pname">' + escapeHtml(p.name) + '</span>' +
          projTag(p) +
        (p.injury ? ' <span class="injury-tag" title="' + escapeHtml(injuryTitle(p.injury)) + '">' +
          escapeHtml(injuryLabel(p.injury)) + "</span>" : "") +
          swap + gameSub(gameLabel(p.matchup) || "-") + "</td>" +
          '<td><span class="pos-badge pos-' + escapeHtml(p.position || "?") + '">' +
          escapeHtml(p.position || "?") + "</span></td>" +
          '<td class="weekly-game game-col">' + escapeHtml(gameLabel(p.matchup) || "-") + "</td>" +
          '<td style="text-align:right">' + ptsHtml(p, leagueScore) + "</td>" +
          '<td class="col-markets">' + (p.stats ? weeklyChips(p) : specialChips(p)) + "</td></tr>";
      }
      html += "</tbody></table></div>";
    }

    if (played.length) {
      const anyPlaying = played.some((r) => gameStatusOf(r) === "in_game");
      html += '<div class="sitstart-section" role="heading" aria-level="2">' +
        (anyPlaying ? "Played or playing this week" : "Already played this week") + "</div>" +
        '<div class="verdict" style="font-size:13px">' +
        escapeHtml(played.map((r) => r.name + " (" + (r.position || "?") +
          (gameStatusOf(r) === "in_game" ? ", playing" : "") + ")").join(", ")) +
        '<br /><span class="c-dim">Their games have kicked off, so the ' +
        "books no longer quote them, and their points count as they come " +
        "in: " + (lg.bestBall
          ? "in best ball they compete for the slots above on those points."
          : "the lineup above only covers who is left to play.") + "</span></div>";
    }
    if (unpriced.length) {
      // These are rostered players the optimizer could not rank, and saying so
      // matters: a starter who silently vanishes reads as the tool being broken
      // rather than the market being thin. Show the position and game so the
      // gap is obvious, and say plainly that it is not a projection of zero.
      /* Split the unpriced list by WHY the line is missing.
       *
       * "No book priced him" and "he is on IR" are opposite instructions, and
       * reporting them together was the less useful half of the answer. An
       * injury status explains most of this list in practice: of 16 unpriced
       * players across these rosters in week 4, ten had one.
       */
      const hurt = unpriced.filter((r) => r.injury);
      const quiet = unpriced.filter((r) => !r.injury);
      const nameOf = (r) =>
        r.name + " (" + (r.position || "?") + (r.team ? ", " + r.team : "") + ")";

      if (hurt.length) {
        html += '<div class="sitstart-section" role="heading" aria-level="2">Injured: left out of the ' +
          "lineup (" + hurt.length + ")</div>" +
          '<div class="verdict" style="font-size:13px">' +
          hurt.map((r) =>
            escapeHtml(nameOf(r)) +
            ' <span class="injury-tag">' + escapeHtml(injuryLabel(r.injury)) +
            "</span>").join("<br />") +
          '<br /><span class="c-dim">These players are ruled out, or ' +
          "the books are holding their lines because their status is in doubt. " +
          "Either way it is a reason not to start them, not a gap in coverage. " +
          (hurt.some((r) => r.injury.sidelined)
            ? "Anyone marked IR, PUP, Out or NA is not playing at all."
            : "All of these are game-time decisions, so check again closer to " +
              "kickoff.") +
          "</span></div>";
      }

      if (quiet.length) {
        html += '<div class="sitstart-section" role="heading" aria-level="2">No market projection (' +
          quiet.length + ")</div>" +
          '<div class="verdict" style="font-size:13px">' +
          escapeHtml(quiet.map(nameOf).join(", ")) +
          '<br /><span class="c-dim">No book has priced their usage this ' +
          "week and Sleeper lists no injury, so they cannot be ranked and are " +
          "left out of the lineup above. That is an unpriced role, " +
          "<strong>not</strong> a projection of zero: if one of these is " +
          "a player you would normally start, start him. Coverage is thinnest " +
          "early in the week and fills in by Sunday.</span></div>";
      }
    }
    const teamless = unresolved.filter((r) => r.noTeam);
    if (teamless.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Not on an NFL roster (' +
        teamless.length + ")</div>" +
        '<div class="verdict c-dim" style="font-size:13px">' +
        escapeHtml(teamless.map((r) => r.name).join(", ")) +
        "<br />Sleeper lists no NFL team for " + (teamless.length === 1 ? "him" : "them") +
        ", so there is no game to play this week.</div>";
    }
    const unknownIds = unresolved.filter((r) => !r.noTeam);
    if (unknownIds.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Not recognised (' +
        unknownIds.length + ")</div>" +
        '<div class="verdict c-dim" style="font-size:13px">' +
        escapeHtml(unknownIds.map((r) => r.name).join(", ")) +
        "<br />These roster spots did not match a player in Sleeper's own " +
        "player list, so nothing can be said about them. " +
        ((lg.slots || []).some((sl) => IDP_SLOTS.has(sl))
          ? "This league starts defensive players, and those are here too: the " +
            "list holds offense, kickers and team defenses only, since no market " +
            "prices a linebacker. Otherwise it is usually a very recent signing."
          : "Usually a very recent signing; the list refreshes with the rest of the data.") +
        "</div>";
    }
    if (noMarket.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">No game line</div>' +
        '<div class="verdict c-dim" style="font-size:13px">' +
        escapeHtml(noMarket.map((r) => r.name + " (" + (r.position || "?") + ")").join(", ")) +
        "<br />Kickers and defenses are scored from the spread and total; " +
        "no line is posted for their game yet.</div>";
    }

    if (lg.rosteredKeys) {
      html += freeAgentTable(
        freeAgentsFor(lg, lg.rosteredKeys, candidates, freeSlots.map((f) => f.slot)), lg);
    }
    $out.innerHTML = html;
    // The chip for this league now has a real count instead of an estimate, so
    // redraw the strip. Guarded against recursion: renderSleeperChips only
    // reads the cache, it does not render a lineup.
    renderSleeperChips();
  }

  /* How many changes a league's lineup needs, for the chip badges.
   *
   * With four leagues the useful question on arriving is "which of these needs
   * attention", and answering it previously meant clicking every chip in turn.
   * This runs the same optimizer the tab does and counts the players it would
   * start who are currently benched.
   *
   * Cached per league and cleared whenever the book filter changes, since the
   * count depends on the projections and re-optimising four rosters on every
   * keystroke would be wasteful.
   */
  const swapCountCache = new Map();

  function clearSwapCounts() { swapCountCache.clear(); }

  /* The number on a league chip.
   *
   * This used to re-run the optimizer itself, duplicating the classification
   * the render does -- and the two drifted: one league's chip said 2 while its
   * table showed 1. Two copies of "which players are eligible" will always
   * diverge eventually, so the render now records what it actually drew and
   * this reads that.
   *
   * A league you have not opened yet has no recorded count, so it gets one from
   * the same estimate as before. That estimate can be off by one; opening the
   * league replaces it with the truth. Better than a blank chip, and it is no
   * longer the number the table is checked against.
   */
  /* Which slots a played starter has spent, and which are still open.
   *
   * A starter whose game has kicked off holds his slot: the slot Sleeper has
   * him in when that is known, otherwise the first one his position fits.
   * First-fit alone could guess wrong -- a played WR sitting in FLEX took the
   * WR slot, leaving FLEX "open" to an RB or TE that could not legally fill
   * the WR slot it really left. Used by the lineup, the free-agent list and the
   * chip estimate, which had each grown their own version.
   */
  function spendSlots(slots, lockedStarters) {
    const used = new Array(slots.length).fill(false);
    const lockedBySlot = new Map();
    const known = (r) => Number.isInteger(r.slotIndex) && r.slotIndex >= 0 &&
      r.slotIndex < slots.length;
    const ordered = lockedStarters.filter(known)
      .concat(lockedStarters.filter((r) => !known(r)));
    for (const r of ordered) {
      let idx = known(r) && !used[r.slotIndex] ? r.slotIndex : -1;
      if (idx < 0) {
        idx = slots.findIndex((sl, i) =>
          !used[i] && (SLOT_ACCEPTS[sl] || []).includes(r.position));
      }
      if (idx >= 0) { used[idx] = true; lockedBySlot.set(idx, r); }
    }
    const freeSlots = [];
    slots.forEach((sl, i) => { if (!used[i]) freeSlots.push({ slot: sl, i }); });
    return { lockedBySlot, freeSlots };
  }

  function swapCountFor(lg) {
    if (swapCountCache.has(lg.leagueId)) return swapCountCache.get(lg.leagueId);
    let n = null;
    try {
      const pool = buildSitStartPoolFull();
      const slots = lg.slots || [];
      const scored = [];
      const kickedTeams = teamsWithStats();
      const kicked = (r) => teamKickedOff(r.position === "DEF" || r.position === "DST"
        ? (r.team || r.playerId) : r.team, kickedTeams);
      for (const r of (lg.roster || [])) {
        if (sleeperPlayed && sleeperPlayed.get(r.playerId)) continue;
        if (!r.position && !r.team) continue;
        if (kicked(r)) continue;
        if (r.unpriced) {
          const pos = r.position === "DST" ? "DEF" : r.position;
          const sp = specialPoints(pos, r.team, lg.scoring);
          if (sp && sp.points > 0) {
            scored.push({ name: r.name, position: pos, points: sp.points,
                          wasStarter: r.starter });
          }
          continue;
        }
        const inj = marketInjury(r.injury, r.name);
        if (inj && inj.sidelined) continue;
        const p = pool.get(normPlayerName(r.name));
        if (!p || p.points <= 0 || !p.position) continue;
        const pts = leaguePoints(p.stats, lg.scoring, r.position || p.position);
        if (pts > 0) {
          scored.push({ name: r.name, position: r.position || p.position,
                        points: pts, wasStarter: r.starter });
        }
      }
      // The same spent-slot rule as the render. This used to drop the LAST n
      // slots for n played starters, so a played QB removed the DEF slot and
      // left the QB slot open, and the chip's count disagreed with the table.
      const openSlots = spendSlots(slots, (lg.roster || []).filter(
        (r) => r.starter && r.position &&
          ((sleeperPlayed && sleeperPlayed.get(r.playerId)) || kicked(r))))
        .freeSlots.map((f) => f.slot);
      const best = bestLineupForSlots(scored, openSlots);
      n = best.picks.filter((x) => x && !x.wasStarter).length;
    } catch (e) {
      n = null;
    }
    // Not cached: an estimate must not shadow the render's real count.
    return n;
  }

  function renderSleeperChips() {
    const $chips = document.getElementById("sleeper-league-chips");
    const sl = sleeperLive;
    if (!$chips || !sl || !Array.isArray(sl.leagues)) {
      if ($chips) $chips.innerHTML = "";
      return;
    }
    // The strip is redrawn after every league click; keep keyboard focus on
    // the chip it was on (2026-12-26), and say which league is shown.
    const focusedIdx = $chips.contains(document.activeElement)
      ? document.activeElement.dataset.idx : null;
    const pressed = (i) => '" aria-pressed="' + (i === sleeperLeagueIdx ? "true" : "false");
    $chips.innerHTML = sl.leagues.map((lg, i) => {
      if (lg.bestBall) {
        return '<button class="chip' + (i === sleeperLeagueIdx ? " active" : "") + pressed(i) +
          '" data-idx="' + i + '" title="Best ball: Sleeper sets this lineup ' +
          'automatically">' + escapeHtml(lg.name || "League " + (i + 1)) +
          ' <span class="chip-bb">auto</span></button>';
      }
      if (idleReason(lg) === "benched") {
        return '<button class="chip' + (i === sleeperLeagueIdx ? " active" : "") + pressed(i) +
          '" data-idx="' + i + '" title="No matchup this week: out of the playoffs ' +
          'or on a bye">' + escapeHtml(lg.name || "League " + (i + 1)) +
          ' <span class="chip-bb">no game</span></button>';
      }
      const n = swapCountFor(lg);
      const badge = n
        ? ' <span class="chip-count">' + n + "</span>"
        : n === 0
          ? ' <span class="chip-ok" title="Lineup is already optimal">&check;</span>'
          : "";
      const tip = n
        ? (n === 1 ? "1 change suggested" : n + " changes suggested")
        : n === 0 ? "Lineup is already optimal" : (lg.name || "");
      return '<button class="chip' + (i === sleeperLeagueIdx ? " active" : "") +
        (n ? " has-swaps" : "") + pressed(i) +
        '" data-idx="' + i + '" title="' + escapeHtml(tip) + '">' +
        escapeHtml(lg.name || "League " + (i + 1)) + badge + "</button>";
    }).join("");
    if (focusedIdx != null) {
      const $back = $chips.querySelector('.chip[data-idx="' + focusedIdx + '"]');
      if ($back) $back.focus();
    }
    $chips.querySelectorAll(".chip").forEach((c) => {
      c.addEventListener("click", () => {
        sleeperLeagueIdx = Number(c.dataset.idx) || 0;
        // Mark it here; renderSleeper redraws the strip when it finishes. A
        // full redraw first doubled the work (it re-estimates every other
        // league's swap count), about 95 ms a click with four leagues.
        $chips.querySelectorAll(".chip").forEach((x) => {
          x.classList.toggle("active", x === c);
          x.setAttribute("aria-pressed", x === c ? "true" : "false");
        });
        renderSleeper();
      });
    });
  }

  function renderSleeperBookToggles() {
    const list = document.getElementById("sleeper-book-list");
    if (!list) return;
    list.innerHTML = bookToggleHTML();
    for (const cb of list.querySelectorAll("input[data-book]")) {
      cb.addEventListener("change", () => {
        applyBookToggle([...list.querySelectorAll("input[data-book]")]);
        renderSleeper();
        renderSleeperBookToggles();
      });
    }
  }

  function renderBookToggles() {
    const list = document.getElementById("book-toggle-list");
    if (!list) return;
    list.innerHTML = bookToggleHTML();
    for (const cb of list.querySelectorAll("input[data-book]")) {
      cb.addEventListener("change", () => {
        applyBookToggle([...list.querySelectorAll("input[data-book]")]);
        renderSitStart();
        renderBookToggles();
      });
    }
  }

  async function sleeperJson(path) {
    const res = await fetch(SLEEPER_API + path);
    if (!res.ok) {
      const err = new Error("HTTP " + res.status);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  // Sleeper itself failing, as opposed to answering "no". A 404 is an answer;
  // anything else (a network error, a 5xx, a timeout) says nothing about the
  // username or the league, and was reported as if it did (2026-12-27).
  const SLEEPER_DOWN_HTML = "Sleeper could not be reached just now, so your " +
    "leagues could not be loaded. That is Sleeper or the connection, not your " +
    "username: try again in a minute.";

  /* Sign-in lives on two tabs.
   *
   * Sleeper Start/Sit and Root For/Against both need the same account, and
   * sending someone to another tab to type a username they are already looking
   * at a box for is a pointless detour. So the markup carries two forms and
   * every helper here updates both -- one sleeperLive, two sets of controls.
   */
  const SLEEPER_FORMS = [
    { user: "sleeper-user", forget: "sleeper-forget", status: "sleeper-status" },
    { user: "rooting-user", forget: "rooting-forget", status: "rooting-status" },
  ];

  function sleeperStatus(msg, isError) {
    for (const f of SLEEPER_FORMS) {
      const $s = document.getElementById(f.status);
      if (!$s) continue;
      $s.textContent = msg || "";
      $s.classList.toggle("sleeper-error", !!isError);
    }
  }

  // Reflect signed-in state on both forms: the username in each box and the
  // Sign out button shown or hidden together.
  function syncSleeperForms() {
    const signedIn = !!sleeperLive;
    const name = signedIn ? (sleeperLive.username || "") : "";
    for (const f of SLEEPER_FORMS) {
      const $u = document.getElementById(f.user);
      // Do not clobber what someone is mid-way through typing on the form they
      // are actually using.
      if ($u && document.activeElement !== $u) $u.value = name;
      const $f = document.getElementById(f.forget);
      if ($f) $f.hidden = !signedIn;
    }
  }

  function sleeperSeason() {
    const wk = cache["weekly"];
    if (wk && wk.season) return wk.season;
    // The NFL season, not the calendar year: January and February games belong
    // to the season that began the previous September (2026-12-26).
    const d = new Date();
    return String(d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1);
  }

  // A played player's points in this league's own scoring (2026-12-26): the
  // stats Sleeper recorded times the league's scoring_settings, which is how
  // Sleeper scores them (it matched all 170 rostered players, K and DEF
  // included, in a week-15 check). "Banked" used to be half-PPR in every
  // league, beside projections in the league's scoring.
  function playedPoints(done, scoring) {
    if (!done) return null;
    const raw = scoring && scoring.raw;
    if (!done.stats || !raw) return done.points;
    let t = 0;
    for (const [k, rate] of Object.entries(raw)) {
      const v = done.stats[k];
      if (typeof v === "number" && typeof rate === "number") t += v * rate;
    }
    return Math.round(t * 100) / 100;
  }

  /* Each game's state this week from Sleeper's schedule: "pre_game",
   * "in_game" or "complete" (2026-12-27). Sleeper's stats fill in live, so
   * "has stats" means a game has started, not that it is over: Zay Flowers
   * read "PLAYED ... final: slot spent" with 2.3 points in the second
   * quarter. Keyed by teamKey; null until read, and a failed read keeps the
   * last answer (the labels then say "slot spent" without "final"). The
   * schedule is not under /v1, and is ~3 KB gzipped, cached 10 minutes.
   */
  let gameStatus = null;
  const SLEEPER_SCHEDULE = "https://api.sleeper.app/schedule/nfl/regular/";
  async function loadGameStatus(season, week) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
    try {
      const res = await fetch(SLEEPER_SCHEDULE + season,
        ctl ? { signal: ctl.signal, cache: "no-cache" } : { cache: "no-cache" });
      if (!res.ok) return gameStatus;
      const games = await res.json();
      if (!Array.isArray(games)) return gameStatus;
      const m = new Map();
      for (const g of games) {
        if (!g || Number(g.week) !== Number(week)) continue;
        if (g.home) m.set(teamKey(g.home), g.status);
        if (g.away) m.set(teamKey(g.away), g.status);
      }
      gameStatus = m;
    } catch (e) {
      console.warn("Sleeper schedule unavailable", e);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return gameStatus;
  }
  // A rostered player's team: a defense's player id is its team code.
  const rosterTeam = (r) => r && (r.team ||
    ((r.position === "DEF" || r.position === "DST") ? r.playerId : null));
  const gameStatusOf = (r) => {
    const t = rosterTeam(r);
    return gameStatus && t ? gameStatus.get(teamKey(t)) || null : null;
  };

  async function loadSleeperPlayed(season, week, force) {
    // Keyed by season and week, not just "already loaded". Both current callers
    // pass the same week so the old unconditional cache happened to be
    // correct, but it would have served last week's played flags after a week
    // rollover -- silently locking slots for players who have not kicked off.
    // `force` re-reads it (an open tab during the games, refreshMarketData).
    const key = season + ":" + week;
    if (!force && sleeperPlayed && sleeperPlayedKey === key) return sleeperPlayed;
    // Built aside and swapped in when complete: a redraw while the request is
    // out must not see an empty map, which reads as "nobody has played".
    const next = new Map();
    const statusRead = loadGameStatus(season, week);
    try {
      const stats = await sleeperJson(
        "/stats/nfl/regular/" + season + "/" + week);
      for (const [pid, v] of Object.entries(stats || {})) {
        if (!v || !v.gp) continue;
        next.set(String(pid), {
          points: v.pts_half_ppr != null ? v.pts_half_ppr : null,
          snaps: v.off_snp != null ? v.off_snp : null,
          // Every stat Sleeper recorded, so playedPoints can score it the
          // league's own way.
          stats: v,
        });
      }
      sleeperPlayedFailed = false;
    } catch (e) {
      // Not fatal: without it the lineup just cannot mark played slots. A
      // failed re-read keeps the flags this week already had.
      console.warn("Sleeper stats unavailable", e);
      if (sleeperPlayed && sleeperPlayedKey === key) { await statusRead; return sleeperPlayed; }
      // With none to keep, say so on the page: an empty map reads as "nobody
      // has played", and players from earlier games looked still to play.
      sleeperPlayedFailed = true;
    }
    await statusRead;
    sleeperPlayed = next;
    sleeperPlayedKey = key;
    return sleeperPlayed;
  }

  // Drop the signed-in account's leagues and lists and show why (2026-10-20,
  // widened 2026-12-26). Left on screen under an error they read as the
  // results for the name just typed, and a later redraw (a book toggle, the
  // live-status refresh) brought the old account's lineup back. The typed
  // name and the remembered username are left alone.
  function dropSleeperAccount(verdictHtml, status) {
    sleeperLive = null;
    sleeperPlayed = null;
    sleeperPlayedKey = null;
    cache["matchups"] = {};
    clearSwapCounts();
    const $chips = document.getElementById("sleeper-league-chips");
    if ($chips) $chips.innerHTML = "";
    const $meta = document.getElementById("sleeper-meta");
    if ($meta) $meta.textContent = "";
    const verdict = '<div class="verdict">' + verdictHtml + "</div>";
    const $out = document.getElementById("sleeper-output");
    if ($out) $out.innerHTML = verdict;
    const $root = document.getElementById("rooting-output");
    if ($root) $root.innerHTML = verdict;
    sleeperStatus(status, true);
  }

  // Each sign-in takes a number (2026-12-26). One that finishes after a newer
  // sign-in, or after a sign-out, is stale and changes nothing: a sign-out
  // pressed while a sign-in was loading used to be undone when it landed, and
  // a second sign-in typed meanwhile was silently ignored.
  let sleeperGen = 0;

  async function loadSleeperUser(username) {
    const name = (username || "").trim().replace(/^@/, "");
    if (!name) { sleeperStatus("Enter a username first.", true); return; }
    const gen = ++sleeperGen;
    const stale = () => gen !== sleeperGen;
    clearSwapCounts();
    sleeperBusy = true;
    sleeperStatus("Looking up " + name + "…");
    // A new account's lists take a few seconds; say so where they will appear
    // rather than leaving the sign-in prompt (or the last account's lists).
    if (!sleeperLive || String(sleeperLive.username || "").toLowerCase() !== name.toLowerCase()) {
      for (const id of ["sleeper-output", "rooting-output"]) {
        const $o = document.getElementById(id);
        if ($o) $o.innerHTML = '<div class="empty">Loading your leagues&hellip;</div>';
      }
    }

    try {
      // The player map with Sleeper's live injury statuses, read alongside the
      // account lookups below rather than before them: nothing needs it until
      // the rosters are built. (The catch only keeps an early return from
      // leaving a failure unhandled; it is awaited, and thrown, below.)
      sleeperStatusBase = "";
      const mapReady = loadPlayerMap(true);
      mapReady.catch(() => {});
      // Sleeper returns 404 for an unknown username and, unhelpfully, 200 with
      // a null body in some cases — both mean "no such user".
      let user;
      try {
        user = await sleeperJson("/user/" + encodeURIComponent(name));
      } catch (e) {
        if (stale()) return;
        if (e && e.status === 404) user = null;
        else {
          dropSleeperAccount(SLEEPER_DOWN_HTML, "Sleeper could not be reached. Try again.");
          return;
        }
      }
      if (stale()) return;
      if (!user || !user.user_id) {
        // Forget a remembered name Sleeper says does not exist: the home page
        // saves it before checking, and it was retried on every visit.
        try {
          if (localStorage.getItem(SLEEPER_LS_KEY) === name) localStorage.removeItem(SLEEPER_LS_KEY);
        } catch (e) { /* private mode */ }
        dropSleeperAccount("No Sleeper account found for " +
          '<span class="unmatched">' + escapeHtml(name) + "</span>. " +
          "Usernames are case-insensitive but must match exactly otherwise: " +
          "check it on your Sleeper profile.",
          "No Sleeper user named " + name + ".");
        return;
      }

      const season = sleeperSeason();
      const leagues = await sleeperJson(
        "/user/" + user.user_id + "/leagues/nfl/" + season) || [];
      if (stale()) return;
      if (!leagues.length) {
        dropSleeperAccount(escapeHtml(user.display_name || name) +
          " has no " + escapeHtml(season) + " NFL leagues on Sleeper.",
          "No " + season + " NFL leagues for this user.");
        return;
      }

      sleeperStatus("Reading " + leagues.length + " league" +
                    (leagues.length === 1 ? "" : "s") + "…");

      const built = [];
      // Rosters are one request per league; a dozen leagues is still fast, and
      // a single league failing should not lose the others.
      const rosterSets = await Promise.all(leagues.map((lg) =>
        sleeperJson("/league/" + lg.league_id + "/rosters").catch(() => null)));
      try { await mapReady; }
      catch (e) {
        // The site's own copy of the player list, not Sleeper, failed.
        if (!stale()) dropSleeperAccount("The player list could not be loaded, so " +
          "your rosters cannot be read. Refresh the page to try again.",
          "The player list did not load. Refresh to try again.");
        return;
      }
      if (stale()) return;
      const pmap = (cache["sleeperPlayers"] || {}).players || {};

      // A league whose rosters did not load is named, not dropped: it used to
      // vanish, or the page said the user owned no roster (2026-12-27).
      const failedLeagues = leagues.filter((lg, i) => !Array.isArray(rosterSets[i]));
      leagues.forEach((lg, i) => {
        const rosters = rosterSets[i];
        if (!Array.isArray(rosters)) return;
        const mine = rosters.find((r) => r.owner_id === user.user_id);
        if (!mine) return;
        const starters = new Set(mine.starters || []);
        // Every player on ANY roster in this league, keyed the same way the
        // market board is, so the leftovers are the free agents.
        const rosteredKeys = new Set();
        for (const r of rosters) {
          for (const pid of (r.players || [])) {
            const e = pmap[String(pid)];
            if (e) rosteredKeys.add(normPlayerName(e[0]));
          }
        }
        const teamless = (cache["sleeperPlayers"] || {}).teamless || {};
        const roster = (mine.players || []).map((pid) => {
          const e = pmap[String(pid)];
          const pos = e ? e[1] : null;
          const noTeam = !e && teamless[String(pid)];
          return {
            playerId: String(pid),
            name: e ? e[0] : noTeam || "Unknown (" + pid + ")",
            noTeam: !!noTeam,
            position: pos,
            team: e ? e[2] : null,
            starter: starters.has(pid),
            // Sleeper's starters array is in roster_positions order, so the
            // index is the slot he actually holds (-1 on the bench).
            slotIndex: Array.isArray(mine.starters) ? mine.starters.indexOf(pid) : -1,
            // No book prices kickers or defenses as players. They are scored
            // from the game line instead (see specialPoints), so this flag now
            // means "score me off the spread and total", not "unscoreable".
            unpriced: pos === "K" || pos === "DEF" || pos === "DST",
            injury: injuryFor(pid),
          };
        });
        roster.sort((a, b) => (a.starter === b.starter ? 0 : a.starter ? -1 : 1) ||
                              String(a.position).localeCompare(String(b.position)) ||
                              a.name.localeCompare(b.name));
        const sc = lg.scoring_settings || {};
        built.push({
          leagueId: lg.league_id,
          name: lg.name,
          teams: lg.total_rosters,
          status: lg.status,
          // Best ball: Sleeper starts the highest scorers itself after the
          // games, so a start/sit call is advice nobody can act on.
          bestBall: !!(lg.settings && lg.settings.best_ball),
          slots: (lg.roster_positions || []).filter((s) => s !== "BN"),
          scoring: {
            rec: sc.rec || 0,
            passTd: sc.pass_td != null ? sc.pass_td : 4,
            bonusRecTe: sc.bonus_rec_te || 0,
            // D/ST and K scoring varies far more between leagues than skill
            // scoring does -- one league pays 10 for a shutout, another 5 --
            // so the whole settings object rides along rather than a fixed
            // handful of fields. dstPoints()/kickerPoints() read from it.
            raw: sc,
          },
          roster,
          rosteredKeys,
        });
      });

      if (!built.length && failedLeagues.length) {
        dropSleeperAccount(SLEEPER_DOWN_HTML, "Sleeper did not return the rosters. Try again.");
        return;
      }
      if (!built.length) {
        dropSleeperAccount(escapeHtml(user.display_name || name) + " is in " +
          leagues.length + " " + escapeHtml(season) + " NFL league" +
          (leagues.length === 1 ? "" : "s") + " on Sleeper but owns no roster in " +
          (leagues.length === 1 ? "it" : "any of them") + ".",
          "Found leagues but no roster owned by this user.");
        return;
      }

      // Which of these players have already played this week.
      const wkNow = cache["weekly"] && cache["weekly"].week;
      if (wkNow) await loadSleeperPlayed(season, wkNow);
      if (stale()) return;

      sleeperLive = { username: user.display_name || name,
                      userId: user.user_id, leagues: built };
      sleeperLeagueIdx = 0;
      try { localStorage.setItem(SLEEPER_LS_KEY, name); } catch (e) { /* private mode */ }
      syncSleeperForms();
      sleeperStatusBase = "Signed in as " + (user.display_name || name) +
        " · " + built.length + " league" + (built.length === 1 ? "" : "s") +
        (failedLeagues.length ? " · Sleeper did not return " +
          failedLeagues.map((lg) => lg.name).join(", ") + "; reload to try again" : "");
      sleeperStatus(sleeperStatusBase + injurySourceNote());
      renderSleeperChips();
      renderSleeper();
      // Whichever tab signed in, the other one's view is now stale. This app
      // tracks the visible view by class rather than a variable, so ask the DOM
      // -- referencing a currentView here (as the sibling app has) threw and
      // surfaced as "Sleeper request failed".
      // The matchups are read for Start/Sit too (2026-12-27), to say when a
      // team has no game this week; its view is redrawn only if one has none.
      const $rt = document.getElementById("rooting-view");
      loadRootingData().then(() => {
        if (stale() || !sleeperLive) return;
        if ($rt && !$rt.classList.contains("hidden")) renderRooting();
        if (sleeperLive.leagues.some((l) => idleReason(l) === "benched")) {
          renderSleeperChips();
          renderSleeper();
        }
      });
    } catch (e) {
      if (!stale()) {
        console.warn("Sleeper sign-in failed", e);
        dropSleeperAccount(SLEEPER_DOWN_HTML, "Sleeper could not be reached. Try again.");
      }
    } finally {
      // A newer sign-in owns the flag now; a sign-out has already cleared it.
      if (!stale()) sleeperBusy = false;
    }
  }



  function rosterPool() {
    return buildSitStartPoolFull();
  }

  function renderRosterTags() {
    const $tags = document.getElementById("roster-tags");
    if (!$tags) return;
    const pool = rosterPool();
    if (!rosterSelected.size) {
      $tags.innerHTML = '<span class="c-dim" style="font-size:12px">No players added yet.</span>';
      return;
    }
    const parts = [];
    for (const key of rosterSelected) {
      const p = pool.get(key);
      const label = p ? p.name : key;
      // An unpriced player is chipped in amber rather than dropped, so it is
      // visible that he was added but cannot be ranked.
      const unpriced = p && (p.points <= 0 || !p.position);
      parts.push('<span class="player-tag' + (unpriced ? " unpriced" : "") +
        '" data-key="' + escapeHtml(key) + '">' + escapeHtml(label) +
        (p && p.position
          ? ' <span class="pos-badge pos-' + escapeHtml(p.position) + '">' +
            escapeHtml(p.position) + "</span>"
          : "") +
        ' <span class="remove">&times;</span></span>');
    }
    $tags.innerHTML = parts.join("");
    $tags.querySelectorAll(".player-tag").forEach((el) => {
      el.addEventListener("click", () => {
        rosterSelected.delete(el.dataset.key);
        renderRosterTags();
        renderSitStart();
      });
    });
  }

  function renderRosterSuggestions() {
    const $in = document.getElementById("roster-search");
    const $sugg = document.getElementById("roster-suggestions");
    if (!$in || !$sugg) return;
    const val = $in.value.toLowerCase().trim();
    if (!val) { $sugg.style.display = "none"; suggIndex = -1; return; }

    const pool = rosterPool();
    const matches = [...pool.entries()]
      .filter(([k, p]) => !rosterSelected.has(k) && p.position &&
                          p.name.toLowerCase().includes(val))
      // Best projection first: when someone types a surname, the starter should
      // be the top hit rather than a third-stringer who sorts earlier.
      .sort((a, b) => b[1].points - a[1].points)
      .slice(0, 10);

    if (!matches.length) {
      $sugg.innerHTML = '<div class="c-dim" style="cursor:default">No match on this week’s board</div>';
      $sugg.style.display = "block";
      suggIndex = -1;
      return;
    }
    $sugg.innerHTML = matches.map(([k, p], i) =>
      '<div data-key="' + escapeHtml(k) + '"' + (i === suggIndex ? ' class="active"' : "") + ">" +
      escapeHtml(p.name) +
      ' <span class="pos-badge pos-' + escapeHtml(p.position) + '">' +
      escapeHtml(p.position) + "</span>" +
      '<span class="sugg-pts">' + p.points.toFixed(1) + "</span></div>"
    ).join("");
    $sugg.style.display = "block";
  }

  function addRosterKey(key) {
    if (!key) return;
    rosterSelected.add(key);
    const $in = document.getElementById("roster-search");
    const $sugg = document.getElementById("roster-suggestions");
    if ($in) $in.value = "";
    if ($sugg) $sugg.style.display = "none";
    suggIndex = -1;
    renderRosterTags();
    renderSitStart();
  }






  // -- Rooting guide (aggregate) -----------------------------------------------
  // One list across every league, not one per league. A player can be starting
  // for you in one matchup and against you in another, and only the NET matters
  // when you sit down to watch: the per-league view showed Malik Nabers twice
  // and left you to cancel him out by hand.
  //
  // Only players who can still change a result are listed. A starter whose game
  // has finished is history however he did, so he is excluded rather than
  // padding the list.

  async function loadRootingData() {
    if (!sleeperLive) return null;
    const wk = (cache["weekly"] && cache["weekly"].week) || null;
    if (!wk) return null;

    if (!cache["matchups"]) cache["matchups"] = {};
    for (const lg of sleeperLive.leagues) {
      if (cache["matchups"][lg.leagueId]) continue;
      try {
        const [rows, users, rosters] = await Promise.all([
          sleeperJson("/league/" + lg.leagueId + "/matchups/" + wk),
          sleeperJson("/league/" + lg.leagueId + "/users"),
          sleeperJson("/league/" + lg.leagueId + "/rosters"),
        ]);
        cache["matchups"][lg.leagueId] = { rows, users, rosters };
      } catch (e) {
        cache["matchups"][lg.leagueId] = null;
      }
    }
    await loadSleeperPlayed(sleeperSeason(), wk);
    return true;
  }

  /* Injury status, used to explain a missing line.
   *
   * A rostered player with no betting line is one of two very different things:
   * the market has not got to him yet, or he is hurt and will not play. The page
   * reported both as "no market projection", which is the less useful half of
   * the answer -- "wait and check again" and "do not start him" look identical.
   *
   * Sleeper publishes the status in the same dictionary the player map is built
   * from, so it rides along in the map at no extra fetch. The lookup only
   * matters when a line is missing, which is exactly when it is consulted.
   */
  const INJURY_SIDELINED = new Set(["IR", "PUP", "Out", "Sus", "NA", "DNR", "COV"]);

  // Sleeper sets injury_status to "Active" for a player who was hurt and has been
  // cleared. That is the absence of a designation, not a designation, so it must
  // not render a chip: a tag reading "Active" in the slot where IR and Out appear
  // is worse than no tag. Named explicitly rather than left to fall through,
  // because an unrecognised code should be visible, and the only way to keep that
  // assertion meaningful is to account for the benign codes too.
  const INJURY_NONE = new Set(["Active", "", "NULL", "null"]);

  /* Name|position keys of every player Sleeper lists as ruled out.
   *
   * The free-agent pool comes from the prop feeds, which carry names but no
   * Sleeper ids, so a pickup's injury status has to be found by name. The
   * position is part of the key so a namesake at another position is not
   * caught. Built once per player map.
   */
  let sidelinedCache = { pm: null, set: new Set() };
  // Name and position -> injury, for rows keyed by name rather than Sleeper
  // id (free agents). Same statuses as injuryFor; rebuilt with the map.
  let injuryNameCache = { pm: null, map: null };
  function injuryByName(name, position) {
    const pm = (cache["sleeperPlayers"] || {}).players || null;
    if (injuryNameCache.pm !== pm) {
      const map = new Map();
      for (const [pid, e] of Object.entries(pm || {})) {
        if (!e || e.length < 4 || !e[3] || INJURY_NONE.has(e[3])) continue;
        map.set(normPlayerName(e[0]) + "|" + (e[1] === "DST" ? "DEF" : e[1]), pid);
      }
      injuryNameCache = { pm, map };
    }
    const pid = injuryNameCache.map.get(normPlayerName(name || "") + "|" + position);
    return pid ? injuryFor(pid) : null;
  }

  function sidelinedNames() {
    const pm = (cache["sleeperPlayers"] || {}).players || null;
    if (sidelinedCache.pm === pm) return sidelinedCache.set;
    const set = new Set();
    for (const e of Object.values(pm || {})) {
      if (e && e.length > 3 && INJURY_SIDELINED.has(e[3])) {
        set.add(normPlayerName(e[0]) + "|" + (e[1] === "DST" ? "DEF" : e[1]));
      }
    }
    sidelinedCache = { pm, set };
    return set;
  }

  /* A "not playing" status the sportsbooks contradict (2026-12-03).
   *
   * Sleeper keeps a game's designation until the next week's injury report
   * replaces it, and the player map is only as fresh as the last scrape. On
   * Thursday 2026-12-03 the site's map was two days old: Kenneth Walker III
   * read Out (Groin) and was dropped from the lineup two hours before he
   * played on Thursday night, with his rushing, receiving and touchdown props
   * up at the books. Herbert, Purdy, Josh Jacobs, Tee Higgins and ~30 others
   * were benched the same way on last week's "Out".
   *
   * Sportsbooks take a player's props down when he is ruled out, so a prop
   * posted for his game this week, before it kicks off, is evidence he is
   * expected to play, and newer than any stale status. It first needed two books:
   * one slow book can leave a touchdown price up for a player who is out
   * (Colston Loveland, Out, one book's TD price, the same day). Kalshi does
   * not count (its markets are listed mechanically), nor does a projection
   * fill. On a fresh map this overrules a handful of IR players whom five to
   * eight books priced, i.e. players the market expects to be activated; their
   * tag says so, and if they are not activated the books pull the lines and the
   * pre-kickoff refresh benches them again.
   *
   * Raised 2026-12-26 after a backtest of weeks 1-15. Two or three books
   * quoting only a touchdown price usually meant a stale line: 86% of those
   * players did not play (39% even with yardage props at two or three books).
   * With yardage, receptions or passing props at four or more books it was
   * 1.3%, and touchdown-only at seven or more 3.6%. So it now takes a prop
   * other than the touchdown at MARKET_OVERRULES_BOOKS books, or the
   * touchdown alone at MARKET_OVERRULES_TD_BOOKS. Walker had eight books on
   * rushing, receiving and his touchdown.
   */
  const MARKET_OVERRULES_BOOKS = 4;
  const MARKET_OVERRULES_TD_BOOKS = 7;
  let bookPricedCache = { oa: null, gl: null, map: new Map() };
  function bookPricedGames() {
    const oa = cache["oddsapi"], gl = cache["gamelines"];
    if (bookPricedCache.oa === oa && bookPricedCache.gl === gl) return bookPricedCache.map;
    const kickoffOf = new Map();
    for (const g of ((gl || {}).games || [])) {
      if (g.matchup && g.kickoff) kickoffOf.set(g.matchup, Date.parse(g.kickoff));
    }
    const map = new Map();   // name key -> [{ kickoff, books }], one per game
    for (const p of ((oa || {}).players || [])) {
      let props = 0, td = 0;
      for (const [k, s] of Object.entries(p.stats || {})) {
        if (!s || s.line == null) continue;
        const n = +s.books || (s.quotes || []).length || 0;
        if (k === "any_tds") td = Math.max(td, n);
        else props = Math.max(props, n);
      }
      const books = Math.max(props, td);
      const kickoff = kickoffOf.get((p.matchup || "").trim());
      if ((props < MARKET_OVERRULES_BOOKS && td < MARKET_OVERRULES_TD_BOOKS) ||
          !isFinite(kickoff)) continue;
      const k = normPlayerName(p.name);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push({ kickoff, books });
    }
    bookPricedCache = { oa, gl, map };
    return map;
  }

  // How many books priced this player for a game this week that has not
  // kicked off; 0 when none did.
  function booksPricingUpcoming(name) {
    const games = bookPricedGames().get(normPlayerName(name || ""));
    if (!games) return 0;
    const now = Date.now(), weekEnd = weekEndAfter(now);
    let n = 0;
    for (const g of games) if (g.kickoff > now && g.kickoff < weekEnd) n = Math.max(n, g.books);
    return n;
  }

  // The injury as the page should act on it: a sidelining status the books
  // contradict stops benching the player and says why.
  function marketInjury(inj, name) {
    if (!inj || !inj.sidelined) return inj;
    const books = booksPricingUpcoming(name);
    return books ? { ...inj, sidelined: false, overruled: books } : inj;
  }
  const withMarketInjury = (r) => {
    const inj = marketInjury(r.injury, r.name);
    return inj === r.injury ? r : { ...r, injury: inj };
  };

  function injuryFor(pid) {
    const e = pmapEntry(pid);
    if (!e || e.length < 4 || !e[3]) return null;
    const status = e[3];
    if (INJURY_NONE.has(status)) return null;
    return {
      status,
      bodyPart: e.length > 4 ? e[4] : null,
      // Out for the week, as opposed to a game-time decision. The distinction
      // is what separates "he is not playing" from "he might not finish".
      sidelined: INJURY_SIDELINED.has(status),
    };
  }

  /* Injury statuses read live from Sleeper (2026-12-09).
   *
   * The map's statuses are only as fresh as its last rebuild, which rides on
   * the props scrape and the pre-kickoff refreshes. Midweek GitHub starts the
   * scrape hours late or drops it, and a day with no game has no pre-kickoff
   * run: on Wednesday 2026-12-09 the map was 28 hours old and 96 of its 926
   * players read differently from Sleeper. Last week's Out still benched Tee
   * Higgins, Deebo Samuel and Dallas Goedert (Questionable on Wednesday's
   * report), and Josh Jacobs, Joe Burrow and CeeDee Lamb carried no tag at
   * all. Midweek is when statuses change most.
   *
   * Sleeper's weekly projections feed lists every QB/RB/WR/TE/K/DEF with his
   * current status, the same values as its 15 MB player dictionary (all 3,305
   * agreed that day), in ~240 KB gzipped, cached ten minutes on Sleeper's CDN
   * and open to browsers. Sign-in reads it beside the map and lays its
   * statuses, teams and anyone signed since the rebuild over the map. If it
   * fails or comes back thin, the map is used as it was.
   */
  const SLEEPER_PROJ_API = "https://api.sleeper.com/projections/nfl/";
  const MAP_POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const LIVE_STATUS_TTL_MS = 10 * 60 * 1000;   // the CDN's own cache time
  let liveStatusAt = 0;                         // last attempt, success or not

  async function liveSleeperStatuses() {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
    try {
      let state = null;
      try { state = await sleeperJson("/state/nfl"); } catch (e) { /* the board's week */ }
      const season = String((state && state.season) || sleeperSeason());
      // A status is the player's, not the week's: weeks 1, 14 and 18 gave the
      // same 3,305 on 2026-12-09. So always the regular season, clamped to
      // 1-18, which keeps the playoffs on a week the feed has.
      const week = Math.min(18, Math.max(1, Number(state && state.week) ||
                               Number(cache["weekly"] && cache["weekly"].week) || 1));
      const url = SLEEPER_PROJ_API + encodeURIComponent(season) + "/" + week +
        "?season_type=regular" +
        MAP_POSITIONS.map((p) => "&position%5B%5D=" + p).join("");
      // no-cache: the feed sends stale-while-revalidate=600 and no max-age,
      // so the browser could answer a refresh from its own copy and check
      // Sleeper only afterwards. This always asks Sleeper's CDN (an ETag
      // check, 304 when nothing changed).
      const res = await fetch(url, { cache: "no-cache", ...(ctl ? { signal: ctl.signal } : {}) });
      if (!res.ok) return null;
      const rows = await res.json();
      // ~3,300 rows in season. A few hundred would be some other answer.
      if (!Array.isArray(rows) || rows.length < 500) return null;
      const out = new Map();
      for (const r of rows) {
        const p = r && r.player;
        if (!p || r.player_id == null) continue;
        // A two-way player is listed by his fantasy position, as in the map.
        const pos = MAP_POSITIONS.includes(p.position) ? p.position
          : (p.fantasy_positions || []).find((x) => MAP_POSITIONS.includes(x));
        if (!pos) continue;
        out.set(String(r.player_id), {
          name: [p.first_name, p.last_name].filter(Boolean).join(" "),
          pos,
          team: p.team || r.team || null,
          status: String(p.injury_status || "").trim(),
          part: String(p.injury_body_part || "").trim(),
        });
      }
      return out.size ? out : null;
    } catch (e) {
      console.warn("Live Sleeper injury statuses unavailable", e);
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // The map with Sleeper's live statuses in place of its own. Same entry
  // shape: [name, pos, team] plus [status] or [status, bodyPart].
  function overlayStatuses(map, live) {
    const players = { ...((map && map.players) || {}) };
    // Players on no NFL team, which the map leaves out: their names only, so
    // a fantasy roster holding one (Aaron Rodgers, 2026-12-26) names him
    // instead of showing "Unknown (96)".
    const teamless = {};
    let changed = 0, added = 0;
    for (const [pid, s] of live) {
      const e = players[pid];
      if (!e && !s.team) { if (s.name) teamless[pid] = s.name; continue; }
      const base = e ? [e[0], e[1], s.team || e[2]] : [s.name || pid, s.pos, s.team];
      const next = s.status ? base.concat([s.status], s.part ? [s.part] : []) : base;
      if (!e) added++;
      else if (next.join("|") !== e.join("|")) changed++;
      players[pid] = next;
    }
    return { ...map, players, teamless, live: { at: Date.now(), changed, added } };
  }

  // The player map. With `live`, Sleeper's current statuses are laid over it,
  // at most once per CDN cache period; without, the mirrored file alone. One
  // load at a time: a refresh and a sign-in arriving together share it, so the
  // sign-in cannot build rosters from the map the refresh is replacing.
  let mapLoading = null;
  async function loadPlayerMap(live) {
    while (mapLoading) await mapLoading.catch(() => {});
    const wantLive = !!live && Date.now() - liveStatusAt > LIVE_STATUS_TTL_MS;
    if (cache["sleeperPlayers"] && !wantLive) return cache["sleeperPlayers"];
    if (wantLive) liveStatusAt = Date.now();
    mapLoading = (async () => {
      const [map, statuses] = await Promise.all([
        cache["sleeperPlayers"] || fetchJson("sleeper_players.json"),
        wantLive ? liveSleeperStatuses() : null,
      ]);
      cache["sleeperPlayers"] = statuses ? overlayStatuses(map, statuses) : map;
      return cache["sleeperPlayers"];
    })();
    try { return await mapLoading; } finally { mapLoading = null; }
  }

  const clock = (t, withDay) => new Date(t).toLocaleString("en-US",
    withDay ? { weekday: "short", hour: "numeric", minute: "2-digit" }
            : { hour: "numeric", minute: "2-digit" });

  // " · injuries live from Sleeper (8:42 PM)", or the map's age when no live
  // read has worked on this page.
  function injurySourceNote() {
    const sp = cache["sleeperPlayers"];
    if (!sp) return "";
    if (sp.live) return " · injuries live from Sleeper (" + clock(sp.live.at) + ")";
    const t = Date.parse(sp.lastUpdated || "");
    return isFinite(t) ? " · injuries as of " + clock(t, true) : "";
  }

  // Where a tag's status came from, for its tooltip.
  function injurySourceLong() {
    const sp = cache["sleeperPlayers"];
    if (sp && sp.live) return "Read from Sleeper at " + clock(sp.live.at) + ".";
    const t = Date.parse((sp && sp.lastUpdated) || "");
    return "Sleeper's live feed did not answer, so this is the site's copy" +
      (isFinite(t) ? " from " + clock(t, true) : "") + ".";
  }

  /* Re-read the statuses on a page left open (2026-12-09).
   *
   * Sign-in reads them once, and a tab opened on Sunday morning is often
   * still open at 12:50, when the inactives land. When the tab is shown
   * again, and each minute while it is in view, statuses older than the
   * CDN's ten minutes are read again. If any changed, every roster's
   * injuries are worked out again and the open view is redrawn; if none
   * did, only the time in the status line moves.
   */
  let sleeperStatusBase = "";
  async function refreshLiveStatuses() {
    if (!sleeperLive || sleeperBusy || document.hidden) return;
    if (Date.now() - liveStatusAt <= LIVE_STATUS_TTL_MS) return;
    const before = cache["sleeperPlayers"];
    try { await loadPlayerMap(true); } catch (e) { return; }
    const after = cache["sleeperPlayers"];
    if (!sleeperLive || sleeperBusy) return;    // signed out, or signing in again
    if (sleeperStatusBase) sleeperStatus(sleeperStatusBase + injurySourceNote());
    if (after === before || !after.live || !(after.live.changed || after.live.added)) return;
    for (const lg of sleeperLive.leagues || []) {
      for (const p of lg.roster || []) p.injury = injuryFor(p.playerId);
    }
    clearSwapCounts();
    renderSleeperChips();
    renderSleeper();
    const $rt = document.getElementById("rooting-view");
    if ($rt && !$rt.classList.contains("hidden")) renderRooting();
  }
  /* Lines, kickoff times and played flags on a tab left open (2026-12-26).
   * loadData fetched each file once, so the pre-kickoff refreshes never
   * reached an open page, and neither did Sleeper's played flags: a game
   * that had kicked off still ranked its players, could offer one as SWAP IN,
   * and Root For/Against's scores froze. Every ten minutes in view (or on
   * coming back to the tab), re-read the three market files, and while
   * signed in Sleeper's stats for the week; redraw only if something moved.
   */
  const MARKET_TTL_MS = 10 * 60 * 1000;
  let marketCheckedAt = Date.now();
  const viewShown = (v) => {
    const el = document.getElementById(v + "-view");
    return !!el && !el.classList.contains("hidden");
  };
  async function refreshMarketData() {
    if (document.hidden || sleeperBusy) return;
    if (Date.now() - marketCheckedAt <= MARKET_TTL_MS) return;
    marketCheckedAt = Date.now();
    const files = [["weekly", "weekly.json"], ["oddsapi", "oddsapi.json"],
                   ["gamelines", "gamelines.json"]];
    const fresh = await Promise.all(files.map(([, f]) => fetchJson(f).catch(() => null)));
    let changed = false;
    files.forEach(([k], i) => {
      const f = fresh[i];
      if (!f) return;                    // a failed read keeps what the page has
      if (!cache[k] || cache[k].lastUpdated !== f.lastUpdated) { cache[k] = f; changed = true; }
    });
    const gen = sleeperGen;
    const wk = cache["weekly"] && cache["weekly"].week;
    if (sleeperLive && wk) {
      const before = sleeperPlayed;
      const ssig = (m) => m ? [...m].map(([t, v]) => t + ":" + v).sort().join(",") : "";
      const statusBefore = ssig(gameStatus);
      await loadSleeperPlayed(sleeperSeason(), wk, true);
      if (gen !== sleeperGen) return;    // signed out or in again meanwhile
      const sig = (m) => m ? [...m].map(([id, v]) => id + ":" + v.points).sort().join(",") : "";
      if (sig(before) !== sig(sleeperPlayed)) changed = true;
      if (statusBefore !== ssig(gameStatus)) changed = true;
    }
    if (!changed) {
      // Scores still move during games even when no file did.
      if (sleeperLive && viewShown("rooting")) {
        cache["matchups"] = {};
        loadRootingData().then(renderRooting);
      }
      return;
    }
    clearSwapCounts();
    if (sleeperLive) { renderSleeperChips(); renderSleeper(); }
    if (viewShown("rooting") && sleeperLive) {
      cache["matchups"] = {};
      loadRootingData().then(renderRooting);
    }
    if (viewShown("spread")) renderSpread();
    if (viewShown("proj")) renderProj();
    if (viewShown("sitstart")) renderSitStart();
  }

  const refreshOpenTab = () => {
    refreshMarketData().catch((e) => console.warn("market refresh failed", e));
    refreshLiveStatuses();
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshOpenTab();
  });
  setInterval(refreshOpenTab, 60 * 1000);

  /* "Only TD priced": a book priced this player's touchdown and nothing else,
   * so his number is that touchdown alone, a few points (2026-12-27; it was
   * "Only TD priced · rest projected" while a season projection filled his
   * yardage). Read from the lines themselves, so every table that shows a
   * player tags him the same way. Visible text, since phones have no hover.
   */
  function projTag(p) {
    if (!p || !p.stats) return "";
    const priced = Object.keys(p.stats).filter((k) => p.stats[k] && p.stats[k].line != null);
    if (!(priced.length === 1 && priced[0] === "any_tds")) return "";
    const why = "A book priced his touchdown and nothing else, so these points " +
      "are that touchdown alone: no yards or catches are counted until a book " +
      "posts them, which most do by Sunday.";
    return ' <span class="proj-tag" title="' + escapeHtml(why) + '">Only TD priced</span>';
  }

  // The manual Start/Sit view is fixed at half-PPR.
  const halfPts = (stats) => weeklyPoints(stats, "half");

  // A row's projected points. `score` is unused since the season-projection
  // fill went (2026-12-27); callers still pass it.
  function ptsHtml(p, score, strong) {
    return strong
      ? '<span class="market-pts">' + p.points.toFixed(1) + "</span>"
      : p.points.toFixed(1);
  }

  // One phrase for a row or a list: "IR (Hamstring)" or "Questionable (Thigh)".
  // Sleeper's rarer codes, spelled out on the page (2026-12-27): "NA" read as
  // "no data". Out, IR, Doubtful and Questionable are left as they are.
  const STATUS_WORDS = { NA: "Not active", Sus: "Suspended", DNR: "Did not report",
                         COV: "COVID list", PUP: "PUP list" };
  const statusWord = (s) => STATUS_WORDS[s] || s;

  function injuryLabel(inj) {
    if (!inj) return "";
    const base = statusWord(inj.status) + (inj.bodyPart ? " (" + inj.bodyPart + ")" : "");
    // Visible text, not just a tooltip: phones have no hover.
    return inj.overruled ? base + "? " + inj.overruled + " books priced him" : base;
  }

  function injuryTitle(inj) {
    // Every tag says where its status came from and when (2026-12-09).
    if (!inj || !inj.overruled) return "Sleeper injury status. " + injurySourceLong();
    return "Sleeper lists him as " + statusWord(inj.status) + ", but " + inj.overruled +
      " sportsbooks have posted his props for this game, which they do not do " +
      "for a player who is ruled out. The status is probably left over from an " +
      "earlier report, or he is about to be activated. Check before kickoff. " +
      injurySourceLong();
  }

  function pmapEntry(pid) {
    const pm = (cache["sleeperPlayers"] || {}).players || {};
    return pm[String(pid)] || null;
  }

  // Per-league matchup facts, used both for the aggregate tally and the
  // scoreboard strip.
  function matchupFor(lg) {
    const bundle = cache["matchups"] && cache["matchups"][lg.leagueId];
    if (!bundle || !Array.isArray(bundle.rows)) return null;
    const { rows, users, rosters } = bundle;
    const me = rosters.find((r) => r.owner_id === sleeperLive.userId);
    if (!me) return null;
    const mine = rows.find((r) => r.roster_id === me.roster_id);
    if (!mine || mine.matchup_id == null) return null;
    const opp = rows.find((r) => r.matchup_id === mine.matchup_id &&
                                 r.roster_id !== me.roster_id);
    if (!opp) return null;

    const nameByUser = {};
    for (const u of (users || [])) {
      nameByUser[u.user_id] = u.display_name || u.username || "Opponent";
    }
    const ownerByRoster = {};
    for (const r of (rosters || [])) ownerByRoster[r.roster_id] = r.owner_id;

    return {
      league: lg.name,
      oppName: nameByUser[ownerByRoster[opp.roster_id]] || "Opponent",
      myScore: mine.points || 0,
      oppScore: opp.points || 0,
      mine, opp,
    };
  }

  /* Best ball (2026-12-27): Sleeper fills a best-ball lineup from results
   * only once the week is over. Until then its matchup "starters" are whatever
   * was set last, often with empty slots, and its points count only them: the
   * user's best-ball team read 17.3 against 96.4 with 82 points already in his
   * best lineup, and a roster with a 100-point best lineup read 6.1. So a
   * best-ball side is read the way Sleeper will score it: its score is the best
   * lineup of the points scored so far, and the players worth watching are
   * those not yet finished in the best lineup that those points and the
   * projections of everyone still to play would make. A player still playing
   * counts the larger of his points so far and his projection, as on Start/Sit.
   */
  function bestBallSide(lg, entry, pool) {
    const slots = lg.slots || [];
    const pts = entry.players_points || {};
    const scored = [], mixed = [];
    for (const pid of (entry.players || [])) {
      const e = pmapEntry(pid);
      if (!e) continue;
      const key = String(pid);
      const pos = e[1] === "DST" ? "DEF" : e[1];
      const done = sleeperPlayed && sleeperPlayed.get(key);
      const state = gameStatusOf({ team: e[2], position: e[1], playerId: key });
      const actual = done ? (typeof pts[key] === "number" ? pts[key]
        : playedPoints(done, lg.scoring)) : null;
      if (done) scored.push({ pid: key, position: pos, points: actual });
      const finished = done ? state !== "in_game" : state === "complete";
      if (finished) {
        if (done) mixed.push({ pid: key, position: pos, points: actual, open: false });
        continue;
      }
      if (!done) {
        const inj = marketInjury(injuryFor(key), e[0]);
        if (inj && inj.sidelined) continue;
      }
      const sp = (pos === "K" || pos === "DEF") ? specialPoints(pos, e[2], lg.scoring) : null;
      const p = sp ? null : pool.get(normPlayerName(e[0]));
      const proj = sp ? sp.points
        : (p && p.stats ? leaguePoints(p.stats, lg.scoring, p.position || pos) : null);
      if (!done && proj == null) continue;
      mixed.push({ pid: key, position: pos, open: true,
        points: done ? Math.max(actual, proj || 0) : proj });
    }
    return {
      score: bestLineupForSlots(scored, slots).total,
      watch: bestLineupForSlots(mixed, slots).picks
        .filter((x) => x && x.open).map((x) => x.pid),
    };
  }

  /* Why a league has no matchup for this team this week (2026-12-27), or
   * null if it has one or the matchups have not loaded. "benched": others in
   * the league are paired and this team is not (out of the playoffs, or a
   * bye). "unpaired": nobody is paired yet. Sleeper lists a playoff week's
   * rows with no matchup ids until the round before is final, and a league
   * past its last week has none, so this must not read as "out". */
  function idleReason(lg) {
    const bundle = cache["matchups"] && cache["matchups"][lg.leagueId];
    if (!bundle || matchupFor(lg)) return null;
    return (bundle.rows || []).some((r) => r && r.matchup_id != null) ? "benched" : "unpaired";
  }

  // player_id -> { for: [league], against: [league], proj, ... } across every
  // league, counting only players still to play.
  function aggregateRooting() {
    if (!sleeperLive) return null;
    const pool = buildSitStartPoolFull();
    const tally = new Map();
    const matchups = [];

    for (const lg of sleeperLive.leagues) {
      const m = matchupFor(lg);
      if (!m) continue;
      matchups.push(m);
      let watch = null;
      if (lg.bestBall) {
        const mine = bestBallSide(lg, m.mine, pool), opp = bestBallSide(lg, m.opp, pool);
        m.myScore = mine.score;
        m.oppScore = opp.score;
        m.bestBall = true;
        watch = new Map([[m.mine, mine.watch], [m.opp, opp.watch]]);
      }

      for (const [entry, dir] of [[m.mine, "for"], [m.opp, "against"]]) {
        for (const pid of (watch ? watch.get(entry) : (entry.starters || []))) {
          if (!pid || pid === "0") continue;
          const e = pmapEntry(pid);
          if (!e) continue;
          // Played: his result is in, so he is nothing to root for. A game
          // still going is different (2026-12-27): Sleeper's stats fill in
          // live, so "has stats" took every player off this list at his first
          // touch, while his game was on, which is when the list matters. He
          // stays, marked as playing, while Sleeper's schedule says his game
          // is in progress (without the schedule, stats still mean played).
          const done = sleeperPlayed && sleeperPlayed.get(String(pid));
          const playing = !!done &&
            gameStatusOf({ team: e[2], position: e[1], playerId: pid }) === "in_game";
          if (done && !playing) continue;
          // No stats and his game is over: he did not play (DJ Giddens, a
          // day after his game, was still listed with no projection).
          if (!done && gameStatusOf({ team: e[2], position: e[1], playerId: pid }) === "complete") continue;
          // Nor can a starter Sleeper lists as ruled out (IR, Out, ...): he
          // will not score, so he is nothing to watch, and he was being counted
          // among the players who "can still move that number" (2026-10-25).
          // Unless enough books priced him (marketInjury): Start/Sit starts
          // such a player, so this list must not drop him (2026-12-27).
          const inj = marketInjury(injuryFor(pid), e[0]);
          if (inj && inj.sidelined) continue;
          const key = String(pid);
          let rec = tally.get(key);
          if (!rec) {
            const pos = e[1] === "DST" ? "DEF" : e[1];
            // Kickers and defenses are started in these matchups too, so they
            // belong in the rooting list. They price off the game line rather
            // than the prop pool. The rate card is the league's own, and a
            // player can appear in several leagues at once, so this uses the
            // first league that started him -- close enough for ordering a
            // watch list, where the sign matters more than the decimal.
            // Skill players too, since 2026-12-27: they were half PPR in
            // every league, so a full-PPR league's receiver read low here
            // and higher on Start/Sit.
            const sp = (pos === "K" || pos === "DEF")
              ? specialPoints(pos, e[2], lg.scoring) : null;
            const p = sp ? null : pool.get(normPlayerName(e[0]));
            rec = {
              name: e[0], position: pos, team: e[2],
              playing, soFar: playing ? playedPoints(done, lg.scoring) : null,
              proj: sp ? sp.points
                : (p ? leaguePoints(p.stats, lg.scoring, p.position || pos) : null),
              matchup: sp ? sp.matchup : (p ? p.matchup : null),
              stats: p ? p.stats : null,
              special: sp,
              for: [], against: [],
            };
            tally.set(key, rec);
          }
          rec[dir].push(m.league);
        }
      }
    }

    const rows = [...tally.values()].map((r) => ({
      ...r, net: r.for.length - r.against.length,
      exposure: r.for.length + r.against.length,
    }));
    // Strongest interest first: how many leagues he swings, then how much he is
    // expected to score. A conflicted player nets to zero and sinks.
    rows.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) ||
                        (b.proj || 0) - (a.proj || 0));
    return { rows, matchups };
  }

  /* Matchups arrive in two shapes and the long one is unreadable in a table.
   *
   * Kalshi and The Odds API write "CARCLE"; the DraftKings scrape writes
   * "CAR Panthers @ CLE Browns", four times the width, which forced the Game
   * column wide enough to squeeze everything else. Normalising on display
   * rather than in the data keeps the name joins untouched.
   */
  // shortMatchup's codes run the teams together ("GBDET", "NYGHOU"), which is
  // right for a lookup key but hard to read in a table. gameLabel splits the
  // code back into "GB@DET" for display only (2026-10-22); keys still use
  // shortMatchup. Two- and three-letter codes are ambiguous at five letters
  // (GB+DET or GBD+ET), so the split has to land on two real team codes. No
  // spaces round the @: Root For/Against fits two tables side by side, and
  // rooting_login.test.js holds the column to 8 characters.
  const NFL_CODES = new Set(("ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU " +
    "IND JAX JAC KC LV LAC LAR LA MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS WSH")
    .split(" "));
  // The game again, under the player's name. Shown only on a phone, where the
  // Game column is hidden so the projection fits on screen (2026-10-22).
  function gameSub(text) {
    return text && text !== "-" ? '<span class="game-sub">' + escapeHtml(text) + "</span>" : "";
  }

  function gameLabel(m) {
    const s = shortMatchup(m);
    if (!/^[A-Z]{4,6}$/.test(s)) return s;
    for (const i of [2, 3]) {
      const a = s.slice(0, i), h = s.slice(i);
      if (NFL_CODES.has(a) && NFL_CODES.has(h)) return a + "@" + h;
    }
    return s;
  }

  function shortMatchup(m) {
    const s = String(m || "").trim();
    if (!s) return "";
    const at = s.split(" @ ");
    if (at.length !== 2) return s;
    // "CAR Panthers @ CLE Browns" -> "CARCLE", away team first, as Kalshi does.
    // The two LA and two NY clubs share a city prefix, so the nickname is what
    // separates them -- taking the prefix alone turned LAC@BUF into "LABUF"
    // and NYJ@DET into "NYDET", neither of which is a real matchup code.
    const SPLIT = {
      "LA Chargers": "LAC", "LA Rams": "LAR",
      "NY Jets": "NYJ", "NY Giants": "NYG",
    };
    const code = (side) => {
      const t = side.trim();
      for (const k of Object.keys(SPLIT)) {
        if (t.startsWith(k)) return SPLIT[k];
      }
      const hit = t.match(/^([A-Z]{2,3})(?![A-Za-z])/);
      return hit ? hit[1] : "";
    };
    // DraftKings says JAX where Kalshi says JAC, so codes go through the same
    // alias table the defense lookup uses.
    const a = teamKey(code(at[0])), h = teamKey(code(at[1]));
    return a && h ? a + h : s;
  }

  function rootingList(title, rows, forMe, multi) {
    if (!rows.length) {
      return '<div class="sitstart-section" role="heading" aria-level="2">' + escapeHtml(title) + "</div>" +
        '<div class="verdict c-dim" style="font-size:13px">Nobody.</div>';
    }
    let html = '<div class="sitstart-section" role="heading" aria-level="2">' + escapeHtml(title) + "</div>" +
      '<div class="table-wrap" tabindex="0"><table class="slot-table root-table"><thead><tr>' +
      "<th>Player</th><th>Pos</th><th class=\"col-game\">Game</th>" +
      // Spelled out (2026-12-27): "Exp" and "Sw" meant nothing on sight.
      '<th style="text-align:right" title="Points the lines project for him this week, in the scoring of the first league that starts him">Proj</th>' +
      '<th style="text-align:right" title="How many of your matchups he moves this way, less any where he plays for the other side">Leagues</th></tr></thead><tbody>';
    for (const r of rows) {
      const n = Math.abs(r.net);
      const where = forMe ? r.for : r.against;
      const other = forMe ? r.against : r.for;
      html += "<tr><td class=\"player-name\">" +
        '<span class="root-mark ' + (forMe ? "for" : "against") + '">' +
        (forMe ? "▲" : "▼") + "</span> " + escapeHtml(r.name) +
        (n > 1 ? ' <span class="league-count">&times;' + n + "</span>" : "") +
        (r.playing ? ' <span class="injury-tag c-dim">playing' +
          (r.soFar != null ? ", " + r.soFar.toFixed(1) + " so far" : "") + "</span>" : "") +
        // Which leagues, when there is more than one matchup to tell apart.
        (multi ? '<span class="root-leagues">' + escapeHtml(where.join(", ")) +
          (other.length ? " (but " + (forMe ? "theirs" : "yours") + " in " +
            escapeHtml(other.join(", ")) + ")" : "") + "</span>" : "") +
        "</td>" +
        '<td><span class="pos-badge pos-' + escapeHtml(r.position || "?") + '">' +
        escapeHtml(r.position || "?") + "</span></td>" +
        '<td class="weekly-game col-game">' +
        escapeHtml(gameLabel(r.matchup) || r.team || "-") + "</td>" +
        '<td style="text-align:right">' +
        (r.proj != null ? r.proj.toFixed(1) : "&mdash;") + "</td>" +
        '<td class="league-names" style="text-align:right">' +
        n + (other.length ? ' <span class="c-warn">net</span>' : "") +
        "</td></tr>";
    }
    return html + "</tbody></table></div>";
  }

  function renderRooting() {
    const $out = document.getElementById("rooting-output");
    if (!$out) return;
    if (!sleeperLive) {
      $out.innerHTML = '<div class="empty">Enter a Sleeper username above to ' +
        "see who to root for.</div>";
      return;
    }
    const agg = aggregateRooting();
    const failedMatchups = sleeperLive.leagues.filter((lg) =>
      cache["matchups"] && cache["matchups"][lg.leagueId] === null);
    // Leagues Sleeper answered for but where this team has no opponent this
    // week. They used to drop out of the totals without a word, which in
    // playoff week looks like a league gone missing (2026-12-27). Two cases:
    // nobody in the league is paired yet (Sleeper lists a playoff week's rows
    // with no matchup ids until the round before is final, and a league past
    // its last week has none), or others are paired and this team is not (out
    // of the playoffs, or a bye). Calling the first "out of the playoffs" would
    // be wrong for a day or two every playoff week.
    const idle = sleeperLive.leagues.filter((lg) => idleReason(lg));
    const benched = idle.filter((lg) => idleReason(lg) === "benched");
    const unpaired = idle.filter((lg) => idleReason(lg) === "unpaired");
    const names = (ls) => escapeHtml(ls.map((lg) => lg.name).join(", "));
    const idleNotes = (benched.length
        ? "No matchup this week in " + names(benched) + ": out of the playoffs or on a bye. " : "") +
      (unpaired.length
        ? "Sleeper has not paired this week's matchups in " + names(unpaired) +
          ": playoff pairings appear once last week's scores are final, and a " +
          "league whose season is over has none." : "");
    if (!agg || !agg.matchups.length) {
      $out.innerHTML = failedMatchups.length
        ? '<div class="verdict">Sleeper did not return this week\'s matchups, so there ' +
          "is nothing to root for yet. Try again in a minute.</div>"
        : idle.length
          ? '<div class="empty">None of your teams has a matchup to root for yet. ' + idleNotes + "</div>"
          : '<div class="empty">No matchups found for this week.</div>';
      return;
    }

    const { rows, matchups } = agg;
    const live = rows.filter((r) => r.exposure > 0);
    const rootFor = live.filter((r) => r.net > 0);
    const rootAgainst = live.filter((r) => r.net < 0);
    const conflicted = live.filter((r) => r.net === 0 && r.exposure > 1);

    let html = statsFailedBanner() + (failedMatchups.length
      ? '<div class="coverage-note">Sleeper did not return this week\'s matchups for ' +
        escapeHtml(failedMatchups.map((lg) => lg.name).join(", ")) +
        ", so the totals below leave " + (failedMatchups.length === 1 ? "it" : "them") +
        " out. Reload to try again.</div>" : "") +
      (idle.length ? '<div class="coverage-note">' + idleNotes + "</div>" : "");

    // One combined position across every matchup. Listing each league would
    // put the arithmetic back on you, which is what the aggregate exists to
    // avoid -- the totals below are what you are collectively playing for.
    const myTotal = matchups.reduce((t, m) => t + m.myScore, 0);
    const oppTotal = matchups.reduce((t, m) => t + m.oppScore, 0);
    const net = myTotal - oppTotal;
    // Only the net is coloured, by its sign. All three were green, so a
    // deficit read "a net of -18.7" in the colour of good news (2026-10-22).
    html += '<div class="verdict">Across all your matchups you have scored ' +
      '<strong class="plain">' + myTotal.toFixed(1) + '</strong> against <strong class="plain">' +
      oppTotal.toFixed(1) + "</strong>, a net of <strong" + (net < 0 ? ' class="neg"' : "") + ">" +
      (net >= 0 ? "+" : "") + net.toFixed(1) + "</strong>. " +
      (live.length
        ? live.length + " player" + (live.length === 1 ? "" : "s") +
          " can still move that number."
        : "Every starter on every side has played: nothing left to watch.") +
      (matchups.length === 1 && matchups[0].bestBall
        ? " Best ball: Sleeper sets the lineup from the results once the week " +
          "is over, so these are the best lineups of the points scored so far."
        : "") +
      "</div>";

    // Scoreboard: each matchup on one line under the total (2026-12-27), so
    // "down 18.7" can be traced to the league it comes from. One matchup is
    // the total already.
    if (matchups.length > 1) {
      html += '<div class="table-wrap" tabindex="0"><table class="slot-table root-scores">' +
        "<caption class=\"sr-only\">Each matchup this week</caption><thead><tr>" +
        '<th>League</th><th class="opp-col">Opponent</th><th style="text-align:right">You</th>' +
        '<th style="text-align:right">Them</th><th style="text-align:right">Net</th>' +
        "</tr></thead><tbody>" +
        matchups.map((m) => {
          const d = m.myScore - m.oppScore;
          // On a phone the opponent moves under the league name, so You,
          // Them and Net fit on screen (they were a sideways swipe away).
          return '<tr><td class="root-league">' + escapeHtml(m.league) +
            (m.bestBall ? '<span class="root-sub c-dim" title="Sleeper sets a best-ball ' +
              'lineup from the results once the week is over; until then this is the ' +
              'best lineup of the points scored so far">best ball: best lineup so far</span>' : "") +
            '<span class="root-sub root-opp c-dim">vs ' + escapeHtml(m.oppName) + "</span>" +
            '</td><td class="opp-col">' + escapeHtml(m.oppName) +
            '</td><td style="text-align:right">' + m.myScore.toFixed(1) +
            '</td><td style="text-align:right">' + m.oppScore.toFixed(1) +
            '</td><td style="text-align:right"' + (d < 0 ? ' class="neg"' : "") + ">" +
            (d >= 0 ? "+" : "") + d.toFixed(1) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }

    // Side by side: the two lists are read against each other, not in
    // sequence -- the question is whether your side or theirs has more left to
    // come. Stacking them put a scroll between the comparison. Collapses to one
    // column on a narrow screen.
    html += '<div class="root-columns">' +
      '<div class="root-col">' + rootingList("Root FOR", rootFor, true, matchups.length > 1) + "</div>" +
      '<div class="root-col">' + rootingList("Root AGAINST", rootAgainst, false, matchups.length > 1) +
      "</div></div>";

    if (conflicted.length) {
      html += '<div class="sitstart-section" role="heading" aria-level="2">Cancels out</div>' +
        '<div class="verdict c-dim" style="font-size:13px">' +
        conflicted.map((r) => escapeHtml(r.name) + " (" + r.for.length +
          " for, " + r.against.length + " against)").join("; ") +
        ": nets to nothing, so watch without caring.</div>";
    }
    $out.innerHTML = html;
  }


  // A table box is a tab stop only while it scrolls (2026-12-27): every one
  // carried tabindex="0" so a keyboard could scroll it, which on a desktop,
  // where most fit, was a stop that did nothing. Checked after each redraw
  // and on resize.
  let wrapCheck = 0;
  // A frame when the browser has them; a timer otherwise (a test's jsdom).
  const nextFrame = window.requestAnimationFrame ? (f) => window.requestAnimationFrame(f) : (f) => setTimeout(f, 16);
  const cancelFrame = window.cancelAnimationFrame ? (id) => window.cancelAnimationFrame(id) : (id) => clearTimeout(id);
  function tidyTableWraps() {
    cancelFrame(wrapCheck);
    wrapCheck = nextFrame(() => {
      document.querySelectorAll(".table-wrap").forEach((w) => {
        const scrolls = w.scrollWidth > w.clientWidth + 1 || w.scrollHeight > w.clientHeight + 1;
        if (scrolls) w.setAttribute("tabindex", "0");
        else if (w !== document.activeElement) w.removeAttribute("tabindex");
      });
    });
  }
  if (typeof MutationObserver === "function") {
    new MutationObserver(tidyTableWraps).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener("resize", tidyTableWraps);

  // ── Boot ───────────────────────────────────────────────────────────────────
  const $ssView = document.getElementById("sitstart-view");
  const $lgView = document.getElementById("sleeper-view");
  const $rtView = document.getElementById("rooting-view");
  const $spView = document.getElementById("spread-view");
  const $pjView = document.getElementById("proj-view");

  function showView(name) {
    if ($ssView) $ssView.classList.toggle("hidden", name !== "sitstart");
    if ($lgView) $lgView.classList.toggle("hidden", name !== "sleeper");
    if ($rtView) $rtView.classList.toggle("hidden", name !== "rooting");
    if ($spView) $spView.classList.toggle("hidden", name !== "spread");
    if ($pjView) $pjView.classList.toggle("hidden", name !== "proj");
    document.querySelectorAll(".view-tab").forEach((t) =>
      t.classList.toggle("active", t.dataset.view === name));
    if (name === "sitstart") showSitStartView();
    else if (name === "rooting") showRootingView();
    else if (name === "spread") showSpreadView();
    else if (name === "proj") showProjView();
    else showLeaguesView();
  }

  /* ── Book Spread ────────────────────────────────────────────────────────────
   * Players ranked by how far apart the books' projections are (2026-11-05).
   *
   * Each source gets its own projection: that source's line for every stat it
   * posted, the consensus (oddsapi's median) for the rest, scored half-PPR by
   * pointsFromLines. Filling the gaps with the consensus means a dot moves only
   * on what that book priced; a book that skipped receptions is not shown
   * 2.5 points low for it. Kalshi is its own source, from weekly.json.
   */
  const SPREAD_LIMIT = 40;
  const SPREAD_POS = new Set(["QB", "RB", "WR", "TE"]);
  let spreadPos = "ALL", spreadBook = "", spreadNumbers = false, spreadAll = false;
  // Leave touchdowns out: every source takes the consensus touchdown number,
  // so the gap is yardage, catches and passing touchdowns alone (2026-12-26).
  let spreadNoTDs = false;
  // The headers sort, as on Vegas Projections (2026-12-26). Gap, biggest
  // first, is where the view opens: it is what the page is for.
  let spreadSort = { key: "gap", desc: true };
  let spreadQuery = "";

  function spreadSortValue(r, key) {
    if (key === "name") return r.name.toLowerCase();
    if (key === "position") return r.position;
    if (key === "game") return gameLabel(r.matchup) || "";
    if (key === "cons") return r.cons;
    if (key === "low") return r.low.pts;
    if (key === "high") return r.high.pts;
    return r.gap;
  }

  // The chosen column, then the opening order (gap, then projection), so
  // ties keep a stable, meaningful order.
  function sortSpreadRows(rows) {
    const { key, desc } = spreadSort;
    return rows.sort((a, b) => {
      const va = spreadSortValue(a, key), vb = spreadSortValue(b, key);
      if (va !== vb) {
        const c = typeof va === "string" ? va.localeCompare(vb) : va - vb;
        return desc ? -c : c;
      }
      return b.gap - a.gap || b.cons - a.cons;
    });
  }

  function spreadSortBtn(key, label, num) {
    const on = spreadSort.key === key;
    return '<button type="button" class="proj-sort' + (num ? " num" : "") + '" data-key="' + key + '">' + label +
      '<span class="proj-arrow" aria-hidden="true">' +
      (on ? (spreadSort.desc ? "&#9660;" : "&#9650;") : "") + "</span></button>";
  }

  function spreadTh(key, label, cls, style) {
    const on = spreadSort.key === key;
    return '<th scope="col" aria-sort="' + (on ? (spreadSort.desc ? "descending" : "ascending") : "none") + '"' +
      (cls ? ' class="' + cls + '"' : "") + (style ? ' style="' + style + '"' : "") + ">" +
      spreadSortBtn(key, label, /right/.test(style || "")) + "</th>";
  }

  function sourceLabel(id) {
    return id === "kalshi" ? "Kalshi" : (BOOK_LABEL[id] || id);
  }

  function buildSpreadRows() {
    const pool = buildSitStartPoolFull();
    const live = (feed) => {
      const m = new Map();
      for (const p of ((feed && feed.players) || [])) {
        if (!p.lockedAtKickoff) m.set(normPlayerName(p.name), p);
      }
      return m;
    };
    const oaBy = live(cache["oddsapi"]), wkBy = live(cache["weekly"]);
    const found = [];
    for (const [key, pp] of pool) {
      if (!SPREAD_POS.has(pp.position) || playerHasKickedOff(pp)) continue;
      const o = oaBy.get(key), w = wkBy.get(key);
      if (!o && !w) continue;
      const consensus = {};
      for (const [k, v] of Object.entries((o && o.stats) || {})) {
        if (v && v.line != null) consensus[k] = v.line;
      }
      for (const [k, v] of Object.entries((w && w.stats) || {})) {
        if (v && v.line != null && consensus[k] == null) consensus[k] = v.line;
      }
      const src = new Map();
      const take = (id, k, line) => {
        if (!src.has(id)) src.set(id, { lines: {}, priced: [] });
        const s = src.get(id);
        s.lines[k] = line;
        // Spelled out in the dot's note: "xTD" meant nothing there.
        s.priced.push(k === "any_tds" ? "expected TDs" : (STAT_LABELS[k] || k));
      };
      for (const [k, v] of Object.entries((o && o.stats) || {})) {
        for (const q of ((v && v.quotes) || [])) {
          if (q && q.book && q.line != null) take(q.book, k, q.line);
        }
      }
      // Kalshi's passing-TD and receptions lines are ladder medians; the books'
      // are expected counts (fetch_oddsapi_weekly_props.py, 2026-11-05), so use
      // the ladder's expectation where Kalshi gives one. Where it gives none
      // (146 of 163 such lines in week 16), the stat is left to the consensus,
      // as for a stat Kalshi did not price: a median sits ~9-12% under an
      // expected count, so Kalshi was the low dot in 23 of the top 40 rows and
      // the gap measured that rather than any disagreement (2026-12-27).
      for (const [k, v] of Object.entries((w && w.stats) || {})) {
        if (!v || v.line == null) continue;
        const isCount = k === "pass_tds" || k === "receptions";
        if (isCount && v.expected == null) continue;
        take("kalshi", k, isCount ? v.expected : v.line);
      }
      if (src.size < 3) continue;
      found.push({ pp, consensus, src });
    }
    const margin = tdMargins(found);
    const rows = [];
    for (const { pp, consensus, src } of found) {
      const dots = [...src.entries()].map(([id, s]) => {
        const lines = { ...consensus, ...s.lines };
        if (lines.any_tds != null) {
          lines.any_tds = spreadNoTDs || consensus.any_tds == null ? consensus.any_tds
            : lines.any_tds / (margin.get(id) || 1);
        }
        return { id, priced: s.priced, pts: pointsFromLines(lines, "half") };
      }).sort((a, b) => a.pts - b.pts);
      const cons = pointsFromLines(consensus, "half");
      rows.push({
        name: pp.name, position: pp.position, matchup: pp.matchup, cons, dots,
        low: dots[0], high: dots[dots.length - 1],
        gap: dots[dots.length - 1].pts - dots[0].pts,
      });
    }
    rows.sort((a, b) => b.gap - a.gap || b.cons - a.cons);
    return rows;
  }

  // Each source's house margin on touchdowns: the median, over every player it
  // priced this week, of its expected touchdowns over the consensus. A book
  // with a fatter margin reads every scorer's price as likelier; BetRivers and
  // BetOnline ran about 6% over the consensus on all ~280 players they priced
  // in week 17 of 2026, which put one of them at the top of almost every
  // running back's row for no reason particular to the player. Dividing it out
  // leaves the disagreement about that player. A source with fewer than 20
  // players keeps its numbers as they are.
  function tdMargins(found) {
    const ratios = new Map();
    for (const { consensus, src } of found) {
      const c = consensus.any_tds;
      if (!(c > 0)) continue;
      for (const [id, s] of src) {
        if (s.lines.any_tds == null) continue;
        if (!ratios.has(id)) ratios.set(id, []);
        ratios.get(id).push(s.lines.any_tds / c);
      }
    }
    const out = new Map();
    for (const [id, xs] of ratios) {
      if (xs.length < 20) continue;
      xs.sort((a, b) => a - b);
      const m = xs.length % 2 ? xs[(xs.length - 1) / 2]
        : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
      if (m > 0) out.set(id, m);
    }
    return out;
  }

  function spreadStrip(r, half) {
    const W = 280, H = 24, mid = W / 2, pad = 8;
    const x = (pts) => mid + ((pts - r.cons) / half) * (mid - pad);
    let out = '<svg class="spread-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' +
      escapeHtml(r.dots.map((d) => sourceLabel(d.id) + " " + d.pts.toFixed(1)).join(", ")) + '">' +
      '<line class="sp-base" x1="' + pad + '" x2="' + (W - pad) + '" y1="12" y2="12"/>' +
      '<line class="sp-cons" x1="' + mid + '" x2="' + mid + '" y1="3" y2="21"/>';
    // The highlighted book is drawn last so it sits on top of any overlap.
    const order = r.dots.filter((d) => d.id !== spreadBook)
      .concat(r.dots.filter((d) => d.id === spreadBook));
    for (const d of order) {
      const cx = x(d.pts).toFixed(1);
      const cls = "sp-dot" + (d.id === "kalshi" ? " kalshi" : "") +
        (d.id === spreadBook ? " hl" : "");
      // The tooltip is HTML (wireSpread), not an SVG <title>: the browser's
      // own tooltip waited a second, often missed a 9px dot and never showed
      // on a phone (2026-11-05).
      out += '<g class="sp-g" data-cx="' + cx + '" data-book="' + escapeHtml(sourceLabel(d.id)) +
        '" data-pts="' + d.pts.toFixed(1) + '" data-priced="' +
        escapeHtml(d.priced.join(", ")) + '">' +
        '<circle class="sp-hit" cx="' + cx + '" cy="12" r="12"/>' +
        '<circle class="' + cls + '" cx="' + cx + '" cy="12" r="' +
        (d.id === spreadBook ? 5.5 : 4.5) + '"/></g>';
    }
    return out + "</svg>";
  }

  function renderSpread() {
    const $out = document.getElementById("spread-output");
    if (!$out) return;
    const all = buildSpreadRows();
    // The Highlight menu lists every source that priced anyone this week.
    const $sel = document.getElementById("spread-book");
    if ($sel) {
      const ids = new Set();
      all.forEach((r) => r.dots.forEach((d) => ids.add(d.id)));
      const opts = [...ids].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
      $sel.innerHTML = '<option value="">No book</option>' + opts.map((id) =>
        '<option value="' + escapeHtml(id) + '"' + (id === spreadBook ? " selected" : "") +
        ">" + escapeHtml(sourceLabel(id)) + "</option>").join("");
    }
    // Search by player, team or game, as on Vegas Projections (2026-12-27).
    const teamOf = new Map();
    for (const e of Object.values(((cache["sleeperPlayers"] || {}).players) || {})) {
      if (Array.isArray(e) && e[0] && e[2]) teamOf.set(normPlayerName(e[0]), e[2]);
    }
    const matches = queryMatcher(spreadQuery);
    const posRows = all.filter((r) => spreadPos === "ALL" || r.position === spreadPos);
    const rows = sortSpreadRows(posRows.filter((r) =>
      matches(r.name, teamOf.get(normPlayerName(r.name)) || "", r.matchup)));
    if (!rows.length) {
      $out.innerHTML = '<div class="empty">' + (!cache["oddsapi"]
        ? "The sportsbooks' lines did not load, so there is nothing to compare."
        : posRows.length && spreadQuery.trim()
          ? escapeHtml("No player here matches \u201c" + spreadQuery.trim() + "\u201d. Only players " +
            "priced by three or more sources, in games that have not kicked off, are listed.")
        : "No player has lines from three or more sources in a game that has not " +
          "kicked off. Lines for the coming week usually post by Thursday.") + "</div>";
      return;
    }
    const shown = spreadAll ? rows : rows.slice(0, SPREAD_LIMIT);
    // One scale for every row: half the widest swing shown, at least a point,
    // rounded up to a half point so the axis labels are tidy.
    const widest = Math.max(...shown.map((r) =>
      Math.max(r.cons - r.low.pts, r.high.pts - r.cons)));
    const half = Math.max(1, Math.ceil(widest * 2) / 2);
    const name = (d) => escapeHtml(sourceLabel(d.id));
    const hl = (d) => (d.id === spreadBook ? ' class="hl"' : "");
    const ends = (r) => "<span" + hl(r.low) + ">" + name(r.low) + " " + r.low.pts.toFixed(1) +
      "</span> &middot; <span" + hl(r.high) + ">" + name(r.high) + " " +
      r.high.pts.toFixed(1) + "</span>";
    const when = linesAsOf();
    // What the marks are, on the page rather than only in the help (2026-12-27).
    const key = '<svg class="spread-key-svg" viewBox="0 0 12 12" aria-hidden="true">';
    let html = (when ? '<p class="weekly-meta">Lines as of ' + escapeHtml(when) + "</p>" : "") +
      (spreadNumbers ? "" : '<p class="spread-legend">' +
        key + '<circle class="sp-dot" cx="6" cy="6" r="4.5"/></svg> a sportsbook ' +
        key + '<circle class="sp-dot kalshi" cx="6" cy="6" r="4"/></svg> Kalshi ' +
        key + '<line class="sp-cons" x1="6" x2="6" y1="0" y2="12"/></svg> the consensus' +
        (spreadBook ? " " + key + '<circle class="sp-dot hl" cx="6" cy="6" r="4.5"/></svg> ' +
          escapeHtml(sourceLabel(spreadBook)) : "") +
        " &middot; " + (window.matchMedia && window.matchMedia("(hover: none)").matches ? "tap" : "hover") +
        " a dot for the book</p>") +
      '<div class="table-wrap" tabindex="0"><table class="slot-table spread-table">' +
      "<thead><tr>" + spreadTh("name", "Player") + spreadTh("position", "Pos") +
      spreadTh("game", "Game", "game-col") +
      spreadTh("cons", "Proj", "", "text-align:right") + spreadTh("gap", "Gap", "", "text-align:right") +
      '<th class="spread-strip">' + (spreadNumbers ? "Each source, half-PPR"
        : '<span class="spread-axis"><span>&minus;' + half + "</span><span>consensus</span>" +
          "<span>+" + half + " pts</span></span>") + "</th>" +
      // One header, two sorts: the lowest book's number or the highest's.
      '<th scope="col" class="spread-ends-h" aria-sort="' +
        (spreadSort.key === "low" || spreadSort.key === "high"
          ? (spreadSort.desc ? "descending" : "ascending") : "none") + '">' +
        spreadSortBtn("low", "Low") + " &middot; " + spreadSortBtn("high", "High") +
      "</th></tr></thead><tbody>";
    for (const r of shown) {
      const strip = spreadNumbers
        ? '<div class="spread-nums">' + r.dots.map((d) =>
            "<span" + hl(d) + ">" + name(d) + " " + d.pts.toFixed(1) + "</span>")
            .join(" &middot; ") + "</div>"
        : spreadStrip(r, half);
      html += "<tr>" +
        '<td class="player-name"><span class="pname">' + escapeHtml(r.name) + "</span>" +
        gameSub(gameLabel(r.matchup) || "-") + "</td>" +
        '<td><span class="pos-badge pos-' + escapeHtml(r.position) + '">' +
        escapeHtml(r.position) + "</span></td>" +
        '<td class="weekly-game game-col">' + escapeHtml(gameLabel(r.matchup) || "-") + "</td>" +
        '<td style="text-align:right"><span class="market-pts">' + r.cons.toFixed(1) +
        "</span></td>" +
        '<td class="spread-gap">' + r.gap.toFixed(1) + "</td>" +
        '<td class="spread-strip">' + strip + "</td>" +
        '<td class="spread-ends">' + ends(r) + "</td></tr>";
    }
    html += "</tbody></table></div>";
    if (rows.length > SPREAD_LIMIT) {
      html += '<div class="spread-more"><button class="fmt-btn" id="spread-all">' +
        (spreadAll ? "Show " + listWord(spreadSort) + " " + SPREAD_LIMIT + " only"
          : "Show all " + rows.length + " players") + "</button></div>";
    }
    $out.innerHTML = html;
    const $all = document.getElementById("spread-all");
    // The redraw replaces the button, so put focus back on the new one.
    if ($all) $all.addEventListener("click", () => {
      spreadAll = !spreadAll; renderSpread();
      const $again = document.getElementById("spread-all");
      if ($again) $again.focus();
    });
  }

  async function showSpreadView() {
    await loadData();
    // Sleeper's positions for players no projection lists (projPositionOf);
    // without the map those were skipped here (2026-12-09).
    try { await loadPlayerMap(false); playerMapFailed = false; }
    catch (e) { playerMapFailed = true; /* positions fall back to the projections */ }
    updateLoadNotice();
    renderSpread();
  }

  (function wireSpread() {
    const $view = document.getElementById("spread-view");
    if (!$view) return;

    // One floating tooltip for every dot: the book's name first, then its
    // projection and what it priced. Hover on a mouse, tap on a touch screen
    // (a tap elsewhere closes it).
    const $tip = document.createElement("div");
    $tip.className = "spread-tip";
    $tip.setAttribute("role", "tooltip");
    $tip.hidden = true;
    document.body.appendChild($tip);
    const dotOf = (e) => (e.target && e.target.closest) ? e.target.closest(".sp-g") : null;
    const showTip = (g, x, y) => {
      // Dots that sit on top of each other (within 4px) are listed together;
      // only the top one could be hovered, so the others had no name at all.
      const cx = parseFloat(g.dataset.cx);
      const svg = g.closest("svg");
      const here = svg ? [...svg.querySelectorAll(".sp-g")]
        .filter((o) => Math.abs(parseFloat(o.dataset.cx) - cx) <= 4) : [g];
      here.sort((a, b) => parseFloat(a.dataset.pts) - parseFloat(b.dataset.pts));
      $tip.innerHTML = here.map((o) => "<strong>" + escapeHtml(o.dataset.book) + "</strong> " +
        escapeHtml(o.dataset.pts) + " pts" +
        '<span class="spread-tip-sub">priced ' + escapeHtml(o.dataset.priced) + "</span>").join("");
      $tip.hidden = false;
      const w = $tip.offsetWidth, h = $tip.offsetHeight;
      const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
      const top = y - h - 14 < 8 ? y + 18 : y - h - 14;
      $tip.style.left = left + "px";
      $tip.style.top = top + "px";
    };
    const $out = document.getElementById("spread-output");
    if ($out) {
      $out.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        const g = dotOf(e);
        if (g) showTip(g, e.clientX, e.clientY);
        else $tip.hidden = true;
      });
      $out.addEventListener("pointerleave", () => { $tip.hidden = true; });
      $out.addEventListener("click", (e) => {
        const b = e.target && e.target.closest ? e.target.closest(".proj-sort") : null;
        if (b) {
          const k = b.dataset.key;
          // Numbers open biggest first, words A to Z; a second click flips it.
          spreadSort = spreadSort.key === k ? { key: k, desc: !spreadSort.desc }
            : { key: k, desc: !["name", "position", "game"].includes(k) };
          renderSpread();
          const again = $out.querySelector('.proj-sort[data-key="' + k + '"]');
          if (again) again.focus();
          return;
        }
        const g = dotOf(e);
        if (!g) { $tip.hidden = true; return; }
        const r = g.querySelector(".sp-dot").getBoundingClientRect();
        showTip(g, r.left + r.width / 2, r.top);
      });
    }
    document.addEventListener("click", (e) => { if (!dotOf(e)) $tip.hidden = true; });
    window.addEventListener("scroll", () => { $tip.hidden = true; }, { passive: true });
    $view.querySelectorAll(".spread-pos .chip").forEach((b) => {
      b.addEventListener("click", () => {
        spreadPos = b.dataset.pos;
        $view.querySelectorAll(".spread-pos .chip").forEach((x) => {
          x.classList.toggle("active", x === b);
          x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
        renderSpread();
      });
    });
    const $sel = document.getElementById("spread-book");
    if ($sel) $sel.addEventListener("change", () => { spreadBook = $sel.value; renderSpread(); });
    const $num = document.getElementById("spread-numbers");
    if ($num) $num.addEventListener("change", () => { spreadNumbers = $num.checked; renderSpread(); });
    const $td = document.getElementById("spread-no-tds");
    if ($td) $td.addEventListener("change", () => { spreadNoTDs = $td.checked; renderSpread(); });
    const $q = document.getElementById("spread-search");
    if ($q) $q.addEventListener("input", () => { spreadQuery = $q.value; renderSpread(); });
  })();

  /* ── Vegas Projections ──────────────────────────────────────────────────────
   * Every player with a betting line this week, each stat's market line and the
   * points those lines score in PPR, half PPR or standard (2026-11-17, asked for
   * as "all players by their implied Vegas lines").
   *
   * Market lines only, as Start/Sit is since 2026-12-27 (no season-projection
   * fill). Lines are the raw consensus (stat.line), not the Start/Sit book
   * filter: this view has no book picker, and a book unticked on another tab
   * should not quietly change it. Scored by pointsFromLines, the same function
   * as Start/Sit and Book Spread, so a player's half-PPR number here is the
   * one Start/Sit shows.
   */
  const PROJ_LIMIT = 100;
  const PROJ_POS = new Set(["QB", "RB", "WR", "TE"]);
  const PROJ_STATS = ["pass_yds", "pass_tds", "rush_yds", "receptions", "rec_yds", "any_tds"];
  const PROJ_FMT_LABEL = { ppr: "PPR", half: "half PPR", std: "standard" };
  let projFmt = "half", projPos = "ALL", projQuery = "", projAll = false;
  let projTdOnly = false, projStarted = false;
  let projSort = { key: "pts", desc: true };

  function buildProjRows() {
    // Positions are the pool's (projPositionOf): an exact projection match, then
    // Sleeper, then the loose match. This view had that order first
    // (2026-11-17); since 2026-12-09 the pool does, so they cannot disagree.
    const pool = buildSitStartPoolFull();
    const sleeperBy = new Map();
    for (const p of Object.values(((cache["sleeperPlayers"] || {}).players) || {})) {
      if (Array.isArray(p) && p[0]) sleeperBy.set(normPlayerName(p[0]), p);
    }
    const rows = [];
    for (const [, pp] of pool) {
      const lines = {}, src = {};
      for (const k of PROJ_STATS) {
        const s = pp.stats[k];
        if (!s || s.line == null || s.lineSource === "projected") continue;
        lines[k] = s.line;
        src[k] = s;
      }
      const priced = Object.keys(lines);
      if (!priced.length) continue;
      const position = pp.position;
      if (!PROJ_POS.has(position)) continue;     // team D/ST rows, unknown players
      const s = sleeperBy.get(normPlayerName(pp.name));
      rows.push({
        name: pp.name, position, matchup: pp.matchup,
        team: (s && s[2]) || "",
        lines, src,
        tdOnly: priced.length === 1 && priced[0] === "any_tds",
        // Sleeper's status beside the lines (2026-12-27): a book can leave a
        // stale line up for a player ruled out, and this table showed him with
        // no warning (Michael Mayer, Out, at 6.2 points on one book's line).
        // The points stay the lines'; only the tag is added.
        injury: marketInjury(injuryByName(pp.name, position), pp.name),
        started: playerHasKickedOff(pp),
        pts: { ppr: pointsFromLines(lines, "ppr"), half: pointsFromLines(lines, "half"),
               std: pointsFromLines(lines, "std") },
      });
    }
    return rows;
  }

  // "Median of 7 books, 62.5 to 66.5", or which single source posted it.
  const projDp = (k) => (k === "pass_tds" || k === "any_tds") ? 2 : 1;

  function projSourceNote(s, k) {
    const dp = projDp(k);
    if (s.lineSource === "books") {
      const n = s.books || (s.quotes || []).length;
      if (n === 1 && s.quotes && s.quotes[0]) return "1 book: " + sourceLabel(s.quotes[0].book);
      const range = (s.min != null && s.max != null && s.min !== s.max)
        ? ", " + (+s.min).toFixed(dp) + " to " + (+s.max).toFixed(dp) : "";
      return "Median of " + n + " books" + range;
    }
    return "Kalshi";
  }

  function projCell(r, k) {
    const v = r.lines[k];
    if (v == null) return '<td class="pj-num c-dim" aria-label="not priced">&ndash;</td>';
    const dp = projDp(k);
    // The title shows on hover; a tap shows the same note (wireProj), since
    // phones have no hover.
    return '<td class="pj-num pj-src" title="' + escapeHtml(projSourceNote(r.src[k], k)) + '">' +
      v.toFixed(dp) + "</td>";
  }

  const PROJ_COLS = [
    // key, header, numeric, title
    ["name", "Player", false, ""],
    ["position", "Pos", false, ""],
    ["game", "Game", false, ""],
    ["pts", "Pts", true, "Points from these lines in the chosen scoring"],
    ["pass_yds", "Pass Yds", true, "Passing yards line"],
    ["pass_tds", "Pass TD", true, "Expected passing touchdowns"],
    ["rush_yds", "Rush Yds", true, "Rushing yards line"],
    ["receptions", "Rec", true, "Expected receptions"],
    ["rec_yds", "Rec Yds", true, "Receiving yards line"],
    ["any_tds", "TDs", true, "Expected rushing plus receiving touchdowns, from the anytime-touchdown price"],
  ];

  function projSortValue(r, key) {
    if (key === "pts") return r.pts[projFmt];
    if (key === "name") return r.name.toLowerCase();
    if (key === "position") return r.position;
    if (key === "game") return gameLabel(r.matchup) || "";
    return r.lines[key];
  }

  // Lower case, accents and punctuation off, one space between words.
  function searchKey(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[.'\u2019`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }
  // One search for Vegas Projections and Book Spread: a player's name, his
  // team's code or full name, or the game ("det", "lions", "gb@det").
  function queryMatcher(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return () => true;
    const qk = searchKey(q), qTight = qk.replace(/ /g, "");
    const teamNames = teamNameIndex();
    return (name, team, matchup) => {
      const nk = searchKey(name);
      return nk.includes(qk) || (qTight.length > 1 && nk.replace(/ /g, "").includes(qTight)) ||
        (team || "").toLowerCase() === q || (teamNames.get(team) || "").includes(qk) ||
        (gameLabel(matchup) || "").toLowerCase().includes(q);
    };
  }
  // "Top 100 of 360" for a list ranked biggest first; "First 100" for one in
  // name, position or game order, or smallest first, where top means nothing.
  const listWord = (sort) => (sort.desc && !["name", "position", "game"].includes(sort.key))
    ? "top" : "first";

  // Team abbreviation -> searchable full name ("det" -> "detroit lions"), from
  // the game lines, which carry both.
  function teamNameIndex() {
    const m = new Map();
    for (const g of ((cache["gamelines"] || {}).games || [])) {
      if (g.home && g.homeName) m.set(g.home, searchKey(g.homeName));
      if (g.away && g.awayName) m.set(g.away, searchKey(g.awayName));
    }
    // Sleeper says JAX where the game lines say JAC.
    if (m.has("JAC") && !m.has("JAX")) m.set("JAX", m.get("JAC"));
    return m;
  }

  function renderProj() {
    const $out = document.getElementById("proj-output");
    if (!$out) return;
    const all = buildProjRows();
    const nTd = all.filter((r) => r.tdOnly && (projStarted || !r.started)).length;
    const nStarted = all.filter((r) => r.started && (projTdOnly || !r.tdOnly)).length;
    const $tdn = document.getElementById("proj-tdonly-n");
    if ($tdn) $tdn.textContent = " (" + nTd + ")";
    const $stn = document.getElementById("proj-started-n");
    if ($stn) $stn.textContent = " (" + nStarted + ")";

    // Search ignores case, punctuation and spacing, and knows team names
    // (2026-12-26): "aj brown", "amon ra", "jj mccarthy", "st brown" and
    // "lions" all found nothing, because names carry dots and hyphens.
    const q = projQuery.trim();
    const matches = queryMatcher(q);
    const posOk = (r) => projPos === "ALL" || r.position === projPos;
    let rows = all.filter((r) => (projTdOnly || !r.tdOnly) && (projStarted || !r.started) &&
      posOk(r) && matches(r.name, r.team, r.matchup));
    // A search that finds players the boxes below hide says so, and which box
    // shows them (2026-12-27): "mendoza" on a Tuesday found nothing, because
    // he had only a touchdown line, and nothing said why.
    let hiddenNote = "";
    if (q) {
      const found = all.filter((r) => posOk(r) && matches(r.name, r.team, r.matchup));
      const nTdHidden = found.filter((r) => r.tdOnly && !projTdOnly && (projStarted || !r.started)).length;
      const nStHidden = found.filter((r) => r.started && !projStarted).length;
      const bits = [];
      if (nTdHidden) bits.push(nTdHidden + " with only a touchdown line (tick \u201cInclude players with only a touchdown line\u201d)");
      if (nStHidden) bits.push(nStHidden + " whose game has kicked off (tick \u201cInclude games that have kicked off\u201d)");
      const nOtherPos = projPos === "ALL" ? 0
        : all.filter((r) => !posOk(r) && matches(r.name, r.team, r.matchup) &&
            (projTdOnly || !r.tdOnly) && (projStarted || !r.started)).length;
      if (nOtherPos) bits.push(nOtherPos + " at other positions (pick All)");
      if (bits.length) hiddenNote = "Also matching but hidden: " + bits.join("; ") + ".";
    }

    if (!rows.length) {
      // Say which filter emptied the list: by Monday night every game has
      // kicked off, and early in the week most players have only a TD line.
      const live = all.filter((r) => projStarted || !r.started);
      const msg = !all.length
        ? (!cache["oddsapi"] || !cache["weekly"]
          ? "No line loaded. Refresh the page to try again."
          : "No player has a line yet. Lines for the coming week usually post by Thursday.")
        : !live.length
          ? "Every game with a line has kicked off. Tick “Include games that have kicked off” to see their closing lines."
          : !live.some((r) => projTdOnly || !r.tdOnly)
            ? "So far only touchdown lines are posted. Tick “Include players with only a touchdown line” to see them."
            : q ? "No player matches \u201c" + q + "\u201d" + (hiddenNote ? " among those shown. " + hiddenNote : ".")
            : "No player matches these filters.";
      $out.innerHTML = '<div class="empty">' + escapeHtml(msg) + "</div>";
      return;
    }

    // Sort: the chosen column, unpriced stats last either way, then points.
    const { key, desc } = projSort;
    rows.sort((a, b) => {
      const va = projSortValue(a, key), vb = projSortValue(b, key);
      if (va == null && vb != null) return 1;
      if (vb == null && va != null) return -1;
      if (va != null && vb != null && va !== vb) {
        const c = typeof va === "string" ? va.localeCompare(vb) : va - vb;
        return desc ? -c : c;
      }
      return b.pts[projFmt] - a.pts[projFmt];
    });
    const shown = projAll ? rows : rows.slice(0, PROJ_LIMIT);

    const when = linesAsOf();
    const word = listWord(projSort);
    let html = '<p class="weekly-meta proj-meta">' +
      (rows.length > shown.length ? (word === "top" ? "Top " : "First ") + shown.length + " of " : "") + rows.length +
      " player" + (rows.length === 1 ? "" : "s") + " &middot; " + PROJ_FMT_LABEL[projFmt] +
      (when ? " &middot; lines as of " + escapeHtml(when) : "") + "</p>" +
      (hiddenNote ? '<p class="weekly-meta proj-hidden">' + escapeHtml(hiddenNote) + "</p>" : "");

    html += '<div class="table-wrap" tabindex="0" role="region" aria-label="Projections">' +
      '<table class="slot-table proj-table"><thead><tr>';
    for (const [k, label, numeric, title] of PROJ_COLS) {
      const on = projSort.key === k;
      const aria = on ? (projSort.desc ? "descending" : "ascending") : "none";
      html += '<th scope="col" aria-sort="' + aria + '" class="' +
        (numeric ? "pj-num" : "") + (k === "game" ? " game-col" : "") + (k === "pts" ? " proj-pts-h" : "") + '"' +
        (title ? ' title="' + escapeHtml(title) + '"' : "") + ">" +
        '<button type="button" class="proj-sort" data-key="' + k + '">' + label +
        '<span class="proj-arrow" aria-hidden="true">' + (on ? (projSort.desc ? "&#9660;" : "&#9650;") : "") +
        "</span></button></th>";
    }
    html += "</tr></thead><tbody>";
    for (const r of shown) {
      const game = gameLabel(r.matchup) || "-";
      const tags = (r.tdOnly ? ' <span class="proj-tag">Only TD priced</span>' : "") +
        (r.injury ? ' <span class="injury-tag" title="' + escapeHtml(injuryTitle(r.injury)) + '">' +
          escapeHtml(injuryLabel(r.injury)) + "</span>" : "") +
        (r.started ? ' <span class="injury-tag c-dim">Kicked off</span>' : "");
      html += "<tr" + (r.started ? ' class="locked-row"' : "") + ">" +
        '<td class="player-name"><span class="pname">' + escapeHtml(r.name) + "</span>" +
        tags + gameSub(game) + "</td>" +
        '<td><span class="pos-badge pos-' + escapeHtml(r.position) + '">' +
        escapeHtml(r.position) + "</span></td>" +
        '<td class="weekly-game game-col">' + escapeHtml(game) + "</td>" +
        '<td class="pj-num proj-pts"><span class="market-pts">' + r.pts[projFmt].toFixed(1) + "</span></td>" +
        PROJ_STATS.map((k) => projCell(r, k)).join("") + "</tr>";
    }
    html += "</tbody></table></div>";
    if (rows.length > PROJ_LIMIT) {
      html += '<div class="spread-more"><button class="fmt-btn" id="proj-all">' +
        (projAll ? "Show " + word + " " + PROJ_LIMIT + " only" : "Show all " + rows.length + " players") +
        "</button></div>";
    }
    $out.innerHTML = html;
  }

  async function showProjView() {
    await loadData();
    // Sleeper's player map supplies positions the projections lack. Loaded
    // here as well as at sign-in, since this view needs no sign-in; without it
    // the view still works, a little shorter.
    // No live statuses: this view reads positions only.
    try { await loadPlayerMap(false); playerMapFailed = false; }
    catch (e) { playerMapFailed = true; /* positions fall back to the projections */ }
    updateLoadNotice();
    renderProj();
  }

  (function wireProj() {
    const $view = document.getElementById("proj-view");
    if (!$view) return;
    const chips = (sel, attr, set) => {
      $view.querySelectorAll(sel + " .chip").forEach((b) => {
        b.addEventListener("click", () => {
          set(b.dataset[attr]);
          $view.querySelectorAll(sel + " .chip").forEach((x) => {
            x.classList.toggle("active", x === b);
            x.setAttribute("aria-pressed", x === b ? "true" : "false");
          });
          renderProj();
        });
      });
    };
    chips(".proj-fmt", "fmt", (v) => { projFmt = v; });
    chips(".proj-pos", "pos", (v) => { projPos = v; });
    const $q = document.getElementById("proj-search");
    if ($q) $q.addEventListener("input", () => { projQuery = $q.value; renderProj(); });
    const $td = document.getElementById("proj-tdonly");
    if ($td) $td.addEventListener("change", () => { projTdOnly = $td.checked; renderProj(); });
    const $st = document.getElementById("proj-started");
    if ($st) $st.addEventListener("change", () => { projStarted = $st.checked; renderProj(); });
    const $out = document.getElementById("proj-output");
    // A tap on a number says where it came from (2026-12-27): the note was a
    // title, which no phone shows. A mouse keeps the title.
    const $tip = document.createElement("div");
    $tip.className = "spread-tip";
    $tip.setAttribute("role", "status");
    $tip.hidden = true;
    document.body.appendChild($tip);
    document.addEventListener("click", (e) => {
      if (!(e.target && e.target.closest && e.target.closest(".pj-src"))) $tip.hidden = true;
    });
    window.addEventListener("scroll", () => { $tip.hidden = true; }, { passive: true });
    if ($out) $out.addEventListener("scroll", () => { $tip.hidden = true; }, { passive: true, capture: true });
    if ($out) $out.addEventListener("click", (e) => {
      const t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      const cell = t.closest(".pj-src");
      if (cell && e.pointerType !== "mouse") {
        const row = cell.closest("tr"), name = row && row.querySelector(".pname");
        const col = cell.cellIndex, th = cell.closest("table").tHead.rows[0].cells[col];
        $tip.innerHTML = "<strong>" + escapeHtml(name ? name.textContent : "") + "</strong> " +
          escapeHtml((th ? th.textContent.replace(/[\u25b2\u25bc]/g, "").trim() : "") + " " + cell.textContent) +
          '<span class="spread-tip-sub">' + escapeHtml(cell.title) + "</span>";
        $tip.hidden = false;
        const rc = cell.getBoundingClientRect(), w = $tip.offsetWidth, h = $tip.offsetHeight;
        $tip.style.left = Math.min(Math.max(8, rc.left + rc.width / 2 - w / 2), window.innerWidth - w - 8) + "px";
        $tip.style.top = (rc.top - h - 8 < 8 ? rc.bottom + 8 : rc.top - h - 8) + "px";
        return;
      }
      if (t.closest("#proj-all")) {
        projAll = !projAll; renderProj();
        const $again = document.getElementById("proj-all");
        if ($again) $again.focus();
        return;
      }
      const b = t.closest(".proj-sort");
      if (!b) return;
      const k = b.dataset.key;
      // Numbers open biggest first, words A to Z; a second click flips it.
      projSort = projSort.key === k ? { key: k, desc: !projSort.desc }
        : { key: k, desc: !["name", "position", "game"].includes(k) };
      renderProj();
      const again = $out.querySelector('.proj-sort[data-key="' + k + '"]');
      if (again) again.focus();
    });
  })();

  async function showRootingView() {
    await loadData();
    // The matchup needs a signed-in user; restore one if neither tab has been
    // used yet this session.
    if (!sleeperLive) {
      let saved = null;
      try { saved = localStorage.getItem(SLEEPER_LS_KEY); } catch (e) { saved = null; }
      if (saved) await loadSleeperUser(saved);
    }
    // Show the signed-in name and the Sign out button on this tab's own form,
    // so arriving here already signed in does not look like being signed out.
    syncSleeperForms();
    if (!sleeperLive) { renderRooting(); return; }
    await loadRootingData();
    renderRooting();
  }

  // The one notice for data that did not load. Both line files missing hides
  // the views (nothing can be projected); one missing, or the game lines or
  // Sleeper's player list, leaves them up and says what is absent. A missing
  // sportsbook file used to leave a Kalshi-only board that still called
  // itself the books' consensus, with no word of it (2026-12-27).
  let playerMapFailed = false;
  function updateLoadNotice() {
    const noWeekly = !cache["weekly"], noOdds = !cache["oddsapi"];
    const unpriced = noWeekly && noOdds;
    document.body.classList.toggle("lines-unloaded", unpriced);
    const parts = [];
    if (!unpriced) {
      if (noOdds) parts.push("the sportsbooks' lines, so every number below is Kalshi's alone");
      if (noWeekly) parts.push("Kalshi's lines, so every number below is the sportsbooks' alone");
      if (!cache["gamelines"]) parts.push("the game lines, so kickers and defenses cannot be scored and game times come from the books");
      if (playerMapFailed) parts.push("Sleeper's player list, so players whose position only it knows are left out");
    }
    let $err = document.getElementById("data-load-error");
    if (!unpriced && !parts.length) { if ($err) $err.remove(); return; }
    if (!$err) {
      $err = document.createElement("p");
      $err.id = "data-load-error";
      $err.className = "callout callout-error load-error";
      $err.setAttribute("role", "alert");
      const $main = document.querySelector("main");
      if ($main) $main.insertBefore($err, $main.firstChild);
    }
    $err.textContent = "";
    const $lead = document.createElement("strong");
    if (unpriced) {
      $lead.textContent = "This week's betting lines could not be loaded.";
      $err.append($lead, " Nothing on this page can be projected without them. " +
        "Refresh the page to try again.");
    } else {
      $lead.textContent = "Part of this week's data could not be loaded:";
      $err.append($lead, " " + parts.join("; ") + ". Refresh the page to try again.");
    }
  }

  async function loadData() {
    // In parallel: they are independent, and one after another cost five
    // round trips before anything could render.
    await Promise.all([["weekly", "weekly.json"],
                       ["oddsapi", "oddsapi.json"],
                       ["gamelines", "gamelines.json"],
                       ["data", "data.json"],
                       ["clay", "clay.json"]].map(async ([key, file]) => {
      if (!cache[key]) {
        try { cache[key] = await fetchJson(file); }
        catch (e) { cache[key] = null; }
      }
    }));
    // weekly.json and oddsapi.json hold every price the page uses. When both
    // failed, the page used to look normal until a lookup came back with no
    // prices at all, and nothing said why (2026-10-21). A later call that
    // succeeds (loadData runs again per view) takes the notice down.
    // It reads the same on every tab (2026-12-26: "lineups cannot be priced"
    // was wrong on Book Spread and Vegas Projections) and uses the site's one
    // notice style, .load-error. The views are hidden behind it, so an empty
    // state ("lines usually post by Thursday") does not contradict it.
    updateLoadNotice();
    const wk = cache["weekly"];
    const $wk = document.getElementById("week-label");
    if ($wk && wk) {
      $wk.textContent = wk.week ? "Week " + wk.week : "This week";
    }
  }

  async function showSitStartView() {
    renderBookToggles();
    await loadData();
    const $meta = document.getElementById("sitstart-meta");
    const wkd = cache["weekly"];
    if ($meta && wkd) $meta.textContent = "Week " + wkd.week + " · half-PPR";
    renderRosterTags();
    renderBookToggles();
    renderSitStart();
  }

  async function showLeaguesView() {
    renderSleeperBookToggles();
    await loadData();
    if (!sleeperLive) {
      let saved = null;
      try { saved = localStorage.getItem(SLEEPER_LS_KEY); } catch (e) { saved = null; }
      const $u = document.getElementById("sleeper-user");
      if (saved && $u) {
        $u.value = saved;
        await loadSleeperUser(saved);
        return;
      }
    }
    syncSleeperForms();
    renderSleeperChips();
    renderSleeperBookToggles();
    renderSleeper();
  }

  /* -- Event wiring -----------------------------------------------------------
   * This was missing entirely when lineup/ was split out of nfl-props: the
   * markup shipped with a search box, suggestion list, paste area, demo and
   * clear buttons, a Sleeper sign-in and two "all books" links, and not one of
   * them was connected. Only the tab switcher was. The Manual Roster tab did
   * nothing at all, and Sleeper sign-in worked only when localStorage already
   * held a username from the other site -- which is why it looked fine in
   * testing, where the functions were driven directly rather than through the
   * page.
   */
  (function initRosterPicker() {
    const $in = document.getElementById("roster-search");
    const $sugg = document.getElementById("roster-suggestions");
    if (!$in || !$sugg) return;

    $in.addEventListener("input", () => { suggIndex = -1; renderRosterSuggestions(); });
    $in.addEventListener("keydown", (e) => {
      const items = [...$sugg.querySelectorAll("[data-key]")];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!items.length) return;
        e.preventDefault();
        suggIndex += (e.key === "ArrowDown" ? 1 : -1);
        if (suggIndex < 0) suggIndex = items.length - 1;
        if (suggIndex >= items.length) suggIndex = 0;
        renderRosterSuggestions();
      } else if (e.key === "Enter") {
        e.preventDefault();
        // Enter with nothing highlighted takes the top hit, which is what
        // typing a full name and hitting return should obviously do.
        const pick = items[suggIndex >= 0 ? suggIndex : 0];
        if (pick) addRosterKey(pick.dataset.key);
      } else if (e.key === "Escape") {
        $sugg.style.display = "none";
        suggIndex = -1;
      }
    });
    $sugg.addEventListener("click", (e) => {
      const div = e.target.closest("[data-key]");
      if (div) addRosterKey(div.dataset.key);
    });
    document.addEventListener("click", (e) => {
      if (!$in.contains(e.target) && !$sugg.contains(e.target)) {
        $sugg.style.display = "none";
        suggIndex = -1;
      }
    });
  })();

  // The paste path stays available for a whole roster at once; each line goes
  // through the same loose matcher and becomes a chip. Lines that do not
  // resolve are left in the box so it is obvious which ones failed.
  document.getElementById("roster-go")?.addEventListener("click", () => {
    const $ta = document.getElementById("roster-input");
    if (!$ta) return;
    const pool = buildSitStartPoolFull();
    const altIndex = new Map();
    for (const [k, p] of pool) {
      const alt = altPlayerKey(p.name);
      if (!altIndex.has(alt)) altIndex.set(alt, []);
      altIndex.get(alt).push(k);
    }
    const misses = [];
    for (const line of $ta.value.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const cleaned = line.replace(/\s*[-–—(].*$/, "").trim();
      const k = normPlayerName(cleaned);
      if (pool.has(k)) { rosterSelected.add(k); continue; }
      const hits = altIndex.get(altPlayerKey(cleaned));
      if (hits && hits.length === 1) { rosterSelected.add(hits[0]); continue; }
      misses.push(line);
    }
    $ta.value = misses.join("\n");
    renderRosterTags();
    renderSitStart();
  });

  document.getElementById("books-all")?.addEventListener("click", (e) => {
    e.preventDefault();
    activeBooks.clear();
    booksAllOff = false;
    clearSwapCounts();
    renderBookToggles();
    renderSitStart();
  });

  document.getElementById("roster-clear")?.addEventListener("click", () => {
    rosterSelected.clear();
    renderRosterTags();
    renderSitStart();
  });

  document.getElementById("roster-demo")?.addEventListener("click", () => {
    const pool = buildSitStartPoolFull();
    rosterSelected.clear();
    for (const n of ["Josh Allen", "Jahmyr Gibbs", "Bijan Robinson", "Puka Nacua",
                     "CeeDee Lamb", "Brock Bowers", "Chase Brown",
                     "Jaxon Smith-Njigba", "Trey McBride", "Derrick Henry"]) {
      const k = normPlayerName(n);
      if (pool.has(k)) rosterSelected.add(k);
    }
    renderRosterTags();
    renderSitStart();
  });

  function sleeperSignOut() {
    // Any sign-in still loading is now stale and will not sign back in.
    sleeperGen++;
    sleeperBusy = false;
    sleeperLive = null;
    sleeperPlayed = null;
    sleeperPlayedKey = null;
    clearSwapCounts();
    // Matchups are per-account, so they cannot survive a sign-out.
    cache["matchups"] = {};
    try { localStorage.removeItem(SLEEPER_LS_KEY); } catch (e) { /* ignore */ }
    for (const f of SLEEPER_FORMS) {
      const $u = document.getElementById(f.user);
      if ($u) $u.value = "";
    }
    syncSleeperForms();
    const $chips = document.getElementById("sleeper-league-chips");
    if ($chips) $chips.innerHTML = "";
    const $meta = document.getElementById("sleeper-meta");
    if ($meta) $meta.textContent = "";
    sleeperStatus("");
    const $out = document.getElementById("sleeper-output");
    if ($out) {
      $out.innerHTML = '<div class="empty">Enter a Sleeper username to load ' +
        "your leagues." + NOT_ON_SLEEPER + "</div>";
    }
    const $root = document.getElementById("rooting-output");
    if ($root) {
      $root.innerHTML = '<div class="empty">Enter a Sleeper username to see ' +
        "who to root for.</div>";
    }
  }

  // Under the sign-in prompt: what to use without a Sleeper account. The link
  // is the site's page; where this page has that view as a tab (lineup/), the
  // click handler below opens the tab instead.
  const NOT_ON_SLEEPER = ' <span class="not-on-sleeper">Not on Sleeper? Every ' +
    'player\'s lines and points are in <a class="view-link" data-view="proj" ' +
    'href="../nfl-projections/">Vegas Projections</a>.</span>';
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a.view-link") : null;
    if (!a || !document.getElementById(a.dataset.view + "-view")) return;
    e.preventDefault();
    showView(a.dataset.view);
  });

  // Both tabs' controls, wired the same way.
  for (const f of SLEEPER_FORMS) {
    const go = f.user === "sleeper-user" ? "sleeper-go" : "rooting-go";
    document.getElementById(go)?.addEventListener("click", () => {
      const $u = document.getElementById(f.user);
      loadSleeperUser($u ? $u.value : "");
    });
    document.getElementById(f.user)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") loadSleeperUser(e.target.value);
    });
    // The button hides itself, so focus goes to the box to sign in again.
    document.getElementById(f.forget)?.addEventListener("click", () => {
      sleeperSignOut();
      document.getElementById(f.user)?.focus();
    });
  }

  document.getElementById("sleeper-books-all")?.addEventListener("click", (e) => {
    e.preventDefault();
    activeBooks.clear();
    booksAllOff = false;
    clearSwapCounts();
    renderSleeperBookToggles();
    renderSleeper();
  });

  document.getElementById("view-tabs")?.addEventListener("click", (e) => {
    const tab = e.target.closest(".view-tab");
    if (tab) showView(tab.dataset.view);
  });

  /* Which tab opens first.
   *
   * The page is served at two URLs on ez-dubs-website -- Start/Sit and Root
   * For/Against are separate nav entries and separate directories -- but both
   * load this same file, so the logic cannot drift between them. Each page sets
   * window.LINEUP_DEFAULT_VIEW; a URL hash overrides it, so an existing
   * deep-link still works. Falls back to the first tab when neither is set.
   */
  // Only views this page has (2026-12-26): each site page keeps one, so
  // /nfl-start-sit/#spread used to hide the only view and leave a blank page.
  const VALID_VIEWS = new Set(["sitstart", "sleeper", "rooting", "spread", "proj"]
    .filter((v) => document.getElementById(v + "-view")));
  const hashView = (window.location.hash || "").replace(/^#/, "");
  const wanted = VALID_VIEWS.has(hashView) ? hashView
    : VALID_VIEWS.has(window.LINEUP_DEFAULT_VIEW) ? window.LINEUP_DEFAULT_VIEW
    : ([...VALID_VIEWS][0] || "sitstart");
  loadData().then(() => showView(wanted));
})();
