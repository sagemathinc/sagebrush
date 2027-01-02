// What the person sees of My files' keys (my-files-keys.ts), as dialogs over the page: the recovery code of a new account,
// whose keys are made without a question; approving this browser from another, or with the recovery code; answering a new
// browser from this one; the list of the account's browsers, with Remove and a new recovery code; and what a sign-out does
// here. And the notice at the top of Files while one of these is waiting (page/files.ts draws it).
//
// - A new browser is approved by its six digits, which the person types into the one that is already in: this one shows
//   none, and nothing is answered before they choose Show code. The name a new browser gives itself is only that.
// - A change of the account's browsers or code needs a sign-in confirmed lately (the server's rule): asked for in place.
// - A new browser gets the person's hosts with the files (hostlink/account-hosts.ts), and a removed one loses them. Not one
//   that came in with the recovery code: it's paired at each host by a link, and another browser says that it came.
// - A recovery code is shown once, on a sheet to print or save, and is never kept here. Its last characters are typed back
//   once it's saved, and all of it whenever the person checks it, from the list: there, what there is if this browser is lost.
//   A dot on the account's button says when to look (needsLook); nothing opens by itself for it.
import { failedTests } from "./e2e/floor-words";
import type { LockedOut } from "./e2e/device-keys";
import { browserName } from "./browser-name";
import type { MyFiles, MyFilesView } from "./my-files";
import { ROOM, type Setting } from "./my-files-room";
import { longWait } from "./volume-following";
import { canSayYes, takes, type Shown } from "./my-files-other";
import { DriveKeys, wantsSignIn, type Device } from "./my-files-keys";
import { download, leftWords, saveBlob } from "./place-download";
import { and, type AccountHosts, type Asked, type FoundHost } from "./hostlink/account-hosts";
import { copyWaitWords } from "./hostlink/copy-waits";
import type { HostSaid } from "./hostlink/drop-at";
import { signedInAgain, signInAgainUrl } from "./sign-in-again";
import { canEnd, endOthers, notOwed, owe, owed, settled } from "./end-sign-ins";
import { plainCode } from "./site-recovery.mjs";
import { docSyncOrigin } from "./doc-sync-switch";
import { askComputers } from "./computers-left";
import { alsoIn, askRelayLeft, letIn, CODE_OPENS, STILL_READS } from "./relay-left";

export const KEYS_UI = {
  /** browsers that wait looked for this often, while the page is seen */
  askMs: 10_000,
  /** how often an enrollment's two sides look for each other's message */
  pollMs: 1500,
  /** how long something being done may take before it's said that it does, and what the person can do */
  slowMs: 20_000,
  /** how long a sign-out waits for the list of the account's browsers */
  listMs: 8000,
  /** a removal's last step tried again this often while its dialog is open */
  finishMs: 5000,
  /** files listed at a time, of those that can only be copied */
  rows: 200,
  /** a recovery code last seen in the person's hands this long ago is worth a look */
  checkMs: 180 * 86_400_000,
  /** an account's only browser, in it for this long, that doesn't know whether there is a saved code: worth a look */
  unknownMs: 7 * 86_400_000,
};

export type Notice = { key: string; text: string; acts: { label: string; run(): void; primary?: boolean; title?: string }[] };

type Kids = (Node | string)[];
/** What a removal does to the account's other sign-ins (end-sign-ins.ts), before it's pressed: nothing where the site can't do it. */
/** …of a browser that is removed (`one`), or of some: what was typed there for the computers is out of sight once it reads the
 *  removal itself. Whether it's deleted then or waits there isn't known here (e2e/removed-by.ts). */
const typedGoes = (one: boolean) => `Once ${one ? "it hears" : "they hear"} of this, ${one ? "it no longer shows" : "they no longer show"} what was typed there for your computers, in chats or files, and isn't sent or saved yet. That text may still be on ${one ? "that device" : "those devices"}.`;
const outWords = (can: boolean) => (can ? [p("Your other browsers are signed out too: sign in there again to go on. What you typed in those stays, and your computers stay connected."), p("If somebody else may have that device, secure your email first: whoever reads it could sign in again.")] : []);
/** What waits, once somebody is removed and that failed. */
const stillIn = (names: string[]) => `${and(names.map((n) => `“${n}”`))} ${names.length === 1 ? "is" : "are"} removed, and in at most 15 minutes ${names.length === 1 ? "it" : "they"} can't open your files any more. But ${names.length === 1 ? "it is" : "they are"} still signed in, like your other browsers.`;
const h = (tag: string, props: Record<string, unknown> = {}, ...kids: Kids): HTMLElement => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const p = (text: string, cls = "") => h("p", { textContent: text, className: cls });
/** Hosts to forget: each with a box that is ticked already. */
const ticks = (l: { id: string; name: string }[]) => {
  const its = l.map((host) => ({ host, box: h("input", { type: "checkbox", checked: true }) as HTMLInputElement }));
  return { n: its.length, list: h("div", { className: "mfk-list" }, ...its.map((t) => h("label", { className: "mfk-tick" }, t.box, h("span", { textContent: t.host.name })))), ticked: () => its.filter((t) => t.box.checked).map((t) => t.host.id) };
};
/** What the hosts answered: one that still lets a browser in, in red, with what to type there. */
const answers = (l: HostSaid[]) => l.flatMap((x) => [p(x.text, x.bad ? "mfk-bad" : ""), ...(x.run ? [h("pre", { textContent: x.run })] : [])]);
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;
const cancelled = () => Object.assign(new Error("cancelled"), { code: "cancelled" });
/** (of a browser that may be the only one that can finish a removal) */
const FINISHER = "One of them may have to finish removing another: without it, your files can only be looked at and copied.";
/** Names in a sentence, not all of very many. */
const list = (l: string[]) => and(l.length > 6 ? [...l.slice(0, 5), `${l.length - 5} more`] : l);
const digits = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

const CSS = `
dialog.mfk { box-sizing: border-box; margin: min(16vh, 140px) auto auto; width: min(460px, 94vw); padding: 16px 20px; border: 1px solid var(--line, #d4d4cb); border-radius: 12px; background: var(--card, var(--cell, #fff)); color: inherit; font: 14px/1.5 system-ui, sans-serif; }
dialog.mfk::backdrop { background: rgba(0, 0, 0, .3); }
dialog.mfk h3 { margin: 0 0 8px; font-size: 17px; outline: none; }
dialog.mfk p { margin: 0 0 10px; overflow-wrap: anywhere; }
dialog.mfk .mfk-bad { color: var(--err, #a33); }
dialog.mfk .mfk-small { font-size: 13px; opacity: .8; }
dialog.mfk .mfk-acts { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin: 14px 0 0; }
dialog.mfk button { font: inherit; padding: 6px 13px; border-radius: 8px; border: 1px solid var(--line, #d4d4cb); background: transparent; color: inherit; cursor: pointer; }
dialog.mfk button.primary { background: var(--accent2, #4a6b49); border-color: var(--accent2, #4a6b49); color: light-dark(#fff, #10140f); }
dialog.mfk button:disabled { opacity: .5; cursor: default; }
dialog.mfk input[type=text], dialog.mfk input[type=password] { box-sizing: border-box; width: 100%; font: inherit; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line, #d4d4cb); background: transparent; color: inherit; }
dialog.mfk input.mfk-six { font: 600 26px/1.2 ui-monospace, monospace; letter-spacing: .12em; text-align: center; }
dialog.mfk .mfk-digits { font: 600 34px/1.2 ui-monospace, monospace; letter-spacing: .08em; text-align: center; margin: 14px 0; user-select: all; }
dialog.mfk pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 600 15px/1.6 ui-monospace, monospace; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line, #d4d4cb); margin: 0 0 10px; user-select: all; }
dialog.mfk .mfk-list { display: flex; flex-direction: column; gap: 6px; margin: 0 0 10px; max-height: 45vh; overflow: auto; }
dialog.mfk .mfk-row { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--line, #d4d4cb); border-radius: 8px; }
dialog.mfk .mfk-row small { grid-column: 1; opacity: .75; }
dialog.mfk .mfk-row b { font-weight: 600; overflow-wrap: anywhere; }
dialog.mfk .mfk-row button { grid-row: 1 / span 2; grid-column: 2; }
dialog.mfk .mfk-safe { display: grid; grid-template-columns: auto 1fr auto; gap: 8px 10px; align-items: center; margin: 14px 0 0; padding: 12px 0 0; border-top: 1px solid var(--line, #d4d4cb); font-size: 13px; }
dialog.mfk .mfk-safe i { box-sizing: border-box; width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid currentColor; opacity: .45; }
dialog.mfk .mfk-safe i.ok { background: var(--accent2, #4a6b49); border-color: var(--accent2, #4a6b49); opacity: 1; }
dialog.mfk .mfk-safe i.look { background: #c08a00; border-color: light-dark(#c08a00, #af7f15); opacity: 1; }
dialog.mfk .mfk-safe i.none { visibility: hidden; }
dialog.mfk .mfk-safe i.none + span { opacity: .75; }
dialog.mfk .mfk-safe button { padding: 3px 10px; }
dialog.mfk .mfk-safe span.wide { grid-column: 2 / span 2; }
dialog.mfk label.mfk-tick { display: flex; gap: 8px; align-items: baseline; margin: 0 0 8px; }
`;

/** what shows a host's link, on its computer */
const PAIR_RUN = "~/.sagebrush-host/bin/current pair";

type Button = { label: string; primary?: boolean; title?: string };
/** One dialog, its content changed as a flow goes on. Escape is its Cancel where it has one. */
class Box {
  private static made = 0;
  readonly n = ++Box.made;
  readonly el: HTMLDialogElement;
  private readonly title = h("h3", { tabIndex: -1 });
  private readonly body = h("div");
  readonly stop = new AbortController();
  private escape = true;
  constructor(title: string) {
    if (!document.getElementById("mfk-css")) document.head.append(h("style", { id: "mfk-css", textContent: CSS }));
    this.title.id = "mfk-title";
    this.el = h("dialog", { className: "mfk" }, this.title, this.body) as HTMLDialogElement;
    this.el.setAttribute("aria-labelledby", this.title.id);
    this.el.addEventListener("cancel", (e) => { if (!this.escape) e.preventDefault(); });
    this.el.addEventListener("close", () => { this.el.remove(); this.stop.abort(); });
    // (its keys are its own: the page's shortcuts don't hear them)
    this.el.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.append(this.el);
    this.name(title);
    this.el.showModal();
    // (never on a button: a key meant for what the person was typing in answers nothing)
    this.title.focus();
  }
  name(title: string) { this.title.textContent = title; }
  close() { if (this.el.open) this.el.close(); this.stop.abort(); }
  /** Closed by the page, not by the person: what it asked is over. */
  over = false;
  end() { this.over = true; this.close(); }
  get closed() { return this.stop.signal.aborted; }
  /** `kids` with the buttons under them; the label of the one chosen. The dialog closed: a "cancelled" error. `live`: given
   *  what highlights another of the buttons. */
  async ask(kids: Kids, buttons: Button[], o: { escape?: boolean; focus?: HTMLElement; enter?: string; live?: (light: (label: string) => void) => void } = {}): Promise<string> {
    if (this.closed) throw cancelled();
    this.escape = o.escape ?? true;
    return new Promise((done, no) => {
      this.stop.signal.addEventListener("abort", () => no(cancelled()), { once: true });
      const acts = h("div", { className: "mfk-acts" });
      const all = buttons.map((b) => h("button", { type: "button", textContent: b.label, className: b.primary ? "primary" : "", ...(b.title ? { title: b.title } : {}), onclick: () => done(b.label) }));
      acts.append(...all);
      this.body.replaceChildren(...kids, acts);
      o.live?.((label) => { for (const b of all) b.className = b.textContent === label ? "primary" : ""; });
      if (o.focus) {
        o.focus.focus();
        if (o.enter) o.focus.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(o.enter!); } });
      } else this.title.focus();
    });
  }
  /** `kids`, while something goes on; with `buttons`, each its own handler. */
  say(kids: Kids, buttons: (Button & { run(): void })[] = [], escape = buttons.length > 0) {
    if (this.closed) return;
    this.escape = escape;
    const acts = h("div", { className: "mfk-acts" });
    for (const b of buttons) acts.append(h("button", { type: "button", textContent: b.label, className: b.primary ? "primary" : "", onclick: b.run }));
    this.body.replaceChildren(...kids, ...(buttons.length ? [acts] : []));
  }
  /** `f`, and again once the person has signed in again, in a tab of its own, when it wants that. `why`: said the first
   *  time. */
  async signedIn<T>(what: string, f: () => Promise<T>, why = "Sign in again first, so that we know it's you.", no = "Cancel"): Promise<T> {
    for (let again = false; ; again = true) {
      this.say([p(what)]);
      const slow = setTimeout(() => { if (!this.closed) this.say([p(what), p("This takes longer than usual. Keep this page open: it's still being tried. If nothing changes, load the page again and look whether it was done.")]); }, KEYS_UI.slowMs);
      let say: string | undefined;
      try { return await f(); } catch (e) { if (!wantsSignIn(e)) throw e; say = (e as { say?: string }).say; } finally { clearTimeout(slow); }
      if ((await this.ask([p(say ?? (again ? "You haven't signed in again yet." : why))], [{ label: no }, { label: "Sign in", primary: true }])) === no) throw cancelled();
      window.open(signInAgainUrl(), "_blank");
      this.say([p("Sign in in the new tab. It goes on here by itself.")], [{ label: no, run: () => this.close() }]);
      await signedInAgain(this.stop.signal);
      if (this.closed) throw cancelled();
    }
  }
}

const EARLIER = "My files can't be set up for this account yet: it has files synced by the notebook page. They are still there, and nothing changes for them.";
type Behind = { own: boolean; folders: number };
const folders = (n: number) => (n === 1 ? "one folder saved from your computers" : `${n} folders saved from your computers`);
const those = (x: Behind) => and([...(x.own ? ["My files"] : []), ...(x.folders ? [folders(x.folders)] : [])]);
/** How much of a removal, or a new code, is still to be done, where it's more than one. */
const toGo = (x: Behind | null) => (x && x.folders + (x.own ? 1 : 0) > 1 ? ` Still to go: ${those(x)}.` : "");
/** What a new browser couldn't do before it is. (null: what is left isn't known) */
const until = (x: Behind | null) => {
  const files = "could only look at My files and copy them", none = (l: string) => `couldn't open ${l} at all`;
  return `a new browser ${!x || !(x.own || x.folders) ? `${files}, and ${none("folders saved from your computers")}` : [...(x.own ? [files] : []), ...(x.folders ? [none(folders(x.folders))] : [])].join(", and ")}`;
};
/** …and which one has to stay for it. */
const stay = (x: { name: string; current: boolean } | null) => (!x ? "" : x.current ? " Keep this browser until this is finished." : ` Keep “${x.name}” until this is finished.`);
type Left = Behind & { over?: number; closed?: Behind };
/** How a removal is asked for (e2e/device-keys.ts removeDevice). */
type Along = { anyway?: boolean; tell?: boolean };
/** Why nothing was changed: what couldn't be brought along. */
function keysLeft(e: Left): string {
  const n = e.folders + (e.own ? 1 : 0), over = e.over ?? 0, also = n > over;
  return `Nothing was changed, and your recovery code works as before: ${[...(also || !n ? [`the ${n === 1 ? "key" : "keys"} of ${n ? those({ own: e.own, folders: e.folders - over }) : "your files"} couldn't be brought along just now`] : []), ...(over ? [`there ${over === 1 ? "is one folder" : `are ${over} folders`} more than can be brought along at once`] : [])].join(", and ")}.`;
}
/** Words for what went wrong, by its code. */
function wrong(e: unknown): string {
  switch (codeOf(e) ?? (e as { why?: string } | null)?.why) {
    case "expired": return "It took too long. Start again.";
    case "mismatch": return "Those weren't the same digits, so nothing was added. If you typed them as shown, someone may be interfering: start again, and tell us if it happens again.";
    case "stale": return "Your browsers changed meanwhile. Start again.";
    case "busy": return "This is open in another tab already.";
    case "none": return "That code isn't in use: another tab gave it up, or made a newer one.";
    case "limit": return "Too many tries at once. Try again in a few minutes.";
    case "keys_gone": return "The keys of this account's files are gone from the server, so nothing was set up. Every file here is kept.";
    case "plaintext_log": return EARLIER;
    case "code_replaced": return "This browser came in with a recovery code that has been replaced since. For a week after that, it can only remove itself and browsers it let in, and can't replace the code.";
    case "recovery_failed": return "That code doesn't open your files.";
    case "older_epoch_unseen": case "no_row_for_epoch": return "Removing a browser wasn't finished, so this can't go on yet. Open Sagebrush in a browser that has your files: it finishes by itself. Nothing was changed here, and your code stays good.";
    case "keys_left": return keysLeft(e as unknown as Left);
    case "unconfirmed": return "It isn't known yet whether that worked. Reload this page to see.";
    case "key_lost": return "This browser's key for your files can't be read. Reload the page: Files says what you can do.";
    case "no_crypto": return `This browser can't keep keys safely${failedTests(e)}. Update it, or use another.`;
    case "other_account": return "Another account is signed in to this browser now. Reload this page.";
    case "forked": case "chain_fork": case "chain_reset": case "chain_unanchored": case "unsupported_op": return "This browser can't check your keys. Reload the page, and try again.";
    default: return navigator.onLine === false ? "This browser is offline. Try again once it isn't." : "That didn't work. Check your connection and try again.";
  }
}

