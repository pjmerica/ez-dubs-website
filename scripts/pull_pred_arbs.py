"""
Daily prediction-market arbitrage puller.

Fetches the public arb_data.js file from the pred-arbitrage scanner's GitHub
Pages site, filters to 100% (guaranteed) arbs, and writes a normalized JSON to
the Prediction Market Arbitrage dashboard for the EZ Dubs Analytics site to
render.

Sources:
- https://pjmerica.github.io/pred-arbitrage/arb_data.js

polling-agg-2026's scanner was a second source until 2026-12-27 (user's call):
its feed had not updated since 2026-11-12, after the election, and it had
contributed no arbs since. _display_probs still reads its row format, so it
can be added back to SOURCES as it was.

Run manually: py scripts/pull_pred_arbs.py
Run via Actions: see .github/workflows/daily-pred-arbs-pull.yml
"""

from __future__ import annotations

import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import requests

REPO_ROOT     = Path(__file__).resolve().parents[1]
DASHBOARD_DIR = REPO_ROOT / "dashboards" / "prediction-arbitrage"
OUTPUT_PATH   = DASHBOARD_DIR / "arbs.json"

# Filter on guaranteed_return_pct (2026-07-04; was display-gap 3-15pp).
#
# Why the change: both upstream scanners now compute guaranteed_return_pct
# from REAL fillable ask prices (live orderbooks), not midpoints — the old
# "return % blows up when both prices are small" failure mode is gone.
# Meanwhile the display-gap filter was excluding exactly the best arb
# class: when a book moves without a trade printing, the display gap can
# be 0.0pp while a genuine 17% Buy-Yes+Buy-No basket exists (e.g. Kalshi
# last trade 8c, book bidding 30c, Polymarket asking 9c). Returns above
# MAX are still treated as upstream noise (criteria-mismatch survivors).
MIN_RETURN_PCT = 1.0
MAX_RETURN_PCT = 25.0

# Minimum tradeable size (contracts fillable within 3pp of best ask,
# per the upstream depth fetch). A "1% guaranteed" arb capped at 10
# contracts is ~10 cents of profit — real but not worth showing. Rows
# where depth is unknown on a leg (e.g. PredictIt) are kept.
MIN_TRADEABLE = 20.0

# Hand-curated list of pairs the upstream scanner matches but where the two
# contracts have materially different settlement criteria. Each side is a URL
# PREFIX, compared case-insensitively (2026-12-26): exact URLs let a new
# Kalshi series of the same markets through (KXTRUMPPARDON, lower case, beside
# the excluded KXTRUMPPARDONS), so one exclusion covers a whole series.
EXCLUDED_URL_PAIRS = {
    # Kalshi "Who will Trump pardon in 2027?" against Polymarket "Will Trump
    # pardon X before 2027?" (2026-12-26). The windows do not overlap: the
    # basket (Kalshi NO + Polymarket YES) loses both legs on a 2027 pardon,
    # which Kalshi itself priced at 10-14%. It showed as six 6-10% "arbs".
    ("https://kalshi.com/markets/kxtrumppardon/",
     "https://polymarket.com/event/who-will-trump-pardon-before-2027"),

    # US-Iran nuclear deal before 2027 — different settlement bars. Kalshi
    # requires a formal signed agreement with verifiable enrichment limits;
    # Polymarket only requires a publicly announced mutual agreement.
    ("https://kalshi.com/markets/KXUSAIRANAGREEMENT",
     "https://polymarket.com/event/us-iran-nuclear-deal-before-2027"),

    # Trump pardons Elon Musk — different resolution windows. Kalshi's
    # KXTRUMPPARDONS series resolves any time before Trump leaves office
    # (Jan 21, 2029); PredictIt market 8549 only covers calendar year 2026.
    # Kalshi's higher price is correct probability under its longer window,
    # not an arb against the shorter PredictIt window.
    ("https://kalshi.com/markets/KXTRUMPPARDONS",
     "https://www.predictit.org/markets/detail/8549"),

    # Greek PM after the next election (2026-12-27). Kalshi resolves every name
    # No ("No one") the moment new elections are called before a government
    # forms; Polymarket pays whoever is sworn in after the repeat election.
    # Greece went to a repeat election in 2012 and 2023, and in that case the
    # basket (YES on one, NO on the other) loses both legs. Shown as 6-8%.
    ("https://kalshi.com/markets/kxgreekpm/",
     "https://polymarket.com/event/next-prime-minister-of-greece"),
}

