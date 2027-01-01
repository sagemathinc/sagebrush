// The account, at the top right of the notebook and board pages' bars, beside Share: the one place it is. Signed out,
// "Sign in", to the site's sign-in and back to this page; signed in, the account's initial, with a menu (who is signed
// in, Account… (the account's own settings: its email and Sagebrush account id), sync and storage where the page has
// them, Sign out, Sign out everywhere… where the site offers it, and Delete account… where the page has it too); for any other answer (another status, a parse or network
// error, or the 10 s timeout), nothing. Read once as the page loads: a sign-in or a sign-out reloads the page.
import { closingFrom, closingWords, staysClosed, KEEP, keepAccount, KEEPING, KEPT, NOBODY_IN, OTHER_IN, NOT_KEPT, NOT_KNOWN, OUT, TITLE as CLOSED, type Closing } from "./account-closing";
import { lookAtClosed } from "./closed-key";
import { focusBack } from "./focus-back";
import { signInUrl, type ShareStatus } from "../share-client/upload";
import { withKey } from "../share-client/link-key";
import { linkKeys, linksHere } from "../share-client/link-keys";
import { accountHash } from "../sync-protocol/protocol";
import { askOwner, copyOf, deleteDb, forgetHosts, HOSTS_FORGOTTEN, HOSTS_KEY, inDoubt, LEAVING_KEY, linkEpoch, lookedAt, lossAtSignOut, OWNER_KEY, ownerAsked, ownerKnown, ownerNow, signingOut, type Whose } from "./hostlink/sign-out";
import { goingHere, type Going, type Typed } from "./hostlink/going";
import { accountAsked, accountsSeen, doubtHere, DOUBT_EVENT, DOUBT_KEY, filesLocked, noAccounts, olderThanKnown, outdated, setSignedInHere, signedInHere, OTHERS_WHY, SIGNED_IN_EVENT, SIGNED_IN_KEY } from "./signed-in";
import { showReloadNotice } from "./notice";

/** The account's endpoint: a 2xx with JSON means signed in, 401 signed out; anything else (another status, a parse or
 * network error, or the 10 s timeout) hides the control. */
export const ACCOUNT_URL = "/api/share/me";
/** Said to the page as each lookup ends (lookUp): `detail`, whether its answer counts. The Agents page asks again by and by
 *  till one does (agents/page/signed-out.ts). */
export const ACCOUNT_READ = "sagebrush:account-read";
/** Sign out asks the server to sign out (a POST here), then reloads the page, whether or not that request succeeded. */
export const SIGN_OUT_URL = "/auth/logout";

export type AccountState = { state: "none"; /** signed in to an account that is closed and can still be kept: no answer to anything but the card that says so */ closing?: Closing } | { state: "out" } | { state: "in"; name: string; email: string; id: string; everywhere: boolean; deletable?: true; /** a closed account can be kept for so many days */ days?: number; /** from before what is known here, which names the same account: its name may be an old one */ older?: true };

/** The account, as the endpoint answers it within 10 s; anything but a 2xx with JSON or a 401 is "none" (hidden). */
export async function readAccount(signal?: AbortSignal): Promise<AccountState> {
  const asked = Date.now();
  try {
    // (never from a cache, nor waiting for another tab's same question, which may have been asked for somebody else)
    const r = await fetch(ACCOUNT_URL, { credentials: "same-origin", cache: "no-store", signal });
    if (r.status === 401) return { state: "out" };
    if (r.status === 404) noAccounts(asked);
    if (!r.ok) return { state: "none" };
    return signedIn((await r.json()) as { name?: unknown; email?: unknown; account_id?: unknown; sign_out_everywhere?: unknown; delete_account?: unknown; delete_after_days?: unknown; closing?: unknown } | null);
  } catch {
    return { state: "none" };
  }
}

/** An answer that names another account than the one whose hosts, or notes, these are takes all of that one's out of this
 *  browser. So the first such answer only hides them (doubtHere), and the site is asked again at once: only a second one
 *  that says the same counts. No answer then is none at all: they stay as they are, hidden, till a question has one. With
 *  when the answer was asked for. */
export async function askedTwice(a: AccountState, asked: number): Promise<{ a: AccountState; asked: number }> {
  for (let i = 0; i < 3; i++) {
    const id = a.state === "in" ? a.id : "", owner = ownerNow(), of = copyOf();
    if (!id || ((owner ?? id) === id && (of ?? id) === id)) return { a, asked };
    if (owner !== null && owner !== id) await doubtHere(id, asked).catch(() => {});
    const at = Date.now(), b = await readAccount(AbortSignal.timeout(10_000));
    if (b.state !== "in" || b.id === id) return { a: b, asked: at };
    [a, asked] = [b, at];
  }
  return { a: { state: "none" }, asked };
}

/** Whose this browser's paired hosts are: the last signed-in account's; another one's are forgotten (hostlink/sign-out.ts).
 *  Signed out, or no answer: they stay, for the same person usually comes back. The account control has asked where the
 *  page has one; where it doesn't (the Agents page's classic UI), the site is asked here, the first time; `anew`,
 *  every time (a sign-in can end, and another begin, while a page stays open). */
export const knowOwner = (anew = false): Promise<Whose> => (!anew || ownerAsked() ? ownerKnown() : undefined) ?? askOwner(askSite);
/** …and an answer counts for all of this browser, whoever asked: who is signed in here is written by it, for every tab
 *  (signed-in.ts), before anything follows it. */
export const askSite = async (first?: AccountState, begun?: number): Promise<AccountState> => {
  const { a, asked, counts } = await lookUp(first, begun);
  if (counts) await setSignedInHere(a.state === "in" ? a.id : null, asked).catch(() => {});
  return a;
};
/** Who is signed in here now, to be named on the page (`as`: their email, else their name; "" where the site gives neither):
 *  as the site last told this page, and as long as this browser hasn't heard otherwise since, in any tab. Null: nobody,
 *  somebody else, or it isn't certain. */
export const signedInNow = (): { id: string; as: string } | null =>
  seen && seen.hash === signedInHere() && seen.id === ownerNow() && !signingOut() && !inDoubt() ? { id: seen.id, as: seen.email || (seen.name === NO_NAME ? "" : seen.name) } : null;
let seen: { id: string; hash: string; email: string; name: string } | null = null;
/** `f` is called at whatever may change that, in this tab or another. */
export function onSignedInNow(f: () => void) {
  if (typeof window === "undefined") return;
  for (const e of [ACCOUNT_READ, SIGNED_IN_EVENT, DOUBT_EVENT, HOSTS_FORGOTTEN, "pageshow"]) window.addEventListener(e, f);
  // (a tab may hear of another's sign-out before its own view of the storage has it: then these come after)
  window.addEventListener("storage", (e) => { if (e.key === null || [SIGNED_IN_KEY, DOUBT_KEY, OWNER_KEY, LEAVING_KEY].includes(e.key)) f(); });
  document.addEventListener("visibilitychange", f);
}
const NO_NAME = "Your account";
/** Every question who is signed in goes through here: asked now, or `first`, the answer to what was asked at `asked`. An
 *  answer older than what is known here is asked for again, twice at most. `counts`: it's the newest there is. If none is, `a`
 *  is an older one that names whom this browser knows to be signed in, or none at all: one that says otherwise would delete
 *  this account's hosts. The page is told either way (ACCOUNT_READ). `epoch`: linkEpoch, as it was asked. */
export async function lookUp(first?: AccountState, asked = Date.now()): Promise<{ a: AccountState; asked: number; epoch: number; counts: boolean }> {
  for (let i = 0; ; i++) {
    const epoch = linkEpoch(), given = i ? undefined : first;
    if (i) asked = Date.now();
    let a: AccountState;
    ({ a, asked } = await askedTwice(given ?? (await readAccount(AbortSignal.timeout(10_000))), asked));
    // (a sign-out under way says itself who is signed in. As a page starts one may have been left unfinished: its first answer
    //  counts)
    if (!given && signingOut()) return { a, asked, epoch, counts: false };
    const id = a.state === "in" ? a.id : null, hash = id ? await accountHash(id) : "", counts = a.state !== "none" && !olderThanKnown(asked);
    if (a.state !== "none" && !counts) {
      if (i < 2) continue;
      a = (await outdated(id, asked).catch(() => true)) ? { state: "none" } : a.state === "in" ? { ...a, older: true } : a;
    }
    // (no answer: nobody is named on the page by one from before)
    if (counts || a.state === "none") seen = a.state === "in" && a.id ? { id: a.id, hash, email: a.email, name: a.name } : null;
    if (typeof dispatchEvent === "function") dispatchEvent(new CustomEvent(ACCOUNT_READ, { detail: counts && id !== "" }));
    return { a, asked, epoch, counts };
  }
}