/** What keeps somebody else from signing in again, by how this session signed in (/api/share/me); where that isn't known, in
 *  words that fit any. */
async function signsInWith(): Promise<{ change: string; link?: HTMLElement }> {
  const how = await fetch("/api/share/me", { credentials: "same-origin", signal: AbortSignal.timeout(3000) }).then(async (r) => (r.ok ? ((await r.json()) as { signed_in_with?: unknown }).signed_in_with : null)).catch(() => null);
  if (how === "google") return { change: "change your password at Google", link: h("p", {}, h("a", { href: "https://myaccount.google.com/signinoptions/password", target: "_blank", rel: "noopener noreferrer", textContent: "Change your password at Google" })) };
  return { change: how === "password" ? "change your Sagebrush password" : how === "magic" ? "change the password of your email account, where your sign-in codes arrive" : how === "passkey" ? "remove any passkey that isn't yours" : how === "sso" ? "change the password of your organization's account" : "change the password you sign in with" };
}

/** What the questions need of My files; a page that runs none gives a stand-in (cloud-boot.ts bootAsker). */
export type KeysHost = Pick<MyFiles, "onChange" | "unlock" | "recheck" | "clear" | "lookOther" | "useHere"> & Partial<Pick<MyFiles, "space" | "setSpace" | "keyNotes" | "readKeyNotes">> & { readonly view: Pick<MyFilesView, "waits" | "state" | "need" | "vid" | "pending" | "other"> };

/** (what a browser or a password app offers to keep is a password: the sign-in page is on this site too) */
const NOTE = "It isn't your password. Keep it as a note, not as this site's password.";
const CLEARED = "Your files open only in this browser, and an iPhone or iPad can clear a site's data when you haven't been there for a while. Without the code, nobody could open them any more.";
/** Whether this browser's storage may go by itself while the person is away: every browser on an iPhone or iPad, unless the
 *  site is on the home screen. (An iPad says it's a Mac, one with a touch screen.) */
export const clearsItself = (n = navigator as Navigator & { standalone?: boolean }): boolean =>
  !n.standalone && (/iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1));
/** Whether `what` wasn't asked yet in this visit; from now on it was. (`here`: on this page, whatever the tab can keep) */
const here = new Set<string>();
const askedOf = (what: string): boolean => { if (here.has(what)) return true; try { return !!sessionStorage.getItem(ASKED + what); } catch { return false; } };
function once(what: string): boolean {
  if (here.has(what)) return false;
  here.add(what);
  try { if (sessionStorage.getItem(ASKED + what)) return false; sessionStorage.setItem(ASKED + what, "1"); } catch {}
  return true;
}

/** Why a dialog opens: the person chose it, nobody did, or it is this tab's whatever another one asks. */
type How = "chosen" | "auto" | "here";

const UNREAD = "Your account has a list of your computers, but this browser can't read it: a browser that was removed changed it last. Another of your browsers may still open it: open Sagebrush there first.";
const ANEW = "A new list takes its place once you add a computer here by its link, and the old one is gone then.", MISSING = "A browser you removed has changed your list of computers. A computer may be missing from it.";
/** A name as it's shown in a question. */
const short = (s: string) => { const l = [...s]; return l.length > 40 ? `${l.slice(0, 39).join("")}…` : s; };
/** What the hosts answered to a removal, once they did, while something else is asked. */
const heard = (told?: Promise<HostSaid[]>): Node[] => { if (!told) return []; const at = h("div"); void told.then((l) => at.replaceChildren(...answers(l))); return [at]; };
const NOT_TOLD = "Your computers may not have been told yet, and may still let it in. That's tried again by itself.";

export class KeysUI {
  private box: Box | null = null;
  /** the last dialog there was, by its number: kept itself, what was typed in it would be too */
  private last = 0;
  /** the last dialog gone, its lock too */
  private ended: Promise<void> = Promise.resolve();
  private readonly subs = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private asking = false;
  private stopped = false;
  /** the browsers that wait, answered or put off here */
  private readonly answered = new Set<string>();
  private code: { has: string[]; left: string[] } | null = null;
  /** a browser being locked out, which stopped halfway */
  private lock: LockedOut | null = null;
  /** the browsers removed while the other sign-ins of the account haven't ended yet */
  private out: ReturnType<typeof owed> = null;
  private offered = false;
  /** the sheet with the code is shown */
  private sheet = false;
  /** (unsafe) as it was last told */
  private wasUnsafe: "save" | "check" | null = null;
  private checking = false;
  /** (this browser's tabs: `code`, the code was saved, or another one put in use) */
  private readonly tabs = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-myfiles-code") : null;
  private seen: Device | null = null;

  /** the browsers asked about that came in with the recovery code, answered or put off in this page */
  private readonly askedIn = new Set<string>();
  /** …and the hosts of an earlier list */
  private readonly askedOf = new Set<string>();

  /** `busy`: the page has something of its own open, and isn't asked about a new browser over it. */
  constructor(private readonly mf: KeysHost, private readonly keys: DriveKeys, private readonly email = "", private readonly busy: () => boolean = () => false, private readonly hosts: AccountHosts | null = null) {
    hosts?.onChange(() => { this.changed(); void this.look(); });
    keys.onChange(() => { void this.known(); this.changed(); });
    mf.onChange((v) => { this.changed(); this.offer(v); });
    this.timer = setInterval(() => void this.look(), KEYS_UI.askMs);
    document.addEventListener("visibilitychange", this.looked);
    if (this.tabs) this.tabs.onmessage = () => void this.reread();
  }
  private readonly looked = () => { void this.look(); if (this.mf.view.need === "others") this.offer(this.mf.view); void this.askSafe(); };
  onChange(f: () => void): () => void { this.subs.add(f); return () => this.subs.delete(f); }
  private changed() { this.wasUnsafe = this.unsafe(); for (const f of this.subs) try { f(); } catch (e) { console.warn("my files:", e); } }

  private shown(b: Box): Box { this.last = b.n; return (this.box = b); }

  /** What waits for the person, for the top of Files. */
  notice(): Notice | null {
    const v = this.mf.view, act = (label: string, run: () => void, title?: string) => ({ label, run, primary: true, ...(title ? { title } : {}) });
    const kept = v.pending ? ` ${v.pending} change${v.pending === 1 ? " is" : "s are"} kept here until then.` : "";
    const say = (key: string, text: string, ...acts: Notice["acts"]): Notice => ({ key: key + text, text, acts });
    if (v.state === "locked") switch (v.need) {
      case "setup": return say("setup", "Your files are only in this browser.", act("Set up My files", () => void this.setUp()));
      case "earlier": return say("earlier", EARLIER);
      case "approve": case "removed": return say("approve", "Your files are in Cloud. Approve this browser to open them here." + kept, act("Approve this browser", () => void this.approve()));
      case "finishing": return say("finishing", "Your other browser is adding this one. Keep Sagebrush open there." + kept, act("Start over", () => void this.startOver()));
      case "others": return say("others", "Your files open here once you've said which of your other browsers stay." + kept, act("Choose", () => void this.choose()));
      case "sign_in": return say("sign_in", "Sign in again to finish setting up My files." + kept, act("Sign in", () => void this.goOn()));
      case "unseen": return say("unseen", "Open Sagebrush in a browser that has your files: it has to finish removing one." + kept, act("Try again", () => void this.mf.unlock()), { label: "I have none", run: () => void this.older() });
      case "gone": return say("gone", "The keys of your files are gone from the server, so nothing is synced. Every file here is kept.");
      case "refused": return say("refused", "This browser can't check your keys, so nothing is synced. Every file here is kept.", act("Reload", () => location.reload()));
      case "lost": return say("lost", "This browser can't read its key for your files, so nothing is synced in this tab. Every file here is kept." + kept, act("What now?", () => void this.forgetLost()));
    }
    if (v.state === "other-sync") return say("other", !v.other?.on ? "This browser has files of an earlier sync." : v.other.otherAccount ? "This browser's files are synced with another account, and only while it is signed in." : "This browser's files are synced by the notebook page.", act("Use My files here instead…", () => void this.useHere()));
    const d = this.keys.current;
    if (!d) return null;
    if (this.lock) { const { lock } = this; return say("lock", `Locking out “${lock.name}” isn't finished: ${halfOut(lock)}`, act("Finish", () => void this.finishLock(lock)), { label: "Leave it so", run: () => void this.leaveLock() }); }
    if (this.out?.gone) return say("signins", stillIn(this.out.names), act("Sign them out", () => void this.finishOut()));
    // (nothing goes up meanwhile, or all of it does: the volume's next key waits for this, or none does)
    const waits = v.waits === undefined ? "" : ` Until then, what you change is only here.${longWait(v.waits) ? ` Nothing has been saved in Cloud since ${longWait(v.waits)}.` : ""}`;
    if (this.keys.unfinished && this.keys.ofCode) return say("unfinished", (this.keys.unfinished === "sign_in" ? "Sign in again to finish replacing your recovery code." : `Replacing your recovery code isn't finished yet.${toGo(this.keys.left)}${stay(this.keys.keep)}`) + waits, act(this.keys.unfinished === "sign_in" ? "Finish" : "Try again", () => void this.finish()));
    if (this.keys.unfinished === "sign_in") return say("unfinished", `Removing a browser isn't finished: sign in again first.${stay(this.keys.keep)}${waits}`, act("Finish", () => void this.finish()));
    if (this.keys.unfinished) return say("unfinished", `Removing a browser isn't finished yet.${toGo(this.keys.left)} Until it is, ${until(this.keys.left)}.${stay(this.keys.keep)}${waits}`, act("Try again", () => void this.finish()));
    // (one that waits for a browser that nobody can name isn't a thing to press for)
    if (this.keys.copies.length && (this.keys.keep || this.keys.copies.some((c) => c.why !== "unseen"))) return say("copies", `Some of the folders saved from your computers aren't ready yet: ${until({ own: false, folders: this.keys.copies.length })}.${stay(this.keys.keep)}`, act("Try again", () => void this.finish()));
    const n = this.mf.keyNotes?.(), read = act("OK", () => { this.mf.readKeyNotes!(); this.changed(); });
    if (n?.otherKey) return say("otherkey", "This browser had another key for My files than your other browsers. It has the right one now. Nothing was deleted: what was only here went up again, and of files that differed both versions are here.", read);
    if (n?.removed.length) return say("wereremoved", `Just before My files got its new key, another browser removed ${n.removed.length === 1 ? `“${n.removed[0]}”` : `${n.removed.length} files: ${and(n.removed.slice(0, 5).map((x) => `“${x}”`).concat(n.removed.length > 5 ? [`${n.removed.length - 5} more`] : []))}`}. If that wasn't you, put ${n.removed.length === 1 ? "it" : "them"} back from Trash.`, read);
    if (this.code) return say("code", `Your new recovery code isn't in use yet: ${this.opens(this.code)}`, act("Finish", () => void this.newCode()));
    if (this.unsafe() === "save") return say("unsafe", `Not safe yet: save your recovery code. ${CLEARED}`, act("Get a new code", () => void this.newCode()));
    if (this.unsafe()) return say("unsafe", `Not safe yet: this browser doesn't know whether you saved your recovery code. ${CLEARED}`, act("Check it", () => void this.safe("chosen")));
    if (d.recoveryUnconfirmed && !this.sheet) return say("unsaved", "You haven't saved a recovery code. Without one, nobody can open your files if you lose this browser.", act("Get a new code", () => void this.newCode()));
    const x = this.hosts?.asks()[0];
    if (x) return say("letin", `“${x.name}” came in with the recovery code. ${x.hosts.length ? "It can't use your computers." : `It added ${and(x.added)}.`}`, act("Answer", () => void this.cameIn(x)));
    const h = this.hosts?.found()[0];
    if (h) return say("found", `An earlier list of your computers has one listed as “${short(h.name)}”. It isn't used until you say so.`, act("Answer", () => void this.useFound(h)));
    if (this.hosts?.suspect) return say("missing", MISSING, act("OK", () => this.hosts!.toldSuspect()));
    if (this.hosts?.unread) return say("unread", `${UNREAD}${this.hosts.names().length ? "" : ` ${ANEW}`}`, ...(this.hosts.names().length ? [act("Begin a new list…", () => void this.beginList())] : []));
    return null;
  }
  /** Whether the person's files open in this browser alone, one that may be cleared by itself, and nothing here says that
   *  anybody has the code ("save": nobody has; "check": it isn't known, as another browser, gone since, let this one in): it
   *  isn't put off for later there. */
  unsafe(): "save" | "check" | null {
    const d = this.keys.current;
    return !d || this.sheet || d.recoverySaved || !d.alone || !clearsItself() ? null : d.recoveryUnconfirmed ? "save" : "check";
  }
  /** What this browser keeps of its code read again: another tab may have saved it, or put a new one in use. */
  private async reread() {
    const was = this.keys.current;
    if (!was || this.stopped) return;
    await this.keys.need().catch((e) => console.warn("my files: keys", e));
    const d = this.keys.current;
    if (d && d !== was) { this.seen = d; this.code = await d.recoveryCode().status().catch(() => this.code); this.lock = await d.lockedOut().catch(() => this.lock); }
    if (!this.stopped) this.changed();
  }
  /** The person has `d`'s code, or keeps the old one: this browser's other tabs told. */
  private async codeSaved(d: Device) {
    await this.keys.codeSaved(d);
    if (!this.stopped) this.tabs?.postMessage({ t: "code" });
  }
  /** …asked about once a visit: Files, where it is said all the while, isn't in sight on a phone. (Counted once it's shown:
   *  not while another tab asks something.) */
  private async askSafe() {
    const may = () => !this.stopped && !this.box && !this.busy() && document.visibilityState === "visible" && !!this.unsafe() && !askedOf("safe");
    if (this.checking || !may()) return;
    this.checking = true;
    try { await this.reread(); } finally { this.checking = false; }
    if (may()) await this.safe("auto");
  }
  private safe(how: How): Promise<void> {
    return this.flow("Not safe yet", async (b) => {
      once("safe");
      const d = this.keys.current;
      if (!d) return;
      // (a new code begun, and left before it was in use: to finish, or to give up)
      if (this.code) return this.replaceCode(b, d);
      const check = this.unsafe() === "check", have = "I have my code", get = "Get a new code";
      const did = await b.ask([p(CLEARED), p(check ? "This browser doesn't know whether you saved your recovery code. Check the one you have, or get a new one: the old one stops working then."
        : "Get a new recovery code and save it. The one you were shown before stops working then.")], [{ label: "Close" }, ...(check ? [{ label: have }] : []), { label: get, primary: true }]);
      if (did === have) await this.checkCode(b, d); else if (did === get) await this.replaceCode(b, d, true);
    }, how);
  }
  /** Which code opens what, while one is being replaced. */
  private opens(s: { has: string[]; left: string[] }) {
    return s.has.length ? `the new one opens your ${s.has.join(" and ")}, the old one still your ${s.left.join(" and ")}.` : "the old one still works.";
  }

