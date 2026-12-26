// A sign-in made again in a tab of its own, for what needs a recent one (the server's rule for a change of keys), while the
// page that asks stays as it is: that tab comes back to this site at an address that says what it was for, tells the
// others, and closes itself. Where a browser doesn't let it, it goes on as an ordinary page.
const PARAM = "signed-in-again", KEY = "sagebrush-signed-in-again";

/** The sign-in's address, for that tab. */
export const signInAgainUrl = () => "/auth/login?reauth=1&return=" + encodeURIComponent(`${location.pathname}?${PARAM}`);

/** Resolves once that tab says it is done, or this page is looked at again (the person may have closed it), or `stop`. */
export function signedInAgain(stop: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const off = new AbortController(), o = { signal: off.signal }, end = () => { off.abort(); done(); };
    addEventListener("storage", (e) => { if (e.key === KEY) end(); }, o);
    addEventListener("focus", end, o);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") end(); }, o);
    stop.addEventListener("abort", end, o);
  });
}

/** As a page loads: whether it is that tab, back from the sign-in. */
export function endSignInAgain(): boolean {
  const u = new URL(location.href);
  if (!u.searchParams.has(PARAM)) return false;
  try { localStorage.setItem(KEY, String(Date.now())); } catch {}
  u.searchParams.delete(PARAM);
  history.replaceState(history.state, "", u);
  window.close();
  return true;
}
