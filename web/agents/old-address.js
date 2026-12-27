// The site's first page is the Agents page (web/build.ts: the site's index.html); the notebook page, which was there, is at
// /notebook. An address that only that page knows (a notebook in the link itself, /#z=…, one to open, /?open=…) is sent on to
// it whole, before anything of this page is there: this script is put into the page's <head> first (its hash in the page's
// policy, web/csp.ts). An address leaves this list once this page opens it itself.
(() => {
  if (location.pathname !== "/") return;
  const q = new URLSearchParams(location.search);
  if (!["code", "host", "kpair", "kport", "nb", "open", "openas", "remote", "resume", "share", "tex", "tex-doc", "wsopen"].some((k) => q.has(k))
    && !/^#(?:.*&)?[cz]=[\w-]/.test(location.hash)) return;
  // (the rest of this page isn't read: it is neither drawn nor started while the other one is on its way)
  stop();
  location.replace("/notebook" + location.search + location.hash);
})();
