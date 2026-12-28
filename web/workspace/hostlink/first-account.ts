// Notes and board posts written in this browser while nobody was signed in become the account's by
// themselves as the person signs in, if there can be no doubt whose they are: the first account ever signed in here, by a
// sign-in begun here. Else, or where any of that can't be read, they wait and the person is asked (agents/page/global-whose.ts).
//   - A sign-in begun here: a press of the person's on a Sign in of this site, in the last hour, used once (somebody else's
//     link could sign this browser in to an account of their own).
//   - The first ever: this browser's own count of accounts (signed-in.ts) says one, this one; what the copy itself has, written
//     as it was made (BEGUN), says that no other had been here by then; and nothing is put away for another.
import { accountHash } from "../../sync-protocol/protocol";
import { accountsSeen, signedInHere } from "../signed-in";
import { awayFor } from "./put-away";
import { copyOf, leavingHere, ownerNow } from "./sign-out";

const PRESSED = "sb-sign-in-pressed", HOUR = 3_600_000;
/** they took it back once: asked, from then on */
const UNDONE = "sb-global-undone";

/** The person pressed a Sign in. */
export function signInPressed(): undefined { try { localStorage.setItem(PRESSED, String(Date.now())); } catch {} }
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  if (e.isTrusted && (e.target as Element | null)?.closest?.("a[href^='/auth/login']")) signInPressed();
}, true);

/** Whether what was written here signed out is the account's that is in now, without asking. `begun`: what the copy says (BEGUN). */
export async function surelyTheirs(begun: unknown): Promise<boolean> {
  try {
    const at = Number(localStorage.getItem(PRESSED)), id = ownerNow(), late = Date.now() - at;
    localStorage.removeItem(PRESSED);
    if (!at || late < 0 || late > HOUR || id === null || localStorage.getItem(UNDONE) !== null || copyOf() !== null || leavingHere()) return false;
    const who = await accountHash(id), seen = accountsSeen(), first = () => signedInHere() === who && ownerNow() === id && seen.n === 1 && seen.who === who;
    if (!first() || (begun !== "" && begun !== who) || (await awayFor()).some((x) => x !== id)) return false;
    return first();
  } catch { return false; }
}
/** Whether the chats made here while nobody was signed in are the account's that is in now, in the same way; asked as a page
 *  begins, before the copy is, so that press isn't used up by it. */
export async function surelyFirst(): Promise<boolean> {
  try {
    const at = Number(localStorage.getItem(PRESSED)), who = signedInHere(), late = Date.now() - at, seen = accountsSeen(), first = () => !!who && signedInHere() === who && seen.n === 1 && seen.who === who;
    if (!at || late < 0 || late > HOUR || !first() || localStorage.getItem(UNDONE) !== null || leavingHere()) return false;
    // (whatever is said here to be an account's is this one's)
    for (const id of [ownerNow(), copyOf(), ...(await awayFor())]) if (id !== null && (await accountHash(id)) !== who) return false;
    return first();
  } catch { return false; }
}
/** They took it back: false where that can't be kept, for then it would be theirs again by itself. */
export function undone(): boolean { try { localStorage.setItem(UNDONE, "1"); return true; } catch { return false; } }
