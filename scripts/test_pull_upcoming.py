"""Offline tests for scripts/pull_upcoming.py (the Next Races mirror). 2026-12-27.

The mirror writes straight to the live site, so what matters is that a bad or missing upstream
file never replaces the last good one, and that nothing it lets through can put a foreign link,
a script or the account's name on the page. No network: fetch is replaced for every test.

Run: py scripts/test_pull_upcoming.py
"""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pull_upcoming as p  # noqa: E402

GOOD = {
    "schema": 1,
    "generated_at": "2026-12-28T00:52:29Z",
    "sources": {"kalshi": {"ok": True, "read": 9, "failed": 0}},
    "races": [{
        "id": "2027-ky-governor", "title": "Kentucky governor", "place": "Kentucky", "about": "Open seat.",
        "wiki_url": "https://en.wikipedia.org/wiki/2027_Kentucky_gubernatorial_election",
        "next_date": "2027-05-18", "auto": False,
        "contests": [{
            "id": "dem-primary", "label": "Democratic primary", "date": "2027-05-18", "until": "2027-05-18",
            "kind": "win",
            "outcomes": [{"name": "Rocky Adkins", "kalshi": 0.49, "polymarket": 0.495},
                         {"name": "Amy McGrath", "kalshi": 0.035, "polymarket": None}],
            "links": {"kalshi": "https://kalshi.com/markets/kxgovkynomd",
                      "polymarket": "https://polymarket.com/event/kentucky-governor-democratic-primary-winner-2027"},
            "as_of": {"kalshi": "2026-12-28T00:52:29Z", "polymarket": "2026-12-28T00:52:29Z"},
            "stale": {}, "volume": {"kalshi": 1596.21, "polymarket": 3830.21},
            "polls": [{"stage": "primary", "party": "DEM", "n": 1, "latest": "2026-11-16",
                       "average": [{"name": "Jacqueline Coleman", "party": "D", "pct": 29.0, "n": 1}],
                       "polls": [{"pollster": "Targoz Market Research", "end": "2026-11-16", "partisan": "R",
                                  "sample": 368, "population": "rv", "in_average": True,
                                  "results": [{"name": "Jacqueline Coleman", "pct": 29.0, "party": "D"}]}]}],
            "has_polls": True,
        }],
    }],
    "specials": [],
}


def raw(doc) -> bytes:
    return json.dumps(doc, indent=1).encode("utf-8")


def bad(mutate):
    d = copy.deepcopy(GOOD)
    mutate(d)
    return raw(d)


