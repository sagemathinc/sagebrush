// Whether this page offers Claude and Codex in the browser (Linux in a tab), which only some accounts may use so far:
// the site says who (GET /api/relay/token: { may }, no token made). Its refusal is what keeps anybody else out, at the
// token and at the relay; this only keeps the page from offering what wouldn't work.
//
// The last yes is kept in this browser, for the account it was given to, so a page is drawn right from its first moment:
// good only while that account is still this browser's (hostlink/sign-out.ts keeps whose it is, and a sign-out takes
// that away). Every page load asks again; a no, or a site without the route, takes it back. An answer that couldn't be
// had (offline, an error of the site's) changes nothing: what was offered stays, and what was taken back stays so.
// While a sign-out is under way, in any tab, nothing counts as a yes, neither the one kept nor the site's, which still says
// who was signed in.
//
// A loopback page given a Linux origin (./linux-origin.ts: a developer's own server, the tests) offers them unasked.
import { knowOwner, signedInNow } from "./account";
import { linkEpoch, ownerNow, signingOut } from "./hostlink/sign-out";
import { LINUX_FRAME_ORIGIN, linuxOrigin } from "./linux-origin";

const KEY = "sb-linux-may", URL_PATH = "/api/relay/token";
const kept = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
const keep = (id: string | null) => { try { if (id === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, id); } catch {} };
const hosted = () => Object.hasOwn(LINUX_FRAME_ORIGIN, location.origin);
/** A loopback page given a Linux origin: offered unasked. */
export const linuxGiven = (): boolean => !hosted() && !!linuxOrigin();

/** Whether to offer them now, from what is known in this browser. */
export function linuxMayNow(): boolean {
  if (!hosted()) return linuxGiven();
  const id = ownerNow();
  return !!id && kept() === id && !signingOut();
}
/** Whom the site's last answer told that they may not for want of an invitation (its own word for it: a site with no relay
 *  says only no). Forgotten as the site is asked again, so nothing is said of it meanwhile, nor for want of an answer. */
let uninvited: string | null = null;
export const linuxNotInvited = (): boolean => uninvited !== null && uninvited === signedInNow()?.id;
/** The yes that was kept is taken back: the next one is the site's own. */
export const linuxNoMore = () => keep(null);

/** Asks the site, for the account signed in here: whether to offer them. `anew`: also who that is (a page that is open
 *  for a while knows it from before: it may be somebody else by now, or the site couldn't say then). Null: no answer, or one
 *  from before a sign-out that was chosen meanwhile. */
export async function askLinuxMay(anew = false): Promise<boolean | null> {
  uninvited = null;
  if (!hosted()) return linuxGiven();
  const whose = await knowOwner(anew);
  if (whose === "out") { keep(null); return false; }
  const id = ownerNow(), at = linkEpoch();
  if (whose !== "in" || !id || signingOut()) return null;
  let may: boolean | null = null, invitation = false;
  try {
    const r = await fetch(URL_PATH, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (r.ok) { const a = (await r.json()) as { may?: unknown; invitation?: unknown } | null; may = a?.may === true; invitation = a?.invitation === true; }
    else if (r.status < 500 && r.status !== 429) may = false;
  } catch {}
  // (somebody else's browser by now: the answer was for the one before)
  if (may === null || ownerNow() !== id || linkEpoch() !== at || signingOut()) return null;
  keep(may ? id : null);
  uninvited = !may && invitation ? id : null;
  return may;
}