const signedIn = (a: { name?: unknown; email?: unknown; account_id?: unknown; sign_out_everywhere?: unknown; delete_account?: unknown; delete_after_days?: unknown; closing?: unknown } | null): AccountState => {
  const closing = closingFrom(a?.closing, a?.account_id);
  if (closing) return { state: "none", closing };
  const email = typeof a?.email === "string" ? a.email : "";
  const name = typeof a?.name === "string" && a.name.trim() ? a.name.trim() : email || NO_NAME;
  // (the server's own id for the signed-in account, shown only to that account, in Account…)
  const id = typeof a?.account_id === "string" ? a.account_id : "";
  // (whether this site offers "Sign out everywhere…": only when its server says so)
  return { state: "in", name, email, id, everywhere: a?.sign_out_everywhere === true && !!id, ...(a?.delete_account === true && id ? { deletable: true as const, ...(typeof a.delete_after_days === "number" && a.delete_after_days > 0 ? { days: a.delete_after_days } : {}) } : {}) };
};

/** The account, from the page's own sharing check of the same endpoint (bounded by shareStatus's own timeout): an
 * account object means signed in, a 401 signed out, anything else (no sharing on this site, another status, the check
 * failed or timed out) hidden.  A 2xx without an account (JSON null, say), which the endpoint doesn't send, reads as
 * signed out here, as the Share dialog reads it. */
export const accountFrom = (s: ShareStatus): AccountState => (!s.enabled ? { state: "none" } : s.me ? signedIn(s.me) : { state: "out" });

export interface AccountHost {
  /** Finish pending edits before leaving this page for sign-in or starting sign-out. False cancels both. */
  beforeNavigate?: () => Promise<boolean>;
  /** The page isn't left after all, though beforeNavigate let it be ("Sign out everywhere…" stopped, or refused by the
   * server): what was put away for leaving is shown again. */
  stayed?: () => void;
  /** The page's own Settings, where it has them (the Agents page's) */
  settings?: (returnTo: HTMLElement) => void;
  /** The versions of the page, the site and the hosts, where the page shows them (the Agents page) */
  about?: (returnTo: HTMLElement) => void;
  /** Sync and storage: the page's Storage panel (its sync section first), where the page has one */
  storage?: () => void;
  /** The list of the account's browsers, where this one is among them: asked each time the menu opens */
  browsers?: () => (() => void) | null;
  /** The notebook page's Sync, where this browser has something of the sync that was there before My files: asked each time the
   *  menu opens */
  older?: () => (() => void) | null;
  /** The page's own first check of the endpoint, where it makes one (the notebook page's sharing): its answer is the
   * account's too, so the endpoint is asked once as the page loads, not twice.  This control's own 10 s abort doesn't
   * cancel it: that check's own timeout bounds it */
  status?: Promise<ShareStatus>;
  /** "Delete account…"'s dialog, where the page has it (the Agents page's, page/delete-account.ts): offered last in the
   *  menu, only where the site says it can (delete_account) */
  deleteAccount?: (o: DeleteHost) => void;
  /** At the foot of a side panel (the Agents page's): Sign in across the panel; signed in, the initial and the name,
   *  across the panel, its menu opening up */
  side?: boolean;
}

/** What the dialog that deletes the account is given. */
export interface DeleteHost {
  account: string;
  email: string;
  /** for so many days it is only closed, and can be kept; absent: it's deleted at once */
  days?: number;
  /** the account's dialog, empty but for its title; `mayClose` is asked before the person closes it. In the page's body: the
   *  account's own place is drawn anew once nobody is signed in. It goes then too, but for one that STAYS */
  dialog(title: string, mayClose: () => boolean): HTMLDialogElement;
  /** whether that place is another's or nobody's by now, so nothing more can be asked for from here */
  over(): boolean;
  /** runs `go` once the page's pending edits are saved, or not at all; `go` says whether the account is gone (if not, what
   *  was put away to leave the page comes back) */
  leave(go: () => Promise<boolean>): Promise<void>;
  /** whether to go on, asked before the site is: the person, where bookmarks, notes or board posts are in this browser only, or that
   *  can't be told, as `forget` deletes them */
  mayForget(): Promise<boolean>;
  /** what this browser forgets with a sign-out: who was signed in, its paired hosts, its copies of what they have (notes and
   *  board posts too) and its site keys */
  forget(): Promise<void>;
}

