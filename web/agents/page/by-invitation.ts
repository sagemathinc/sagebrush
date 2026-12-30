// The Agents page: what is open only to invited accounts for now (Claude and Codex in the browser, and hosts through this
// site), said to somebody signed in who isn't invited, where they'd use it. Only on the site's own last word
// (workspace/linux-may.ts, ./relay-tokens.ts): not while it's asked, nor for want of an answer, nor on a site that has none
// of it to offer.
//
// The words name who is signed in. So they are for that account alone, and go from wherever they are as soon as this page
// knows that somebody else is signed in, or nobody, or can't tell (workspace/account.ts signedInNow, onSignedInNow).
import { onSignedInNow, signedInNow } from "../../workspace/account";
import { linuxNotInvited } from "../../workspace/linux-may";
import { signedInHere } from "../../workspace/signed-in";

/** Whom to ask. (The site has no address of its own for this: one goes here once there is) */
const WHOM = "the person who told you about Sagebrush";
export const HOSTS_INVITATION = "Connecting a computer through this site is";
/** "You're signed in as …. ", or "" when that isn't known. */
export const asWhom = (): string => { const as = signedInNow()?.as; return as ? `You're signed in as ${as}. ` : ""; };
export const invitation = (what: string): string => `${asWhom()}${what} by invitation for now, and this account isn't invited. To be invited, ask ${WHOM}.`;

/** …for Claude and Codex in the browser; "" when there's nothing to say. */
export const linuxInvitation = (): string => (linuxNotInvited() ? invitation("Claude and Codex in the browser are") : "");
/** Those words, as they stand on the page: by Send, in the header's popover, in an empty chat. */
export const linuxWords = (tag: string): HTMLElement => Object.assign(document.createElement(tag), { className: "linux-invitation", textContent: linuxInvitation() });
let last = "";
/** Whether the page is to be drawn again for them: they have changed since this was last asked, or others stand somewhere on
 *  it, whoever drew them. */
export function linuxWordsOld(): boolean {
  const now = linuxInvitation(), was = last;
  last = now;
  return now !== was || [...document.querySelectorAll(".linux-invitation")].some((e) => e.textContent !== now);
}

/** Who that is, or what else is known: nobody, or that it isn't certain. */
const whose = (): string => signedInNow()?.id ?? `? ${signedInHere()}`;
const theirs = new Map<HTMLElement, { of: string; gone?: () => void }>();
/** `e`, in a dialog, says something of who is signed in now: it goes once that is no longer them, and `gone` is called. */
export function whileThem(e: HTMLElement, gone?: () => void): HTMLElement {
  theirs.set(e, { of: whose(), gone });
  return e;
}
onSignedInNow(() => {
  const now = whose();
  for (const [e, { of, gone }] of theirs) {
    if (e.isConnected && of === now) continue;
    theirs.delete(e);
    if (e.isConnected) { e.remove(); gone?.(); }
  }
});
