/**
 * The nav and footer are copy-pasted into all 8 pages. Check they agree and that
 * every link resolves.
 *
 * This matters because there is no template and no build step: the shared chrome
 * exists as eight independent copies, so a link can rot or a menu item can go
 * missing on one page while the other seven stay correct, and nothing would
 * notice. ~39 KB of the site is duplicated CSS for the same reason.
 *
 * Deliberately a static check. The DOM-level version of this kept failing on
 * headless Chrome flakiness, and the properties worth asserting -- same links
 * everywhere, every target exists, relative depth correct -- are all visible in
 * the markup. A browser adds no information here.
 */
const fs = require("fs");
const path = require("path");

const ROOT = process.env.EZ_REPO || process.cwd();

let pass = 0;
const fails = [];
const check = (label, cond, detail) => {
  if (cond) { pass++; }
  else { fails.push(label); console.log("  FAIL  " + label + (detail ? "\n        " + detail : "")); }
};

function pages() {
  const out = [];
  for (const f of ["index.html", "contact.html"]) {
    if (fs.existsSync(path.join(ROOT, f))) out.push([f.replace(".html", ""), f]);
  }
  const dash = path.join(ROOT, "dashboards");
  if (fs.existsSync(dash)) {
    for (const e of fs.readdirSync(dash, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(dash, e.name, "index.html"))) {
        out.push([e.name, "dashboards/" + e.name + "/index.html"]);
      }
    }
  }
  return out;
}

// Pull the <nav class="site-nav"> ... </nav> block out of a page.
function navOf(html) {
  const m = html.match(/<nav[^>]*class="[^"]*site-nav[^"]*"[\s\S]*?<\/nav>/i);
  return m ? m[0] : null;
}

const PAGES = pages();
check("found the site's pages", PAGES.length >= 6, String(PAGES.length));

const linkSets = new Map();
let broken = 0;
// label -> { target file -> pages linking there }. One label must lead to one
// page from everywhere (2026-12-26): six pages linked "Arb Calculator" to
// "./", copied from the calculator's own nav, so it reloaded the page you
// were on. Every such link resolved, so the check above could not see it.
const targetsByLabel = new Map();

