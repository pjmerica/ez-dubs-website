"""Offline tests for scripts/pull_pred_arbs.py's failure handling.

The puller runs hourly and its output is committed straight to the
live site, so the case that matters most is upstream being down: it must leave
the last good arbs.json in place rather than publish an empty one. No network:
requests.get is replaced for every test.

Run: py scripts/test_pull_pred_arbs.py
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pull_pred_arbs as p  # noqa: E402
import requests  # noqa: E402


class _Resp:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


def _ok(updated_at="2026-10-14T00:00:00+00:00"):
    return _Resp("const ARB = " + json.dumps({"updated_at": updated_at, "races": []}) + ";")


def _down(*_a, **_k):
    raise requests.ConnectionError("simulated outage")


class PullerFailureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name) / "arbs.json"
        self.good = '{"generated_at": "earlier", "sources": [], "arbs": [{"x": 1}]}\n'
        self.out.write_text(self.good, encoding="utf-8")
        self.patches = [mock.patch.object(p, "OUTPUT_PATH", self.out),
                        mock.patch.object(p, "DASHBOARD_DIR", Path(self.tmp.name)),
                        mock.patch.object(p, "REPO_ROOT", Path(self.tmp.name))]
        for x in self.patches:
            x.start()

    def tearDown(self):
        for x in self.patches:
            x.stop()
        self.tmp.cleanup()

    def test_all_sources_down_keeps_last_good_file(self):
        with mock.patch.object(p.requests, "get", _down):
            self.assertEqual(p.main(), 1)
        self.assertEqual(self.out.read_text(encoding="utf-8"), self.good)

    def test_one_source_down_still_writes_and_flags_it(self):
        # One source since 2026-12-27; two stand-ins keep this case covered.
        two = [{"id": "a", "name": "A", "url": "https://example.test/a.js"},
               {"id": "b", "name": "B", "url": "https://example.test/b.js"}]
        calls = iter([_ok(), None])

        def get(*_a, **_k):
            r = next(calls)
            if r is None:
                _down()
            return r

        with mock.patch.object(p.requests, "get", get), mock.patch.object(p, "SOURCES", two):
            self.assertEqual(p.main(), 0)
        d = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual([s["ok"] for s in d["sources"]], [True, False])
        self.assertIn("error", d["sources"][1])

    def test_sources_up_with_no_arbs_writes_empty_list(self):
        # An honest "no arbs right now" is not an outage and should publish.
        with mock.patch.object(p.requests, "get", lambda *a, **k: _ok()):
            self.assertEqual(p.main(), 0)
        self.assertEqual(json.loads(self.out.read_text(encoding="utf-8"))["arbs"], [])

    def test_a_second_pull_of_the_same_data_leaves_the_file_alone(self):
        # Only generated_at would differ, and that alone made every run commit.
        with mock.patch.object(p.requests, "get", lambda *a, **k: _ok()):
            self.assertEqual(p.main(), 0)
            first = self.out.read_text(encoding="utf-8")
            later = p.datetime(2030, 1, 1, tzinfo=p.timezone.utc)
            with mock.patch.object(p, "datetime") as dt:
                dt.now.return_value = later
                self.assertEqual(p.main(), 0)
        self.assertEqual(self.out.read_text(encoding="utf-8"), first)


class SingleSourceEdgeTests(unittest.TestCase):
    """pred-arbitrage is the only source since 2026-12-27, so its odd answers
    decide alone whether the live file is replaced."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name) / "arbs.json"
        self.good = '{"generated_at": "earlier", "sources": [], "arbs": [{"x": 1}]}\n'
        self.out.write_text(self.good, encoding="utf-8")
        self.patches = [mock.patch.object(p, "OUTPUT_PATH", self.out),
                        mock.patch.object(p, "DASHBOARD_DIR", Path(self.tmp.name)),
                        mock.patch.object(p, "REPO_ROOT", Path(self.tmp.name))]
        for x in self.patches:
            x.start()

    def tearDown(self):
        for x in self.patches:
            x.stop()
        self.tmp.cleanup()

    def _run(self, text):
        with mock.patch.object(p.requests, "get", lambda *a, **k: _Resp(text)):
            return p.main()

    def test_garbage_answers_keep_the_last_good_file(self):
        # HTTP 200 with an error page, truncated JS, the wrong shape, nothing
        for text in ["<html>502 Bad Gateway</html>", "const ARB = {\"races\": [", "",
                     "const ARB = [1, 2, 3];", "const ARB = null;"]:
            with self.subTest(text=text[:30]):
                self.assertEqual(self._run(text), 1)
                self.assertEqual(self.out.read_text(encoding="utf-8"), self.good)

    def test_races_that_are_not_rows_are_skipped_not_fatal(self):
        text = "const ARB = " + json.dumps({"updated_at": "2026-12-27T00:00:00+00:00",
                                           "races": [None, 7, "x", {}, {"arb_type": "guaranteed"},
                                                     {"arb_type": "guaranteed", "platform_a": "kalshi",
                                                      "platform_b": "polymarket", "url_a": 5, "url_b": ["x"],
                                                      "implied_prob_a": 0.5, "implied_prob_b": 0.4}]}) + ";"
        self.assertEqual(self._run(text), 0)
        self.assertEqual(json.loads(self.out.read_text(encoding="utf-8"))["arbs"], [])

    def test_a_row_that_throws_is_skipped_and_the_rest_kept(self):
        # Found by fuzzing (2026-12-27): a question that is a number threw in
        # the window check and, before the per-row guard, failed the whole run.
        good = {"arb_type": "guaranteed", "platform_a": "kalshi", "platform_b": "polymarket",
                "url_a": "https://kalshi.com/markets/x/y", "url_b": "https://polymarket.com/event/z",
                "implied_prob_a": 0.5, "implied_prob_b": 0.45, "guaranteed_return_pct": 3.2,
                "question_a": "Q?", "question_b": "Q?", "settle_date": "2027-03-01", "yes_leg": "a",
                "ask_yes_a": 0.5, "ask_no_a": 0.5, "ask_yes_b": 0.46, "ask_no_b": 0.55}
        text = "const ARB = " + json.dumps({"updated_at": "2026-12-27T00:00:00+00:00",
                                           "races": [dict(good, question_a=7), good]}) + ";"
        self.assertEqual(self._run(text), 0)
        self.assertEqual(len(json.loads(self.out.read_text(encoding="utf-8"))["arbs"]), 1)

    def test_a_corrupt_or_missing_file_on_disk_is_replaced(self):
        for before in ["{not json", "[]", None]:
            with self.subTest(before=before):
                if before is None:
                    self.out.unlink(missing_ok=True)
                else:
                    self.out.write_text(before, encoding="utf-8")
                with mock.patch.object(p.requests, "get", lambda *a, **k: _ok()):
                    self.assertEqual(p.main(), 0)
                self.assertEqual(json.loads(self.out.read_text(encoding="utf-8"))["arbs"], [])

    def test_a_new_scan_time_alone_is_a_change(self):
        # same arbs, newer upstream scan: "Prices as of" must move, so write
        with mock.patch.object(p.requests, "get", lambda *a, **k: _ok("2026-12-27T01:00:00+00:00")):
            p.main()
        with mock.patch.object(p.requests, "get", lambda *a, **k: _ok("2026-12-27T02:00:00+00:00")):
            p.main()
        d = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual(d["sources"][0]["updated_at"], "2026-12-27T02:00:00+00:00")


