/* Verify the NFL Redraft/In-Season pages and the nav they added.
 *
 * Run from this repo's root:
 *     npm install --no-save jsdom
 *     node scripts/verify_nfl_pages.test.js
 *
 * Checks, in order:
 *
 *   1. Every HTML page carries the same two-level NFL nav, the .nav-dd-sub CSS
 *      it needs, and balanced <div>s. The nav is copy-pasted per page here, so
 *      editing one page by hand is how the eight drift apart -- and an orphaned
 *      </div> is exactly how the first version of the nav rewrite broke.
 *   2. Each NFL page shows ONE view and has no tab strip. The nav switches
 *      between them; a strip beside it would be a second control for one job.
 *   3. There is exactly ONE app.js, in dashboards/nfl-shared/. Both NFL pages
 *      load it; giving each its own copy is the mistake this guards against.
 *   4. Both pages run -- right tab, data fetched with no 404s, Sleeper sign-in
 *      against the live API.
 *
 * Needs a network connection and takes about 30s. See dashboards/NFL_REDRAFT.md.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { JSDOM } = require("jsdom");

const REPO = process.env.EZ_REPO || process.cwd();
let pass = 0, fail = 0, skipped = 0;
const check = (l, c, d) => {
  if (c) { pass++; console.log("  ok    " + l); }
  else { fail++; console.log("  FAIL  " + l + (d ? "   -> " + d : "")); }
};

// ---- nav structure, on every page ------------------------------------------
console.log("=== nav: NFL > Best Ball / Redraft, on every page ===");
const htmlPages = [
  "index.html", "contact.html",
  "dashboards/arb-calculator/index.html",
  "dashboards/best-ball-history/index.html",
  "dashboards/best-ball-prices/index.html",
  "dashboards/prediction-arbitrage/index.html",
  "dashboards/nfl-start-sit/index.html",
  "dashboards/nfl-rooting/index.html",
  "dashboards/nfl-book-spread/index.html",
  "dashboards/nfl-projections/index.html",
];
for (const rel of htmlPages) {
  const f = path.join(REPO, rel);
  if (!fs.existsSync(f)) { check(rel + " exists", false); continue; }
  const raw = fs.readFileSync(f, "utf8");
  const dom = new JSDOM(raw);
  const d = dom.window.document;
  const nav = d.querySelector("nav.site-nav");
  if (!nav) { check(rel + " has a nav", false); continue; }

  const btns = [...nav.querySelectorAll(".nav-dd-btn")].map((b) => b.textContent.trim());
  const subs = [...nav.querySelectorAll(".nav-dd-sub-btn")].map((b) => b.textContent.trim());
  const links = [...nav.querySelectorAll(".nav-dd-sub-menu a")].map((a) => a.textContent.trim());
  const ok =
    btns.some((b) => b.startsWith("NFL")) &&
    !btns.some((b) => /Best Ball \(NFL\)/.test(b)) &&
    subs.some((x) => x.startsWith("Best Ball")) &&
    subs.some((x) => x.startsWith("Redraft/In-Season")) &&
    ["Price Differences", "History Risers/Fallers", "Start/Sit", "Root For/Against"]
      .every((x) => links.includes(x));
  check(rel, ok, "top: " + btns.join("/") + "  sub: " + subs.join("/"));
  // The submenu needs its CSS on the page: inline, or since 2026-10-19 from the
  // shared assets/site.css the page links (verify_shared_css checks the link).
  const sharedCss = (raw.match(/<link rel="stylesheet" href="([^"]*assets\/site\.css)[^"]*">/) || [])[1];
  const sharedFile = sharedCss && path.join(path.dirname(f), sharedCss);
  const css = raw + (sharedFile && fs.existsSync(sharedFile) ? fs.readFileSync(sharedFile, "utf8") : "");
  check("  " + rel + " carries the submenu CSS",
    css.includes(".nav-dd-sub-menu"));
  // An orphaned </div> is how the first nav rewrite broke: its regex ended in a
  // fixed number of closers and the nested markup has one more.
  const opens = (raw.match(/<div[ >]/g) || []).length;
  const closes = (raw.match(/<\/div>/g) || []).length;
  check("  " + rel + " divs balance", opens === closes,
    opens + " open / " + closes + " close");
}

// Each NFL page shows ONE view and has no tab strip -- the nav switches them.
console.log("");
console.log("=== one view per page, no tab strip ===");
for (const [slug, view] of [["nfl-start-sit", "sleeper"], ["nfl-rooting", "rooting"],
                            ["nfl-book-spread", "spread"], ["nfl-projections", "proj"]]) {
  const raw = fs.readFileSync(
    path.join(REPO, "dashboards", slug, "index.html"), "utf8");
  check(slug + " has no tab strip", !raw.includes('id="view-tabs"'));
  const views = [...raw.matchAll(/id="(sitstart|sleeper|rooting|spread|proj)-view"/g)]
    .map((m) => m[1]);
  check(slug + " carries only the " + view + " view",
    views.length === 1 && views[0] === view, views.join(", ") || "(none)");
}

// A page must mark itself current, and only itself.
console.log("");
console.log("=== active state ===");
for (const [rel, want] of [
  ["dashboards/nfl-start-sit/index.html", "Start/Sit"],
  ["dashboards/nfl-rooting/index.html", "Root For/Against"],
  ["dashboards/nfl-book-spread/index.html", "Book Spread"],
  ["dashboards/nfl-projections/index.html", "Vegas Projections"],
  ["dashboards/best-ball-prices/index.html", "Price Differences"],
]) {
  const dom = new JSDOM(fs.readFileSync(path.join(REPO, rel), "utf8"));
  const act = [...dom.window.document.querySelectorAll("nav.site-nav a.active")]
    .map((a) => a.textContent.trim());
  check(rel + " marks only " + want, act.length === 1 && act[0] === want,
    act.join(", ") || "(none)");
}

// ---- one copy of the logic -------------------------------------------------
console.log("");
console.log("=== shared assets, not duplicated ===");
const appFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "_local") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === "app.js") appFiles.push(path.relative(REPO, p));
  }
})(REPO);
check("exactly one lineup app.js in the repo", appFiles.length === 1,
  appFiles.join(", "));
check("it lives in the shared directory",
  appFiles[0] && appFiles[0].includes("nfl-shared"), appFiles[0]);
// Data stored once, not twice.
check("only nfl-start-sit carries data/",
  fs.existsSync(path.join(REPO, "dashboards/nfl-start-sit/data/weekly.json")) &&
  !fs.existsSync(path.join(REPO, "dashboards/nfl-rooting/data")) &&
  !fs.existsSync(path.join(REPO, "dashboards/nfl-book-spread/data")) &&
  !fs.existsSync(path.join(REPO, "dashboards/nfl-projections/data")));

// Every NFL page carries the Content-Security-Policy. The port keeps only the
// <meta http-equiv> tags a page already has, so a NEW page starts without one:
// Book Spread went without from 2026-11-05 until 2026-11-17, and verify_csp
// (which checks that a policy does not break a page) could not notice.
console.log("");
console.log("=== every NFL page has a CSP ===");
for (const slug of ["nfl-start-sit", "nfl-rooting", "nfl-book-spread", "nfl-projections"]) {
  const raw = fs.readFileSync(path.join(REPO, "dashboards", slug, "index.html"), "utf8");
  check(slug + " has a Content-Security-Policy",
    /<meta http-equiv="Content-Security-Policy" content="default-src 'self';/.test(raw));
}

// ---- both pages actually run ----------------------------------------------
async function runPage(slug, expectView) {
  const dir = path.join(REPO, "dashboards", slug);
  const dom = new JSDOM(fs.readFileSync(path.join(dir, "index.html"), "utf8"), {
    runScripts: "outside-only",
    url: "https://ezdubsanalytics.com/dashboards/" + slug + "/",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const store = {};
  Object.defineProperty(window, "localStorage", { value: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  } });
  // The page's own inline <script> sets the config; jsdom with outside-only
  // will not run it, so apply it the way the browser would.
  const cfg = fs.readFileSync(path.join(dir, "index.html"), "utf8")
    .match(/window\.LINEUP_DEFAULT_VIEW = "(\w+)".*?window\.LINEUP_DATA_DIR = "([^"]+)"/);
  if (cfg) { window.LINEUP_DEFAULT_VIEW = cfg[1]; window.LINEUP_DATA_DIR = cfg[2]; }
  const missing = [];
  // Sleeper is a live third-party API. If it is down, slow or rate-limiting the
  // runner, that is not a bug in this page -- so record the reachability and let
  // the render assertion downgrade itself to a skip rather than going red.
  let sleeperOk = false, sleeperErr = "";
  window.fetch = async (u) => {
    const str = String(u);
    // api.sleeper.com too: sign-in reads live injury statuses from Sleeper's
    // weekly projections feed there (2026-12-09).
    if (str.includes("sleeper.app") || str.startsWith("https://api.sleeper.com/")) {
      try {
        const r = await fetch(str);
        let b = Buffer.from(await r.arrayBuffer());
        if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b);
        const t = b.toString("utf8");
        // Sleeper answers 200 with a literal "null" body for a user that does
        // not exist, so r.ok on its own is not evidence the call worked.
        if (!r.ok) sleeperErr = "HTTP " + r.status;
        else if (t.trim() === "null") sleeperErr = "200 but null body for " + str;
        else sleeperOk = true;
        return { ok: r.ok, status: r.status,
                 json: async () => { try { return JSON.parse(t); } catch (e) { return null; } } };
      } catch (e) { sleeperErr = String(e && e.message || e);
                     return { ok: false, status: 0, json: async () => null }; }
    }
    // Resolve relative to this page, as a browser would. The app requests a
    // RELATIVE path ("data/x.json" or "../nfl-start-sit/data/x.json"), so
    // resolve it against the page directory rather than string-matching.
    const want = str.split("?")[0];
    const cands = [path.resolve(dir, want)];
    if (/^https?:/.test(want)) cands.length = 0;
    for (const cand of cands) {
      if (fs.existsSync(cand)) {
        return { ok: true, status: 200,
                 json: async () => JSON.parse(fs.readFileSync(cand, "utf8")) };
      }
    }
    missing.push(str.split("?")[0]);
    return { ok: false, status: 404, json: async () => null };
  };
  const errors = [];
  window.addEventListener("error", (e) => errors.push(String(e.error || e.message)));
  window.eval(fs.readFileSync(path.join(REPO, "dashboards", "nfl-shared", "app.js"), "utf8"));
  await new Promise((r) => setTimeout(r, 1200));
  const $ = (id) => window.document.getElementById(id);

  console.log("");
  console.log("=== " + slug + " ===");
  check("config read from the page",
    window.LINEUP_DEFAULT_VIEW === expectView, window.LINEUP_DEFAULT_VIEW);
  const shown = ["sitstart", "sleeper", "rooting", "spread", "proj"]
    .filter((v) => $(v + "-view") && !$(v + "-view").classList.contains("hidden"));
  check("opens on the " + expectView + " tab",
    shown.length === 1 && shown[0] === expectView, shown.join(","));
  check("no 404s", missing.length === 0, [...new Set(missing)].join(", "));

  // Sign in and confirm the real thing renders.
  const uid = expectView === "rooting" ? "rooting-user" : "sleeper-user";
  const go = expectView === "rooting" ? "rooting-go" : "sleeper-go";
  // A public account that actually has current-season NFL leagues, which the
  // render assertion needs -- "Gamer1776" is the UI's placeholder and is not a
  // real account (Sleeper answers 200/null for it), so it would make this check
  // skip forever and verify nothing. Deliberately not the owner's own handle.
  // Override with SLEEPER_TEST_USER if this account ever goes private.
  $(uid).value = process.env.SLEEPER_TEST_USER || "commissioner";
  $(go).click();
  await new Promise((r) => setTimeout(r, 14000));
  const out = expectView === "rooting" ? $("rooting-output") : $("sleeper-output");
  const txt = out.textContent.replace(/\s+/g, " ").trim();
  if (!sleeperOk) {
    console.log("  SKIP  signed in and rendered (sleeper.app unreachable: " +
                (sleeperErr || "no successful response") + ")");
    skipped++;
  } else {
    // What a working sign-in draws (2026-12-26; it was "over 120 characters of
    // text", which an error message also passes). Start/Sit: the league chips
    // and a lineup with its slot badges. Rooting: the scoreboard verdict and
    // the two lists. In the off-season the account has no leagues or no
    // matchups, and the app says so in its own words; that passes too, named.
    const doc = window.document;
    const OFFSEASON = /has no \d{4} NFL leagues|owns no roster|No matchups found for this week/;
    let drawn, what;
    if (expectView === "rooting") {
      drawn = !!out.querySelector(".verdict") && out.querySelectorAll(".root-col").length === 2;
      what = "verdict + " + out.querySelectorAll(".root-col").length + " lists";
    } else {
      const chips = doc.querySelectorAll("#sleeper-league-chips .chip").length;
      const badges = out.querySelectorAll(".slot-badge").length;
      drawn = chips >= 1 && badges >= 5;
      what = chips + " league chips, " + badges + " slot badges";
    }
    if (!drawn && OFFSEASON.test(txt)) {
      console.log("  ok    signed in; the account has nothing to show this week: " + txt.slice(0, 70));
      pass++;
    } else {
      check("signed in and drew it (" + what + ")", drawn && !/Enter a Sleeper/.test(txt), txt.slice(0, 90));
    }
  }
  check("no console errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  return errors.length + missing.length;
}

// The two pages that need no sign-in: they render straight from the data
// files. Before 2026-11-17 Book Spread was never run here at all.
async function runOpenPage(slug, expectView, outId) {
  const dir = path.join(REPO, "dashboards", slug);
  const raw = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const dom = new JSDOM(raw, { runScripts: "outside-only", pretendToBeVisual: true,
    url: "https://ezdubsanalytics.com/dashboards/" + slug + "/" });
  const { window } = dom;
  Object.defineProperty(window, "localStorage", { value: { getItem: () => null, setItem() {}, removeItem() {} } });
  const cfg = raw.match(/window\.LINEUP_DEFAULT_VIEW = "(\w+)".*?window\.LINEUP_DATA_DIR = "([^"]+)"/);
  if (cfg) { window.LINEUP_DEFAULT_VIEW = cfg[1]; window.LINEUP_DATA_DIR = cfg[2]; }
  const missing = [];
  window.fetch = async (u) => {
    const want = String(u).split("?")[0];
    const f = path.resolve(dir, want);
    if (!/^https?:/.test(want) && fs.existsSync(f)) {
      return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(f, "utf8")) };
    }
    missing.push(want);
    return { ok: false, status: 404, json: async () => null };
  };
  const errors = [];
  window.addEventListener("error", (e) => errors.push(String(e.error || e.message)));
  window.eval(fs.readFileSync(path.join(REPO, "dashboards", "nfl-shared", "app.js"), "utf8"));
  await new Promise((r) => setTimeout(r, 1500));
  const $ = (id) => window.document.getElementById(id);
  console.log("");
  console.log("=== " + slug + " ===");
  check("config read from the page", window.LINEUP_DEFAULT_VIEW === expectView, window.LINEUP_DEFAULT_VIEW);
  check("its view is the one shown", $(expectView + "-view") && !$(expectView + "-view").classList.contains("hidden"));
  check("no 404s", missing.length === 0, [...new Set(missing)].join(", "));
  // A table, or one of the page's own honest-empty notices: midweek nothing is
  // posted, by Monday night every game has kicked off (Projections hides those
  // by default), early in the week only touchdown lines exist. Never "Loading".
  const out = $(outId);
  const txt = out ? out.textContent.replace(/\s+/g, " ").trim() : "";
  const rows = out ? out.querySelectorAll("tbody tr").length : 0;
  check("rendered from the data", rows > 0 ||
    /usually post by Thursday|Every game with a line has kicked off|only touchdown lines are posted/.test(txt),
    rows + " rows; " + txt.slice(0, 70));
  check("no console errors", errors.length === 0, errors.slice(0, 2).join(" | "));
}

(async () => {
  await runOpenPage("nfl-book-spread", "spread", "spread-output");
  await runOpenPage("nfl-projections", "proj", "proj-output");
  await runPage("nfl-start-sit", "sleeper");
  await runPage("nfl-rooting", "rooting");
  console.log("");
  console.log(pass + " passed, " + fail + " failed" +
              (skipped ? ", " + skipped + " skipped" : ""));
  if (skipped && !fail) {
    console.log("NOTE: a skip means sleeper.app could not be reached, so the " +
                "end-to-end render was never verified. Re-run when it is up.");
  }
  process.exit(fail ? 1 : 0);
})();