const CSS = `
.sbacct { flex: none; display: inline-flex; align-items: center; position: relative; }
.sbacct[hidden] { display: none; }
.sbacct-in { display: inline-flex; align-items: center; font-size: 13.5px; padding: 4px 11px; border-radius: 8px; text-decoration: none; white-space: nowrap;
  border: 1px solid var(--accent, var(--board-accent, #4a6b49)); background: var(--accent, var(--board-accent, #4a6b49)); color: var(--on-accent, var(--board-on-accent, #fff)); }
button.sbacct-in { font: inherit; font-size: 13.5px; cursor: pointer; }
.sbacct-in:hover, .sbacct-in:focus-visible { filter: brightness(1.08); }
.sbacct-btn { width: 30px; height: 30px; padding: 0; border-radius: 50%; border: 0; cursor: pointer; display: inline-grid; place-items: center;
  font: 600 14px/1 system-ui, sans-serif; background: var(--accent, var(--board-accent, #4a6b49)); color: var(--on-accent, var(--board-on-accent, #fff)); }
.sbacct-btn:focus-visible { outline: 2px solid var(--accent2, var(--board-accent, #8aa37b)); outline-offset: 2px; }
.sbacct-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 1000; min-width: 220px; max-width: min(320px, 92vw); padding: 6px;
  border-radius: 10px; border: 1px solid var(--line, var(--board-border, #d4d4cb)); background: var(--cell, var(--board-surface, #fff)); color: var(--fg, inherit);
  box-shadow: 0 8px 28px rgba(0, 0, 0, .18); font-size: 13.5px; }
.sbacct-menu[hidden] { display: none; }
.sbacct-who { padding: 6px 10px 8px; border-bottom: 1px solid var(--line, var(--board-border, #d4d4cb)); margin-bottom: 4px; }
.sbacct-who b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbacct-who span { display: block; font-size: 12.5px; opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbacct-menu button { display: block; width: 100%; text-align: left; padding: 7px 10px; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; cursor: pointer; }
.sbacct-menu button[hidden] { display: none; }
.sbacct-btn, .sbacct-av, .sbacct-menu button { position: relative; }
.sbacct:not(.sbacct-side).sbacct-look .sbacct-btn::after, .sbacct-look .sbacct-av::after, .sbacct-look .sbacct-browsers::after { content: ""; position: absolute; top: 0; right: 0; box-sizing: border-box; width: 9px; height: 9px; border-radius: 50%; background: #c08a00; border: 1.5px solid var(--bg, var(--cell, #fff)); }
.sbacct-look .sbacct-browsers::after { top: calc(50% - 4px); right: 10px; border: 0; width: 8px; height: 8px; }
.sbacct-menu button:hover, .sbacct-menu button:focus-visible { background: var(--code, var(--board-hover, #f3f2ec)); outline: none; }
.sbacct-dlg { box-sizing: border-box; width: min(500px, calc(100vw - 24px)); max-width: calc(100vw - 24px); padding: 18px 20px 16px; border-radius: 12px; border: 1px solid var(--line, var(--board-border, #d4d4cb));
  background: var(--cell, var(--board-surface, #fff)); color: var(--fg, inherit); box-shadow: 0 12px 40px rgba(0, 0, 0, .22); font: 14px/1.45 system-ui, sans-serif; }
.sbacct-dlg::backdrop { background: rgba(0, 0, 0, .28); }
.sbacct-dlg h2 { margin: 0 0 14px; font-size: 17px; }
.sbacct-dlg .sbacct-sec { padding: 0 0 10px; }
.sbacct-row { display: grid; grid-template-columns: 6.5em 1fr auto; gap: 4px 10px; align-items: center; margin: 0; padding: 6px 0; }
.sbacct-row dt { opacity: .75; }
.sbacct-row dd { margin: 0; overflow-wrap: anywhere; }
.sbacct-row code { font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; user-select: all; white-space: nowrap; }
.sbacct-dlg button { font: inherit; font-size: 13px; padding: 4px 11px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--line, var(--board-border, #d4d4cb)); background: var(--code, var(--board-hover, #f3f2ec)); color: inherit; }
@media (max-width: 520px) { .sbacct-row code { white-space: normal; word-break: break-all; } }
.sbacct-dlg .sbacct-foot { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding-top: 6px; }
.sbacct-dlg .sbacct-foot button:not(.sbacct-plain) { border-color: var(--accent, var(--board-accent, #4a6b49)); background: var(--accent, var(--board-accent, #4a6b49)); color: var(--on-accent, var(--board-on-accent, #fff)); }
.sbacct-dlg button:disabled { opacity: .55; cursor: default; }
.sbacct-dlg.sbacct-ask { width: min(360px, calc(100vw - 24px)); } .sbacct-ask p { margin: 0 0 8px; }
.sbacct-out p, .sbacct-said { margin: 0 0 10px; overflow-wrap: anywhere; }
.sbacct-out ul { list-style: none; margin: 0 0 10px; padding: 0; max-height: 40vh; overflow: auto; }
.sbacct-out li { display: flex; gap: 10px; align-items: center; justify-content: space-between; padding: 4px 0; }
.sbacct-out li span { min-width: 0; overflow-wrap: anywhere; }
.sbacct-out li button { flex: none; }
.sbacct-out label { display: block; margin: 0 0 10px; }
.sbacct-delete { max-height: calc(100dvh - 24px); overflow: auto; }
.sbacct-delete h3 { margin: 0 0 4px; font-size: 14px; }
.sbacct-out ul.sbacct-list { list-style: disc; max-height: none; padding-left: 20px; }
.sbacct-out ul.sbacct-list li { display: list-item; padding: 1px 0; }
.sbacct-delete input { box-sizing: border-box; width: 100%; margin-top: 5px; padding: 6px 9px; font: inherit; color: inherit; border-radius: 7px; border: 1px solid var(--line, var(--board-border, #d4d4cb)); background: var(--bg, var(--cell, #fff)); }
.sbacct-dlg .sbacct-foot button.sbacct-danger { border-color: var(--err, #b3261e); background: var(--err, #b3261e); color: var(--on-accent, #fff); }
.sbacct-said:empty { display: none; }
.sbacct-bad { color: var(--err, #b3261e); }
.sbacct.sbacct-side:not([hidden]) { display: flex; width: 100%; }
.sbacct-side .sbacct-in { flex: 1; justify-content: center; padding: 7px 11px; }
.sbacct-side .sbacct-btn { width: 100%; height: auto; border-radius: 9px; padding: 6px 8px; display: flex; align-items: center; gap: 9px; justify-content: flex-start;
  background: none; color: var(--ink, var(--fg, inherit)); font: 500 13.5px/1.25 system-ui, sans-serif; text-align: left; }
.sbacct-side .sbacct-btn:hover, .sbacct-side .sbacct-btn[aria-expanded="true"] { background: light-dark(rgba(0, 0, 0, .06), rgba(255, 255, 255, .08)); }
.sbacct-side .sbacct-av { flex: none; width: 28px; height: 28px; border-radius: 50%; display: inline-grid; place-items: center; font: 600 13.5px/1 system-ui, sans-serif;
  background: var(--accent2, var(--accent, #4a6b49)); color: var(--on-accent, #fff); }
.sbacct-side .sbacct-nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbacct-side .sbacct-menu { right: auto; left: 0; top: auto; bottom: calc(100% + 6px); width: 100%; box-sizing: border-box; }
`;

/** One row of the Account dialog: a label, its value, and an optional copy button for the value. */
type Row = { label: string; value: string; mono?: boolean; copy?: boolean };
/** The Account dialog's sections, in order: the place to add later settings.  Only the signed-in account's own data. */
const accountSections = (a: { email: string; id: string }): Row[][] => [
  [{ label: "Email", value: a.email || "None on file" }, { label: "Account id", value: a.id || "Unknown", mono: true, copy: !!a.id }],
];

/** A modal dialog of the account's, with its title: Escape or the backdrop closes it (unless `mayClose` says not now),
 * and it is removed when closed, focus back on `returnFocus`.  It is placed in `parent` (the account control itself,
 * inside the page's own root), so a page that holds its keys and clipboard while one of its dialogs is open (the board:
 * dialog[open] in its root) holds them for this one too.
 * (Plain divs, never footer or section: a page's own rules for those, the notebook's while it loads, don't reach it.) */
function accountDialog(title: string, opts: { parent?: HTMLElement; returnFocus?: HTMLElement | null } = {}, mayClose = () => true): HTMLDialogElement {
  const dlg = document.createElement("dialog");
  dlg.className = "sbacct-dlg";
  dlg.setAttribute("aria-labelledby", "sbacct-dlg-title");
  const h = document.createElement("h2");
  h.id = "sbacct-dlg-title";
  h.textContent = title;
  dlg.append(h);
  const shut = () => { if (mayClose()) dlg.close(); };
  // (a click on the backdrop, outside the dialog's box, closes it; one inside its padding doesn't)
  dlg.addEventListener("click", (e) => {
    const r = dlg.getBoundingClientRect();
    if (e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) shut();
  });
  // (the dialog's keys are its own: Escape closes it (the browser's cancel too), and none reaches the page behind it)
  dlg.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); shut(); }
  });
  dlg.addEventListener("cancel", (e) => { if (e.target === dlg && !mayClose()) e.preventDefault(); });
  dlg.addEventListener("close", () => { dlg.remove(); focusBack(() => opts.returnFocus); });
  (opts.parent ?? document.body).append(dlg);
  return dlg;
}

/** A dialog that only the person closes, whatever is hidden or drawn anew behind it (the one that deletes the account: what
 *  it says comes just as this browser finds nobody signed in): its class, while that holds. */
export const STAYS = "sbacct-stays";
const staying = () => document.querySelector(`dialog.${STAYS}[open]`);
let waits: Element | null = null;
/** The page loaded again: at once, or as such a dialog closes (once, whoever asks for it meanwhile, or a moment after: the
 *  person who chose to stay at the browser's question isn't asked again). Whether at once. */
export function loadAgain(): boolean {
  const dlg = staying();
  if (!dlg && waits) return false;
  if (!dlg) location.reload();
  else if (waits !== dlg) (waits = dlg).addEventListener("close", () => location.reload(), { once: true });
  return !dlg;
}

/** Account…: a modal dialog with the signed-in account's own settings (its email and Sagebrush account id, with a copy
 * button); Escape, Done or the backdrop closes it. */
export function openAccountDialog(a: { email: string; id: string }, opts: { parent?: HTMLElement; returnFocus?: HTMLElement | null } = {}): HTMLDialogElement {
  const dlg = accountDialog("Account", opts);
  for (const rows of accountSections(a)) {
    const sec = document.createElement("div");
    sec.className = "sbacct-sec";
    for (const r of rows) {
      const dl = document.createElement("dl");
      dl.className = "sbacct-row";
      const dt = document.createElement("dt");
      dt.textContent = r.label;
      const dd = document.createElement("dd");
      const v = document.createElement(r.mono ? "code" : "span");
      v.textContent = r.value;
      dd.append(v);
      dl.append(dt, dd);
      if (r.copy) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = "Copy";
        b.setAttribute("aria-label", `Copy ${r.label.toLowerCase()}`);
        b.onclick = async () => {
          try { await navigator.clipboard.writeText(r.value); b.textContent = "Copied"; }
          catch { getSelection()?.selectAllChildren(v); b.textContent = "Selected"; }
          setTimeout(() => (b.textContent = "Copy"), 1500);
        };
        dl.append(b);
      }
      sec.append(dl);
    }
    dlg.append(sec);
  }
  const [done] = footOf(dlg, ["Done", () => dlg.close()]);
  dlg.showModal();
  done.focus();
  return dlg;
}

