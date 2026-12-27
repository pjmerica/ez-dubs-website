/* The site nav's behaviour, shared by every page (2026-12-26).
 *
 * The nav is plain markup and CSS: menus open on hover and on focus, and the
 * phone menu is a hidden checkbox and its label. That works without this file,
 * and still does if it fails to load. What it could not do, and this adds:
 *
 *   - The phone menu is a real button. The checkbox was announced as "Menu,
 *     checkbox", and Enter did nothing (only Space toggles a checkbox). The
 *     checkbox stays, hidden, because the CSS opens the menu from :checked.
 *   - Every menu button says whether its menu is open (aria-expanded) and
 *     which menu it controls, and clicking it opens or closes the menu.
 *   - Escape closes the innermost open menu and puts focus back on its button;
 *     on a phone it closes the whole menu.
 *   - The link to the page you are on is marked aria-current="page".
 *   - On a phone each section folds (NFL, Politics, Prediction Markets, and
 *     NFL's two submenus), opening only the one holding the page you are on.
 *     Every section was always open, so the open menu was about 860px tall
 *     and the Best Ball and Redraft buttons did nothing when pressed.
 *   - Tabbing out of the open phone menu closes it; it used to stay open over
 *     the page while focus moved on underneath. So does a tap outside it or a
 *     scroll of the page (2026-12-27).
 *   - Desktop menus are opened by this file (the class dd-open), not by CSS
 *     hover alone (2026-12-27). A menu waits 300ms before closing when the
 *     pointer leaves, so a diagonal path to a submenu no longer shuts it; a
 *     submenu waits 200ms before giving way to a sibling the pointer crosses;
 *     opening one menu closes the others (a clicked menu used to stay open
 *     under the next one); a second click closes it; and focus alone does not
 *     open a menu (Tab passed through ~20 links, and the first Enter closed
 *     the menu focus had opened). Enter, Space or a click opens it.
 *   - A "Skip to content" link, first in the tab order.
 *
 * It is loaded from inside the nav markup, so the NFL port and the politics
 * build, which copy the nav from the calculator page, carry it to their pages.
 */