class DerivedFieldTests(unittest.TestCase):
    def test_days_until(self):
        from datetime import date
        self.assertEqual(p._days_until("2026-10-28", today=date(2026, 10, 14)), 14.0)
        self.assertIsNone(p._days_until("", today=date(2026, 10, 14)))
        self.assertIsNone(p._days_until("not a date"))

    def test_annualize_compounds(self):
        # 1% over half a year is about 2.01% a year, not 2%.
        self.assertAlmostEqual(p._annualize(1.0, 182.5), 2.01, places=2)

    def test_annualize_blank_under_a_week(self):
        self.assertIsNone(p._annualize(1.0, 3))
        self.assertIsNone(p._annualize(None, 100))

    def test_normalize_carries_asks_and_direction(self):
        row = {"arb_type": "guaranteed", "platform_a": "kalshi", "platform_b": "polymarket",
               "url_a": "https://k", "url_b": "https://p", "implied_prob_a": 0.59,
               "implied_prob_b": 0.595, "guaranteed_return_pct": 2.0, "yes_leg": "a",
               "fillable_ask_a": 0.64, "fillable_no_ask_a": 0.37,
               "fillable_ask_b": 0.67, "fillable_no_ask_b": 0.32, "settle_date": ""}
        n = p._normalize_race(row, "pred-arbitrage")
        self.assertEqual((n["yes_leg"], n["ask_yes_a"], n["ask_no_b"]), ("a", 0.64, 0.32))
        self.assertIsNone(n["annualized_return_pct"])
        self.assertFalse(n["one_way"])

    def test_one_way_only_when_upstream_names_this_leg(self):
        # Nested ranges: upstream prices only YES on the wider one and says
        # which leg that is; the card explains the $1-or-$2 payout.
        row = {"arb_type": "guaranteed", "platform_a": "kalshi", "platform_b": "polymarket",
               "url_a": "https://k", "url_b": "https://p", "implied_prob_a": 0.3,
               "implied_prob_b": 0.35, "guaranteed_return_pct": 2.0, "yes_leg": "a",
               "fillable_ask_a": 0.30, "fillable_no_ask_b": 0.66, "settle_date": ""}
        self.assertTrue(p._normalize_race({**row, "bucket_yes_leg": "a"}, "pred-arbitrage")["one_way"])
        self.assertFalse(p._normalize_race({**row, "bucket_yes_leg": "b"}, "pred-arbitrage")["one_way"])
        self.assertFalse(p._normalize_race({**row, "yes_leg": None, "bucket_yes_leg": "a"}, "pred-arbitrage")["one_way"])

    def test_upstream_annualized_is_not_trusted(self):
        # Upstream sent 584.61 (simple interest) for a 6-day basket; the site
        # leaves anything under a week blank and compounds the rest itself.
        row = dict(_ROW, days_to_settle=6, annualized_return_pct=584.61)
        self.assertIsNone(p._normalize_race(row, "pred-arbitrage")["annualized_return_pct"])
        row = dict(_ROW, days_to_settle=182.5, annualized_return_pct=999)
        self.assertAlmostEqual(p._normalize_race(row, "pred-arbitrage")["annualized_return_pct"], 4.04, places=2)