/** Its buttons, at its foot, the last the one that does it. */
function footOf(dlg: HTMLDialogElement, ...buttons: [string, () => void][]): HTMLButtonElement[] {
  const foot = document.createElement("div");
  foot.className = "sbacct-foot";
  const made = buttons.map(([text, run]) => Object.assign(document.createElement("button"), { type: "button" as const, textContent: text, onclick: run }));
  foot.append(...made);
  dlg.append(foot);
  return made;
}

let closedCard: HTMLDialogElement | null = null, closedSaid = false;
/** The card of a closed account that can still be kept. Escape or the backdrop closes it, and the button in the account's place opens it again. */
function openClosed(c: Closing, out: () => void, returnFocus: HTMLElement): void {
  if (closedCard?.open) return;
  let busy = false;
  const dlg = (closedCard = accountDialog(CLOSED, { returnFocus }, () => !busy)), said = Object.assign(document.createElement("p"), { className: "sbacct-said" });
  said.setAttribute("role", "status");
  dlg.classList.add("sbacct-ask");
  dlg.append(...closingWords(c).map((textContent) => Object.assign(document.createElement("p"), { textContent })), said);
  const [leave, keep] = footOf(dlg, [OUT, () => { dlg.close(); out(); }], [KEEP, async () => {
    busy = leave.disabled = keep.disabled = true;
    said.textContent = KEEPING;
    const is = await keepAccount(c.account, async () => { const a = await readAccount(AbortSignal.timeout(10_000)); return a.state === "none" && a.closing ? { is: "closing", account: a.closing.account } : { is: a.state, ...(a.state === "in" && a.id ? { account: a.id } : {}) }; });
    if (is === "kept") { said.textContent = KEPT; location.reload(); return; }
    busy = leave.disabled = keep.disabled = false;
    said.textContent = is === "not" ? NOT_KEPT : is === "out" ? NOBODY_IN : is === "other" ? OTHER_IN : NOT_KNOWN;
    keep.focus();
  }]);
  leave.className = "sbacct-plain";
  dlg.showModal();
  keep.focus();
}

