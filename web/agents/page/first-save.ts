// Before a computer's folder is saved in Cloud for the first time: whether the account's recovery code will open it, and what is said while the
// computer waits for that.  Words and buttons alone, from what copy-keys.ts and the computer answer: nothing is asked or sent here.
import type { Ready } from "../../workspace/hostlink/copy-keys";
import { button, el } from "./view-bits";

/** What sealing the copy's password came to, while the computer waits. */
export type Sealing = "sealed" | "sign_in" | "failed" | "other";
/** What a button does: the page's own way to the browsers and the recovery code; ask, or seal, once more; sign in again; delete the copy */
export type Do = "keys" | "again" | "sign_in" | "delete";
export interface Says { text: string; act?: { label: string; does: Do; /** what deletes: the button's words once it was pressed, before it does it */ sure?: string } }

/** null: nothing stands in the way. */
export function readySays(r: Ready): Says | null {
  switch (r) {
    case "ready": return null;
    case "no_code": return { text: "To save folders, get a recovery code first. It opens your files if you lose your computers and browsers.", act: { label: "Get a recovery code", does: "keys" } };
    case "unsaved": return { text: "Save your recovery code first.", act: { label: "Browsers and recovery…", does: "keys" } };
    case "not_approved": return { text: "Approve this browser first.", act: { label: "Browsers and recovery…", does: "keys" } };
    case "unfinished": return { text: "Finish the change to your browsers first.", act: { label: "Browsers and recovery…", does: "keys" } };
    // (also an answer that this page doesn't know: it never counts as "ready")
    default: return { text: "Couldn't check your recovery code.", act: { label: "Try again", does: "again" } };
  }
}
/** `days`: how many the site waits before it deletes a copy; 0: none. */
export function sealSays(s: Sealing, days = 0): Says {
  switch (s) {
    case "sealed": return { text: "Your other browsers and your recovery code open this copy too." };
    case "sign_in": return { text: "Nothing is saved yet. Sign in again to begin.", act: { label: "Sign in again", does: "sign_in" } };
    case "other": return { text: "Nothing is saved: the copy in Cloud was locked with another key. Another of your browsers may still open it: try there first. To save the folder anew, delete that copy with all its versions" + (days ? `: that takes ${days} day${days === 1 ? "" : "s"}, and until then the folder can't be saved.` : ". That happens at once, for good."), act: { label: "Delete the copy", does: "delete", sure: "Delete it with all its versions" } };
    default: return { text: "Nothing is saved yet: your recovery code couldn't be set up for this folder.", act: { label: "Try again", does: "again" } };
  }
}
/** Said before the first save.  `self`: the site is somebody's own, where a folder is saved also without a recovery code; `r`: whether there is one,
 * which opens the copy only once it's set up for it, after the saving has begun. */
export const beforeSaving = (self: boolean, name: string, r: Ready | null = null): string => self
  ? r === "ready" ? `Your recovery code can't open this folder yet. Until it's set up for it, only browsers paired with ${name} can.`
    : `Your recovery code can't open this folder. Only browsers paired with ${name} can. If you lose ${name} and all of them, nobody can.`
  : "If you lose the recovery code and all your browsers and computers, nobody can open these files, not even us.";
/** A computer that can't wait for the recovery code (drive.status without `seals`). */
export const tooOld = (name: string): string => `Update Sagebrush on ${name} to save its folders.`;
/** The computer's line in Files while it waits. */
export const WAITS = "not saved in Cloud yet: finish setting it up";
/** …in its dialog, as long as nobody has to do anything for it. */
export const SETTING_UP: Says = { text: "Nothing is saved yet. Your recovery code is being set up for this folder.", act: { label: "Try again", does: "again" } };

/** One of these as it stands in the dialog: the words, and its button. */
export function saysNode(s: Says, run: (does: Do, b: HTMLButtonElement) => unknown): HTMLElement {
  let sure = !s.act?.sure;
  return el("div", { className: "sb-says" }, el("p", { role: "status", textContent: s.text }), ...(s.act ? [el("div", { className: "row" }, button(s.act.label, (b) => { if (sure) return run(s.act!.does, b); sure = true; b.textContent = s.act!.sure!; }, !s.act.sure))] : []));
}
