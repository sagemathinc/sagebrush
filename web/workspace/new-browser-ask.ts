// The notebook page asks about a new browser too: while another browser of the account waits to be approved, a page of one
// that already has the account's keys says so by itself, with the questions the Agents page asks (my-files-keys-ui.ts), one
// tab at a time. Nothing is fetched for it unless this browser has keys for the account signed in here (e2e-here.ts); then
// the Cloud chunk is, which has the questions. A browser found not to be one of the account's asks nothing: it's looked at
// again now and then, for it may be approved again.
import { here } from "./e2e-here";
import { SIGNED_IN_EVENT, SIGNED_IN_KEY, signedInHere } from "./signed-in";

export const NEW_BROWSER_ASK = {
  /** whether this page can answer, looked at this often while it's seen (it can once sync is turned on here) */
  lookMs: 10_000,
  /** …and one with keys that aren't (any more) the account's, or that couldn't be asked about, asked about again after */
  againMs: 60_000,
};
/** What asks (cloud-boot.ts bootAsker): `over` once this browser isn't one of the account's any more. */
export type Asker = { readonly over: boolean; stop(): void };
type Chunk = { bootAsker(hash: string): Promise<Asker | null> };

/** Starts it for this page, for as long as the page is open or until the function returned is called. */
export function askAboutNewBrowsers(o: { chunk?: () => Promise<Chunk>; sealed?: (hash: string) => Promise<boolean> } = {}): () => void {
  const chunk = o.chunk ?? (() => import(/* @vite-ignore */ new URL("/sagebrush-cloud.js", location.href).href) as Promise<Chunk>);
  const sealed = o.sealed ?? here.sealed;
  let asker: Asker | null = null, who = "", busy = false, ended = false, again = 0;
  const look = async () => {
    const now = signedInHere() ?? "";
    if (asker && (now !== who || asker.over)) { asker.stop(); asker = null; }
    if (now !== who) again = 0;
    who = now;
    if (ended || asker || busy || !now || Date.now() < again || document.visibilityState !== "visible" || navigator.onLine === false) return;
    busy = true;
    try {
      if (!(await sealed(now))) return;
      again = Date.now() + NEW_BROWSER_ASK.againMs;
      const a = await (await chunk()).bootAsker(now);
      // (signed out, or another account in, meanwhile)
      if (a && (ended || signedInHere() !== now)) a.stop();
      else asker = a;
    } catch (e) { console.warn("new browsers:", e); } finally { busy = false; }
    if (!ended && (signedInHere() ?? "") !== now) void look();
  };
  const on = () => void look(), stored = (e: StorageEvent) => { if (e.key === SIGNED_IN_KEY || e.key === null) on(); };
  const timer = setInterval(on, NEW_BROWSER_ASK.lookMs);
  document.addEventListener("visibilitychange", on);
  addEventListener(SIGNED_IN_EVENT, on);
  addEventListener("storage", stored);
  on();
  return () => {
    ended = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", on);
    removeEventListener(SIGNED_IN_EVENT, on);
    removeEventListener("storage", stored);
    asker?.stop();
    asker = null;
  };
}