/** How many hosts this browser is paired with. */
const hostsHere = (): number => { try { const l = JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]"); return Array.isArray(l) ? l.length : 0; } catch { return 0; } };

/** What a sign-out means for them, in words; "" with none. */
const hostsWords = (n = hostsHere()): string => (!n ? "" : n === 1 ? "This browser forgets your computer, and anything not yet sent to it. Pair it again next time." : `This browser forgets your ${n} computers, and anything not yet sent to them. Pair them again next time.`);

/** Sign out, asked first: what this browser forgets (its hosts, paired again after). Cancel has the
 *  focus, so the Enter that chose Sign out in the menu doesn't also answer this. */
export function askSignOut(opts: { parent?: HTMLElement; returnFocus?: HTMLElement | null; /** what stays, where something is said of it */ stays?: string } = {}): Promise<boolean> {
  return new Promise((done) => {
    const dlg = accountDialog("Sign out?", opts), hosts = hostsWords();
    dlg.classList.add("sbacct-ask");
    const say = (text: string) => dlg.append(Object.assign(document.createElement("p"), { textContent: text }));
    if (opts.stays) say(opts.stays);
    if (hosts) say(hosts);
    // (answered at the press: the dialog's close event waits for a frame)
    const [cancel] = footOf(dlg, ["Cancel", () => dlg.close()], ["Sign out", () => { done(true); dlg.close(); }]);
    dlg.addEventListener("close", () => done(false));
    cancel.className = "sbacct-plain";
    dlg.showModal();
    cancel.focus();
  });
}

/** Asks `text`, which ends with "Sign out anyway?". Stay has the focus. */
function askLost(text: string, parent?: HTMLElement): Promise<boolean> {
  return new Promise((done) => {
    const dlg = accountDialog("Sign out?", { parent });
    dlg.classList.add("sbacct-out", "sbacct-lost");
    dlg.append(Object.assign(document.createElement("p"), { textContent: text.replace(/ ?Sign out anyway\?$/, "") }));
    const [stay] = footOf(dlg, ["Stay", () => dlg.close()], ["Sign out anyway", () => { done(true); dlg.close(); }]);
    dlg.addEventListener("close", () => done(false));
    stay.className = "sbacct-plain";
    dlg.showModal();
    stay.focus();
  });
}

// (this browser's files are My files' of one account, open only while it is signed in here (signed-in.ts): whether they
//  were as this page loaded)
const lockedAtLoad = filesLocked();
let leaving = false, listening = false;
/** What a page does with the files it has open (followFiles): `flush` ends the saves under way; `unsaved`: how many edits
 *  aren't saved after; `others`: whether another account was in here since it opened them (Workspace.others); `close` lets go
 *  of the files, for good: `why` is what a save says from then on. */
export type OpenFiles = { flush?: () => unknown; unsaved?: () => number; others?: () => boolean; close: (why: string) => void };
const opened = new Set<OpenFiles>();
const NOBODY = "you're signed out, so this page can't save to these files any more: its text is still here to copy; sign in and reload it to go on";
/** Another account, or nobody, is signed in here now: a page that has the files open saves what it can, lets go of them and
 *  loads again, without them; an edit that couldn't be saved is asked about first. Told to stay, here or at the browser's
 *  own question, the page still has the text, to copy, and saves nothing any more, whoever is signed in after. So is a page
 *  that heard of another account only once that one had gone (`others`), and it isn't loaded again unasked. `back`: also a
 *  page loaded without the files, when their account is signed in again; one that has opened them since (a shared
 *  collection's, say) follows a sign-out as any other does. */
async function followLock(back: boolean) {
  const locked = filesLocked(), files = [...opened, { ...pageHooks(), flush: undefined }];
  const others = !locked && files.some((f) => f.others?.());
  if (leaving || !(others || (locked ? opened.size > 0 || !lockedAtLoad : back && lockedAtLoad))) return;
  leaving = true;
  if (locked || others || opened.size > 0) {
    if (!others) await Promise.all([flushPage(3000), Promise.race([Promise.all(files.map(async (f) => f.flush?.())).catch(() => {}), new Promise((r) => setTimeout(r, 3000))])]);
    if (!locked && !others) return void loadAgain();
    const k = others ? 0 : files.reduce((n, f) => n + (f.unsaved?.() ?? 0), 0);
    const stay = others || (k > 0 && !confirm(unsavedQuestion(k, "Leave it anyway?")));
    // (before the page is loaded again: the browser may ask too, and what comes of that isn't told)
    const why = others || signedInHere() ? OTHERS_WHY : NOBODY;
    for (const f of files) try { f.close?.(why); } catch (e) { console.warn("letting go of the files:", e); }
    // (seen only where the page stays: a question of the browser's holds this back. Behind a dialog that stays: once it's closed)
    const say = () => { const dlg = staying(); if (dlg) dlg.addEventListener("close", () => setTimeout(say, 2000), { once: true }); else showReloadNotice(`${why.charAt(0).toUpperCase()}${why.slice(1)}.`); };
    setTimeout(say, stay ? 0 : 2000);
    if (stay) return;
  }
  loadAgain();
}

/** This page follows who is signed in here from now on: called by every page that opens the workspace, before it does,
 *  whether or not it shows the account; and with what it has open, once it has (the Agents page's: PageHooks). */
export function followFiles(files?: OpenFiles) {
  if (files) {
    opened.add(files);
    // (signed out just as they were opened: heard of already, before this)
    if (filesLocked()) void followLock(false);
  }
  if (listening) return;
  listening = true;
  // (signed in or out in another tab: this one follows; also one come back to as it was left)
  addEventListener("storage", (ev) => { if (ev.key === SIGNED_IN_KEY) void followLock(false); });
  addEventListener("pageshow", (ev) => { if (ev.persisted) void followLock(false); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void followLock(false); });
}

/** The account in `slot` (an element in the page's bar, right of Share); `destroy()` stops a pending read. `look`:
 *  whether something in the list of browsers is worth a look, a dot beside it and on the button. */
export function mountAccount(slot: HTMLElement, host: AccountHost = {}): { ready: Promise<AccountState>; look(on: boolean): void; destroy(): void } {
  if (!document.getElementById("sbacct-css")) {
    const st = document.createElement("style");
    st.id = "sbacct-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  followFiles();
  slot.classList.add("sbacct");
  if (host.side) slot.classList.add("sbacct-side");
  slot.hidden = true;
  // (asked now: until it's read, who is signed in here isn't known (signed-in.ts))
  const begun = accountAsked();
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 10_000);
  let gone = false, offDoc: (() => void) | null = null, looks = false, said = () => {}, deleting: HTMLDialogElement | null = null;
  let leaving = false;
  // (`go` answers false when the page stays after all; `first`: what's open let go of before it, not by it)
  const navigate = async (go: (leave?: () => Promise<boolean>) => void | Promise<void | boolean>, first = true) => {
    if (leaving || gone) return;
    leaving = true;
    try {
      let left = first;
      if (first && host.beforeNavigate && !(await host.beforeNavigate())) return;
      const leave = host.beforeNavigate && (() => { left = true; return host.beforeNavigate!(); });
      if (!gone && (await go(first ? undefined : leave)) === false && left && !gone) host.stayed?.();
    } finally {
      leaving = false;
    }
  };
  const draw = (a: AccountState) => {
    const page = globalThis as { __sbEverywhere?: () => void };
    delete page.__sbEverywhere;
    slot.replaceChildren();
    const closing = a.state === "none" && a.closing;
    slot.hidden = a.state === "none" && !closing;
    if (closing) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "sbacct-in", textContent: "Account closed" });
      const card = () => openClosed(closing, () => void askSignOut({ returnFocus: b, stays: staysClosed(closing) }).then((yes) => (yes ? navigate(signOut, false) : undefined)), b);
      b.onclick = card;
      slot.append(b);
      // (shown once by itself: the page asks again by and by, and draws this anew)
      if (!closedSaid) { closedSaid = true; card(); }
      return;
    }
    // (kept, in another browser)
    if (a.state === "in" && closedCard?.open) closedCard.close();
    if (a.state === "out") {
      const link = document.createElement("a");
      link.className = "sbacct-in";
      link.href = signInUrl(location.pathname + location.search + location.hash);
      link.textContent = "Sign in";
      // (what the page holds that isn't saved yet (its open files' edits, My files' changes) saved before it goes, at
      //  most 8 s; a click with a modifier opens the sign-in elsewhere and leaves this page as it is)
      link.addEventListener("click", (ev) => {
        // (whoever signs in next isn't known until a page reads it: nobody, meanwhile (signed-in.ts))
        void setSignedInHere(null);
        if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || (!pageHooks().flush && !host.beforeNavigate)) return;
        ev.preventDefault();
        // (an open file's edit that couldn't be saved: asked first, never dropped silently)
        void flushPage(8000).then(() => {
          const k = unsavedOpen();
          if (k > 0 && !confirm(unsavedQuestion(k, "Sign in anyway?"))) return;
          void navigate(() => location.assign(link.href));
        });
      });
      slot.append(link);
    }
    if (a.state !== "in") return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sbacct-btn";
    if (host.side) {
      // (the initial in its circle, then the name, as ChatGPT, Claude and CoCalc show it at the foot of theirs)
      const av = document.createElement("span"), nm = document.createElement("span");
      av.className = "sbacct-av"; av.textContent = a.name.charAt(0).toUpperCase() || "?"; av.setAttribute("aria-hidden", "true");
      nm.className = "sbacct-nm"; nm.textContent = a.name;
      btn.append(av, nm);
    } else btn.textContent = a.name.charAt(0).toUpperCase() || "?";
    btn.title = a.email ? `${a.name} (${a.email})` : a.name;
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    const menu = document.createElement("div");
    menu.className = "sbacct-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    const who = document.createElement("div");
    who.className = "sbacct-who";
    const nm = document.createElement("b");
    nm.textContent = a.name;
    who.append(nm);
    if (a.email && a.email !== a.name) { const em = document.createElement("span"); em.textContent = a.email; who.append(em); }
    menu.append(who);
    const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); offDoc?.(); offDoc = null; };
    const item = (text: string, run: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.textContent = text;
      b.onclick = () => { close(); run(); };
      menu.append(b);
      return b;
    };
    item("Account…", () => void openAccountDialog(a, { parent: slot, returnFocus: btn }));
    if (host.settings) item("Settings…", () => host.settings!(btn));
    if (host.storage) item("Sync and storage…", host.storage);
    const browsers = host.browsers && item("Browsers and recovery…", () => host.browsers!()?.());
    if (browsers) browsers.className = "sbacct-browsers";
    const older = host.older && item("Older sync…", () => host.older!()?.());
    said = () => {
      btn.setAttribute("aria-label", `Account: ${btn.title}${looks ? ". Look at your recovery code" : ""}`);
      if (browsers) browsers.title = looks ? "Look at your recovery code" : "";
    };
    said();
    if (host.about) item("About…", () => host.about!(btn));
    // (asked first, here or by My files, whose question it is where it has copies here; and what's open let go of once the
    //  answer is yes)
    item("Sign out", () => void (pageHooks().asks?.() ? Promise.resolve(true) : askSignOut({ parent: slot, returnFocus: btn })).then((yes) => (yes ? navigate(signOut, false) : undefined)));
    // (My files' windows offer it too, where a browser of the person's is in other hands: my-files-keys-ui.ts)
    if (a.everywhere) item("Sign out everywhere…", (page.__sbEverywhere = () => void everywhere(a.id, { parent: slot, returnFocus: btn }, navigate)));
    if (a.deletable && host.deleteAccount) item("Delete account…", () => host.deleteAccount!({ account: a.id, email: a.email, ...(a.days ? { days: a.days } : {}), leave: (go) => navigate(go), mayForget: () => mayForget(true, confirm), forget: () => forgetDeleted(a.id), dialog: (title, mayClose) => (deleting = accountDialog(title, { returnFocus: btn }, mayClose)), over: () => gone }));
    btn.onclick = () => {
      if (!menu.hidden) return close();
      if (browsers) browsers.hidden = !host.browsers!();
      if (older) older.hidden = !host.older!();
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      (menu.querySelector("button") as HTMLButtonElement | null)?.focus();
      const down = (e: PointerEvent) => { if (!slot.contains(e.target as Node)) close(); };
      // (its keys, with the focus in it or on its button: Escape closes it, the focus back on the button, and goes no
      //  further (a board's selection stays); the arrows, Home and End move among its items)
      const key = (e: KeyboardEvent) => {
        const here = slot.contains(document.activeElement);
        // (with the focus elsewhere, in Find say, Escape closes the menu and goes on to whatever has the focus)
        if (e.key === "Escape") { close(); if (here) { btn.focus(); e.preventDefault(); e.stopPropagation(); } return; }
        const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([hidden])')], at = items.indexOf(document.activeElement as HTMLButtonElement);
        const to = e.key === "ArrowDown" ? (at + 1) % items.length : e.key === "ArrowUp" ? (at <= 0 ? items.length - 1 : at - 1) : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
        if (to < 0 || !items.length || !here || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        items[to].focus();
      };
      // (the focus leaving it for anything outside its slot, Shift+Tab back to a board's File say, closes it, as a click
      //  there does (#6462); a focus going nowhere (the window left, or a browser that doesn't focus a clicked button)
      //  leaves it open)
      const leave = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (to && !slot.contains(to)) close(); };
      document.addEventListener("pointerdown", down, true);
      document.addEventListener("keydown", key, true);
      slot.addEventListener("focusout", leave);
      offDoc = () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); slot.removeEventListener("focusout", leave); };
    };
    slot.append(btn, menu);
  };
  // (whichever read, one that fails outright is "none", hidden, as any other error is: never an uncaught rejection)
  const read = host.status ? host.status.then(accountFrom) : readAccount(abort.signal);
  const ready = read.catch((): AccountState => ({ state: "none" })).then(async (first) => {
    clearTimeout(timer);
    const a = await askSite(first, begun);
    if (!gone) draw(a);
    if (a.state !== "none") void followLock(true);
    void lookAtClosed(a.state === "in" && a.id && !a.older ? a.id : null).catch((e) => console.warn("a closed account's key:", e));
    return a;
  });
  void askOwner(askSite, ready).then((w) => (w === "in" && !gone ? othersKeys() : undefined)).catch(() => {});
  return {
    ready,
    look(on) { if (on === looks) return; looks = on; slot.classList.toggle("sbacct-look", on); said(); },
    destroy() { gone = true; abort.abort(); clearTimeout(timer); offDoc?.(); slot.classList.remove("sbacct-look"); slot.replaceChildren(); slot.hidden = true; if (deleting && !deleting.classList.contains(STAYS)) { if (deleting.open) deleting.close(); deleting.remove(); } },
  };
}