(function () {
  "use strict";
  var nav = document.querySelector(".site-nav");
  if (!nav || nav.getAttribute("data-nav-ready")) return;
  nav.setAttribute("data-nav-ready", "1");
  // Desktop menus follow dd-open from here on (assets/site.css).
  nav.classList.add("js-nav");

  // ── Skip to content ──────────────────────────────────────────────────────
  var main = document.querySelector("main");
  if (main && !document.querySelector(".skip-link")) {
    if (!main.id) main.id = "main";
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    var skip = document.createElement("a");
    skip.className = "skip-link";
    skip.href = "#" + main.id;
    skip.textContent = "Skip to content";
    nav.parentNode.insertBefore(skip, nav);
  }

  // The same breakpoint as the phone menu in assets/site.css.
  var phone = window.matchMedia("(max-width: 1180px)");

  var links = nav.querySelectorAll("a.active");
  for (var i = 0; i < links.length; i++) links[i].setAttribute("aria-current", "page");

  // ── The phone menu button ────────────────────────────────────────────────
  var box = nav.querySelector(".nav-toggle");
  var label = nav.querySelector(".nav-toggle-label");
  var tabs = nav.querySelector(".nav-tabs");
  var menuBtn = null;
  function syncMenu() {
    if (menuBtn) menuBtn.setAttribute("aria-expanded", box.checked ? "true" : "false");
  }
  function setMenu(open, focusButton) {
    if (!box) return;
    box.checked = open;
    syncMenu();
    if (focusButton && menuBtn) menuBtn.focus();
    refresh();
  }
  if (box && label && tabs) {
    if (!tabs.id) tabs.id = "site-nav-tabs";
    menuBtn = document.createElement("button");
    menuBtn.type = "button";
    // Same class as the label it replaces, so the CSS that draws and animates
    // the three bars (".nav-toggle:checked ~ .nav-toggle-label span") applies.
    menuBtn.className = "nav-toggle-label";
    menuBtn.setAttribute("aria-label", "Menu");
    menuBtn.setAttribute("aria-controls", tabs.id);
    menuBtn.innerHTML = "<span></span><span></span><span></span>";
    label.parentNode.replaceChild(menuBtn, label);
    box.tabIndex = -1;
    box.disabled = true;
    box.setAttribute("aria-hidden", "true");
    syncMenu();
    menuBtn.addEventListener("click", function () { setMenu(!box.checked, false); });
    nav.addEventListener("focusout", function (e) {
      var to = e.relatedTarget;
      if (box.checked && phone.matches && to && !nav.contains(to)) setMenu(false, false);
    });
    // A tap on the page, or a scroll of it, closes the open phone menu: it
    // stayed pinned over the top half while the page scrolled underneath.
    document.addEventListener("pointerdown", function (e) {
      if (box.checked && phone.matches && !nav.contains(e.target)) setMenu(false, false);
    });
    window.addEventListener("scroll", function () {
      if (box.checked && phone.matches) setMenu(false, false);
    }, { passive: true });
  }

  // ── Dropdowns and submenus ───────────────────────────────────────────────
  // A "dd-closed" class (assets/site.css) hides a menu even while it is
  // hovered or holds focus, which is what lets a button or Escape close it.
  var dds = [];
  var all = nav.querySelectorAll(".nav-dd, .nav-dd-sub");
  for (var j = 0; j < all.length; j++) {
    var dd = all[j];
    var btn = null, menu = null;
    for (var c = dd.firstElementChild; c; c = c.nextElementSibling) {
      if (/\bnav-dd(-sub)?-btn\b/.test(c.className)) btn = c;
      if (/\bnav-dd(-sub)?-menu\b/.test(c.className)) menu = c;
    }
    if (!btn || !menu) continue;
    if (!menu.id) menu.id = "site-nav-menu-" + j;
    btn.setAttribute("aria-controls", menu.id);
    dds.push({ el: dd, btn: btn, menu: menu });
  }
  function isOpen(d) { return window.getComputedStyle(d.menu).display !== "none"; }
  function refresh() {
    for (var k = 0; k < dds.length; k++) {
      dds[k].btn.setAttribute("aria-expanded", isOpen(dds[k]) ? "true" : "false");
    }
  }
  var pending = false;
  function refreshSoon() {
    if (pending) return;
    pending = true;
    window.requestAnimationFrame(function () { pending = false; refresh(); });
  }
  function holdsActive(d) { return !!d.menu.querySelector("a.active"); }
  // Phones: fold every section but the one holding this page. Desktop: no
  // section is held shut, so hover and focus open them as before.
  function layout() {
    for (var k = 0; k < dds.length; k++) {
      var d = dds[k];
      if (phone.matches) { d.el.classList.toggle("dd-closed", !holdsActive(d)); d.el.classList.remove("dd-open"); }
      else d.el.classList.remove("dd-closed");
    }
    if (!phone.matches && box && box.checked) { box.checked = false; syncMenu(); }
    refresh();
  }
  // ── Desktop: open, close and hand over, with a little patience ──────────
  var CLOSE_MS = 300, SWITCH_MS = 200;
  function topOf(d) { return d.el.classList.contains("nav-dd-sub") ? null : d; }
  function siblingsOf(d) {
    return dds.filter(function (o) { return o !== d && o.el.parentNode === d.el.parentNode; });
  }
  function childrenOf(d) {
    return dds.filter(function (o) { return o !== d && d.el.contains(o.el); });
  }
  function openDd(d, how) {
    clearTimeout(d.closeT); clearTimeout(d.openT);
    siblingsOf(d).forEach(function (o) { closeDd(o); });
    if (!d.el.classList.contains("dd-open")) { d.openedAt = Date.now(); d.how = how; }
    else if (how !== "hover") d.how = how;
    d.el.classList.add("dd-open");
    refresh();
  }
  function closeDd(d) {
    clearTimeout(d.closeT); clearTimeout(d.openT);
    childrenOf(d).forEach(function (o) { closeDd(o); });
    d.el.classList.remove("dd-open");
    d.how = null;
    refresh();
  }
  function closeAll() { dds.forEach(function (d) { if (topOf(d)) closeDd(d); }); }

  dds.forEach(function (d) {
    d.btn.addEventListener("click", function (e) {
      if (phone.matches) {
        // Phones: every press folds or unfolds the section.
        d.el.classList.toggle("dd-closed", isOpen(d));
        refresh();
        return;
      }
      // A pointer that has just opened the menu by hovering (a tap on a touch
      // screen hovers first, too) leaves it open; a later click closes it.
      // Enter and Space (a click with detail 0) toggle.
      var keyboard = e.detail === 0;
      var open = d.el.classList.contains("dd-open");
      if (open && (keyboard || Date.now() - d.openedAt > 350)) closeDd(d);
      else openDd(d, keyboard ? "key" : "click");
    });
    d.el.addEventListener("mouseenter", function () {
      if (phone.matches) return;
      clearTimeout(d.closeT);
      var openSib = siblingsOf(d).filter(function (o) { return o.el.classList.contains("dd-open"); })[0];
      if (openSib && !topOf(d)) {
        // A submenu the pointer crosses on its way to an open sibling's
        // flyout must not take over at once.
        clearTimeout(d.openT);
        d.openT = setTimeout(function () { openDd(d, "hover"); }, SWITCH_MS);
      } else {
        openDd(d, "hover");
      }
    });
    d.el.addEventListener("mouseleave", function () {
      if (phone.matches) return;
      clearTimeout(d.openT);
      // A menu opened from the keyboard stays until focus leaves it.
      if (d.how === "key" && d.el.contains(document.activeElement)) return;
      d.closeT = setTimeout(function () { closeDd(d); }, CLOSE_MS);
    });
    d.el.addEventListener("focusout", function (e) {
      if (phone.matches) { refreshSoon(); return; }
      if (!(e.relatedTarget && d.el.contains(e.relatedTarget)) && !d.el.matches(":hover")) closeDd(d);
      refreshSoon();
    });
  });
  // A click anywhere else closes the desktop menus.
  document.addEventListener("pointerdown", function (e) {
    if (!phone.matches && !nav.contains(e.target)) closeAll();
  });
  nav.addEventListener("mouseover", refreshSoon);
  nav.addEventListener("mouseout", refreshSoon);
  nav.addEventListener("focusin", refreshSoon);

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" && e.key !== "Esc") return;
    if (phone.matches) {
      if (box && box.checked) { e.preventDefault(); setMenu(false, true); }
      return;
    }
    // The innermost open menu around the focus, else any menu open under the
    // pointer.
    var target = null;
    for (var k = dds.length - 1; k >= 0; k--) {
      var d = dds[k];
      if (!isOpen(d)) continue;
      if (d.el.contains(document.activeElement)) {
        if (!target || target.el.contains(d.el)) target = d;
      }
    }
    if (!target) {
      for (var m = dds.length - 1; m >= 0; m--) {
        if (isOpen(dds[m]) && dds[m].el.matches(":hover")) { target = dds[m]; break; }
      }
    }
    if (!target) return;
    e.preventDefault();
    var hadFocus = target.el.contains(document.activeElement);
    closeDd(target);
    if (hadFocus) target.btn.focus();
  });

  if (phone.addEventListener) phone.addEventListener("change", layout);
  else if (phone.addListener) phone.addListener(layout);
  layout();
})();
