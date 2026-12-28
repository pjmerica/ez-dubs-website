"""Mirror the Next Races data for /dashboards/politics-upcoming/. 2026-12-27.

polling-agg-2026 builds `upcoming.json` once a day (its scripts/build_upcoming.py: the 2027 races
and any House or Senate special with a market open, Kalshi and Polymarket odds, the Wikipedia
polls) and publishes it on its Pages site. This copies it here byte for byte after checking it,
so the page never loads from the account's own Pages URL (that URL names the GitHub account,
which the pseudonymous site does not show; it lives only in this script, and scripts/ is not
published).

The check is strict on purpose. The page builds every element with textContent and only links to
kalshi.com, polymarket.com and en.wikipedia.org, but a file that breaks those rules is a sign
something upstream changed shape, and the last good copy is better than a half-read one. A file
that fails any check is not written and the run exits 1 (the workflow goes red); so does one that
cannot be fetched.

    py scripts/pull_upcoming.py           # fetch, check, write if it changed
    py scripts/pull_upcoming.py --check F # check a local file only
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import urllib.request
from datetime import date, datetime

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = "https://pjmerica.github.io/polling-agg-2026/upcoming.json"
OUT = os.path.join(ROOT, "dashboards", "politics-upcoming", "upcoming.json")
MAX_BYTES = 2_000_000

LINKS = {
    "kalshi": re.compile(r"^https://kalshi\.com/[A-Za-z0-9/_.~%-]*$"),
    "polymarket": re.compile(r"^https://polymarket\.com/[A-Za-z0-9/_.~%-]*$"),
    "wiki": re.compile(r"^https://en\.wikipedia\.org/wiki/[A-Za-z0-9_.,'()%:-]+$"),
}
KINDS = {"win", "party", "advance"}
# Nothing the site serves may name the account (scripts/verify_no_identity.test.js checks the
# whole site; this stops it at the door).
FORBIDDEN = re.compile(r"pjmerica|github\.io|umich", re.I)


class Bad(ValueError):
    pass


def _str(v, where, max_len, allow_empty=True):
    if not isinstance(v, str):
        raise Bad(f"{where}: not text")
    if len(v) > max_len:
        raise Bad(f"{where}: longer than {max_len}")
    if not allow_empty and not v.strip():
        raise Bad(f"{where}: empty")
    return v


def _day(v, where, nullable=True):
    if v is None and nullable:
        return
    if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        raise Bad(f"{where}: not a date")
    try:
        date.fromisoformat(v)
    except ValueError:
        raise Bad(f"{where}: not a date")


def _stamp(v, where):
    if not isinstance(v, str):
        raise Bad(f"{where}: not a time")
    try:
        datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        raise Bad(f"{where}: not a time")


def _prob(v, where):
    if v is None:
        return
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= 1:
        raise Bad(f"{where}: price {v!r} is not between 0 and 1")


def _num(v, where, lo=0.0, hi=1e12):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        raise Bad(f"{where}: {v!r} is not a number from {lo} to {hi}")


def _list(v, where, max_len):
    if not isinstance(v, list):
        raise Bad(f"{where}: not a list")
    if len(v) > max_len:
        raise Bad(f"{where}: more than {max_len} entries")
    return v


def _dict(v, where):
    if not isinstance(v, dict):
        raise Bad(f"{where}: not an object")
    return v


def check_poll_matchup(m, where):
    _dict(m, where)
    _str(m.get("stage", ""), where + ".stage", 30)
    _str(m.get("party", ""), where + ".party", 10)
    if not isinstance(m.get("n"), int) or isinstance(m.get("n"), bool) or not 1 <= m["n"] <= 100:
        raise Bad(f"{where}.n: not a poll count")
    _day(m.get("latest"), where + ".latest", nullable=False)
    for i, a in enumerate(_list(m.get("average"), where + ".average", 40)):
        _dict(a, f"{where}.average[{i}]")
        _str(a.get("name"), f"{where}.average[{i}].name", 80, allow_empty=False)
        _num(a.get("pct"), f"{where}.average[{i}].pct", 0, 100)
        _str(a.get("party", ""), f"{where}.average[{i}].party", 2)
    for i, p in enumerate(_list(m.get("polls"), where + ".polls", 12)):
        w = f"{where}.polls[{i}]"
        _dict(p, w)
        _str(p.get("pollster"), w + ".pollster", 120, allow_empty=False)
        _day(p.get("end"), w + ".end", nullable=False)
        _str(p.get("partisan", ""), w + ".partisan", 2)
        _str(p.get("population", ""), w + ".population", 3)
        if p.get("sample") is not None:
            _num(p["sample"], w + ".sample", 1, 10_000_000)
        if "in_average" in p and not isinstance(p["in_average"], bool):
            raise Bad(f"{w}.in_average: not true/false")
        for j, r in enumerate(_list(p.get("results"), w + ".results", 40)):
            _dict(r, f"{w}.results[{j}]")
            _str(r.get("name"), f"{w}.results[{j}].name", 80, allow_empty=False)
            _num(r.get("pct"), f"{w}.results[{j}].pct", 0, 100)


def check_contest(c, where):
    _dict(c, where)
    _str(c.get("id"), where + ".id", 80, allow_empty=False)
    _str(c.get("label"), where + ".label", 80, allow_empty=False)
    _day(c.get("date"), where + ".date")
    _day(c.get("until"), where + ".until")
    if c.get("kind") not in KINDS:
        raise Bad(f"{where}.kind: {c.get('kind')!r}")
    for i, o in enumerate(_list(c.get("outcomes"), where + ".outcomes", 120)):
        _dict(o, f"{where}.outcomes[{i}]")
        _str(o.get("name"), f"{where}.outcomes[{i}].name", 80, allow_empty=False)
        _prob(o.get("kalshi"), f"{where}.outcomes[{i}].kalshi")
        _prob(o.get("polymarket"), f"{where}.outcomes[{i}].polymarket")
    links = _dict(c.get("links", {}), where + ".links")
    for k, v in links.items():
        if k not in ("kalshi", "polymarket") or not isinstance(v, str) or not LINKS[k].match(v):
            raise Bad(f"{where}.links.{k}: {str(v)[:80]!r} is not a {k} link")
    for k, v in _dict(c.get("as_of", {}), where + ".as_of").items():
        if k not in ("kalshi", "polymarket"):
            raise Bad(f"{where}.as_of.{k}: unknown venue")
        if v is not None:
            _stamp(v, f"{where}.as_of.{k}")
    for k, v in _dict(c.get("stale", {}), where + ".stale").items():
        if k not in ("kalshi", "polymarket") or not isinstance(v, bool):
            raise Bad(f"{where}.stale.{k}: not true/false")
    for k, v in _dict(c.get("volume", {}), where + ".volume").items():
        if k not in ("kalshi", "polymarket"):
            raise Bad(f"{where}.volume.{k}: unknown venue")
        _num(v, f"{where}.volume.{k}")
    for i, m in enumerate(_list(c.get("polls", []), where + ".polls", 6)):
        check_poll_matchup(m, f"{where}.polls[{i}]")
    for key in ("has_polls", "polls_stale"):
        if key in c and not isinstance(c[key], bool):
            raise Bad(f"{where}.{key}: not true/false")
    for i, t in enumerate(_list(c.get("market_titles", []), where + ".market_titles", 4)):
        _str(t, f"{where}.market_titles[{i}]", 200)


def check_race(r, where):
    _dict(r, where)
    _str(r.get("id"), where + ".id", 80, allow_empty=False)
    _str(r.get("title"), where + ".title", 120, allow_empty=False)
    _str(r.get("place", ""), where + ".place", 60)
    _str(r.get("about", ""), where + ".about", 400)
    wiki = r.get("wiki_url", "")
    _str(wiki, where + ".wiki_url", 300)
    if wiki and not LINKS["wiki"].match(wiki):
        raise Bad(f"{where}.wiki_url: {wiki[:80]!r} is not a Wikipedia link")
    _day(r.get("next_date"), where + ".next_date")
    if not isinstance(r.get("auto"), bool):
        raise Bad(f"{where}.auto: not true/false")
    contests = _list(r.get("contests"), where + ".contests", 12)
    if not contests:
        raise Bad(f"{where}.contests: empty")
    for i, c in enumerate(contests):
        check_contest(c, f"{where}.contests[{i}]")


def check(raw: bytes) -> dict:
    """The parsed file, or Bad with the first problem found."""
    if len(raw) > MAX_BYTES:
        raise Bad(f"{len(raw)} bytes, over the {MAX_BYTES} limit")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise Bad("not UTF-8")
    if FORBIDDEN.search(text):
        raise Bad("names the account (or links to its Pages site)")
    try:
        doc = json.loads(text, parse_constant=lambda c: (_ for _ in ()).throw(Bad(f"{c} in the file")))
    except json.JSONDecodeError as e:
        raise Bad(f"not JSON ({e.msg} at line {e.lineno})")
    _dict(doc, "file")
    if doc.get("schema") != 1:
        raise Bad(f"schema {doc.get('schema')!r}, expected 1")
    _stamp(doc.get("generated_at"), "generated_at")
    _dict(doc.get("sources", {}), "sources")
    races = _list(doc.get("races"), "races", 100)
    specials = _list(doc.get("specials", []), "specials", 100)
    ids = set()
    for key, items in (("races", races), ("specials", specials)):
        for i, r in enumerate(items):
            check_race(r, f"{key}[{i}]")
            if r["id"] in ids:
                raise Bad(f"{key}[{i}].id: {r['id']!r} appears twice")
            ids.add(r["id"])
    return doc


def fetch(url: str = SRC) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "ezdubs-mirror/1.0", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(MAX_BYTES + 1)


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["--check"] and len(argv) == 2:
        with open(argv[1], "rb") as f:
            raw = f.read()
        try:
            doc = check(raw)
        except Bad as e:
            print(f"BAD: {e}")
            return 1
        print(f"ok: {len(doc['races'])} races, {len(doc.get('specials', []))} specials")
        return 0
    try:
        raw = fetch()
    except Exception as e:                       # the kind of failure only: the URL names the account
        print(f"ERROR: could not fetch upcoming.json ({type(e).__name__}); keeping the last copy.")
        return 1
    try:
        doc = check(raw)
    except Bad as e:
        print(f"ERROR: upcoming.json failed its check: {e}. Keeping the last copy.")
        return 1
    old = None
    try:
        with open(OUT, "rb") as f:
            old = f.read()
    except OSError:
        pass
    if old == raw:
        print("upcoming.json unchanged.")
        return 0
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "wb") as f:
        f.write(raw)
    os.replace(tmp, OUT)
    print(f"wrote upcoming.json: {len(doc['races'])} races, {len(doc.get('specials', []))} specials, "
          f"generated {doc['generated_at']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