/** This browser's site keys (fleet-site-key.ts's database): deleted at sign-out, so a binding made for them can sign
 *  nothing more from this browser (it lapses at its own end, at most 7 days). By name, so no fleet code loads here. */
const SITE_KEY_DB = "sagebrush-site-key-v1";

/** What a page tells the account control (the Agents page sets them): `flush` saves its open files' edits and sends My
 *  files' changes; `unsent` counts the changes still not in Cloud after (null: it can't be known yet); `unsaved` the open files whose edits still
 *  aren't saved after (a save refused: changed elsewhere meanwhile), which leaving the page would drop. */
/** `close`: lets go of the workspace, for good (`why`: what a save says then). `others`: OpenFiles'. `signOut`: asks whether to sign out, and does what it means here, given how many
 *  changes aren't in Cloud (null: not known), once `leave` (what's open let go of) says it may; null where that is the plain question's
 *  (askSignOut; `asks`: whether it isn't). `more`: what else the person is told.
 *  `opening`: whether that can be asked, once My files has opened here or can't; null: nothing to wait for. `begun`: whether
 *  something begun here may still make this browser one of the account's. */
type PageHooks = { /** keeps what was typed a moment ago, and says how much of it only the page has, as it's too long or this browser has no room: whether there's a message, and how many more answers, posts and notes than are kept */ words?: () => { messages: number; answers: number; posts: number; notes: number }; opening?: () => Promise<boolean> | null; begun?: () => Promise<boolean>; /** this browser was forgotten for the sign-out that is asked about, and has to be approved again */ forgotten?: () => boolean; close?: (why: string) => void; others?: () => boolean; asks?: () => boolean; signOut?: (unsent: number | null, leave?: () => Promise<boolean>, more?: string) => Promise<boolean> | null; flush?: () => Promise<unknown>; unsent?: () => Promise<number | null>; unsaved?: () => number };
const pageHooks = (): PageHooks => ((globalThis as { __sbAccountHooks?: PageHooks }).__sbAccountHooks ?? {});
const flushPage = (ms: number) => { const f = pageHooks().flush; return f ? Promise.race([f().then(() => {}, () => {}), new Promise<void>((r) => setTimeout(r, ms))]) : Promise.resolve(); };
const unsavedOpen = () => { try { return pageHooks().unsaved?.() ?? 0; } catch { return 0; } };

/** What leaving asks when an open file's edits aren't saved. */
export const unsavedQuestion = (n: number, then = "Sign out anyway?") =>
  `${n === 1 ? "An open file has" : `${n} open files have`} changes that aren't saved (changed elsewhere meanwhile, or the save failed). ` +
  `Leaving this page drops ${n === 1 ? "them" : "those changes"}: stay to copy or keep them. ${then}`;

const cut = (name: string) => { const c = [...name.trim()]; return c.length > 60 ? `${c.slice(0, 59).join("").trimEnd()}…` : c.join(""); };
/** What a sign-out asks when it takes what isn't sent or saved yet (hostlink/going.ts; null: that can't be told). null: it takes
 *  nothing. A file has its folder where its name alone could be another's. */
export function goingQuestion(g: Going | null): string | null {
  const then = " Sign out anyway?";
  if (!g) return "This browser can't tell whether it still holds messages you haven't sent, or text you typed in a file that isn't saved there. Signing out deletes any." + then;
  const n = (k: number, one: string, more: string) => (k ? [k === 1 ? one : `${k} ${more}`] : []), one = (f: Typed) => g.files.filter((x) => cut(x.name) === cut(f.name)).length === 1;
  const names = g.files.map((f) => `"${cut(f.name)}${!one(f) && f.folder ? ` in ${cut(f.folder)}` : ""}${f.on && ` on ${cut(f.on)}`}"`), rest = names.length - 5;
  const all = [...n(g.messages, "a message", "messages"), ...n(g.sent, "a sent message with no answer yet", "sent messages with no answer yet"), ...n(g.answers, "an answer", "answers"), ...n(g.posts, "a post", "posts"), ...n(g.notes, "a note", "notes"),
    ...(names.length ? [`what you last typed in ${list([...names.slice(0, 5), ...n(rest > 0 ? rest : 0, "1 more file", "more files")])}`] : [])];
  const says = [...(all.length ? [`Signing out deletes what isn't sent or saved yet: ${list(all)}. To keep it, stay, and send or save it first.`] : []),
    ...(g.boards.length ? [`${list(g.boards.map((b) => `"${cut(b)}"`))} ${g.boards.length === 1 ? "is" : "are"} still open. What was typed there last and isn't saved yet is deleted. To keep it, stay, and click outside the note.`] : []),
    ...(g.others ? ["What was typed here with another account isn't deleted: it stays in this browser, for that account."] : [])];
  return says.length ? says.join(" ") + then : null;
}
const list = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

/** What a sign-out asks when changes haven't reached Cloud. */
export const unsentQuestion = (n: number) =>
  `${n} change${n === 1 ? "" : "s"} in My files ${n === 1 ? "hasn't" : "haven't"} reached Cloud yet (this browser is offline, or still saving). ` +
  `${n === 1 ? "It stays" : "They stay"} in this browser and ${n === 1 ? "goes" : "go"} up the next time you're signed in here. Sign out anyway?`;

/** …and when it isn't known whether any haven't (My files still opening, or its files couldn't be read). */
export const UNKNOWN_QUESTION =
  "My files is still opening, so it isn't known yet whether all your changes have reached Cloud. " +
  "Any that haven't stay in this browser and go up the next time you're signed in here. Sign out anyway?";

/** …and when this browser may still become one of the account's, by what was begun here. */
export const BEGUN_QUESTION = "Setting up My files, begun here, may still finish. Look at your list of browsers later. Sign out anyway?";

/** What a sign-out asks when something all the person's agents share, written here, is on no host yet (agents/global/db.ts). */
export const ONLY_HERE_QUESTION =
  "Some changes, such as notes or board posts, are saved only in this browser. Signing out deletes them. Sign out anyway?";
/** …and when this browser can't say whether anything is (it's slow to answer, or can't read it). */
export const MAYBE_ONLY_HERE_QUESTION =
  "This browser can't tell whether your computers have all your bookmarks, notes and board posts. Signing out deletes any that are only here. Sign out anyway?";

/** What the account's deletion asks in the same cases, before the site is asked for anything. */
export const DELETE_ONLY_HERE_QUESTION =
  "Some changes, such as notes or board posts, are saved only in this browser. Deleting your account deletes them too, and nothing brings them back. Delete it anyway?";
export const DELETE_MAYBE_ONLY_HERE_QUESTION =
  "This browser can't tell whether your computers have all your bookmarks, notes and board posts. Deleting your account deletes any that are only here, and nothing brings them back. Delete it anyway?";

