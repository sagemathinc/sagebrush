// The site's first page is the Agents page (web/build.ts: the site's index.html); the notebook page, which was there, is at
// /notebook. An address that only that page knows (a notebook in the link itself, /#z=…, one to open, /?open=…, a choice of
// that page's, /?reactive=0) is sent on to it whole, before anything of this page is there: this script is put into the
// page's <head> first (its hash in the page's policy, web/csp.ts). An address leaves this list once this page opens it itself.
(() => {
  // (also by its file's name, as a link may have it: the site sends that on, an offline copy doesn't)
  if (location.pathname === "/index.html") history.replaceState(history.state, "", "/" + location.search + location.hash);
  if (location.pathname !== "/") return;
  const q = new URLSearchParams(location.search);
  // (a pairing address stays on the first page)
  if (["pair", "key", "relay"].some((k) => q.has(k)) || /[#&](?:pair|key|relay)=/.test(location.hash)) return;
  if (!["host", "kpair", "kport", "nb", "open", "openas", "remote", "resume", "share", "tex-doc", "wsopen",
    "fallback-runtimes", "phone", "reactive", "rnames", "runner", "runner-info"].some((k) => q.has(k))
    && !/^#(?:(?:.*&)?[cz]=[\w-]|tips$)/.test(location.hash)) return;
  // (the rest of this page isn't read: it is neither drawn nor started while the other one is on its way)
  stop();
  location.replace("/notebook" + location.search + location.hash);
})();