SOURCES = [
    {
        "id":   "pred-arbitrage",
        "name": "Pred Arbitrage Scanner",
        "url":  "https://pjmerica.github.io/pred-arbitrage/arb_data.js",
    },
]


def _excluded_pair(url_a: str, url_b: str) -> bool:
    """True when (url_a, url_b), in either order, falls under EXCLUDED_URL_PAIRS."""
    a, b = str(url_a).lower(), str(url_b).lower()
    for pa, pb in EXCLUDED_URL_PAIRS:
        pa, pb = pa.lower(), pb.lower()
        if (a.startswith(pa) and b.startswith(pb)) or (a.startswith(pb) and b.startswith(pa)):
            return True
    return False


# Women's competitions (2026-12-27). The scanner matches markets by team
# names, and a club's women's side has the same names, so a women's game was
# paired with the men's game three times: Liga F against LaLiga (10-17, up to
# 14.86%), EPL against the WSL (11-08), and the A-League Women against the
# A-League Men (12-26). Each basket loses both legs when the two games go
# different ways. Kalshi's question text does not say "women"; its series
# code does. A pair is dropped when one side is a women's market and the
# other is not.
_WOMEN_TEXT = re.compile(
    r"\b(?:women'?s|womens|women|wfc|ladies|frauen|femenin[oa]|f[eé]minine|wsl|nwsl|wnba|liga f)\b", re.I)
_WOMEN_URL = re.compile(
    r"kalshi\.com/markets/kx(?:aleaguew(?!inner)|ligaf|wsl|nwsl|wnba|ncaaw|uwcl|women)"
    r"|polymarket\.com/event/(?:wsl|nwsl|ausw|wnba|uwcl|ligaf)-", re.I)


def _womens(url: str, question: str) -> bool:
    return bool(_WOMEN_URL.search(url or "") or _WOMEN_TEXT.search(question or ""))


def _gender_differs(url_a: str, question_a: str, url_b: str, question_b: str) -> bool:
    """True when one side is a women's market and the other is not."""
    return _womens(url_a, question_a) != _womens(url_b, question_b)


# A question's time window from its wording, as (first year, last year); None
# for an open start. "before 2027" -> (None, 2026); "in 2027" / "during 2027"
# -> (2027, 2027); "by the end of 2027" -> (None, 2027). Anything vaguer
# ("by 2027", a year in a name like "2028 primary") is not read as a window.
_WINDOW_PATTERNS = [
    (re.compile(r"\bbefore (?:the end of )?(20\d\d)\b", re.I),
     lambda y, m: (None, y if "end of" in m.group(0).lower() else y - 1)),
    (re.compile(r"\bby (?:the )?end of (20\d\d)\b", re.I), lambda y, m: (None, y)),
    (re.compile(r"\b(?:in|during) (20\d\d)\b(?!\s*(?:election|primary|race|season|nfl|nba|nhl|mlb))", re.I),
     lambda y, m: (y, y)),
]


def _window(question: str):
    found = set()
    for pat, conv in _WINDOW_PATTERNS:
        for m in pat.finditer(question or ""):
            found.add(conv(int(m.group(1)), m))
    return found.pop() if len(found) == 1 else None


def _windows_differ(question_a: str, question_b: str, today=None) -> bool:
    """True when both questions name a time window and the windows differ.

    The scanner matches markets by subject, so "pardon X in 2027" and "pardon
    X before 2027" can pair up although no outcome pays both ways. Windows that
    end in different years differ; so do an open start and a start in a later
    year (a 2026 event counts for one and not the other). "in 2026" against
    "before 2027", asked in 2026, is the same window.
    """
    wa, wb = _window(question_a), _window(question_b)
    if not wa or not wb:
        return False
    if wa[1] != wb[1]:
        return True
    year = (today or datetime.now(timezone.utc).date()).year
    return wa[0] != wb[0] and max(wa[0] or 0, wb[0] or 0) > year


# Upstream's fee model (pred-arbitrage utils/fees.py): Kalshi's taker rate,
# and the cushion it subtracts from every basket for Kalshi's round-up and
# price moves. Each fee is rate x price x (1 - price) per contract.
KALSHI_TAKER_RATE = 0.07
UPSTREAM_FEE_MARGIN = 0.005