/** Keeping a bookmark at sign-in makes it yours here. Only a host can carry it to another browser. */
async function mayForget(deleting: boolean, ask: (text: string) => boolean): Promise<boolean> {
  const here = await lossAtSignOut().catch(() => null);
  if (!here) return ask(deleting ? DELETE_MAYBE_ONLY_HERE_QUESTION : MAYBE_ONLY_HERE_QUESTION);
  const n = here.bookmarks;
  if (!n) return !here.other || ask(deleting ? DELETE_ONLY_HERE_QUESTION : ONLY_HERE_QUESTION);
  const what = n === 1 ? "1 bookmark is" : `${n} bookmarks are`, them = n === 1 ? "it" : "them";
  const more = here.other ? " Other changes saved only here, such as notes or board posts, will also be lost." : "";
  const action = deleting ? "Deleting your account" : "Signing out";
  return ask(`${what} saved only in this browser. ${action} deletes ${them} for good.${more} ${deleting ? "Delete your account" : "Sign out"} anyway?`);
}

/** What a sign-out says of the private links whose keys are in this browser only (share-client/link-keys.ts). */
export const linksGoing = (n: number): string => `You have ${n === 1 ? "1 private link" : `${n} private links`}. After signing out here you can't copy or update ${n === 1 ? "it" : "them"} any more. ` +
  `${n === 1 ? "It goes on working for whoever has it, and you can still end it." : "They go on working for whoever has them, and you can still end them."}`;
/** …and of tries at one that had no answer: the server may have made the link, and only by trying again here is it found. */
export const triesGoing = (n: number): string => `${n === 1 ? "A private link you tried to make here had no answer, so it may exist." : `${n} private links you tried to make here had no answer, so they may exist.`} After signing out here you can't try again to find ${n === 1 ? "it" : "them"}.`;
/** …and when this browser can't say whether it has any. */
export const MAYBE_LINKS_GOING = "This browser can't tell whether it has the keys of private links you made. Signing out deletes any that are here, and then you can't copy or update those links any more.";
/** The account that is signed in here for certain; null: that can't be told now. */
async function surelyIn(): Promise<string | null> {
  const id = ownerNow(), hash = id ? await accountHash(id) : null;
  return id && ownerNow() === id && signedInHere() === hash && !inDoubt() ? id : null;
}
/** Asked only where there are such links, with the links to copy first: whether to sign out. */
async function linksMayGo(): Promise<boolean> {
  const before = await surelyIn(), all = await linksHere(), owner = await surelyIn();
  if (all && !all.length) return true;
  // (only the account's own links are told of and copied. Where it isn't certain whose any of them is, it's only said that keys go)
  const rows = all && owner !== null && owner === before && all.every((x) => x.account === owner) ? all : null;
  const l = (rows ?? []).filter((x) => x.id), tries = (rows ?? []).length - l.length;
  return new Promise((done) => {
    const dlg = accountDialog("Sign out?"), words = rows ? [...(l.length ? [linksGoing(l.length)] : []), ...(tries ? [triesGoing(tries)] : [])] : [MAYBE_LINKS_GOING];
    const said = words.map((textContent) => Object.assign(document.createElement("p"), { textContent }));
    dlg.classList.add("sbacct-out");
    dlg.append(...said);
    const text = l.map((x) => `${x.title}\n${withKey(new URL(`/s/${x.id}`, location.href).href, x.key)}`).join("\n\n");
    // (the clipboard refused: the links themselves, to copy by hand)
    const byHand = () => {
      if (dlg.querySelector("textarea")) return;
      const t = Object.assign(document.createElement("textarea"), { readOnly: true, value: text, rows: 5, ariaLabel: "Your private links" });
      t.style.cssText = "display:block;box-sizing:border-box;width:100%;margin:0 0 10px";
      said[0].after(t);
      t.select();
    };
    const copy: [string, () => void][] = l.length ? [["Copy the links", () => { void (async () => { await navigator.clipboard.writeText(text); made[1].textContent = "Copied"; })().catch(byHand); }]] : [];
    const made = footOf(dlg, ["Stay", () => dlg.close()], ...copy, ["Sign out", () => { done(true); dlg.close(); }]);
    for (const b of made.slice(0, -1)) b.className = "sbacct-plain";
    dlg.addEventListener("close", () => done(false));
    dlg.showModal();
    made[0].focus();
  });
}

/** Said once another account is signed in where keys of private links are left of the one before: maybe the same person's,
 *  and the only ones. No names, no addresses, no number: they may be somebody else's. */
export const OTHERS_KEYS = "This browser still has keys to private links of another account. If you go on, they are removed.";
/** How long Go back waits for the site, before it can be pressed again */
const GO_BACK_MS = 10_000;
let othersAsked: Promise<void> | null = null;
/** Asks that, where it's so, before anything else is done here. Go on: they're removed. Go back: this sign-in ends, and all that
 *  is here stays. Nothing else closes it, and until it's answered no key goes. */
const othersKeys = (): Promise<void> => (othersAsked ??= (async () => {
  const id = await surelyIn(), rows = id === null ? null : await linksHere();
  if (!rows?.some((x) => x.account !== id)) return;
  await new Promise<void>((done) => {
    const dlg = accountDialog("Private links of another account", {}, () => false), said = document.createElement("p"), status = document.createElement("p");
    dlg.classList.add("sbacct-out");
    said.textContent = OTHERS_KEYS;
    status.setAttribute("role", "status");
    dlg.append(said, status);
    const busy = (on: boolean, text = "") => { for (const b of [back, go]) b.disabled = on; status.textContent = text; };
    const [back, go] = footOf(dlg, ["Go back", async () => {
      busy(true, "Signing out…");
      // (only while it's still the account that was asked: never somebody else, signed in since in another tab)
      if ((await surelyIn()) !== id) return location.reload();
      const ok = await fetch(SIGN_OUT_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(GO_BACK_MS) }).then((r) => r.ok, () => false);
      if (!ok) return busy(false, "Couldn't sign out. Try again in a moment.");
      await setSignedInHere(null);
      await deleteDb(SITE_KEY_DB);
      location.reload();
    }], ["Go on", async () => {
      busy(true);
      // (only while it's still the account that was asked)
      if ((await surelyIn()) !== id) return location.reload();
      if (!(await linkKeys.dropOthers(id!).catch(() => false))) return busy(false, "Couldn't remove them. Try again in a moment.");
      dlg.close(); done();
    }]);
    back.className = "sbacct-plain";
    dlg.showModal();
    back.focus();
  });
})().finally(() => { othersAsked = null; }));

/** My files is still opening, and only it can delete this browser's copies of the account's files: waited for, shown, for as
 *  long as the person likes. "on": it's there. "keep": sign out, the copies left. "stay": don't sign out. */
function untilOpen(opening: Promise<boolean>): Promise<"on" | "keep" | "stay"> {
  return new Promise((done) => {
    const dlg = accountDialog("Sign out?"), said = document.createElement("p"), foot = document.createElement("div");
    const button = (text: string, plain: boolean, is: "keep" | "stay") => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = text; if (plain) b.className = "sbacct-plain";
      b.onclick = () => { done(is); dlg.close(); };
      foot.append(b);
      return b;
    };
    dlg.classList.add("sbacct-out");
    foot.className = "sbacct-foot";
    said.setAttribute("role", "status");
    const kept = " Changes that haven't reached Cloud stay in this browser too, and go up the next time you're signed in here.";
    said.textContent = "My files is still opening. Once it's open, this browser's copies of files that are in Cloud can be deleted.";
    const stay = button("Stay", true, "stay"), out = button("Sign out, keep the copies", true, "keep");
    out.title = kept.trim();
    dlg.append(said, ...(hostsWords() ? [Object.assign(document.createElement("p"), { textContent: hostsWords() })] : []), foot);
    dlg.addEventListener("close", () => done("stay"));
    dlg.showModal();
    stay.focus();
    void opening.catch(() => false).then((on) => {
      if (on) { done("on"); return dlg.close(); }
      said.textContent = "My files couldn't be opened, so this browser's copies of your files weren't deleted: they stay here if you sign out." + kept;
      out.textContent = "Sign out all the same";
    });
  });
}

/** Before a sign-out: the page's edits saved and My files' changes sent (at most 8 s); then, if some still haven't
 *  reached Cloud, the person asked (what wasn't sent stays here); and asked last about bookmarks, notes and posts that go with a
 *  sign-out, as no host has them or that can't be told, and about the keys of private links. Whether to sign out. */