for (const [name, rel] of PAGES) {
  const abs = path.join(ROOT, rel);
  const html = fs.readFileSync(abs, "utf8");
  const nav = navOf(html);
  check(`${name}: has a site-nav block`, !!nav);
  if (!nav) continue;

  const links = [...nav.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({
      href: m[1],
      text: m[2].replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/gi, " ")
                .replace(/\s+/g, " ").trim(),
    }));
  check(`${name}: nav has links`, links.length > 0, String(links.length));
  linkSets.set(name, links);

  // Every internal link must resolve on disk, from THIS page's directory.
  const base = path.dirname(abs);
  for (const l of links) {
    if (/^(https?:|mailto:|tel:|#)/i.test(l.href)) continue;
    const target = l.href.split("?")[0].split("#")[0];
    if (!target) continue;
    let cand = target.startsWith("/")
      ? path.join(ROOT, target.slice(1))
      : path.join(base, target);
    cand = path.normalize(cand);
    if (target.endsWith("/") || (fs.existsSync(cand) && fs.statSync(cand).isDirectory())) {
      cand = path.join(cand, "index.html");
    }
    const ok = fs.existsSync(cand);
    if (!ok) broken++;
    if (ok && l.text) {
      const t = path.relative(ROOT, cand).replace(/\\/g, "/");
      if (!targetsByLabel.has(l.text)) targetsByLabel.set(l.text, new Map());
      const m = targetsByLabel.get(l.text);
      if (!m.has(t)) m.set(t, []);
      m.get(t).push(name);
    }
    check(`${name}: nav link "${l.text || l.href}" resolves`, ok,
          `${l.href} -> ${path.relative(ROOT, cand).replace(/\\/g, "/")} (missing)`);
  }

  // Every decorative caret must be hidden from assistive tech. These were
  // marked on 2026-10-10 and silently stripped the next day by the port script,
  // which rewrites the donor page before lifting the nav from it -- 24 carets
  // across 8 pages went from marked to bare, and nothing caught it. The caret
  // sits beside a text label that is itself the control, so an unmarked one makes
  // a screen reader announce a meaningless glyph.
  const carets = [...nav.matchAll(/<span class="caret"[^>]*>/g)].map((m) => m[0]);
  const bare = carets.filter((t) => !/aria-hidden/.test(t));
  check(`${name}: all ${carets.length} nav caret(s) are aria-hidden`,
        carets.length > 0 && bare.length === 0,
        bare.length ? `${bare.length} unmarked: ${bare.slice(0, 2).join(" ")}` : "no carets found");

  // The phone-width menu must be reachable without a pointer. Until 2026-10-19
  // its checkbox was display:none -- out of the tab order -- and its name sat on
  // the <label> (invalid there, so ignored), so keyboard and screen-reader users
  // on a phone had no way to open the menu and no name for it.
  const toggle = (nav.match(/<input[^>]*id="nav-toggle"[^>]*>/) || [""])[0];
  check(`${name}: menu toggle is named on the checkbox`,
        /aria-label="[^"]+"/.test(toggle), toggle || "no #nav-toggle input");
  // The nav CSS moved to the shared assets/site.css on 2026-10-19, so read the
  // page's inline styles plus whatever site.css it links.
  const linked = [...html.matchAll(/<link rel="stylesheet" href="([^"]*assets\/site\.css)[^"]*">/g)]
    .map((m) => path.join(path.dirname(abs), m[1]))
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const css = html + "\n" + linked;
  check(`${name}: menu toggle is focusable at phone widths`,
        /@media \(max-width: \d+px\) \{[\s\S]*?\.site-nav \.nav-toggle \{[^}]*display: block/.test(css) &&
        /\.nav-toggle:focus-visible ~ \.nav-toggle-label/.test(css));
  // The open menu is taller than most phone screens and the nav is sticky, so
  // without a height cap and its own scroll the last entries sat below the
  // screen and could not be reached (measured 2026-11-13: four of them on a
  // 390x664 view). Adding a menu entry makes this matter more, not less.
  check(`${name}: open phone menu is capped to the screen and scrolls`,
        /@media \(max-width: \d+px\) \{[\s\S]*?\.site-nav \{[^}]*max-height: 100dvh[^}]*overflow-y: auto/.test(css));

  // assets/nav.js (2026-12-26) gives the nav its menu button, aria-expanded,
  // Escape and the folding phone menu. It is loaded from inside the nav so the
  // NFL port and the politics build, which copy the nav from the calculator,
  // carry it; a page whose nav lacks it silently falls back to the CSS-only
  // menu.
  const navJs = (nav.match(/<script src="([^"?]*assets\/nav\.js)[^"]*" defer><\/script>/) || [])[1];
  check(`${name}: nav loads assets/nav.js`, !!navJs &&
        fs.existsSync(path.join(path.dirname(abs), navJs)), navJs || "no nav.js script in the nav");
  check(`${name}: site.css can hold a menu shut for nav.js`,
        /\.site-nav \.nav-dd\.dd-closed > \.nav-dd-menu[\s\S]*?display: none !important/.test(css));

  // External links in the nav should not leak the referrer or opener.
  for (const m of nav.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)) {
    const tag = m[0];
    const relAttr = (tag.match(/\brel="([^"]*)"/i) || [, ""])[1];
    check(`${name}: target=_blank link sets rel=noopener`,
          /noopener|noreferrer/i.test(relAttr), tag.slice(0, 90));
  }
}

// The link TEXT should be the same set on every page, or the nav has drifted.
const sigs = new Map();
for (const [p, links] of linkSets) {
  const sig = links.map((l) => l.text).filter(Boolean).sort().join(" | ");
  if (!sigs.has(sig)) sigs.set(sig, []);
  sigs.get(sig).push(p);
}
check("the nav offers the same items on every page", sigs.size === 1,
      sigs.size > 1
        ? [...sigs].map(([s, ps]) => `${ps.join(", ")}:\n          ${s.slice(0, 160)}`).join("\n        ")
        : "");

for (const [label, targets] of targetsByLabel) {
  check(`nav item "${label}" leads to one page from every page`, targets.size === 1,
        [...targets].map(([t, ps]) => `${t} from ${ps.join(", ")}`).join("\n        "));
}

// The 404 page lists the site's pages; it had fallen to 6 of 12 (2026-12-26).
// sitemap.xml is the list of record.
const sitemap = path.join(ROOT, "sitemap.xml"), notFound = path.join(ROOT, "404.html");
if (fs.existsSync(sitemap) && fs.existsSync(notFound)) {
  const nf = fs.readFileSync(notFound, "utf8");
  for (const m of fs.readFileSync(sitemap, "utf8").matchAll(/<loc>https?:\/\/[^/]+(\/[^<]*)<\/loc>/g)) {
    check(`404 page links ${m[1]}`, nf.includes(`href="${m[1]}"`));
  }
}

console.log(`\n${PAGES.length} page(s) checked, ${broken} broken nav link(s)`);
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