# A normal row; tests override what they need.
_ROW = {"arb_type": "guaranteed", "platform_a": "kalshi", "platform_b": "polymarket",
        "url_a": "https://kalshi.com/markets/kxfoo", "url_b": "https://polymarket.com/event/foo",
        "implied_prob_a": 0.5, "implied_prob_b": 0.5, "guaranteed_return_pct": 2.0,
        "question_a": "Will it happen?", "question_b": "Will it happen?", "settle_date": ""}


class MismatchedMarketTests(unittest.TestCase):
    """Pairs that look like arbs but pay out on different events (2026-12-26)."""

    def test_the_pardon_pairs_are_dropped(self):
        # The six top rows on 2026-12-26, word for word.
        row = dict(_ROW,
                   url_a="https://kalshi.com/markets/kxtrumppardon/kxtrumppardon-27dec31",
                   url_b="https://polymarket.com/event/who-will-trump-pardon-before-2027/will-trump-pardon-elon-musk",
                   question_a="Who will Trump pardon in 2027? \u2014 Elon Musk",
                   question_b="Will Trump pardon Elon Musk before 2027?")
        self.assertIsNone(p._normalize_race(row, "pred-arbitrage"))

    def test_window_check_alone_catches_them(self):
        from datetime import date
        d = date(2026, 12, 26)
        self.assertTrue(p._windows_differ("Who will Trump pardon in 2027?", "Pardon X before 2027?", d))
        self.assertTrue(p._windows_differ("X before 2027?", "X by the end of 2027?", d))
        self.assertTrue(p._windows_differ("X in 2027?", "X by end of 2027?", d))
        # Same window, worded differently, asked in 2026.
        self.assertFalse(p._windows_differ("X in 2026?", "X before 2027?", d))
        self.assertFalse(p._windows_differ("X before the end of 2026?", "X before 2027?", d))
        # No window on one side, or a year that is only part of a name.
        self.assertFalse(p._windows_differ("Who wins the Michigan primary in 2028?",
                                           "Michigan Republican Primary Winner 2028", d))
        self.assertFalse(p._windows_differ("Will it happen?", "Will it happen before 2027?", d))
        self.assertFalse(p._windows_differ("Who wins in 2028 election?", "Who wins before 2029?", d))

    def test_exclusions_match_by_prefix_either_order_any_case(self):
        a = "https://KALSHI.com/markets/kxtrumppardon/kxtrumppardon-28dec31"
        b = "https://polymarket.com/event/who-will-trump-pardon-before-2027/x"
        self.assertTrue(p._excluded_pair(a, b))
        self.assertTrue(p._excluded_pair(b, a))
        self.assertFalse(p._excluded_pair("https://kalshi.com/markets/kxother", b))

    def test_a_normal_row_survives(self):
        self.assertIsNotNone(p._normalize_race(dict(_ROW), "pred-arbitrage"))