export async function signOutGuard(o: Asks = {}): Promise<boolean> {
  let yes = false;
  // (when it last looked counts for this sign-out alone: one that isn't gone on with leaves nothing of it)
  lookedAt(null);
  try { return (yes = await mayGo(o)); } finally { if (!yes) lookedAt(null); }
}
type Asks = { flush?: () => Promise<unknown>; unsent?: () => Promise<number | null>; unsaved?: () => number; confirm?: (text: string) => boolean; lost?: (text: string) => boolean | Promise<boolean>; ms?: number; leave?: () => Promise<boolean>; links?: () => Promise<boolean> };
async function mayGo(o: Asks): Promise<boolean> {
  const hooks = pageHooks();
  const flush = o.flush ?? hooks.flush, unsent = o.unsent ?? hooks.unsent, unsaved = o.unsaved ?? hooks.unsaved;
  const ask = o.confirm ?? ((t: string) => confirm(t)), lost = o.lost ?? o.confirm ?? askLost;
  // (this browser's copies of an account's files are here, and what deletes them isn't yet)
  const opening = o.unsent ? null : hooks.opening?.() ?? null, open = opening ? await untilOpen(opening) : "on";
  if (open === "stay") return false;
  if (flush && open === "on") await Promise.race([flush().then(() => {}, () => {}), new Promise<void>((r) => setTimeout(r, o.ms ?? 8000))]);
  // (an open file's edit the flush couldn't save (refused: changed elsewhere since) is lost by the reload: asked first; or
  //  once what's open is let go of, which keeps such an edit in a copy)
  const drops = () => { let k = 0; try { k = unsaved ? unsaved() : 0; } catch {} return k > 0 && !ask(unsavedQuestion(k)); };
  // (what was typed and isn't sent or saved goes: named before, and again only if letting go of what's open left more of it)
  let told: Going | null | undefined;
  /** whether there's more in `g` than the last question named (null: it couldn't tell) */
  const more = (g: Going | null) => {
    if (told === undefined || !g || !told) return told === undefined || g !== told;
    const was = told, had = new Set(was.files.map((f) => f.at ?? [f.name, f.folder, f.on].join("\n")));
    return (["messages", "sent", "answers", "posts", "notes"] as const).some((k) => g[k] > was[k]) || g.files.some((f) => !had.has(f.at ?? [f.name, f.folder, f.on].join("\n"))) || g.boards.some((b) => !was.boards.includes(b)) || (g.others && !was.others);
  };
  // (My files' own question, where it's asked, is about the whiteboards open elsewhere too, and what is still open may become a
  //  copy as its tab lets go of it: named only once that's done, if it's still kept as text)
  let asks = !o.unsent && open !== "keep" && !!hooks.asks?.();
  const goes = async (whole: boolean): Promise<boolean> => {
    let only = { messages: 0, answers: 0, posts: 0, notes: 0 };
    try { only = { ...only, ...hooks.words?.() }; } catch {}
    // (what is typed from here on isn't in the question, and stays)
    lookedAt(Date.now());
    const g = await goingHere(asks, whole).catch(() => null), of = g && { ...g, messages: Math.max(g.messages, only.messages), answers: g.answers + only.answers, posts: g.posts + only.posts, notes: g.notes + only.notes }, text = goingQuestion(of);
    if (text === null || !more(of)) return true;
    told = of;
    if (!(await lost(text.replace(/ Sign out anyway\?$/, whole && hooks.forgotten?.() ? " This browser was forgotten already: if you stay, it has to be approved again.$&" : "$&")))) return false;
    // (something may have been typed in another tab while the question stood: looked at once more, and asked again if there's more)
    return goes(whole);
  };
  // (asked last, but before anything open is let go of)
  const leave = async () => (await mayForget(false, ask)) && (await (o.links ?? linksMayGo)()) && (await goes(!asks)) && (!o.leave || ((await o.leave()) && !drops() && (await goes(!asks))));
  if (!o.leave && drops()) return false;
  // (what stays here was said, and what wasn't sent)
  if (open === "keep") return leave();
  const n = unsent ? await unsent().catch(() => null) : 0;
  const asked = o.unsent ? null : hooks.signOut?.(n, leave, hostsWords());
  if (asked) {
    if (!(await asked)) return false;
    if (await goes(true)) return true;
    // (the files here are let go of by now: opened again)
    location.reload();
    return false;
  }
  // (it doesn't ask after all: nobody asks about what is open but this)
  asks = false;
  if (!o.unsent && (await hooks.begun?.().catch(() => false)) && !ask(BEGUN_QUESTION)) return false;
  return (n === null ? ask(UNKNOWN_QUESTION) : !(n > 0) || ask(unsentQuestion(n))) && (await leave());
}

/** Sign out: this browser's paired hosts forgotten first (hostlink/sign-out.ts: their records, the device key, every
 *  open host connection in every tab of this site), so the next person to sign in here can't reach them; then the
 *  server's sign-out, the site keys, and the reload. */
async function signOut(leave?: () => Promise<boolean>): Promise<void | boolean> {
  // (not signed out after all: the page stays)
  if (!(await signOutGuard({ leave }))) return false;
  await forgetAs(() => fetch(SIGN_OUT_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" }));
  location.reload();
}
async function forgetAs(ask: () => Promise<unknown>, keysToo = true): Promise<void> {
  // (the computers here may still be the account's before, a moment after another one signed in: what is marked as its own stays)
  const owner = ownerNow(), theirs = owner !== null && (await accountHash(owner)) !== accountsSeen().who;
  // (nobody is signed in here from now: no file made meanwhile is the account's (signed-in.ts))
  await setSignedInHere(null);
  await forgetHosts(ask, askSite, keysToo, theirs);
  await deleteDb(SITE_KEY_DB);
}
/** What this browser forgets once signed out: who was signed in (so every tab closes that account's files), its paired
 *  hosts (as above; the site has signed out already, so there is nothing left to ask it for, only who is signed in now),
 *  and its site keys. */
const forgetHere = (keysToo = true): Promise<void> => forgetAs(async () => {}, keysToo);
/** …once the account has been deleted, and its private links with it: their keys go. Any other key here is another account's, and
 *  nobody has asked about those: they stay, as when this browser can't tell whose they are. */
async function forgetDeleted(account: string): Promise<void> {
  const own = linkKeys.dropOf(account).catch(() => {});
  await forgetHere(false);
  await Promise.race([own, new Promise((r) => setTimeout(r, 3000))]);
}

/** "Sign out everywhere…": its dialog (sign-out-everywhere.ts), in the chunk that also has the account's keys. */
async function everywhere(account: string, at: { parent: HTMLElement; returnFocus: HTMLElement }, leave: (go: () => Promise<boolean>) => Promise<void>): Promise<void> {
  let m: typeof import("./e2e-start");
  try {
    m = await import(/* @vite-ignore */ new URL("/sagebrush-e2e.js", location.href).href);
  } catch {
    return alert("Sign out everywhere didn't load, so nothing was signed out. Check your connection and try again.");
  }
  if (!at.parent.isConnected) return;
  // (asked about edits and My files' changes first, as Sign out asks: before anything is signed out, devices too; not
  //  once the dialog is closed, which stops it)
  // (nor is Sign out's own question about My files asked in it: that one deletes this browser's copies, and this may stay)
  const guarded = (go: () => Promise<boolean>) => leave(async () => (await signOutGuard({ confirm: (t) => dlg.open && confirm(t), lost: async (t) => dlg.open && (await askLost(t, at.parent)) && dlg.open, links: async () => dlg.open && (await linksMayGo()) && dlg.open, unsent: pageHooks().unsent ?? (async () => 0) })) && (await go()));
  const dlg: HTMLDialogElement = m.openSignOutEverywhere({ account, leave: guarded, forget: forgetHere, signedOut: async () => { await forgetHere(); location.reload(); }, dialog: (title, mayClose) => accountDialog(title, at, mayClose) });
  // (found signed out already: the dialog says so and the page isn't loaded again by it; it is once the dialog closes, if
  //  it has that account's files open)
  dlg.addEventListener("close", () => void followLock(false));
}