  private async known() {
    const d = this.keys.current;
    if (!d || d === this.seen) return;
    this.seen = d;
    try {
      this.code = await d.recoveryCode().status();
      this.lock = await d.lockedOut();
      await this.lookOut(d);
      this.changed();
      // (an approval that was under way as a page closed)
      await d.resumeEnrollments();
      if (!this.stopped && !this.busy()) await this.held(d);
      void this.askSafe();
    } catch (e) { console.warn("my files: keys", e); }
  }

  /** One dialog at a time in this browser; `f` its flow, whose errors are said in it. `how`: what the person chose is told
   *  when another tab asks already ("auto", which nobody chose, isn't); "here", in this tab whatever another one asks. One closed
   *  whose flow is still ending is waited for: what is pressed as it goes isn't lost. */
  private async flow(title: string, f: (b: Box) => Promise<void>, how: How = "chosen"): Promise<void> {
    const going = this.box;
    if (going) {
      if (!going.closed) return;
      await this.ended;
      if (this.box || this.last !== going.n) return; // (another one was shown since)
    }
    let ended = () => {};
    this.ended = new Promise((r) => { ended = r; });
    try { await this.run(title, f, how); } finally { ended(); }
  }
  private async run(title: string, f: (b: Box) => Promise<void>, how: How): Promise<void> {
    const run = async (f: (b: Box) => Promise<void>) => {
      if (this.box || this.stopped) return;
      const b = this.shown(new Box(title));
      try { await f(b); } catch (e) {
        if (codeOf(e) !== "cancelled") {
          console.warn("my files: keys", e);
          if (codeOf(e) === "code_replaced") await this.heldBack(this.box ?? b, e).catch(() => {});
          else await (this.box ?? b).ask([p(wrong(e), "mfk-bad")], [{ label: "Close" }]).catch(() => {});
        }
      } finally { b.close(); this.box?.close(); this.box = null; this.changed(); setTimeout(() => void this.askSafe()); }
    };
    if (!navigator.locks || how === "here") return run(f);
    const free = await navigator.locks.request("sagebrush-myfiles-ask", { ifAvailable: true }, async (l) => { if (l) await run(f); return !!l; });
    if (!free && how === "chosen" && !this.box) await run(async (b) => void (await b.ask([p("My files is asking you something in another Sagebrush tab. Answer it there first.")], [{ label: "Close", primary: true }])));
  }

  /** The first time My files can't open here, asked at once; after Not now, the notice keeps it. (Which other browsers
   *  stay, whenever it isn't said: it has no Not now) */
  private offer(v: KeysHost["view"]) {
    if (v.need === "others" && v.state === "locked" && document.visibilityState === "visible") return void this.choose("auto");
    if (this.offered || v.state !== "locked" || !v.need || document.visibilityState !== "visible") return;
    const f = { setup: () => this.setUp("auto"), approve: () => this.approve("auto") }[v.need as "setup"];
    if (!f) return;
    this.offered = true;
    if (once(v.need)) void f();
  }

  // ---- in a browser whose files the notebook page syncs
  useHere(): Promise<void> {
    return this.flow("Use My files here?", async (b) => {
      const no = "Cancel", yes = "Use My files here", files = (n: number, one: string, many: string) => `${n} file${n === 1 ? ` ${one}` : `s ${many}`}`;
      const closed = new Promise<null>((r) => b.stop.signal.addEventListener("abort", () => r(null), { once: true }));
      for (;;) {
        // (what is still coming is counted again while this is open; drawn again only when it isn't as shown any more: a yes is
        //  for what this shows as it's pressed)
        let said = "", choose: (shown: Shown | null) => void = () => {};
        const chosen = new Promise<Shown | null>((r) => { choose = r; });
        const draw = (shown: Shown | null) => {
          if (!shown || said === JSON.stringify(shown)) return;
          said = JSON.stringify(shown);
          const o = shown.other;
          b.say(!canSayYes(o) ? [
            p(o.half === "stuck" ? `A folder's move isn't finished in this browser, and doesn't get on. Reload ${o.on ? "the notebook page" : "this page"}, then try again.`
              : !o.coming ? "The notebook page is still moving your files here. Open it until that's done, then try again." : `${files(o.coming, "isn't", "aren't")} in this browser yet. Open the notebook page until ${o.coming === 1 ? "it is" : "they are"}, then try again.`),
          ] : [
            p(takes(o) ? "Your files here go into My files, encrypted. Every browser where you use it has them." : "Your files here stay in this browser, and only here until you move them to Cloud."),
            ...(takes(o) && o.older ? [p(`${files(o.older, "has", "have")} a newer version that isn't in this browser. The older ${o.older === 1 ? "one stays" : "ones stay"} in this browser until you move ${o.older === 1 ? "it" : "them"} to Cloud.`)] : []),
            ...(takes(o) && o.others ? [p(`${files(o.others, "was", "were")} made here while another account was signed in, or may have been. ${o.others === 1 ? "It stays" : "They stay"} in this browser until you move ${o.others === 1 ? "it" : "them"} to Cloud.`)] : []),
            ...(takes(o) && o.early ? [p(`${files(o.early, "is", "are")} from before this browser kept who was signed in. ${o.early === 1 ? "It goes" : "They go"} too.`),
              h("details", { className: "mfk-which" }, h("summary", { textContent: "Which" }), h("div", { className: "mfk-list" }, ...o.earlyNames.map((n) => h("div", { textContent: n.slice(1) })), ...(o.early > o.earlyNames.length ? [h("div", { textContent: `and ${o.early - o.earlyNames.length} more` })] : [])))] : []),
            ...(o.on ? [p(`The notebook page stops syncing them in this browser${o.otherAccount ? " (to another account)" : ""}.`)] : []),
            p("Nothing on the server is deleted."),
            ...(o.away ? [p(takes(o) ? `${files(o.away, "is", "are")} only listed here. ${o.away === 1 ? "It comes once a browser that has it" : "They come once a browser that has them"} uses My files too.`
              : `${files(o.away, "isn't", "aren't")} in this browser: ${o.away === 1 ? "it stays" : "they stay"} on the server.`)] : []),
          ], !canSayYes(o) ? [{ label: "Close", run: () => choose(null) }] : [{ label: no, run: () => choose(null) }, { label: yes, primary: true, run: () => choose(shown) }]);
        };
        if ((await this.keys.need()) === "earlier") return void (await b.ask([p(EARLIER)], [{ label: "Close", primary: true }]));
        draw(await this.mf.lookOther());
        if (!said) return void (await this.mf.unlock()); // (none there any more)
        const again = setInterval(() => void this.mf.lookOther().then(draw, () => {}), KEYS_UI.pollMs);
        let what: Shown | null = null;
        try { what = await Promise.race([chosen, closed]); } finally { clearInterval(again); }
        if (!what) return;
        b.say([p("Opening My files…")], [], true);
        const v = await this.mf.useHere(what);
        // (it changed meanwhile: asked again, as it is now)
        if (v?.state === "other-sync" && !b.closed) continue;
        const next = v?.state === "locked" ? { setup: () => this.setUp(), approve: () => this.approve() }[v.need as "setup"] : undefined;
        if (next) void this.ended.then(next);
        return;
      }
    });
  }