def _fee_rates(platform_a, platform_b, price_a, price_b, ret_pct):
    """Each bought leg's fee rate as upstream charged it; None where unknown.

    Polymarket sets a rate per market (0.01 on some election markets, 0.05 on
    others) and arb_data.js does not carry it, so the calculator handoff left
    Polymarket at "No fee" and showed 3.63% for a 2.15% card (2026-12-27). It is
    solved here from upstream's own return, (1 - cost - fees - margin) / cost.
    That return is rounded to 0.01 points, so the rate is kept only when the
    rounding cannot move it off the nearest 0.01 (not near a price of 0 or 1).
    """
    if price_a is None or price_b is None or ret_pct is None:
        return None, None
    rate = {"kalshi": KALSHI_TAKER_RATE}
    ra, rb = rate.get(platform_a), rate.get(platform_b)
    if {platform_a, platform_b} != {"kalshi", "polymarket"}:
        return ra, rb
    pk, pp = (price_a, price_b) if platform_a == "kalshi" else (price_b, price_a)
    cost = price_a + price_b
    var = pp * (1 - pp)
    if var <= 0:
        return ra, rb
    raw = (1 - cost - KALSHI_TAKER_RATE * pk * (1 - pk) - UPSTREAM_FEE_MARGIN
           - ret_pct / 100 * cost) / var
    slack = 0.00005 * cost / var
    snapped = round(raw, 2)
    poly = snapped if (slack <= 0.004 and abs(raw - snapped) <= slack + 0.001
                       and 0 <= snapped <= 0.10) else None
    return (ra, poly) if platform_a == "kalshi" else (poly, rb)


def _public_error(e: Exception) -> str:
    """A short error for the published arbs.json.

    str(e) of a requests error carries the full upstream URL, which names the
    GitHub account; arbs.json is served on the live site, so only the kind of
    failure goes in it. The full message still goes to the job log.
    """
    if isinstance(e, requests.HTTPError) and getattr(e, "response", None) is not None:
        return "HTTP " + str(e.response.status_code)
    if isinstance(e, requests.Timeout):
        return "timed out"
    if isinstance(e, requests.ConnectionError):
        return "could not connect"
    if isinstance(e, ValueError):
        return "unreadable data"
    return type(e).__name__


def _parse_arb_js(text: str) -> dict:
    """Strip the `const ARB = ` prefix and trailing `;` to load as JSON."""
    body = text.strip()
    eq = body.find("=")
    if eq < 0:
        raise ValueError("arb_data.js missing '=' separator")
    return json.loads(body[eq + 1 :].strip().rstrip(";"))


def _display_probs(r: dict) -> tuple[float | None, float | None]:
    """Display probabilities for the A/B legs, handling both upstream schemas.

    - pred-arbitrage rows: implied_prob_a / implied_prob_b.
    - polling-agg-2026 rows: general pairs use f"{platform}_dem" keys
      (e.g. kalshi_dem / pm... no — polymarket_dem), candidate pairs use
      prob_a / prob_b. The old code only looked for implied_prob_a/b, so
      EVERY polling-agg row was silently dropped since the source was
      wired up (its source_meta always showed guaranteed_kept: 0).
    """
    def _f(v):
        try:
            return float(v) if v is not None and v != "" else None
        except (TypeError, ValueError):
            return None
    pa = _f(r.get("implied_prob_a"))
    pb = _f(r.get("implied_prob_b"))
    if pa is None:
        pa = _f(r.get("prob_a"))
    if pb is None:
        pb = _f(r.get("prob_b"))
    if pa is None and r.get("platform_a"):
        pa = _f(r.get(f"{r['platform_a']}_dem"))
    if pb is None and r.get("platform_b"):
        pb = _f(r.get(f"{r['platform_b']}_dem"))
    return pa, pb