class WomensMatchTests(unittest.TestCase):
    """A women's game is not the men's game with the same club names (2026-12-27)."""

    def test_the_three_past_mismatches_are_dropped(self):
        cases = [
            ("https://kalshi.com/markets/kxaleaguewbtts/kxaleaguewbtts-26dec27adlccm",
             "Adelaide United vs Central Coast Mariners: BTTS",
             "https://polymarket.com/event/aus-ade-ccm-2026-12-27-more-markets/aus-ade-ccm-2026-12-27-btts",
             "Adelaide United FC vs. Central Coast Mariners FC: Both Teams to Score"),
            ("https://kalshi.com/markets/kxeplbtts/kxeplbtts-26nov08munavl",
             "Manchester United vs Aston Villa: BTTS",
             "https://polymarket.com/event/wsl-avl-mnu-2026-11-08-more-markets/wsl-avl-mnu-2026-11-08-btts",
             "Aston Villa WFC vs. Manchester United WFC: Both Teams to Score"),
            ("https://kalshi.com/markets/kxligafgame/kxligafgame-26oct17athval",
             "Athletic vs Valencia: Tie",
             "https://polymarket.com/event/lal-val-bil-2026-10-17/lal-val-bil-2026-10-17-draw",
             "Will Valencia CF vs. Athletic Club end in a draw?"),
        ]
        for ua, qa, ub, qb in cases:
            self.assertTrue(p._gender_differs(ua, qa, ub, qb), ua)
            self.assertTrue(p._gender_differs(ub, qb, ua, qa), ua)

    def test_same_competition_is_kept(self):
        self.assertFalse(p._gender_differs(
            "https://kalshi.com/markets/kxaleaguebtts/kxaleaguebtts-26dec27aduccm", "Adelaide vs CCM: BTTS",
            "https://polymarket.com/event/aus-ade-ccm-2026-12-27-btts", "Adelaide United FC vs. CCM FC: BTTS"))
        self.assertFalse(p._gender_differs(
            "https://kalshi.com/markets/kxwslgame/kxwslgame-x", "Arsenal vs Chelsea",
            "https://polymarket.com/event/wsl-ars-che", "Arsenal WFC vs. Chelsea FC Women"))
        # A men's A-League winner series must not read as women's.
        self.assertFalse(p._womens("https://kalshi.com/markets/kxaleaguewinner/x", "A-League winner"))

    def test_greek_pm_pair_is_excluded(self):
        self.assertTrue(p._excluded_pair(
            "https://kalshi.com/markets/kxgreekpm/kxgreekpm-27jul25",
            "https://polymarket.com/event/next-prime-minister-of-greece-20260714160853421/will-nikos-dendias-be-the-next-prime-minister-of-greece"))


class FeeRateTests(unittest.TestCase):
    """Polymarket's per-market rate, solved from upstream's return (2026-12-27)."""

    def test_rates_from_todays_cards(self):
        # (Kalshi price, Polymarket price, card return, the market's live rate)
        for pk, pp, ret, want in [(0.69, 0.26, 2.15, 0.05), (0.08, 0.888, 1.74, 0.05),
                                  (0.12, 0.81, 6.03, 0.01), (0.047, 0.93, 1.45, 0.01),
                                  (0.01, 0.968, 1.51, 0.05)]:
            self.assertEqual(p._fee_rates("kalshi", "polymarket", pk, pp, ret), (0.07, want))
            self.assertEqual(p._fee_rates("polymarket", "kalshi", pp, pk, ret), (want, 0.07))

    def test_unknown_near_a_price_of_zero(self):
        # At 0.5c the rounding of the return could hide any rate from 0 to 0.03.
        self.assertEqual(p._fee_rates("kalshi", "polymarket", 0.93, 0.005, 5.92), (0.07, None))

    def test_missing_inputs(self):
        self.assertEqual(p._fee_rates("kalshi", "polymarket", None, 0.5, 2.0), (None, None))
        self.assertEqual(p._fee_rates("kalshi", "predictit", 0.4, 0.5, 2.0), (0.07, None))


class PublishedErrorTests(unittest.TestCase):
    """arbs.json is served on the live site: an error must not carry the upstream URL."""

    def test_http_error_keeps_only_the_status(self):
        resp = mock.Mock(status_code=404)
        e = requests.HTTPError("404 Client Error: Not Found for url: https://someone.github.io/x/arb_data.js",
                               response=resp)
        self.assertEqual(p._public_error(e), "HTTP 404")

    def test_other_errors_are_generic(self):
        self.assertEqual(p._public_error(requests.ConnectionError("https://someone.github.io")), "could not connect")
        self.assertEqual(p._public_error(requests.Timeout("https://someone.github.io")), "timed out")
        self.assertEqual(p._public_error(json.JSONDecodeError("bad", "doc", 0)), "unreadable data")
        self.assertNotIn("github", p._public_error(RuntimeError("https://someone.github.io")))


if __name__ == "__main__":
    unittest.main(verbosity=2)