class CheckTests(unittest.TestCase):
    def test_good_file_passes(self):
        self.assertEqual(p.check(raw(GOOD))["races"][0]["id"], "2027-ky-governor")

    def test_empty_lists_pass(self):
        p.check(raw({"schema": 1, "generated_at": "2026-12-28T00:00:00Z", "races": [], "specials": []}))

    def test_rejections(self):
        c0 = lambda d: d["races"][0]["contests"][0]          # noqa: E731
        cases = {
            "not JSON": b"<html>oops</html>",
            "null": b"null",
            "a list": b"[]",
            "NaN": raw(GOOD).replace(b"0.49,", b"NaN,"),
            "Infinity": raw(GOOD).replace(b"0.49,", b"Infinity,"),
            "not UTF-8": b"\xff\xfe" + raw(GOOD),
            "too big": b" " * (p.MAX_BYTES + 1),
            "schema 2": bad(lambda d: d.update(schema=2)),
            "no generated_at": bad(lambda d: d.pop("generated_at")),
            "bad generated_at": bad(lambda d: d.update(generated_at="yesterday")),
            "races not a list": bad(lambda d: d.update(races={"a": 1})),
            "too many races": bad(lambda d: d.update(races=[copy.deepcopy(d["races"][0]) for _ in range(101)])),
            "duplicate ids": bad(lambda d: d["races"].append(copy.deepcopy(d["races"][0]))),
            "empty title": bad(lambda d: d["races"][0].update(title="  ")),
            "title not text": bad(lambda d: d["races"][0].update(title=5)),
            "long about": bad(lambda d: d["races"][0].update(about="x" * 401)),
            "no contests": bad(lambda d: d["races"][0].update(contests=[])),
            "auto missing": bad(lambda d: d["races"][0].pop("auto")),
            "wiki link elsewhere": bad(lambda d: d["races"][0].update(wiki_url="https://evil.example/wiki/x")),
            "wiki javascript": bad(lambda d: d["races"][0].update(wiki_url="javascript:alert(1)")),
            "price over 1": bad(lambda d: c0(d)["outcomes"][0].update(kalshi=1.2)),
            "negative price": bad(lambda d: c0(d)["outcomes"][0].update(polymarket=-0.01)),
            "price as text": bad(lambda d: c0(d)["outcomes"][0].update(kalshi="0.4")),
            "price true": bad(lambda d: c0(d)["outcomes"][0].update(kalshi=True)),
            "nameless outcome": bad(lambda d: c0(d)["outcomes"].append({"name": "", "kalshi": 0.1})),
            "outcome not object": bad(lambda d: c0(d)["outcomes"].append("Jane")),
            "kalshi link elsewhere": bad(lambda d: c0(d)["links"].update(kalshi="https://kalshi.com.evil.example/x")),
            "polymarket http": bad(lambda d: c0(d)["links"].update(polymarket="http://polymarket.com/event/x")),
            "link with quotes": bad(lambda d: c0(d)["links"].update(kalshi='https://kalshi.com/"onmouseover=x')),
            "unknown venue link": bad(lambda d: c0(d)["links"].update(predictit="https://www.predictit.org/x")),
            "bad kind": bad(lambda d: c0(d).update(kind="lottery")),
            "bad date": bad(lambda d: c0(d).update(date="2027-02-30")),
            "date as words": bad(lambda d: c0(d).update(date="May 18")),
            "stale not bool": bad(lambda d: c0(d).update(stale={"kalshi": "yes"})),
            "volume negative": bad(lambda d: c0(d).update(volume={"kalshi": -1})),
            "poll pct over 100": bad(lambda d: c0(d)["polls"][0]["average"][0].update(pct=140)),
            "poll n zero": bad(lambda d: c0(d)["polls"][0].update(n=0)),
            "poll bad end": bad(lambda d: c0(d)["polls"][0]["polls"][0].update(end="soon")),
            "has_polls text": bad(lambda d: c0(d).update(has_polls="true")),
            "names the account": bad(lambda d: d["races"][0].update(about="see pjmerica.github.io")),
            "names a Pages site": bad(lambda d: d["races"][0].update(about="https://someone.github.io/x")),
        }
        for name, data in cases.items():
            with self.subTest(name):
                with self.assertRaises(p.Bad):
                    p.check(data)

    def test_markup_in_text_is_allowed(self):
        # The page writes every string with textContent, so markup in a name is shown as text, not
        # run. The check does not need to refuse it (a candidate could be called anything).
        d = copy.deepcopy(GOOD)
        d["races"][0]["contests"][0]["outcomes"][0]["name"] = "<img src=x onerror=alert(1)>"
        p.check(raw(d))


class MainTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name) / "upcoming.json"
        self.patch = mock.patch.object(p, "OUT", str(self.out))
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.tmp.cleanup()

    def run_main(self, fetched):
        def fake_fetch(url=p.SRC):
            if isinstance(fetched, Exception):
                raise fetched
            return fetched
        with mock.patch.object(p, "fetch", fake_fetch), mock.patch("builtins.print") as pr:
            code = p.main([])
        return code, " ".join(str(c.args[0]) for c in pr.call_args_list)

    def test_writes_a_good_file(self):
        code, _ = self.run_main(raw(GOOD))
        self.assertEqual(code, 0)
        self.assertEqual(self.out.read_bytes(), raw(GOOD))

    def test_same_file_is_not_rewritten(self):
        self.out.write_bytes(raw(GOOD))
        before = self.out.stat().st_mtime_ns
        code, said = self.run_main(raw(GOOD))
        self.assertEqual((code, self.out.stat().st_mtime_ns), (0, before))
        self.assertIn("unchanged", said)

    def test_outage_keeps_the_last_file_and_hides_the_url(self):
        self.out.write_bytes(b"LAST GOOD")
        code, said = self.run_main(OSError("connection refused to https://pjmerica.github.io/x"))
        self.assertEqual(code, 1)
        self.assertEqual(self.out.read_bytes(), b"LAST GOOD")
        self.assertNotIn("pjmerica", said)

    def test_bad_file_keeps_the_last_file(self):
        self.out.write_bytes(b"LAST GOOD")
        for data in (b"", b"<html>", bad(lambda d: d.update(schema=3))):
            code, _ = self.run_main(data)
            self.assertEqual(code, 1)
            self.assertEqual(self.out.read_bytes(), b"LAST GOOD")

    def test_first_run_creates_the_folder(self):
        nested = Path(self.tmp.name) / "a" / "b" / "upcoming.json"
        with mock.patch.object(p, "OUT", str(nested)):
            code, _ = self.run_main(raw(GOOD))
        self.assertEqual(code, 0)
        self.assertTrue(nested.exists())

    def test_check_flag(self):
        f = Path(self.tmp.name) / "x.json"
        f.write_bytes(raw(GOOD))
        with mock.patch("builtins.print"):
            self.assertEqual(p.main(["--check", str(f)]), 0)
            f.write_bytes(b"{}")
            self.assertEqual(p.main(["--check", str(f)]), 1)


if __name__ == "__main__":
    unittest.main(verbosity=1)