def _normalize_race(r: dict, source_id: str) -> dict | None:
    """Pick the fields the dashboard needs; skip rows missing essentials."""
    if r.get("arb_type") != "guaranteed":
        return None
    if any(r.get(k) in (None, "") for k in ("platform_a", "platform_b", "url_a", "url_b")):
        return None
    prob_a, prob_b = _display_probs(r)
    if prob_a is None or prob_b is None:
        return None
    # Defensive: drop rows whose links aren't real http(s) URLs. Protects
    # against a compromised upstream injecting javascript:/data: URIs that
    # would otherwise reach the dashboard's anchor hrefs.
    for k in ("url_a", "url_b"):
        u = str(r[k])
        if not (u.startswith("https://") or u.startswith("http://")):
            return None
    # Filter on locked return (real fillable-ask basket math upstream).
    ret = _to_float(r.get("guaranteed_return_pct"))
    if ret is None or ret < MIN_RETURN_PCT or ret > MAX_RETURN_PCT:
        return None
    gap_pp = abs(prob_a - prob_b) * 100.0
    if _excluded_pair(r["url_a"], r["url_b"]):
        return None
    if _windows_differ(r.get("question_a", ""), r.get("question_b", "")):
        return None
    if _gender_differs(r["url_a"], r.get("question_a", ""), r["url_b"], r.get("question_b", "")):
        return None
    # Min tradeable size: drop dust arbs when BOTH legs' depth is known
    # and the binding (smaller) side can't absorb MIN_TRADEABLE contracts
    # within 3pp of best ask. Unknown depth (None) doesn't disqualify.
    trade_a = _to_float(r.get("depth_a_max_at_3pp"))
    trade_b = _to_float(r.get("depth_b_max_at_3pp"))
    known = [t for t in (trade_a, trade_b) if t is not None]
    if known and min(known) < MIN_TRADEABLE:
        return None
    # The prices the return was actually computed from (2026-10-14). prob_a/b
    # are display prices (last trade or mid) and can sit 10+ points away from
    # the asks, so a card or calculator built from them overstated the arb:
    # a 1.11% basket handed off to the calculator as 14.29%. The fillable_*
    # asks are depth-adjusted; the plain asks are the fallback. Both upstream
    # schemas carry them.
    def _ask(*keys):
        for k in keys:
            v = _to_float(r.get(k))
            if v is not None and 0 < v < 1:
                return v
        return None
    yes_leg = r.get("yes_leg") if r.get("yes_leg") in ("a", "b") else None
    settle_date = r.get("settle_date", "")
    days = _to_float(r.get("days_to_settle"))
    if days is None:
        days = _days_until(settle_date)
    # Annualized here for every row, one convention (2026-12-26). Upstream's
    # number was simple interest (r * 365 / d) and set even under a week, so
    # 6-day baskets showed 300-585%/yr beside this function's compounded,
    # blank-under-a-week figures in the same sort.
    annual = _annualize(ret, days)
    asks = {"ask_yes_a": _ask("fillable_ask_a", "ask_a"), "ask_no_a": _ask("fillable_no_ask_a", "no_ask_a"),
            "ask_yes_b": _ask("fillable_ask_b", "ask_b"), "ask_no_b": _ask("fillable_no_ask_b", "no_ask_b")}
    bought_a = asks["ask_yes_a"] if yes_leg == "a" else asks["ask_no_a"] if yes_leg == "b" else None
    bought_b = asks["ask_no_b"] if yes_leg == "a" else asks["ask_yes_b"] if yes_leg == "b" else None
    fee_a, fee_b = _fee_rates(r["platform_a"], r["platform_b"], bought_a, bought_b, ret)
    return {
        "source":   source_id,
        "category": r.get("category") or r.get("office") or "",
        "label":    r.get("label") or r.get("race_id") or "",
        "platform_a": r["platform_a"],
        "platform_b": r["platform_b"],
        "question_a": r.get("question_a", ""),
        "question_b": r.get("question_b", ""),
        "url_a":      r["url_a"],
        "url_b":      r["url_b"],
        "market_id_a": r.get("market_id_a", ""),
        "market_id_b": r.get("market_id_b", ""),
        "prob_a":     prob_a,
        "prob_b":     prob_b,
        "stake_a":    _to_float(r.get("stake_a_dollars")),
        "stake_b":    _to_float(r.get("stake_b_dollars")),
        "return_pct": ret,
        "gap_pp":     gap_pp,
        # yes_leg "a" = buy YES on A and NO on B; "b" = the reverse.
        "yes_leg":   yes_leg,
        # The two markets are ranges of one count, one inside the other
        # (Kalshi "10 to 19 launches", Polymarket "10-14"): upstream prices
        # only YES on the wider range (bucket_yes_leg, 2026-12-28), and the
        # basket pays $2 when the result falls between the two.
        "one_way":   yes_leg is not None and r.get("bucket_yes_leg") == yes_leg,
        **asks,
        # Each leg's fee rate (None = unknown) and upstream's per-basket
        # cushion, so the calculator can reproduce the card's return.
        "fee_rate_a": fee_a,
        "fee_rate_b": fee_b,
        "fee_margin": UPSTREAM_FEE_MARGIN if fee_a is not None and fee_b is not None else None,
        "settle_date": settle_date,
        # polling-agg sends both of these; pred-arbitrage sends neither, so
        # they are derived from settle_date. Annualized is the "sooner they
        # cash" ranking metric: 3% over two weeks beats 7% over six months.
        "days_to_settle": days,
        "annualized_return_pct": annual,
        # Max contracts fillable within 3pp of best ask, per leg (None =
        # unknown, e.g. PredictIt). The smaller side caps the trade.
        "tradeable_a": trade_a,
        "tradeable_b": trade_b,
        "volume_a":   _to_float(r.get("volume_a")),
        "volume_b":   _to_float(r.get("volume_b")),
        "suspicious": bool(r.get("suspicious")),
        "suspicion_reasons": r.get("suspicion_reasons") or [],
    }


