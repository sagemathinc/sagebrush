// The "early alpha" notice on sagebrush.space's own pages (SECURITY.md): one
// line, fixed at the foot of the window, so it moves nothing on the page.  It
// is put only in the site's pages (web/build.ts, web/atlas/render.ts,
// web/build-articles.ts), never in the board template that downloaded boards
// and the frame other sites embed (/frame/board/, CoCalc's chat cards) are
// made from, nor in the runner or the notebook component.  And it never
// shows in a frame, whatever page it is in: a page another site embeds keeps
// its own look.  Dismissed, it stays away in this browser until the notice's
// REVISION changes (a new release that should be seen again, or new words):
// the dismissal keeps the revision it dismissed.  While it shows,
// --sb-alpha-banner on the root is its height, so a page that fills the
// window can keep clear of it (the site's board page: web/board/index.html).
(() => {
  const KEY = "sagebrush-alpha-banner-dismissed";
  // (bump to show it again to everyone who dismissed it: 2 is the larger notice of Dec 2026, which the
  // dismissals of the one-line notice, "1", don't cover)
  const REVISION = "2";
  try {
    if (window.top !== window) return;
  } catch {
    return; // (a cross-origin parent: framed)
  }
  try {
    if (localStorage.getItem(KEY) === REVISION) return;
  } catch {
    // (no storage: shown, and dismissed for this page only)
  }
  const show = () => {
    if (document.getElementById("sb-alpha-banner")) return;
    const bar = document.createElement("div");
    bar.id = "sb-alpha-banner";
    bar.setAttribute("role", "note");
    bar.style.cssText =
      "position:fixed;left:0;right:0;bottom:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;gap:.6em;" +
      "padding:10px 3.2em 10px 1em;background:#ffe9a8;color:#3d2e00;border-top:2px solid #d9a520;box-shadow:0 -2px 8px rgba(0,0,0,.12);" +
      "font:600 15px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;text-align:center;box-sizing:border-box";
    const text = document.createElement("span");
    text.textContent = "Early alpha, pre-launch: Sagebrush is not yet security-hardened. Don't store anything sensitive here.";
    const more = document.createElement("a");
    more.href = "https://github.com/sagemathinc/sagebrush/blob/master/SECURITY.md";
    more.textContent = "Security";
    more.rel = "noopener";
    more.target = "_blank";
    more.style.cssText = "color:inherit;text-decoration:underline";
    const close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss this notice");
    close.textContent = "×";
    close.style.cssText =
      "position:absolute;right:.5em;top:50%;transform:translateY(-50%);border:0;background:none;color:inherit;font:24px/1 system-ui,sans-serif;cursor:pointer;padding:6px 10px";
    const root = document.documentElement;
    close.addEventListener("click", () => {
      bar.remove();
      root.style.removeProperty("--sb-alpha-banner");
      try {
        localStorage.setItem(KEY, REVISION);
      } catch {
        // (no storage: gone for this page only)
      }
    });
    // (never printed: a page printed or saved as a PDF shows its content, not the site's notice, and keeps no room for it)
    const print = document.createElement("style");
    print.textContent = "@media print{#sb-alpha-banner{display:none!important}:root{--sb-alpha-banner:0px!important}}";
    bar.append(text, more, close, print);
    document.body.append(bar);
    // (a window too narrow for the sentence on one line, a phone's or a half screen's: the short form, the link
    // itself, so the notice keeps to one line; the whole sentence stays its title and what a screen reader says.
    // The sentence and its link take about 880 px at this size, so below 900 px a window gets the short form)
    const LONG = text.textContent;
    const narrow = window.matchMedia ? window.matchMedia("(max-width: 900px)") : null;
    let wasShort = false;
    const fit = () => {
      const short = !!narrow?.matches;
      text.hidden = short;
      more.textContent = short ? "Early alpha: not yet security-hardened" : "Security";
      more.title = short ? LONG : "";
      if (short) more.setAttribute("aria-label", "Early alpha: " + LONG + " Security");
      else if (wasShort) more.removeAttribute("aria-label");
      wasShort = short;
      if (bar.isConnected) root.style.setProperty("--sb-alpha-banner", `${bar.offsetHeight}px`);
    };
    fit();
    narrow?.addEventListener?.("change", fit);
    // (its form and height follow the bar whenever it changes, not only at the breakpoint's own event: a window
    // resized, or larger text, re-fits it, and the pages keeping clear of it move with it)
    const sync = () => {
      if (bar.isConnected) fit();
    };
    if (typeof ResizeObserver === "function") {
      const seen = new ResizeObserver(sync);
      seen.observe(bar);
      close.addEventListener("click", () => seen.disconnect());
    } else {
      window.addEventListener?.("resize", sync);
      close.addEventListener("click", () => window.removeEventListener?.("resize", sync));
    }
    sync();
  };
  if (document.body) show();
  else document.addEventListener("DOMContentLoaded", show, { once: true });
})();