  // ---- the first browser
  setUp(how: How = "chosen"): Promise<void> {
    return this.flow("My files", async (b) => {
      const m = await this.keys.chunk(), id = await this.keys.id();
      let made: Awaited<ReturnType<typeof m.DeviceKeys.create>>;
      try {
        made = await b.signedIn("Setting up…", () => m.DeviceKeys.create(browserName(), id),
          "Have your files in every browser you approve, encrypted before they're sent. We can't read them. Your browsers and computers can, and so can the programs and agents that run there as you, and the people you share with. Sign in again to set it up.", "Not now");
      } catch (e) {
        // (another of the person's browsers did, a moment ago)
        if (codeOf(e) !== "exists") throw e;
        b.close();
        this.box = null;
        setTimeout(() => void this.mf.unlock().then(() => this.approve("auto")));
        return;
      }
      this.sheet = true;
      this.keys.use(made.keys);
      const opened = this.mf.unlock();
      // (Later, or Close: said at the top of Files until there is a saved one)
      const sure = clearsItself() && made.keys.alone;
      if (sure) once("safe"); // (not asked again in this visit)
      if (await this.showCode(b, made.recoveryCode, sure ? "Close" : "Later", made.keys.boxed)) await this.saved(made.keys, made.confirm);
      b.say([p("Opening My files…")]);
      await opened;
    }, how);
  }
  /** The person has `d`'s code. */
  private async saved(d: Device, confirm: () => Promise<void>) {
    await confirm();
    await this.codeSaved(d);
  }
  /** The kit with the code, for the person to print or save: whether they did. */
  private async showCode(b: Box, code: string, no = "Later", only = false): Promise<boolean> {
    b.name("Your recovery kit");
    const sheet: Sheet = { code, site: location.host, account: this.email, mail: docSyncOrigin(location.origin), date: new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) };
    this.sheet = true;
    const said = h("span", { className: "mfk-small" });
    const button = (textContent: string, onclick: () => void) => h("button", { type: "button", textContent, onclick });
    const copy = button("Copy the code", () => void navigator.clipboard.writeText(code).then(() => { said.textContent = "Copied"; }, () => { said.textContent = "Select the code and copy it"; }));
    const save = button("Save", () => {
      const a = h("a", { href: URL.createObjectURL(new Blob([sheetPage(sheet)], { type: "text/html" })), download: "sagebrush-recovery-kit.html" }) as HTMLAnchorElement;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    });
    const pre = h("pre", { textContent: code });
    try {
      for (;;) {
        b.name("Your recovery kit");
        said.textContent = "";
        if ((await b.ask([p(kitNeeds(sheet)), p("Print this kit, or save it somewhere else than here: the code is shown only now, but you can make a new one later."), p(NOTE), pre,
        p([sheet.account, sheet.site, sheet.date].filter(Boolean).join(" · "), "mfk-small"), h("p", {}, button("Print", () => printSheet(sheet)), " ", save, " ", copy, " ", said),
        ...(only ? [p("This is the only browser that can open your files so far. Approve another one too.")] : []),
        p(kitLost(sheet))], [{ label: no }, { label: "I saved it", primary: true }], { escape: false })) !== "I saved it") return false;
        if (await this.typedBack(b, code)) return true;
      }
    } finally { this.sheet = false; pre.textContent = ""; document.querySelector("iframe.mfk-print")?.remove(); }
  }

  /** Whether the person has the code: its last characters, asked for with the code gone from the screen. False: they want to
   *  see it again. */
  private async typedBack(b: Box, code: string): Promise<boolean> {
    const all = plainCode(code)!, right = [all.slice(-4), all];
    b.name("Is it there?");
    document.querySelector("iframe.mfk-print")?.remove(); // (the printed sheet has it too)
    for (let bad = false; ; bad = true) {
      const input = h("input", { type: "text", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
      input.setAttribute("aria-label", "Last 4 characters of the code");
      if ((await b.ask([p("Type the last 4 characters of the code you saved."), input, ...(bad ? [p("Those aren't the last 4.", "mfk-bad")] : [])],
        [{ label: "Show it again" }, { label: "Go on", primary: true }], { focus: input, enter: "Go on", escape: false })) === "Show it again") return false;
      // (the whole code typed or pasted will do)
      if (right.includes(plainCode(input.value) ?? "")) return true;
    }
  }

  /** What a set-up waits for, once the sign-in is confirmed. */
  private goOn(): Promise<void> {
    return this.flow("My files", async (b) => {
      await b.signedIn("Opening My files…", async () => {
        if (!(await this.mf.unlock()) && this.mf.view.need === "sign_in") throw Object.assign(new Error("sign in"), { code: "sign_in" });
      });
    });
  }

  // ---- this browser, approved from another one
  approve(how: How = "chosen", old = false): Promise<void> {
    let list = false;
    return this.flow("Approve this browser", async (b) => {
      b.say([p("One moment…", "mfk-small")], [{ label: "Cancel", run: () => b.close() }]);
      const m = await this.keys.chunk(), id = await this.keys.id();
      // (null: it is one of them after all: an earlier try with the recovery code got there, or another tab did it)
      const en = await m.DeviceKeys.enroll(browserName(), id).catch((e) => { if (codeOf(e) !== "exists") throw e; return null; });
      if (!en) return await this.open(b);
      let last = false;
      try {
        const recover = new Promise<"recover">((r) => b.say([p("Open Sagebrush in a browser you already use. It asks there about this one."), p("Waiting for it…", "mfk-small")],
          [{ label: "Use my recovery code", run: () => r("recover") }, { label: "Cancel", run: () => b.close() }]));
        const opts = { signal: b.stop.signal, pollMs: KEYS_UI.pollMs };
        const code = await Promise.race([en.code(opts), recover]);
        if (code === "recover") {
          await en.cancel();
          last = true;
          return await this.recover(b);
        }
        if ((await b.ask([p("Type these digits in your other browser:"), h("div", { className: "mfk-digits", textContent: digits(code) }), p("Go on only once it says that they match.")],
          [{ label: "Cancel" }, { label: "They match", primary: true }])) === "Cancel") return;
        en.confirmCode(code);
        b.say([p("Waiting for your other browser…")], [{ label: "Cancel", run: () => b.close() }]);
        await en.approved({ ...opts, onCommit: () => { last = true; b.say([p("Your other browser is adding this one…")], [], true); } });
        this.keys.use(await en.finish({ pollMs: KEYS_UI.pollMs }));
        await this.keys.undecide(false); // (a recovery begun here before that came to nothing)
        b.say([p("Opening My files…")], [], true);
        await this.mf.unlock();
        if (old) list = (await b.ask([p("This browser is added. Its old entry is still in the list of your browsers: remove the older one.")], [{ label: "Later" }, { label: "Show the list", primary: true }])) === "Show the list";
      } finally { if (!last) await en.cancel().catch(() => {}); }
    }, how).then(() => { if (list) void this.browsers(); });
  }
  private startOver(): Promise<void> {
    return this.flow("Start over?", async (b) => {
      if ((await b.ask([p("This browser forgets that approval. If your other browser adds it all the same, remove it there.")], [{ label: "Cancel" }, { label: "Start over", primary: true }])) === "Cancel") return;
      await (await this.keys.chunk()).startOverEnrollment(await this.keys.id());
      await this.mf.unlock();
    });
  }

  /** This browser's key can't be read: forgotten at the person's word, and this browser approved again. */
  private forgetLost(): Promise<void> {
    let again = false;
    // (the one the person is asked about)
    const lost = this.keys.lost;
    return this.flow("This browser's key can't be read", async (b) => {
      b.say([p("One moment…", "mfk-small")], [{ label: "Cancel", run: () => b.close() }]);
      // (said before anything goes: here it may be for good)
      const can = await this.keys.canBeAdded();
      if ((await b.ask(can
        ? [p("Forget it, then approve this browser again: you need another browser that opens your files, or your recovery code."), p("Your files here stay, and changes not yet sent are kept."), p("Afterwards remove this browser's old entry in the list of your browsers. If two have the same name, the older one goes.")]
        : [p("This browser can't keep a key for your files, so it can't be added again here. Your files here stay. Use another browser to open those in Cloud.")],
        can ? [{ label: "Cancel" }, { label: "Forget the key", primary: true }] : [{ label: "Close", primary: true }])) !== "Forget the key") return;
      // (it may be readable by now, or another tab has added this browser again: then nothing goes, and it just opens)
      again = !!lost && (await this.keys.forgetLost(lost));
      b.say([p("One moment…", "mfk-small")]);
      const open = await this.mf.unlock(false, again);
      if (!again && open) await b.ask([p("This browser can read its key again, so it wasn't forgotten.")], [{ label: "Close", primary: true }]);
      again &&= this.mf.view.need === "approve";
    }).then(() => { if (again) void this.approve("chosen", true); });
  }

  private async recover(b: Box) {
    const m = await this.keys.chunk(), id = await this.keys.id();
    b.name("Use my recovery code");
    let keys: Device | null = null, leave = false, code = "", bad: string[] = [];
    while (!keys) {
      const input = h("input", { type: "text", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
      input.setAttribute("aria-label", "Recovery code");
      if (!leave && (await b.ask([p("For when you can't use any of your browsers. The code goes on working afterwards."), p(CODE_OPENS), input, ...bad.map((t) => p(t, "mfk-bad"))],
        [{ label: "Cancel" }, { label: "Go on", primary: true }], { focus: input, enter: "Go on" })) === "Cancel") return;
      const typed = leave ? code : input.value;
      // (from before the keys are here: nothing is opened or sent until it's said who else may open it)
      await this.keys.undecide(true);
      try { keys = await b.signedIn("Opening your files…", () => m.DeviceKeys.recover(typed, browserName(), id, (r) => m.openAll(r, undefined, leave))); } catch (e) {
        // (another tab got there: this browser is one of the account's)
        if (codeOf(e) === "exists") return await this.open(b);
        // (the code is right, and nothing was asked for with it yet; what a browser that is lost too was to finish isn't)
        if (!leave && m.waitsForRemoval(e)) {
          b.name("Removing a browser wasn't finished");
          if ((await b.ask([p("If you still have a browser with your files, open Sagebrush there first: it finishes by itself."), p("Without one, go on. Your files then open here only to look at them and to save copies.")], [{ label: "Cancel", primary: true }, { label: "I have none" }])) === "Cancel") return;
          [leave, code] = [true, typed];
          continue;
        }
        if (codeOf(e) !== "recovery_failed") throw e;
        leave = false;
        const at = (e as { replaced?: number | null }).replaced;
        bad = at === undefined ? ["That code doesn't open your files."] : [`That code was replaced${at ? ` on ${new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}` : ""}. Use the newer one.`];
      }
    }
    const saved = !!keys.recoverySaved;
    this.keys.use(keys);
    // (whatever comes of the code, which Files goes on asking for, the others are asked about)
    try {
      await this.keys.finish();
      // (an earlier try had been stored after all, from a page that made a new code each time: nobody saw it)
      if (!saved) await this.replaceCode(b, keys);
      else {
        await this.codeSaved(keys);
        b.name("Use my recovery code");
        await b.ask([p("Your recovery code still works. Keep it."), p("Did you type it on a computer that isn't yours? Make a new code when you're back at your own.")], [{ label: "Go on", primary: true }]);
      }
    } catch (e) {
      if (b.over) throw e;
      if (codeOf(e) !== "cancelled") {
        console.warn("my files: keys", e);
        await b.ask([p(wrong(e), "mfk-bad")], [{ label: "Go on", primary: true }]).catch(() => {});
      }
    }
    await this.open(b);
  }
  /** The end of every way in: which others stay is said first, where a recovery left that open. */
  private async open(b: Box) {
    if (await this.keys.undecided()) {
      if (!this.keys.current) await this.keys.need();
      const d = this.keys.current;
      if (d) {
        // (its hosts' list first: once a browser is removed, what it wrote last isn't read any more)
        if (this.hosts) { b.say([p("One moment…", "mfk-small")]); await this.hosts.recovered(); }
        // (whether an earlier removal waits for one of them: said in the list)
        await this.keys.finish().catch((e) => console.warn("my files: keys", e));
        const can = await canEnd(), { asked, removed, kept } = await this.others(b, d, can);
        await this.keys.undecide(false);
        // (one whose removal got no answer, found gone from the list since)
        if (asked) { await this.lookOut(d); await this.outNow(); }
        // (a removal whose answer was lost is finished too)
        const box = this.box ?? b, told = this.told(async (h) => (removed.length ? h.removed(removed) : []));
        if (asked) await this.lastStep(box, told).catch((e) => { if (box.over) throw e; if (codeOf(e) !== "cancelled") console.warn("my files: keys", e); });
        const out = asked && removed.length ? await this.outSaid(this.box ?? b, can).catch((e) => { if ((this.box ?? b).over) throw e; return []; }) : [];
        await this.offerCode(this.box ?? b, d, removed, told);
        // (for the epoch that there is by now)
        void this.hosts?.sync();
        await this.hostsNow(this.box ?? b, removed, [...out, ...(kept.length ? [{ text: `These can still open your files: ${and(kept.map((x) => `“${x}”`))}.` }] : [])], told);
        await this.whatIsLeft(this.box ?? b, removed);
      }
    }
    (this.box ?? b).say([p("Opening My files…")], [], true);
    await this.mf.unlock();
  }
  /** What a removal has to do at the account's hosts, `f`, begun as soon as the chain has it, whatever the person is asked next: their
   *  list written anew, which a browser in by the recovery code doesn't take from a removed one, and those connected told. What became of
   *  it, in words for a dialog; never fails. (What isn't done is tried again: AccountHosts.sync, and host-follow.ts at each connection.) */
  private async told(f: (h: AccountHosts) => Promise<HostSaid[]>): Promise<HostSaid[]> {
    if (!this.hosts) return [];
    try { return await f(this.hosts); } catch (e) { console.warn("my files: computers", e); return [{ text: NOT_TOLD, bad: true }]; }
  }
  /** Browsers `gone`: removing them doesn't change the recovery code, which they may have, so a new one is offered: whether one of them
   *  came in with it, or whether it was saved or typed there, which only the person knows. */
  private async offerCode(b: Box, d: Device, gone: string[], told?: Promise<HostSaid[]>) {
    try {
      // (none was saved, or known to be: Files asks for that)
      if (!gone.length || d.recoveryUnconfirmed) return;
      const made = d.codeMadeBy(gone), those = d.codeKnownTo(gone).filter((x) => x.id !== made?.id), all = (await d.devices({ removed: true, asLoaded: true })).filter((x) => gone.includes(x.device.id)).map((x) => x.device), named = (l: { name: string }[], or = false) => { const q = l.map((x) => `“${x.name}”`); return or && q.length > 1 ? `${q.slice(0, -1).join(", ")} or ${q.at(-1)}` : and(q); };
      b.name("Make a new recovery code?");
      if ((await b.ask([...(made ? [p(`“${made.name}” made the recovery code that is in use, so it may still be there. If somebody else may have it, make a new code now: with it they can come in again.`)] : []), ...(made && !those.length ? [] : [p(those.length ? `${named(those)} came in with your recovery code, which still works. If that wasn't you, make a new code now: whoever used it can come in again.`
        : `Was your recovery code saved on ${named(all, true)}, or typed there? If so, or if you don't know, make a new one: the one you have still works.`)]), ...heard(told)], [{ label: "Keep my code" }, { label: "Make a new code", primary: true }])) === "Make a new code") await this.replaceCode(b, d, true);
      else keptCode(gone, true);
    } catch (e) {
      if (b.over) throw e;
      if (codeOf(e) === "cancelled") return;
      console.warn("my files: keys", e);
      await b.ask([p(wrong(e), "mfk-bad"), p("Make a new recovery code later, in Browsers and recovery.")], [{ label: "Go on", primary: true }]).catch(() => {});
    }
  }
  /** After a recovery: which hosts were told of the browsers `removed`, which saved copies still wait, and how this one gets in at its hosts. */
  private async hostsNow(b: Box, removed: string[], out: HostSaid[], told: Promise<HostSaid[]> = Promise.resolve([])) {
    if (removed.length) b.say([p("One moment…", "mfk-small")]);
    const words = [...out, ...(await told)], n = this.hosts?.names() ?? [], on = [{ label: "Go on", primary: true }];
    // (and the saved copies of hosts' folders that a new browser can't open yet)
    const copies = await copyWaitWords(this.keys.copies);
    if (words.length || copies) b.name("Before you go on");
    if (words.length || copies) await b.ask([...answers(words), ...(copies ? [p(copies)] : [])], on, { escape: false });
    const found = this.hosts?.found().map((x) => x.name) ?? [];
    const missing = !!this.hosts?.suspect;
    if (found.length || this.hosts?.unread || missing) {
      b.name("Your computers");
      await b.ask([...(missing ? [p(MISSING, "mfk-bad")] : []), ...(found.length || this.hosts?.unread ? [p(found.length ? `It has ${list(found.map((x) => `“${short(x)}”`))}, which this browser can't rely on. This browser doesn't use ${found.length === 1 ? "it" : "them"} until you say so: Files asks you about ${found.length === 1 ? "it" : "each"}. You can also add a computer by its link.` : `${UNREAD} ${ANEW}`)] : [])], on, { escape: false });
      if (missing) this.hosts!.toldSuspect();
    }
    if (!n.length) return;
    b.name("Your computers");
    await b.ask([p(`Your computers are listed again: ${list(n)}. The list may be a little old.`), p("The recovery code doesn't open them. Run this on each, and open the link it shows in this browser:"), h("pre", { textContent: PAIR_RUN }), p("Once one is open here, look at “Paired with” in its window, and remove the browsers you don't know."),
      ...(removed.length ? [p("Until you've done this on a computer, the lost browser may still reach it directly, for example on the same network, with its terminals and agents."), p("If somebody else had that device, look at what was done on that computer.")] : [])], on, { escape: false });
  }
  /** What else opens the account's computers, once `removed` are gone: whom each lets in, then the relay's tokens (in this order: a
   *  computer hears of a removal through those). `always`: also when no computer is connected here. */
  private async whatIsLeft(b: Box, removed: string[], name?: string, always = false) {
    const since = this.hosts ? await askComputers(b, this.hosts, { gone: removed, name, always }) : "";
    await askRelayLeft(b, await this.keys.id(), { name, hears: this.hears(removed), since });
  }
  /** Whether a computer still has to hear that these browsers were removed (relay-left.ts); none was: nothing to hear. */
  private hears(removed: string[]) { return (host: string | null) => removed.length > 0 && !(host && this.hosts?.refuses.has(host)); }
  private choose(how: How = "chosen"): Promise<void> { return this.flow("Your other browsers", (b) => this.open(b), how); }
  /** Which of the account's other browsers stay: asked again until the ones to go are removed, or the person keeps all.
   *  Whether any was asked to go, and which are gone for certain. */
  private async others(b: Box, keys: Device, can: boolean): Promise<{ asked: boolean; removed: string[]; kept: string[] }> {
    const go = new Set<string>(), tried = new Set<string>(), removed: string[] = [];
    // (none is ticked for the person: they may all be theirs, and one may be the only one that can finish a removal. And no answer is
    //  highlighted: one of them may be lost)
    const waits = this.keys.unfinished === "unseen", KEEP = "I still have all of these", REMOVE = "Remove the ticked ones";
    const named = new Set<string>();
    let asked = false;
    for (let why = ""; ; ) {
      if (b.over) throw cancelled();
      // (closed with a sign-in given up: it comes back)
      if (b.closed) b = this.shown(new Box("Your other browsers"));
      b.name("Your other browsers");
      let listed = false;
      try {
        b.say([p("Looking…")]);
        const others = (await keys.devices()).filter((d) => !d.current);
        listed = true;
        // (one whose removal was done, though its answer was lost)
        for (const id of tried) if (!removed.includes(id) && !others.some((d) => d.device.id === id)) { removed.push(id); void this.told((h) => h.removed([id])); }
        if (!others.length) return { asked, removed, kept: [] };
        const who = letIn(await keys.devices({ removed: true, asLoaded: true }));
        const ticks = others.map((d) => ({ d, box: h("input", { type: "checkbox", checked: go.has(d.device.id) }) as HTMLInputElement }));
        const list = h("div", { className: "mfk-list" }, ...ticks.map(({ d, box }) => h("label", { className: "mfk-tick" }, box, h("span", {}, h("b", { textContent: d.device.name }), " ", h("small", { textContent: [about(d), who.by(d.device.id)].filter(Boolean).join(" · ") })))));
        const did = await b.ask([p("Which of these do you no longer have? Remove them now. They may still read your files for up to 15 minutes. After that they can't open anything new; what they could open before, they may still be able to open. This browser stays."), ...(this.hosts?.names().length ? [p(typedGoes(false))] : []), ...(can ? [p("If you remove one, all of them are signed out: sign in again in the others to go on. What you typed in those stays.")] : []), list, ...(waits ? [p(FINISHER, "mfk-bad")] : []), ...(why ? [p(why, "mfk-bad")] : [])], [{ label: KEEP }, { label: REMOVE }], { escape: false });
        if (did === KEEP) return { asked, removed, kept: others.map((d) => d.device.name) };
        for (const t of ticks) if (t.box.checked) go.add(t.d.device.id); else go.delete(t.d.device.id);
        if (!ticks.some((t) => t.box.checked)) { why = "Tick the ones to remove first."; continue; }
        const gone = ticks.filter((t) => t.box.checked).map((t) => t.d.device), going = new Set(gone.map((d) => d.id));
        // (one that a lost browser let in may be somebody else's too: asked about once, and never ticked by itself)
        const more = ticks.filter((t) => !t.box.checked && !named.has(t.d.device.id) && who.under(t.d.device.id, going)).map((t) => t.d.device);
        if (more.length) { for (const d of more) named.add(d.id); why = alsoIn(more.map((d) => d.name)); continue; }
        for (const d of gone) { asked = true; tried.add(d.id); if (!(await this.dropAlong(b, keys, d, `Removing ${d.name}…`, can))) throw cancelled(); removed.push(d.id); void this.told((h) => h.removed([d.id])); }
        return { asked, removed, kept: others.filter((d) => !going.has(d.device.id)).map((d) => d.device.name) };
      } catch (e) {
        if (b.over) throw e;
        const no = codeOf(e) === "cancelled";
        if (!no) console.warn("my files: keys", e);
        why = `${no ? "" : wrong(e) + " "}These browsers aren't removed yet: they can still open your files.`;
        if (!listed && !b.closed && (await b.ask([p(wrong(e), "mfk-bad"), p("Until your other browsers are looked at, nothing is opened here.")], [{ label: "Keep all" }, { label: "Try again", primary: true }], { escape: false }).catch(() => "")) === "Keep all") return { asked, removed, kept: [] };
      }
    }
  }
  /** `x` removed with every key brought along, or by the person's word, for this one press, without some of them; else nothing is
   *  changed. Whether it was. (`can`: the account's other sign-ins end with it: `dropped`.) */
  private async dropAlong(b: Box, keys: Device, x: { id: string; name: string }, what: string, can: boolean): Promise<boolean> {
    for (let o: Along | null = { tell: true }; o; ) try {
      const as: Along = o;
      await this.dropped(can, x, () => b.signedIn(what, () => this.drop(keys, x.id, as)));
      return true;
    } catch (e) {
      if (codeOf(e) !== "keys_left") throw e;
      o = await this.without(b, keys, x, e as unknown as Left, can);
    }
    return false;
  }
  /** Some keys can't go with the removal of `x`: how to go on; null: not now. (What opens in no browser holds nothing up: it's
   *  said first.) */
  private async without(b: Box, keys: Device, x: { id: string; name: string }, left: Left, can: boolean): Promise<Along | null> {
    const closed = left.closed, n = closed ? closed.folders + (closed.own ? 1 : 0) : 0, no = closed && n ? [p(`This browser can't open ${those(closed)}, whatever is done here. Removing “${x.name}” changes nothing for ${n === 1 && !closed.own ? "it" : "them"}.`)] : [];
    if (n && !left.own && !left.folders && !left.over) return (await b.ask(no, [{ label: "Keep it" }, { label: "Remove", primary: true }], { escape: false })) === "Keep it" ? null : {};
    const more = (await keys.devices({ asLoaded: true }).catch(() => [])).some((d) => !d.current && d.device.id !== x.id && d.device.kind === "browser");
    const OUT = "Sign out the others first", ANYWAY = "Remove it now anyway";
    for (let out = "", bad = false; ; ) {
      const did = await b.ask([p(`“${x.name}” isn't removed yet: it can still open your files.`, "mfk-bad"), p(keysLeft(left)), ...no, ...(more ? [p("Your other browser may be able to finish it, if you still have it.")] : []),
        p(`You can also remove it now anyway. Until that is finished, ${until(left)}, so keep this page open then.`),
        ...(out ? [p(out, bad ? "mfk-bad" : "")] : can ? [p("If somebody else may have it, sign out your other browsers first: then it gets nothing new unless somebody signs in there again.")] : [])],
        // (more than go along at once: another try would come to the same)
        [{ label: "Not now" }, ...(can && (!out || bad) ? [{ label: OUT }] : []), { label: ANYWAY }, ...(left.over ? [] : [{ label: "Try again", primary: true }])], { escape: false });
      if (did !== OUT) return did === "Not now" ? null : did === ANYWAY ? { anyway: true } : {};
      try {
        const id = await this.keys.id();
        await b.signedIn("Signing out your other browsers…", () => endOthers(id), "Sign in again first, so that your other browsers can be signed out.", "Not now");
        [out, bad] = ["Your other browsers are signed out.", false];
      } catch (e) {
        if (b.over || b.closed) throw e;
        if (codeOf(e) !== "cancelled") console.warn("my files: signing out the others", e);
        [out, bad] = ["Your other browsers aren't signed out yet.", true];
      }
    }
  }
  private async drop(keys: Device, id: string, o: Along = {}) {
    try { await (await this.keys.chunk()).removeBrowser(keys, id, o); } catch (e) {
      if (codeOf(e) === "device_unknown") return;
      if (codeOf(e) === "unconfirmed") {
        // (its answer didn't get here: gone from the list, it was removed. While that isn't known, what a removal leaves to do
        //  is tried all the same, till it can be)
        const list = await keys.devices().catch(() => null);
        if (list && !list.some((d) => d.device.id === id)) return;
        void this.keys.finish().then(() => this.hosts?.sync());
      }
      throw e;
    }
  }

  // ---- the account's other sign-ins, which end with a removal
  /** Browsers removed by `f`, with the other sign-ins after them (`can`: this site can end them): written down first, so that a
   *  page that closes in between leaves word of it. */
  private async dropped<T>(can: boolean, x: { id: string; name: string }, f: () => Promise<T>): Promise<T> {
    const id = await this.keys.id();
    if (can) owe(id, x);
    try {
      const r = await f();
      if (can) owe(id, x, true);
      this.out = owed(id);
      return r;
    } catch (e) {
      // (it isn't known whether it was: the next page looks)
      if (codeOf(e) !== "unconfirmed" && !owed(id)?.gone) notOwed(id, [x.id]);
      throw e;
    }
  }
  /** What is written down, held against who is still one of the account's browsers. (None of them gone: the page closed before the
   *  removal itself, or another tab is at it now. It stays as it is) */
  private async lookOut(d: Device): Promise<void> {
    const id = await this.keys.id(), o = owed(id);
    if (o && !o.gone) {
      const all = await d.devices().catch(() => null), i = all ? o.ids.findIndex((x) => !all.some((y) => y.device.id === x)) : -1;
      if (i >= 0) { notOwed(id, o.ids.filter((x) => x !== o.ids[i])); owe(id, { id: o.ids[i], name: o.names[i] }, true); }
    }
    this.out = owed(id);
  }
  /** Tried at once and without a question, before anything else that a removal has left to do. */
  private async outNow(): Promise<void> {
    if (!this.out?.gone) return;
    const id = await this.keys.id();
    try { await endOthers(id); settled(id); this.out = null; } catch (e) { if (!wantsSignIn(e)) console.warn("my files: signing out the others", e); }
  }
  /** …and until it's done, or the person leaves it to Files, which goes on saying it. What became of it, in words. */
  private async outSaid(b: Box, can: boolean): Promise<HostSaid[]> {
    const id = await this.keys.id(), done = [{ text: "Your other browsers are signed out." }], cant = [{ text: "This site can't end sign-ins from here: whoever has that device may still be signed in to your account.", bad: true as const }];
    if (!can) return cant;
    for (let o = this.out; o?.gone; o = this.out) {
      try {
        await b.signedIn("Signing out your other browsers…", () => endOthers(id), "Sign in again first, so that your other browsers can be signed out.", "Not now");
        settled(id);
        this.out = null;
      } catch (e) {
        if (b.over || b.closed) throw e;
        if (codeOf(e) === "site") { settled(id); this.out = null; return cant; }
        const no = codeOf(e) === "cancelled";
        if (!no) console.warn("my files: signing out the others", e);
        b.name("Not signed out yet");
        if ((await b.ask([p(stillIn(o.names), "mfk-bad"), ...(no ? [] : [p(wrong(e))])], [{ label: "Close" }, { label: "Try again", primary: true }])) === "Close") return [{ text: "Your other browsers are still signed in. Files says so until they are signed out.", bad: true as const }];
      }
    }
    return done;
  }
  private finishOut(): Promise<void> {
    return this.flow("Sign out your other browsers", async (b) => void (await b.ask(answers(await this.outSaid(b, true)), [{ label: "Done", primary: true }])));
  }

  /** A removal's last step, tried until it's done: were this browser lost before, one that hasn't opened the files yet never
   *  could use them again. So the page is asked to stay, by the browser too as it's closed. The person may go on: it's tried
   *  again whenever My files is open here. */
  private async lastStep(b: Box, told?: Promise<HostSaid[]>) {
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener("beforeunload", stay);
    try {
      const now = () => b.signedIn("Finishing…", async () => {
        await this.keys.finish(true);
        if (this.keys.unfinished === "sign_in") throw Object.assign(new Error("sign in"), { code: "sign_in" });
      });
      const waits = () => !!this.keys.unfinished && this.keys.unfinished !== "unseen";
      for (await now(); waits(); await now()) {
        b.name("Not finished yet");
        const asked = b.ask([p(`Keep this page open until removing the browser is finished.${toGo(this.keys.left)} It's tried again by itself. If this browser were lost before, ${until(this.keys.left)}.`), ...heard(told)], [{ label: "Close" }, { label: "Try again", primary: true }]);
        // (tried behind the question, which only changes once there is something else to say)
        let did: string | null = null;
        while (did === null && waits() && this.keys.unfinished !== "sign_in") {
          did = await Promise.race([asked, new Promise<null>((r) => setTimeout(() => r(null), KEYS_UI.finishMs))]);
          if (did === null) await this.keys.finish();
        }
        if (did === "Close") return;
      }
    } finally { removeEventListener("beforeunload", stay); }
  }

  // ---- files that only a browser that is lost could open as before
  private older(): Promise<void> {
    return this.flow("Save a copy of these files?", async (b) => {
      if ((await b.ask([p("Your files open as before only once a browser that has them has finished removing another. If you still have one, open Sagebrush there instead."),
        p("Without one, nothing can be changed in them any more, but they still open here. Save a copy of them, and go on with the copy. The browser you removed may have changed them: look at what you save before you use it.")],
        [{ label: "Cancel", primary: true }, { label: "Save a copy of these files" }])) === "Cancel") return;
      b.say([p("Opening your files…")], [{ label: "Cancel", run: () => b.close() }]);
      try {
        const loc = await this.keys.older(), all = await loc.walk("/", { files: Infinity, folders: Infinity, bytes: Infinity }, { signal: b.stop.signal });
        b.name("Your files, to copy");
        // (each of them can be had by itself, however many there are)
        const find = h("input", { type: "text", placeholder: "Find a file", ariaLabel: "Find a file", spellcheck: false }) as HTMLInputElement;
        const list = h("div", { className: "mfk-list" }), more = h("button", { type: "button" });
        let most = KEYS_UI.rows, save = (_: string) => {};
        const row = (f: { path: string; mtime_ms: number }) => h("div", { className: "mfk-row" }, h("b", { textContent: f.path.slice(1) }), h("small", { textContent: new Date(f.mtime_ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) }),
          h("button", { type: "button", textContent: "Save", ariaLabel: `Save ${f.path.slice(1)}`, onclick: () => save(f.path) }));
        const show = () => {
          const like = find.value.trim().toLowerCase(), those = like ? all.files.filter((f) => f.path.slice(1).toLowerCase().includes(like)) : all.files, left = those.length - most;
          list.replaceChildren(...(those.length ? those.slice(0, most).map(row) : [p("There are none.")]), ...(left > 0 ? [more] : []));
          more.textContent = `Show more (${left.toLocaleString("en")})`;
        };
        find.oninput = () => { most = KEYS_UI.rows; show(); };
        more.onclick = () => { most += KEYS_UI.rows; show(); };
        show();
        for (let said = ""; ; ) {
          let pick: string | null = null;
          const next = await new Promise<string>((done, no) => {
            save = (path) => { pick = path; done("Save"); };
            b.ask([...(all.files.length > KEYS_UI.rows ? [h("p", {}, find)] : []), list, ...(said ? [p(said)] : [])],
              [{ label: "Close" }, ...(all.files.length ? [{ label: "Save all", primary: true }] : [])]).then(done, no);
          });
          if (next === "Close") return;
          b.say([p("Reading…")], [{ label: "Cancel", run: () => b.close() }]);
          let wide = false;
          const got = await download(loc, pick ?? "/", pick === null, { signal: b.stop.signal, moved: (x) => b.say([p(`Reading… ${x.total ? Math.round((100 * x.done) / x.total) : 0}%`)], [{ label: "Cancel", run: () => b.close() }]) }).catch((e) => {
            if (b.closed) throw cancelled();
            console.warn("my files: copies", e);
            wide = codeOf(e) === "too_large";
            return null;
          });
          if (b.closed) throw cancelled();
          if (got) saveBlob(got);
          said = wide ? (pick ? "That file is too large to save here." : "That's too much to save at once. Save the files one by one.") : !got ? "That couldn't be read. Try again, or save the files one by one." : leftWords(got.left) ? `Saved without ${leftWords(got.left)}.` : "Saved.";
        }
      } catch (e) {
        if (b.closed) throw cancelled();
        // (finished meanwhile: they open as before)
        if (codeOf(e) !== "finished") throw e;
        b.say([p("Opening My files…")]);
        await this.mf.unlock();
      }
    });
  }

  // ---- a new browser, answered from this one
  /** Whether a browser waits to be answered: looked at while the page is seen, and asked about in one tab. */
  private async look() {
    if (this.asking || this.box || this.busy() || document.visibilityState !== "visible" || navigator.onLine === false) return;
    this.asking = true;
    try {
      // (a tab that opened offline, or doesn't sync, may not have looked for its keys yet)
      if (!this.keys.current && this.mf.view.vid && this.mf.view.state !== "locked") await this.keys.need();
      const d = this.keys.current;
      // (in with the recovery code: which of the others stay is said first)
      if (!d || (await this.keys.undecided())) return;
      const s = this.newest(await this.waiting(d));
      if (!s) {
        // (nobody waits: a browser that came in with the recovery code, or a host that only an earlier list has, each asked about once)
        if (this.stopped || this.box || this.busy()) return;
        const x = this.hosts?.asks().find((y) => !this.askedIn.has(y.id));
        if (x) return await this.cameIn(x, "auto");
        const h = this.hosts?.found().find((y) => !this.askedOf.has(y.id));
        if (h) await this.useFound(h, "auto");
        return;
      }
      // (the server's chain is still this account's: a page that hasn't heard yet that another account is signed in now would
      //  ask about that one's browser)
      await d.chain(true);
      if (!this.stopped && !this.box && !this.busy()) await this.answer(d, s);
    } catch (e) {
      console.warn("my files: keys", e);
      // (reset here, and perhaps approved again since: the keys this browser has now are taken)
      if (codeOf(e) === "no_device") await this.mf.recheck().catch((x) => console.warn("my files: keys", x));
    } finally {
      this.asking = false;
      // (another browser added, or the only other one removed: read just now, with nothing else to tell)
      if (this.unsafe() !== this.wasUnsafe) this.changed();
      void this.askSafe();
    }
  }
  /** The browsers that wait; and when the account's browsers changed since this one read them, whether it is still one. */
  private async waiting(d: Device): Promise<string[]> {
    const all = await d.waitingEnrollments();
    if (d.behind) await this.mf.recheck();
    return all;
  }
  /** The one to ask about: the last to begin, since a browser that began again may still have its earlier try in the list. */
  private newest(waiting: string[]): string | undefined { return waiting.filter((x) => !this.answered.has(x) && !putOff(x)).at(-1); }
  private answer(d: Device, session: string): Promise<void> {
    return this.flow("Is this you?", async (b) => {
      this.answered.add(session);
      // (given up there, or opened with the recovery code: nothing is left to answer)
      const watch = setInterval(() => void this.waiting(d).then((all) => { if (!all.includes(session) && asked) b.close(); }, () => {}), KEYS_UI.askMs);
      let asked = true;
      b.stop.signal.addEventListener("abort", () => clearInterval(watch));
      if ((await b.ask([p("Another browser is signed in as you and asks to open your files."), p("If it's yours, look at it now: it shows six digits.")],
        [{ label: "Not me", title: "It gets nothing" }, { label: "Show code", primary: true, title: "The other browser shows its digits then" }])) === "Not me") { putOff(session, true); return; }
      asked = false;
      const opts = { signal: b.stop.signal, pollMs: KEYS_UI.pollMs };
      b.say([p("Waiting for the other browser…")], [{ label: "Cancel", run: () => b.close() }]);
      // (it began again while this was asked: its last try is the one that can show digits; or it was given up)
      const all = await this.waiting(d).catch(() => null), later = all && this.newest(all.slice(all.indexOf(session) + 1));
      if (b.stop.signal.aborted) return;
      if (all && !later && !all.includes(session)) return;
      if (later) { this.answered.delete(session); this.answered.add(session = later); }
      const a = await d.approveEnrollment(session, opts);
      let sent = false;
      try {
        const code = await a.code(opts), hosts = this.gets();
        for (let tries = 0; ; tries++) {
          const input = h("input", { type: "text", className: "mfk-six", inputMode: "numeric", autocomplete: "off", maxLength: 9 }) as HTMLInputElement;
          input.setAttribute("aria-label", "Six digits");
          if ((await b.ask([p("Type the six digits the other browser shows:"), input, ...(tries ? [p("Not those digits. Look again.", "mfk-bad")] : []), ...(hosts ? [p(hosts)] : []), p(`It calls itself “${a.device.name}”. Only the digits tell that it's yours.`, "mfk-small")],
            [{ label: "Cancel" }, { label: "Go on", primary: true }], { focus: input, enter: "Go on" })) === "Cancel") return;
          if (input.value.replace(/\D/g, "") === code) break;
          if (tries >= 2) throw Object.assign(new Error("the digits differ"), { code: "mismatch" });
        }
        b.say([p("They match. Now click \"They match\" in the other browser.")], [{ label: "Cancel", run: () => b.close() }]);
        await a.approve();
        try {
          await a.complete({ ...opts, onCommit: () => { sent = true; b.say([p("Adding it…")]); } });
        } catch (e) {
          if (!wantsSignIn(e)) throw e;
          await this.held(d, b, session);
          return;
        }
        await this.added(b, d, a.device.name, a.device.id);
      } finally { if (!sent) await a.cancel().catch(() => {}); }
    }, "auto");
  }
  /** What a browser added here gets besides the files. */
  private gets(): string {
    const l = this.hosts?.names() ?? [];
    return l.length ? `It gets your files and your computers: ${list(l)}.` : "";
  }
  /** `name` is one of the account's browsers now: it gets the hosts too. */
  private async added(b: Box, _d: Device, name: string, id: string) {
    const n = this.hosts?.names().length ?? 0;
    const known = !this.hosts || (await this.hosts.approved(id));
    const older = this.hosts?.olderNames() ?? [];
    await b.ask([p(`Added “${name}”. It opens your files${n && known ? ", and uses your computers," : ""} now.${n && !known ? " It can't use your computers yet: they couldn't be put in its list. That's tried again by itself." : ""}`), ...(older.length ? [p(`${and(older)} ${older.length === 1 ? "needs" : "need"} an update first. Until then, pair that browser there with a link.`)] : [])], [{ label: "Done", primary: true }]);
  }
  /** A browser that came in with the recovery code, or was let in by one that did: said once, with the way to remove it. No
   *  button here gives it anything. */
  private cameIn(x: Asked, how: How = "chosen"): Promise<void> {
    this.askedIn.add(x.id);
    return this.flow("Is this browser yours?", async (b) => {
      const d = this.keys.current, on = x.at === null ? "" : ` on ${new Date(x.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
      if (!d) return;
      b.say([p("One moment…", "mfk-small")], [], true);
      // (locked out with the one that came in with the code, where another let it in: but not where that one let in this browser)
      const can = await canEnd(), all = (await d.devices()).map((y) => y.device), up = (id: string): string => { const by = all.find((y) => y.id === id)?.by; return by && all.some((y) => y.id === by) && !d.letInBy(by).some((y) => y.id === d.device.id) ? up(by) : id; };
      const id = up(x.id), root = { id, name: all.find((y) => y.id === id)?.name ?? x.name }, its = d.letInBy(id), gone = its.map((y) => y.name), mine = its.some((y) => y.id === d.device.id);
      const said = await b.ask([p(x.by ? `“${x.name}” was let in${on} by “${x.by}”, which came in with the recovery code.` : `“${x.name}” came in with the recovery code${on}.`),
        ...(x.hosts.length ? [p(`It opens your files. It can't use your computers: ${list(x.hosts)}. If it's yours and should, run this on each, and open the link it shows in that browser:`), h("pre", { textContent: PAIR_RUN })] : []),
        ...(x.added.length ? [p(`It added ${and(x.added)}, which ${x.added.length === 1 ? "isn't" : "aren't"} used here. To use ${x.added.length === 1 ? "it" : "them"} here, open a link from ${x.added.length === 1 ? "it" : "each"} in this browser.`)] : []),
        p(mine ? "If it isn't yours, remove it: somebody has your recovery code." : `If it isn't yours, somebody has your recovery code. Lock it out: ${gone.length > 1 ? `${and(gone.map((y) => `“${y}”`))} are` : "it's"} removed, and you get a new recovery code. The old one stops working at once.`), ...outWords(can)], [{ label: "Leave it so" }, { label: "Only remove it" }, ...(mine ? [] : [{ label: "Lock it out" }])]);
      if (said === "Leave it so") { this.hosts!.told(x); return; }
      if (said === "Lock it out") return await this.lockOut(b, d, root);
      const words = await this.remove(b, d, x);
      if (words) await b.ask(answers(words), [{ label: "Done", primary: true }]);
    }, how);
  }
  /** A new list in the place of one that this browser can't read, with the hosts it has: only by the person's word. */
  private beginList(): Promise<void> {
    return this.flow("Begin a new list of your computers?", async (b) => {
      const n = this.hosts?.names() ?? [];
      if ((await b.ask([p(UNREAD), p(`A new list has the computers of this browser: ${list(n)}. The old one is gone then, also for your other browsers.`)], [{ label: "Begin a new list" }, { label: "Keep the old one", primary: true }])) !== "Begin a new list") return;
      b.say([p("One moment…", "mfk-small")]);
      if (!(await this.hosts!.begin())) await b.ask([p("That couldn't be done just now. Try again later.", "mfk-bad")], [{ label: "Close", primary: true }]);
    });
  }
  /** A host that only an earlier version of the list has: whether it's the person's. */
  private useFound(x: FoundHost, how: How = "chosen"): Promise<void> {
    this.askedOf.add(x.id);
    return this.flow("Use this computer?", async (b) => {
      const on = new Date(x.at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
      const who = x.by === null ? "We can't tell who added it." : `“${short(x.by)}”, ${x.gone ? "which was removed" : "which you still have"}, added it on ${on}.`;
      const missing = !!this.hosts?.suspect, said = await b.ask([...(missing ? [p(MISSING, "mfk-bad")] : []),
        p(`An earlier list of your computers has one listed as “${short(x.name)}”. This browser doesn't know it. ${who}`),
        ...(x.long ? [p("It may be one you removed before.")] : []),
        ...(x.lets === null ? [] : [p(`It may still let in ${x.lets ? `“${short(x.lets)}”` : "a browser you removed"}. If it's yours, use it, or remove that browser at the computer itself.`)]),
        p("If you don't know it, or removed it, take it off the list, for all your browsers. That deletes nothing on the computer.")], [{ label: "Use it" }, { label: "Take it off", primary: true }]);
      if (missing) this.hosts!.toldSuspect();
      if (said === "Use it" && !x.sure) {
        // (nothing is done by that alone: the computer itself has to say it's the person's)
        await b.ask([p(`To use “${short(x.name)}”, pair it again at that computer. Run this there, and open the link it shows in this browser:`), h("pre", { textContent: PAIR_RUN }), p("Until then nothing is sent to it.")], [{ label: "Close", primary: true }]);
        return;
      }
      b.say([p("One moment…", "mfk-small")]);
      if (!(await this.hosts!.answer(x.id, said === "Use it"))) await b.ask([p("That couldn't be done just now. Files asks you again.", "mfk-bad")], [{ label: "Close", primary: true }]);
    }, how);
  }
  /** Remove `x`, if the person says so, with the hosts it added: what became of it, in words; null: kept. */
  private async remove(b: Box, d: Device, x: { id: string; name: string; about?: string }, waits = false): Promise<HostSaid[] | null> {
    const can = await canEnd(), turns = (await this.keys.chunk()).TURNS?.on;
    // (named so only with the question itself)
    b.name(`Remove “${x.name}”?`);
    const its = ticks(this.hosts?.addedBy(x.id) ?? []), added = its.n ? [p("It added these computers. The ticked ones are forgotten in all your browsers:"), its.list] : [];
    if ((await b.ask([...(x.about ? [p(`${x.about[0].toUpperCase()}${x.about.slice(1)}.`)] : []), p(`It may still read your files for up to 15 minutes. After that it can't open anything new${this.hosts?.names().length ? ", or use your computers" : ""}. What it could open before, it may still be able to open, and files already on that device stay there.${this.hosts?.names().length ? ` ${typedGoes(true)}` : ""}${turns ? " What you save in My files from now on it can't read." : ""}`), ...(waits ? [p("It may be the one that has to finish removing another: without it, your files can only be looked at and copied.", "mfk-bad")] : []), ...outWords(can), ...added], [{ label: "Keep it" }, { label: "Remove", primary: true }])) === "Keep it") return null;
    const sure = this.hosts?.knownAt(x.id);
    // (as the computers have it before: whom it let in is seen by its code there)
    b.say([p("One moment…", "mfk-small")]);
    await this.hosts?.paired();
    const gone = its.ticked();
    if (!(await this.dropAlong(b, d, x, "Removing it…", can))) return null;
    const told = this.told(async (h) => [...(gone.length ? await h.forgetSaid(gone, [x.id]) : []), ...(await h.removed([x.id], sure))]);
    await this.outNow();
    await this.lastStep(b, told);
    void this.hosts?.sync();
    const out = await this.outSaid(b, can);
    await this.offerCode(b, d, [x.id], told);
    // (for the epoch that there is by now)
    void this.hosts?.sync();
    b.name(`Remove “${x.name}”?`);
    b.say([p("One moment…", "mfk-small")]);
    const hosts = await told, copies = await copyWaitWords(this.keys.copies);
    // (what it let in stays, unless the person removes that too)
    const all = await d.devices({ removed: true, asLoaded: true }).catch(() => []), now = new Set((await d.devices({ asLoaded: true }).catch(() => [])).filter((y) => !y.current).map((y) => y.device.id)), who = letIn(all);
    const more = all.filter((y) => now.has(y.device.id) && who.under(y.device.id, new Set([x.id]))).map((y) => y.device.name);
    await this.whatIsLeft(b, [x.id], x.name, true);
    return [{ text: this.keys.unfinished ? `Removed “${x.name}”, but it isn't finished yet. Until it is, ${until(this.keys.left)}.${stay(this.keys.keep)} It's tried again by itself.` : `Removed “${x.name}”. ${STILL_READS}` }, ...(more.length ? [{ text: alsoIn(more, true), bad: true as const }] : []), ...out, ...(copies ? [{ text: copies }] : []), ...hosts];
  }
  /** What was approved and waits for a confirmed sign-in: added, or not, by the person's word. */
  private async held(d: Device, box?: Box, session?: string) {
    const x = (await d.heldEnrollments()).find((y) => (session === undefined ? !y.cli : y.session === session));
    if (!x) return;
    const add = async (b: Box) => {
      let done = false;
      try {
        await b.signedIn(`Adding “${x.name}”…`, async () => {
          const r = await d.finishEnrollment(x);
          if (r === "sign_in") throw Object.assign(new Error("sign in"), { code: r });
          if (r === "pending") throw Object.assign(new Error("not known"), { code: "unconfirmed" });
          if (r !== "done") throw Object.assign(new Error("too late"), { code: "stale" });
        });
        done = true;
        await this.added(b, d, x.name, x.device);
      } finally { if (!done) await d.dropEnrollment(x).catch(() => {}); }
    };
    if (box) return add(box);
    await this.flow("Add this browser?", async (b) => {
      const yes = await b.ask([p(`You approved “${x.name}”, and it isn't added yet.`)], [{ label: "Don't add it" }, { label: "Add it", primary: true }]);
      if (yes === "Add it") return add(b);
      await d.dropEnrollment(x);
    }, "auto");
  }

  // ---- how much of the files this device holds (my-files-room.ts)
  space(): Promise<void> {
    return this.flow("Files on this device", async (b) => {
      const s = await this.mf.space?.();
      if (!s) return;
      const size = (n: number) => (n >= 2 ** 30 ? `${+(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20)} MB`);
      const all: [string, Setting][] = [[`Automatic (${size(s.auto)})`, null], ...[...new Set([...ROOM.choices, ...(typeof s.chosen === "number" ? [s.chosen] : [])])].sort((x, y) => x - y).map((n): [string, Setting] => [size(n), n]), ["Everything", "all"]];
      const pick = h("select", { ariaLabel: "Space for files" }, ...all.map(([label, v], i) => h("option", { value: String(i), textContent: label, selected: v === s.chosen }))) as HTMLSelectElement;
      const row = h("label", { className: "mfk-tick" }, "Space for files", pick);
      if ((await b.ask([p("Files you haven't used for a while stay in Cloud, and come back when you open them."), row, p(`${size(s.taken)} here now.`, "mfk-small")], [{ label: "Cancel" }, { label: "Save", primary: true }])) === "Save") this.mf.setSpace?.(all[Number(pick.value)][1]);
    });
  }

  // ---- the account's browsers, and its recovery code
  /** Whether there is a list to show. */
  get has(): boolean { return this.keys.current !== null; }
  /** Whether the recovery code is worth a look: none saved, or not seen for long; not known here only matters where no other
   *  browser could know. */
  needsLook(): boolean {
    const d = this.keys.current, now = Date.now();
    if (!d || this.sheet) return false;
    if (d.recoveryUnconfirmed) return true;
    return d.recoverySaved ? now - (d.recoveryCheckedAt ?? d.since) > KEYS_UI.checkMs : d.alone && now - d.since > KEYS_UI.unknownMs;
  }
  /** What opens the files if this browser is lost: another one, the code. `check`: the code typed to check it. Then, apart from
   *  these, that Cloud is a drive and not a backup: a backup is the person's own to set up or not, so it never puts a dot. */
  private safety(d: Device, others: boolean, check: () => void): HTMLElement {
    const at = d.recoveryCheckedAt, look = this.needsLook();
    const button = h("button", { type: "button", textContent: "Check it", ariaLabel: "Check your recovery code", onclick: check });
    const row = (cls: string, text: string, ...more: Kids) => [h("i", { className: cls, ariaHidden: "true" }), h("span", { textContent: text, className: more.length ? "" : "wide" }), ...more];
    return h("div", { className: "mfk-safe" },
      ...row(others ? "ok" : "", others ? "Another browser can open your files." : "Only this browser can open your files."),
      ...row(look ? "look" : d.recoverySaved ? "ok" : "", d.recoveryUnconfirmed ? "You haven't saved a recovery code. Get a new one."
        : !d.recoverySaved ? "This browser doesn't know whether you saved your recovery code."
        : at === null ? "Recovery code saved." : `Recovery code saved, last checked ${new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}.`, ...(d.recoveryUnconfirmed ? [] : [button])),
      ...row("none", "No backup set up. Cloud keeps your files the same on all your devices; it isn't a backup. Empty folders aren't saved."));
  }
  private async checkCode(b: Box, d: Device): Promise<void> {
    b.name("Check your recovery code");
    for (let bad = "", again = ""; ; ) {
      const input = h("input", { type: "text", autocomplete: "off", spellcheck: false, value: again }) as HTMLInputElement;
      input.setAttribute("aria-label", "Recovery code");
      if ((await b.ask([p("Type or paste all of it. It's compared here, and neither sent nor kept."), input, ...(bad ? [p(bad, "mfk-bad")] : [])],
        [{ label: "Cancel" }, { label: "Check", primary: true }], { focus: input, enter: "Check" })) === "Cancel") return;
      const typed = input.value;
      input.value = "";
      b.say([p("Checking…")]);
      let is: "ok" | "old" | "wrong";
      // (it couldn't be looked up: said there, with what was typed)
      try { is = await d.checkCode(typed); again = ""; } catch (e) {
        if (codeOf(e) === "cancelled") throw e;
        [bad, again] = [wrong(e), typed];
        continue;
      }
      if (is === "ok") return this.codeSaved(d);
      bad = is === "old" ? "That's an older code. It opens nothing any more." : "That isn't your recovery code.";
    }
  }
  browsers(): Promise<void> {
    return this.flow("Your browsers", async (b) => {
      for (let said: HostSaid[] = []; ; ) {
        const d = this.keys.current;
        if (!d) return;
        b.name("Your browsers");
        b.say([p("Looking…")], [{ label: "Close", run: () => b.close() }]);
        const all = await d.devices(), away = d.recoveryUnconfirmed ? [] : d.codeAway().filter((x) => !keptCode([x.id]));
        let pick: { id: string; name: string; about: string } | null = null;
        const next = await new Promise<string>((done, no) => {
          const rows = all.map((x) => h("div", { className: "mfk-row" }, h("b", { textContent: x.device.name }),
            h("small", { textContent: about(x) }),
            ...(x.current ? [] : [h("button", { type: "button", textContent: "Remove", ariaLabel: `Remove ${x.device.name}, ${about(x)}`, onclick: () => { pick = { id: x.device.id, name: x.device.name, about: about(x) }; done("Remove"); } })])));
          b.ask([p("These can open your files."), h("div", { className: "mfk-list" }, ...rows), ...answers(said), this.safety(d, all.some((x) => !x.current && x.device.kind === "browser"), () => done("Check it")),
            ...(away.length ? [h("p", { className: "mfk-small" }, `You removed ${and(away.map((x) => `“${x.name}”`))}. Whoever has ${away.length > 1 ? "them" : "it"} may know your recovery code, which still works. `,
              ...["Make a new code", "Keep my code"].flatMap((l) => [h("button", { type: "button", textContent: l, onclick: () => done(l) }), " "]))] : [])], [{ label: "New recovery code" }, { label: "Close", primary: true }]).then(done, no);
        });
        said = [];
        if (next === "Close") return;
        if (next === "New recovery code") return await this.replaceCode(b, d);
        if (next === "Make a new code") return await this.replaceCode(b, d, true);
        if (next === "Keep my code") { keptCode(away.map((x) => x.id), true); continue; }
        if (next === "Check it") { await this.checkCode(b, d); continue; }
        const x = pick! as { id: string; name: string; about: string };
        const its = all.find((y) => y.device.id === x.id)!.device, letIn = d.letInBy(x.id).filter((y) => y.id !== x.id);
        // (in with the recovery code: whether that was the person is what matters. Not where it let this browser in)
        if (its.code && its.by === null && !letIn.some((y) => all.some((z) => z.current && z.device.id === y.id))) {
          const can = await canEnd();
          b.name(`Remove “${x.name}”?`);
          const did = await b.ask([p(`It came in with your recovery code${x.about ? `, ${x.about}` : ""}.${letIn.length ? ` It let in ${and(letIn.map((y) => `“${y.name}”`))}.` : ""}`),
            p(`If that wasn't you, somebody else has the code. Lock it out: it ${letIn.length ? "and what it let in are" : "is"} removed, and you get a new recovery code. The old one stops working at once.`), ...outWords(can)], [{ label: "Keep it" }, { label: "Only remove it" }, { label: "Lock it out", primary: true }]);
          if (did === "Keep it") continue;
          if (did === "Lock it out") return await this.lockOut(b, d, x);
        }
        // (whether an earlier removal waits for it: known only once looked for)
        b.say([p("One moment…")], [{ label: "Close", run: () => b.close() }]);
        await this.keys.finish().catch((e) => console.warn("my files: keys", e));
        const waits = this.keys.unfinished === "unseen" || this.keys.unfinished === "failed";
        const words = await this.remove(b, d, x, waits);
        if (words) said = words;
      }
    });
  }
  /** A browser that came in with the recovery code, and what it let in, removed, and a new code in use and shown, in one go. What
   *  stops halfway is said, and goes on with another press, here or from the top of Files. */
  private async lockOut(b: Box, d: Device, x: { id: string; name: string }) {
    let made: { code: string; removed: string[]; confirm: () => Promise<void> };
    // (the hosts that know who they are, asked before they're removed)
    const sure = [...new Set(d.letInBy(x.id).flatMap((y) => this.hosts?.knownAt(y.id) ?? []))];
    // (what goes by this, and not what the person removed for another reason since it began)
    const went = new Set([...(this.hosts?.cameBy(x.id) ?? []), ...d.letInBy(x.id).map((y) => y.id)]), asked = new Set<string>();
    const forget = await this.theirHosts(b, [...went], asked);
    // (as the computers have them before: whom they let in is seen by their codes there)
    b.say([p("One moment…", "mfk-small")]);
    await this.hosts?.paired();
    // (and the other sign-ins of the account, as with any removal)
    const can = await canEnd(), id = await this.keys.id(), those = d.letInBy(x.id).map((y) => ({ id: y.id, name: y.name }));
    for (let o: Along = { tell: true }; ; ) {
      const as = o;
      if (can) for (const y of those.length ? those : [x]) owe(id, y);
      try {
        made = await b.signedIn(`Locking out “${x.name}”…`, async () => {
          const m = await this.keys.chunk();
          return d.lockOut(x, async (id) => {
            went.add(id);
            await m.removeBrowser(d, id, as);
            // (what was left behind opens with the code there is, and not with the new one: tried before that one is in use)
            if (as.anyway) await this.keys.finish(true).catch((e) => console.warn("my files: keys", e));
          });
        });
        break;
      } catch (e) {
        o = { tell: true };
        await d.chain(true).catch(() => {});
        this.lock = await d.lockedOut().catch(() => this.lock);
        await this.lookOut(d);
        if (this.out && !this.out.gone && !this.lock) { notOwed(id, those.length ? those.map((y) => y.id) : [x.id]); this.out = owed(id); }
        await this.outNow();
        this.changed();
        if (b.over || b.closed) throw e;
        // (this browser may not do it, so nothing was begun)
        if (codeOf(e) === "code_replaced" && !this.lock) return await this.heldBack(b, e, `“${x.name}” isn't locked out`);
        // (some keys couldn't go along with one of those removals: the same question as with any)
        if (codeOf(e) === "keys_left") {
          const rest = d.letInBy(x.id), how = await this.without(b, d, rest.find((y) => y.id === x.id) ?? rest[0] ?? x, e as unknown as Left, can);
          if (!how) return;
          o = how;
          continue;
        }
        const no = codeOf(e) === "cancelled";
        if (!no) console.warn("my files: keys", e);
        // (stopped before anything was begun)
        const kept = !this.lock && d.letInBy(x.id).length > 0;
        b.name(kept ? `“${x.name}” isn't locked out` : "Not finished yet");
        const is = this.lock ? halfOut(this.lock).replace(/^i/, "I") : kept ? `Nothing was changed: “${x.name}” can still open your files, and the old recovery code still works.` : "Your new recovery code wasn't shown to you yet.";
        if ((await b.ask([p(is, "mfk-bad"), ...(no ? [] : [p(wrong(e))])], [{ label: "Close" }, { label: kept ? "Try again" : "Finish", primary: true }])) === "Close") return;
      }
    }
    this.lock = null;
    this.code = null;
    // (one that was removed in an earlier try is among these too)
    if (can) owe(id, x, true);
    this.out = owed(id);
    await this.outNow();
    const locking = `Locking out “${x.name}”…`;
    // (the hosts are forgotten and told while the code is shown)
    const told = (async () => [...(forget.length ? await this.hosts!.forgetSaid(forget, [...went]) : []), ...((await this.hosts?.removed([...new Set([...made.removed, ...went])], sure)) ?? [])])().catch((e) => { console.warn("computers: removed", e); return [] as HostSaid[]; });
    await this.seal(b, locking);
    if (await this.showCode(b, made.code)) await this.saved(d, made.confirm);
    // (of one that came in while it ran)
    const more = await this.theirHosts(b, [...went], asked), hosts = await told;
    if (more.length) { b.say([p("One moment…", "mfk-small")]); hosts.unshift(...(await this.hosts!.forgetSaid(more, [...went]))); }
    const out = await this.outSaid(b, can);
    await this.whatIsLeft(b, [...new Set([x.id, ...went])], x.name, true);
    for (;; await this.seal(b, locking)) {
      const now = this.keys.unfinished;
      b.name(now ? "Not finished yet" : "Locked out");
      if (!(await this.sealed(b, [p(now ? `“${x.name}” is removed, and your new code works. The old one isn't fully out of use yet: Files says when it is.` : `“${x.name}” is locked out: in at most 15 minutes it can't open your files any more. The old recovery code opens nothing now. Files already on that device stay there.`),
        ...(d.recoveryUnconfirmed ? [p("You haven't saved your new recovery code yet.", "mfk-bad")] : []), ...answers([...out, ...hosts])]))) return;
    }
  }
  /** This browser came in with a code that was replaced since, so for a week the site refuses what was asked: what the person can do. */
  private async heldBack(b: Box, e: unknown, title?: string) {
    const everywhere = (globalThis as { __sbEverywhere?: () => void }).__sbEverywhere, out = "Sign out everywhere…";
    const { change, link } = await signsInWith();
    // (not before: the box still says what it was doing)
    if (title) b.name(title);
    const did = await b.ask([p(wrong(e), "mfk-bad"), p("Nothing was changed."),
      p("If you replaced the code yourself, do this in the browser where you did."),
      p(`If you didn't, somebody has one of your browsers. ${everywhere ? `Sign out everywhere, and ${change}` : `${change[0].toUpperCase()}${change.slice(1)}`}, so that they can't sign in again.`),
      ...(link ? [link] : [])],
      [{ label: "Close", primary: !everywhere }, ...(everywhere ? [{ label: out, primary: true }] : [])]);
    // (its own window, once this one is gone)
    if (did === out) setTimeout(() => everywhere!());
  }
  /** The hosts that the browsers `ids`, being locked out, added: which of them the person wants forgotten in all of the
   *  account's browsers. Each is asked about once: `asked`. */
  private async theirHosts(b: Box, ids: string[], asked: Set<string>): Promise<string[]> {
    const its = ids.flatMap((id) => this.hosts?.addedBy(id) ?? []).filter((h) => !asked.has(h.id));
    if (!its.length) return [];
    for (const h of its) asked.add(h.id);
    const { list, ticked } = ticks(its);
    b.name("Computers they added");
    await b.ask([p("What you lock out added these computers. The ticked ones are forgotten in all your browsers:"), list], [{ label: "Go on", primary: true }]);
    return ticked();
  }
  private finishLock(x: LockedOut): Promise<void> {
    return this.flow(`Lock out “${x.name}”`, async (b) => { const d = this.keys.current; if (d) await this.lockOut(b, d, x); });
  }
  private async leaveLock() {
    await this.keys.current?.leaveLockOut();
    this.lock = null;
    this.changed();
  }
  /** The next epoch begun and My files' key sealed for it, after a new recovery code, which is in use whatever comes of this:
   *  Files goes on asking for it. */
  private async seal(b: Box, what: string) {
    try {
      await b.signedIn(what, async () => {
        await this.keys.finish(true);
        if (this.keys.unfinished === "sign_in") throw Object.assign(new Error("sign in"), { code: "sign_in" });
      });
    } catch (e) {
      if (b.over || b.closed) throw e;
      if (codeOf(e) !== "cancelled") console.warn("my files: keys", e);
    }
  }
  /** The last window of that, which says `words`: whether to go on with what isn't finished (`unseen`: another browser has to). */
  private async sealed(b: Box, words: Node[]): Promise<boolean> {
    const now = this.keys.unfinished, done = { label: "Done" }, copies = await copyWaitWords(this.keys.copies);
    return (await b.ask([...words, ...(copies ? [p(copies)] : [])], now && now !== "unseen" ? [done, { label: "Finish", primary: true }] : [{ ...done, primary: true }])) === "Finish";
  }
  /** Done here and now, if the sign-in is all it waits for. */
  private finish(): Promise<void> {
    return this.flow(this.keys.ofCode ? "Finish replacing your recovery code" : "Finish removing a browser", async (b) => {
      await b.signedIn("Finishing…", async () => {
        await this.keys.finish();
        if (this.keys.unfinished === "sign_in") throw Object.assign(new Error("sign in"), { code: "sign_in" });
      });
      const u = this.keys.unfinished;
      if (u) await b.ask([p(u === "unseen" ? "This browser never opened some of your files. Open Sagebrush in one that did: it finishes by itself." : "Not finished yet. It's tried again by itself.")], [{ label: "Close" }]);
      else if (this.keys.copies.length) await b.ask([p(await copyWaitWords(this.keys.copies))], [{ label: "Close" }]);
    });
  }
  private newCode(): Promise<void> {
    return this.flow("New recovery code", async (b) => { const d = this.keys.current; if (d) await this.replaceCode(b, d); });
  }
  /** `asked`: the person has just said that they want a new one. */
  private async replaceCode(b: Box, d: Device, asked = false) {
    const rc = d.recoveryCode(), stopped = () => { this.code = null; return this.codeSaved(d); };
    let left: string[] = [], half = await rc.status(), bad = "", stuck = false;
    // (a removal that isn't finished comes first: the code there is opens what it left behind, a new one wouldn't. One that waits for
    //  another browser doesn't hold it up)
    while (!half) {
      await b.signedIn("One moment…", async () => {
        await this.keys.finish(true);
        if (this.keys.unfinished === "sign_in") throw Object.assign(new Error("sign in"), { code: "sign_in" });
      });
      if (this.keys.ofCode || (this.keys.unfinished !== "failed" && !(this.keys.unfinished === null && this.keys.copies.some((c) => c.why === "failed")))) break;
      b.name("Not finished yet");
      if ((await b.ask([p(`Removing a browser isn't finished yet, so there is no new recovery code for now. The one you have still works.${toGo(this.keys.left)}${stay(this.keys.keep)}`)], [{ label: "Close" }, { label: "Try again", primary: true }])) === "Close") return;
    }
    // (the old code kept, where it can be: not where the new one may have been taken, its answer lost, and it is `half` then;
    //  nor where another tab put it in use)
    const keep = async (): Promise<"kept" | "used" | "half"> => {
      const was = await rc.drop();
      half = was === "begun" ? await rc.status() : null;
      stuck = !!half;
      return half ? "half" : was === "dropped" || was === "none" ? "kept" : "used";
    };
    // (one begun before and not finished: with the same code, which only the person has, or with another new one)
    for (;;) {
      if (half) {
        b.name("Your new recovery code");
        const input = h("input", { type: "text", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
        input.setAttribute("aria-label", "New recovery code");
        const no = half.has.length || stuck ? "Not now" : "Keep the old one";
        const did = await b.ask([p(stuck ? "The new code may be in use already, so the old one can't be kept." : `It isn't in use yet: ${this.opens(half)}`), p("Type the new code to finish."), input, ...(bad ? [p(bad, "mfk-bad")] : [])],
          [{ label: no }, { label: "I don't have it" }, { label: "Finish", primary: true }], { focus: input, enter: "Finish" });
        if (did === "Not now") return;
        bad = "";
        if (did === "Keep the old one") {
          const now = await keep();
          if (now === "kept") return stopped();
          if (now === "used") break;
          continue;
        }
        if (did === "Finish") {
          try { left = await b.signedIn("Finishing…", () => rc.finish(input.value)); break; } catch (e) {
            if (codeOf(e) !== "other_code" && codeOf(e) !== "recovery_failed") throw e;
            bad = "That isn't the new code.";
            continue;
          }
        }
      } else if (asked) asked = false;
      else {
        b.name("New recovery code");
        if ((await b.ask([p("It replaces the one you have, for everything it opens. The old one works until the new one does.")], [{ label: "Cancel" }, { label: "Get a new code", primary: true }])) === "Cancel") return;
      }
      const code = await rc.begin();
      this.code = await rc.status();
      if (!(await this.showCode(b, code, "Cancel"))) {
        const now = await keep();
        if (now === "kept") return stopped();
        if (now === "used") break;
        continue;
      }
      try { left = await b.signedIn("Putting it in use…", () => rc.finish(code)); break; } catch (e) {
        this.code = await rc.status().catch(() => this.code);
        throw e;
      }
    }
    this.code = left.length ? await rc.status() : null;
    await this.codeSaved(d);
    for (;;) {
      await this.seal(b, "Putting it in use…");
      b.name("New recovery code");
      const now = this.keys.unfinished;
      if (!(await this.sealed(b, [p(this.code ? `It isn't in use for everything yet: ${this.opens(this.code)}` : now ? "Your new code works. The old one isn't fully out of use yet: Files says when it is." : "Your new code works now. The old one opens nothing any more.")]))) return;
    }
  }

  /** This browser was removed: what became of what it had. */
  async removed(r: { kept: number }): Promise<void> {
    this.offered = true; // (this dialog leads to it)
    // (whatever was asked is over: this browser can't do it any more)
    this.box?.end();
    await this.ended;
    let again = false;
    return this.flow("This browser was removed", async (b) => {
      again = (await b.ask([p("One of your other browsers removed it, so it can't open your files in Cloud any more."), ...(r.kept ? [p(`${r.kept === 1 ? "The file" : `The ${r.kept} files`} on it ${r.kept === 1 ? "stays" : "stay"}, because it can't check that Cloud has ${r.kept === 1 ? "it" : "them all"}.`)] : [])], [{ label: "Close" }, { label: "Approve it again", primary: true }])) === "Approve it again";
    }, "here").then(() => { if (again) void this.approve(); });
  }

  /** Until `over`: this browser's copies are being deleted, by this tab or another, and nothing else is done here. */
  clearing(over: Promise<void>): void {
    void this.flow("One moment…", async (b) => {
      b.say([p("This browser's copies of files that are in Cloud are being deleted.")]);
      await over;
    }, "here");
  }

  /** Whether something begun here may still make this browser one of the account's (a sign-out doesn't wait long for it). */
  begun(): Promise<boolean> { return Promise.race([this.keys.begun().catch(() => false), new Promise<false>((r) => setTimeout(() => r(false), 2000))]); }
  /** This browser was forgotten for a sign-out that isn't through yet: it has to be approved again. */
  forgotten = false;
  /** Before a sign-out, `unsent` changes still only here: whether to, and this browser's copies of what is in Cloud deleted
   *  if so. `leave`: what the page has open let go of first, or not (then nothing is done). `more`: what else is told. */
  async signOut(unsent: number | null, leave?: () => Promise<boolean>, more = ""): Promise<boolean> {
    let out = false;
    await this.flow("Sign out?", async (b) => {
      const forget = h("input", { type: "checkbox" }) as HTMLInputElement;
      const begun = await this.begun();
      const waits = unsent === null ? [p("It isn't known whether all your changes in My files have reached Cloud yet. Any that haven't stay in this browser and go up the next time you're signed in here.")]
        : unsent ? [p(`${unsent} change${unsent === 1 ? "" : "s"} in My files ${unsent === 1 ? "hasn't" : "haven't"} reached Cloud yet. ${unsent === 1 ? "It stays" : "They stay"} in this browser and ${unsent === 1 ? "goes" : "go"} up the next time you're signed in here.`)] : [];
      if ((await b.ask([...waits, p("This browser's copies of files that are in Cloud are deleted. Files that are only here stay."), ...(more ? [p(more)] : []),
        ...(begun ? [p("Setting up My files, begun here, may still finish. Look at your list of browsers later.")] : []),
        ...(this.has ? [h("label", { className: "mfk-tick" }, forget, h("span", { textContent: "Forget this browser too, if others use it: it has to be approved again." }))] : []),
        p("A sign-in that only runs out deletes nothing.", "mfk-small")], [{ label: "Stay" }, { label: "Sign out", primary: true }])) === "Stay") return;
      const forgets = forget.checked && (await this.forgets(b));
      b.name("Sign out?");
      b.say([p("Signing out…")]);
      // (an edit that couldn't be saved is kept in a copy as its file closes: that goes up too)
      // (clear sends it)
      if (leave && !(await leave())) return;
      const failed = (e: unknown) => { console.warn("my files: sign out", e); return false; };
      const at = p("");
      let told = 0;
      const { done: cleared, open, typed = [], long, trash, why } = await this.mf.clear({ read: true, hold: true, at: (n, of) => {
        // (many files take a while: how far it is, now and then)
        if (Date.now() - told < 500 || of < 50) return;
        if (!told) b.say([p("Signing out…"), at]);
        told = Date.now();
        at.textContent = `Looking whether Cloud has this browser's files: ${n} of ${of}`;
      } }).catch((e) => ({ done: failed(e), open: [] as string[], typed: [] as string[], long: undefined, trash: undefined, why: undefined }));
      // (a removal that was only begun, and nothing to be signed out for it: the names go too)
      if (cleared) { const id = await this.keys.id().catch(() => null); if (id && !owed(id)?.gone) settled(id); }
      // (its copies stay: what opens Cloud's files here may be needed to put them right, so it's forgotten only if that's said again)
      const forgetIt = async () => { await this.hosts?.leave().catch(failed); return (this.forgotten = await this.keys.forget().then(() => true, failed)); }, asksAgain = forgets && !cleared;
      const forgot = !forgets || (!asksAgain && (await forgetIt()));
      // (the files that stay here although the rest was deleted, and why: said also where the browser wasn't forgotten)
      const stay = !cleared ? [] : [...(open.length ? [p(`${open.length === 1 ? "This file is" : "These files are"} still open in a tab. What was typed there last and isn't saved yet is deleted. To keep it, stay, and save it there: on a whiteboard, click outside the note.`), ...names(open)] : []),
        ...(typed.length ? [p(`${typed.length === 1 ? "This file stays in this browser: what was last typed in it isn't" : "These files stay in this browser: what was last typed in them isn't"} saved in ${typed.length === 1 ? "it" : "them"} yet. Once you're signed in here again, open ${typed.length === 1 ? "it" : "them"} to go on.`), ...names(typed)] : []),
        ...(long?.length ? [p(`${long.length === 1 ? "This file stays" : `These ${long.length} files stay`} in this browser: ${long.length === 1 ? "its name is" : "their names are"} too long to delete here. Rename ${long.length === 1 ? "it" : "them"}${trash?.length === long.length ? ", or empty Trash," : ""} and try again.`), ...names(long)] : [])];
      if (!cleared || !forgot) {
        const left = [...(cleared ? [] : ["its copies weren't deleted"]), ...(forgot ? [] : ["it wasn't forgotten"])].join(", and ");
        const what = cleared || !why ? `This browser couldn't be cleared: ${left}. Close Sagebrush's other tabs and try again, or sign out all the same.`
          : { missing: "Some of your files are missing or damaged in Cloud, so every copy in this browser stays. They may be the only ones: don't delete this site's data.",
            asked: "Cloud couldn't be asked whether it has all of your files, so every copy in this browser stays. Try again once you're connected, or sign out all the same.",
            page: "This page couldn't check that Cloud has all of your files, so every copy in this browser stays. Reload the page and try again, or sign out all the same.",
            closed: "This browser can't open your files in Cloud, so it can't check that they're all there. Every copy in it stays." }[why] + (forgot ? "" : " This browser wasn't forgotten either.");
        const both = "Forget it and sign out", did = await b.ask([p(what), ...(asksAgain ? [p(why === "missing" ? "Its keys may be needed to repair your files: forget it only if another browser can open them, or you have your recovery code." : why === "closed" ? "Its keys stay here." : "It can still open your files once you sign in.")] : []), ...stay],
          [{ label: "Stay" }, ...(asksAgain ? [{ label: both }] : []), { label: "Sign out all the same", primary: true }]);
        if (did === "Stay") {
          location.reload();
          return;
        }
        if (did === both && !(await forgetIt()) && (await b.ask([p("This browser wasn't forgotten: its keys are still here.")], [{ label: "Stay" }, { label: "Sign out all the same", primary: true }])) === "Stay") { location.reload(); return; }
      }
      else if (stay.length && (await b.ask([...stay, ...(this.forgotten ? [p("This browser was forgotten already: if you stay, it has to be approved again.")] : [])], [{ label: "Stay" }, { label: "Sign out", primary: true }], { escape: false })) === "Stay") { location.reload(); return; }
      // (whoever signs in here next is asked afresh)
      try { for (const n of ["setup", "approve", "safe"]) sessionStorage.removeItem(ASKED + n); } catch {}
      out = true;
    }, "here");
    return out;
  }

  /** Whether this browser is forgotten too, by the person's word: said first is what opens their files then. Never where that
   *  is nothing they are known to have. */
  private async forgets(b: Box): Promise<boolean> {
    const d = this.keys.current;
    b.name("Forget this browser too?");
    b.say([p("Looking…")], [{ label: "Stay", run: () => b.close() }]);
    // (one forgotten before is still in the list: nothing tells whether another can open anything)
    const all = await Promise.race([d ? d.devices() : null, new Promise<null>((r) => setTimeout(() => r(null), KEYS_UI.listMs))]).catch(() => null);
    const others = all?.filter((x) => !x.current && x.device.kind === "browser");
    const list = others?.length ? [p("Then only your recovery code opens your files, or a browser you approved and didn't forget:"),
      h("div", { className: "mfk-list" }, ...others.map((x) => h("div", { className: "mfk-row" }, h("b", { textContent: x.device.name }), h("small", { textContent: about(x) }))))]
      : [p(others ? "No other browser can open your files. Then only your recovery code can." : "Which other browsers can open your files isn't known now. Without one, only your recovery code can.")];
    // (nor is a code taken for saved because nothing here says that it wasn't: one shown in another browser, say)
    const lost = d?.recoverySaved ? [] : [p(`${d?.recoveryUnconfirmed ? "You haven't saved a recovery code." : "This browser doesn't know whether you saved your recovery code."}${others?.length ? "" : " Get a new one here first: without one, nobody could open your files any more."}`, "mfk-bad")];
    const no = "Only sign out", yes = "Forget it too";
    const did = await b.ask([...list, ...lost], [{ label: "Stay" }, ...(lost.length && !others?.length ? [] : [{ label: yes }]), { label: no, primary: true }]);
    if (did === "Stay") throw cancelled();
    return did === yes;
  }

  /** Nothing is asked any more, and what is being asked is over. */
  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener("visibilitychange", this.looked);
    this.tabs?.close();
    this.box?.end();
  }
}

/** `mail`: signing in there takes the person's email, or a passkey (our own sites), and not a password */
type Sheet = { code: string; site: string; account: string; date: string; mail: boolean };
/** What the code is worth: only together with a sign-in. */
const kitNeeds = (s: Sheet) => s.mail
  ? `If you lose all your browsers, you need two things to open your files: this code, and access to your email${s.account ? ` (${s.account})` : ""}. Be sure you can read that mail without this computer.`
  : `If you lose all your browsers, you need two things to open your files: this code, and your sign-in${s.account ? ` (${s.account})` : ""}. Be sure you can sign in without this computer.`;
const kitLost = (s: Sheet) => `Without both, nobody can get your files back then, not even us.${s.mail ? " So it is too if that mail account is gone." : ""}`;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** The recovery kit as a page of its own, for paper or a file: the code, the site's address and the steps. */
export const sheetPage = (s: Sheet) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Sagebrush recovery kit</title>
<style>body { font: 16px/1.5 system-ui, sans-serif; max-width: 34em; margin: 3em auto; padding: 0 1em; } h1 { font-size: 24px; } dt { font-size: 13px; opacity: .7; } dd { margin: 0 0 1em; overflow-wrap: anywhere; } li { margin: 0 0 .4em; } .code { font: 600 19px/1.7 ui-monospace, monospace; border: 1px solid; border-radius: 8px; padding: .5em .8em; }</style>
<h1>Sagebrush recovery kit</h1>
<dl><dt>Recovery code</dt><dd class="code">${esc(s.code)}</dd>${s.account ? `<dt>You sign in as</dt><dd>${esc(s.account)}</dd>` : ""}<dt>Site</dt><dd>${esc(s.site)}</dd><dt>Made on</dt><dd>${esc(s.date)}</dd></dl>
<p>${esc(kitNeeds(s))}</p>
<ol><li>On another computer, open ${esc(s.site)} and sign in${s.account ? ` as ${esc(s.account)}` : ""}.</li><li>In Files, choose &ldquo;Approve this browser&rdquo;, then &ldquo;Use my recovery code&rdquo;.</li><li>Type the code. If the page refuses it, load the page again and type it once more.</li></ol>
<p>The code goes on working after you use it. This kit is good until you make a new code.</p>
<p>${esc(kitLost(s))}</p>
<p>${NOTE}</p>
<p>Keep this kit safe. Whoever has it and can sign in as you can open your files.</p></html>`;
function printSheet(s: Sheet) {
  document.querySelector("iframe.mfk-print")?.remove();
  const f = h("iframe", { className: "mfk-print", title: "Recovery kit", srcdoc: sheetPage(s) }) as HTMLIFrameElement;
  f.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  f.onload = () => { const w = f.contentWindow!; w.addEventListener("afterprint", () => f.remove()); w.focus(); w.print(); };
  document.body.append(f);
}

/** Some paths, one a line. */
const names = (paths: string[]) => [h("div", { className: "mfk-list" }, ...paths.map((x) => h("div", { className: "mfk-row", textContent: x.replace(/^\//, "") })))];
/** What tells a device in a list from another of its name (two of one kind on one system are both "Chrome on Linux"): this
 *  one or not a browser, and when it was added, to the minute. */
const about = (x: { device: { kind: string }; current: boolean; at: number | null }) => [
  x.current ? "this browser" : x.device.kind === "cli" ? "command line" : x.device.kind === "provisioned" ? "machine" : "",
  x.at === null ? "" : "added " + new Date(x.at).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
].filter(Boolean).join(" · ");
/** Which half of a lock-out isn't done. */
const halfOut = (x: LockedOut) => (x.left.length ? `${and(x.left.map((n) => `“${n}”`))} can still open your files${x.code ? ", and the old recovery code still works" : ""}.` : "it's removed, but the old recovery code still works. Whoever has it can come in again.");
/** what this tab asked already by itself */
const ASKED = "sagebrush-myfiles-asked:";
const OFF = "sagebrush-myfiles-notme";
const KEPT = "sagebrush-myfiles-code-kept";
/** Whether the person said, in this browser, that the recovery code stays though each of the removed browsers `ids` may know it (`set`: said now). */
function keptCode(ids: string[], set = false): boolean {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? "[]") as string[];
    if (!set) return ids.every((id) => all.includes(id));
    localStorage.setItem(KEPT, JSON.stringify([...new Set([...all, ...ids])].slice(-200)));
  } catch {}
  return set;
}
/** A waiting browser the person said isn't theirs: not asked about again in this browser (`set`: said now). */
function putOff(session: string, set = false): boolean {
  try {
    const all = (JSON.parse(localStorage.getItem(OFF) ?? "[]") as string[]).slice(-20);
    if (!set) return all.includes(session);
    localStorage.setItem(OFF, JSON.stringify([...all, session]));
  } catch {}
  return set;
}