def _days_until(settle_date, today=None) -> float | None:
    """Whole days from today (UTC) to an ISO settle date; None if unparseable."""
    try:
        d = date.fromisoformat(str(settle_date)[:10])
    except ValueError:
        return None
    today = today or datetime.now(timezone.utc).date()
    return float((d - today).days)


def _annualize(ret_pct, days) -> float | None:
    """Compound a per-trade return over a year. None when it would mislead.

    Under a week out, annualizing turns a 1% basket into a four-digit number
    that says nothing useful, so those are left blank and sort last.
    """
    if ret_pct is None or days is None or days < 7:
        return None
    return round(((1 + ret_pct / 100.0) ** (365.0 / days) - 1) * 100.0, 2)


def _to_float(v):
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def main() -> int:
    arbs: list[dict] = []
    source_meta: list[dict] = []
    for src in SOURCES:
        try:
            resp = requests.get(src["url"], timeout=30)
            resp.raise_for_status()
            data = _parse_arb_js(resp.text)
            # A feed that parses but is not the expected object ("const ARB =
            # null;", a list) is a failed source, not a crash (2026-12-27).
            if not isinstance(data, dict):
                raise ValueError("feed is not an object")
            races = data.get("races") or []
            if not isinstance(races, list):
                raise ValueError("races is not a list")
        except Exception as e:
            print(f"WARN: {src['id']} fetch/parse failed: {e}", file=sys.stderr)
            source_meta.append({"id": src["id"], "name": src["name"],
                                "ok": False, "error": _public_error(e)})
            continue
        kept, bad = [], 0
        for r in races:
            # One unreadable row is skipped; it must not take the board down.
            try:
                n = _normalize_race(r, src["id"]) if isinstance(r, dict) else None
            except Exception as e:  # noqa: BLE001
                bad += 1
                print(f"WARN: {src['id']}: skipped an unreadable row ({type(e).__name__})", file=sys.stderr)
                continue
            if n:
                kept.append(n)
        arbs.extend(kept)
        source_meta.append({
            "id":         src["id"],
            "name":       src["name"],
            "ok":         True,
            "updated_at": data.get("updated_at"),
            "total":      data.get("total") or len(races),
            "guaranteed_kept": len(kept),
        })
        print(f"{src['id']}: kept {len(kept)} guaranteed arbs of {len(races)} races")

    # Every source failed: keep the last good arbs.json rather than overwrite it
    # with an empty list, which the dashboard would show as "no arbs today" and
    # the workflow would happily commit. Non-zero exit fails the job before the
    # commit step, so GitHub emails the failure.
    if not any(s["ok"] for s in source_meta):
        print("ERROR: every source failed; leaving arbs.json untouched.",
              file=sys.stderr)
        return 1

    # Sort: non-suspicious first, then by locked return % desc (matches
    # the upstream dashboards' ranking since 2026-07-04).
    arbs.sort(key=lambda a: (a["suspicious"], -(a["return_pct"] or 0)))

    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources":      source_meta,
        "arbs":         arbs,
    }
    # Nothing but the run time changed: leave the file alone (2026-12-27).
    # generated_at is new on every run, so every run committed (26 of 30 in
    # the week to 12-27) though the workflow says it commits only on change.
    # The page dates the prices by each source's updated_at, not this.
    if _same_but_time(out):
        print(f"No change since the last pull ({len(arbs)} arbs); arbs.json left as is.")
        return 0
    DASHBOARD_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(arbs)} arbs to {OUTPUT_PATH.relative_to(REPO_ROOT)}")
    return 0


def _same_but_time(out: dict) -> bool:
    """True when arbs.json already holds `out` apart from generated_at."""
    try:
        old = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    strip = lambda d: {k: v for k, v in d.items() if k != "generated_at"}
    return isinstance(old, dict) and strip(old) == strip(json.loads(json.dumps(out)))


if __name__ == "__main__":
    sys.exit(main())
