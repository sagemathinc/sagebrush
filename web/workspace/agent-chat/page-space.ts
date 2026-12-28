// The store of chats this page has (chat-space.ts), from its start to its end: as agents/chats-early.js took it, or else as
// it is known now. A page that comes back from a sign-in begun in this tab asks the site first who is in (a few seconds at
// most), and so does one in a browser that never knew (a second and a half): it would load again at once otherwise.
import { accountHash } from "../../sync-protocol/protocol";
import { ownerNow, signOutWaits } from "../hostlink/sign-out";
import { olderThanKnown, setSignedInHere, signedInHere } from "../signed-in";
import { giveFirst, named as namedIn, nobodys, settleSpace, spaceNow } from "./chat-space";
import { surelyFirst } from "../hostlink/first-account";

const BEGUN = "sb-sign-in-begun", HOUR = 3_600_000, WAIT_MS = 4000;
const early = (globalThis as { __sbChatSpace?: string }).__sbChatSpace;
const back = (): boolean => { try { const at = Number(sessionStorage.getItem(BEGUN)); sessionStorage.removeItem(BEGUN); return !!at && Date.now() - at < HOUR; } catch { return false; } };
async function who(ms: number): Promise<void> {
  const asked = Date.now();
  try {
    const r = await fetch("/api/share/me", { cache: "no-store", signal: AbortSignal.timeout(ms) }), id = r.ok ? (await r.json())?.account_id : null, was = ownerNow();
    // (another account than the one this browser's computers are of is asked twice: ../account.ts)
    if (typeof id === "string" && id && (was === null || was === id) && !olderThanKnown(asked) && signedInHere() !== (await accountHash(id))) await setSignedInHere(id, asked);
  } catch {}
}
/** This page is the one a sign-in begun in this tab came back to. */
export let came = false;
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const is = signedInHere();
  came = back();
  // (not while a sign-out is under way: it may still say the one who leaves)
  if ((is === null || (came && !is)) && !signOutWaits()) await who(came ? WAIT_MS : 1500);
  document.addEventListener("click", (e) => { if ((e.target as Element | null)?.closest?.("a[href^='/auth/login']")) try { sessionStorage.setItem(BEGUN, String(Date.now())); } catch {} }, true);
  settleSpace();
  if (signedInHere() && nobodys() && (await surelyFirst())) giveFirst();
}
/** Not known, as the page began, whether anybody is signed in. */
export const unsure = signedInHere() === null;
/** What the early read took holds only while it's still so. */
export const space: string = early !== undefined && early === spaceNow() ? early : spaceNow();
export const tookEarly = early === space;
export const named = (name: string): string => namedIn(name, space);
