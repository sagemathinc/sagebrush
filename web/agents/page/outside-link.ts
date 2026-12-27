// The link an agent outside gives its person (host/docs/outside.md, Connecting), as the page takes it: out of the address
// bar before anything else reads the URL, so that no sign-in's way back, report or history has the code in it. It's kept in
// this tab alone, until its time is over, so that it's still there once the person has signed in; and it goes as soon as
// they've said yes or no. (page/outside.ts opens it.)
import { HOSTS_FORGOTTEN, OUTSIDE_ASKS } from "../../workspace/hostlink/sign-out";

const HOUR = 3_600_000;
let link: { hash: string; until: number } | null = null, opens: ((hash: string) => void) | null = null;
const inTab = (f: (s: Storage) => void) => { try { f(sessionStorage); } catch { /* (no storage: kept by this page alone) */ } };

/** The person has said yes or no, or it's another one's turn at this tab. */
export function linkDone() { link = null; inTab((s) => s.removeItem(OUTSIDE_ASKS)); }
/** The link that waits for the person, while it's good; null: none does. */
export function linkNow(): string | null {
  if (link && link.until <= Date.now()) linkDone();
  return link?.hash ?? null;
}
/** Told of each one opened in this tab from now on. */
export const onLink = (f: (hash: string) => void) => { opens = f; };

function take(): boolean {
  const hash = location.hash;
  if (!/^#(.*&)?outside=/.test(hash)) return false;
  try { history.replaceState(history.state, "", location.pathname + location.search); } catch { location.hash = ""; }
  const until = Number(new URLSearchParams(hash.slice(1)).get("until"));
  // (one that isn't whole, or too old, is still opened: the window says so. It isn't kept for long)
  link = { hash, until: until > Date.now() && until < Date.now() + HOUR ? until : Date.now() + 60_000 };
  const it = JSON.stringify(link);
  inTab((s) => s.setItem(OUTSIDE_ASKS, it));
  return true;
}
if (typeof location !== "undefined" && typeof window !== "undefined") {
  if (!take()) inTab((s) => {
    const v = JSON.parse(s.getItem(OUTSIDE_ASKS) ?? "null");
    if (v && typeof v.hash === "string" && typeof v.until === "number" && v.until < Date.now() + HOUR) link = v;
    linkNow();
  });
  window.addEventListener("hashchange", () => { if (take()) opens?.(link!.hash); });
  // (signed out: the next one here has nothing to press. "other": somebody else signs in, and it's them who opened it)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => { if ((e as CustomEvent).detail !== "other") linkDone(); });
}
