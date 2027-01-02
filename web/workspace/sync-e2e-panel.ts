// The Storage panel's end-to-end encryption section (plan notes m2-e2e-opt-in-plan; DEV only: drawn only where the E2E
// routes answer). What it offers depends on the account's key chain and this browser's sync:
// - no chain, and sync never used for the account: "Turn on encrypted sync…": a confirm (what end-to-end means here,
//   and that losing this browser's keys and the recovery code loses the files), the browser's name, genesis
//   (DeviceKeys.create), the recovery code shown once, then sync turned on by the panel's own flow;
// - no chain, and sync on or used before: no switch, a line saying to delete the synced data first (an account's
//   index is plaintext or sealed, never both: the server refuses genesis over plaintext changes);
// - a chain, and this browser's device: that it is on, and, if its recovery code may never have been saved, so;
// - a chain, and no device here: "Set up this browser from another device…" (second-device enrollment, notes
//   e2e-enroll-protocol r8, the new browser's side): a setup code to enter on the other device, then a six-digit code
//   to type there, confirmed here only by the person's own "They match" (never automatically, SEC A C1/N1); and
//   "Use your recovery code…", with no other device at hand: the code typed, then a new one shown once, as at turn-on;
// - a chain, and this browser's device: "Approve a new device…" (the approving side): the new browser's setup code,
//   then the six digits that the new browser shows, typed here (this one shows none), and its name;
// - a removal that isn't finished (a storage volume's key isn't sealed for the epoch it began): said, tried again on
//   each load, and at the person's Finish now;
// - the same browser: "Replace recovery code…" (the new one shown and saved before the old one stops working; one begun
//   and not finished is said, and finished by typing it), and the account's other devices, each with its own Remove;
// - the same browser, where the site offers it: "Add a command-line device…": a one-time code to paste there, then the
//   six-digit code and the name the device gave itself, and it is added only on the person's click;
// - a setup from another device past its last step but not on the chain yet: "Finishing setup…", and "Start over…";
// - a chain this browser can't use: the owner's reason, and for a refused chain (forked, another account's), "Reset
//   this device…", whose confirm says plainly what is lost.
// The recovery code lives only in the dialog's closure while it is open: never stored, logged or kept in the DOM
// after it closes (a JS string can't be zeroed; the reference is dropped).
import { learnMore } from "../docs-link";
import { failedTests } from "./e2e/floor-words";
import { e2eAccountOf } from "./e2e-here";
import type { HeldAdd } from "./e2e/device-keys";
import { copyWaitWords } from "./hostlink/copy-waits";
import { canEnd, endOthers, notOwed, owe, owed, settled } from "./end-sign-ins";
import { MY_FILES_REASON } from "./my-files-bind";
import { askComputers, namesOnly } from "./computers-left";
import { hostRecords } from "./hostlink/hosts";
import { alsoIn, askRelayLeft, askStay, letIn, CODE_OPENS, KEEP_ALL, STILL_READS, type Asker } from "./relay-left";
import { FORKED, KEY_LOST, NO_DEVICE, SETUP_PENDING, UPDATE_NEEDED, WRONG_ACCOUNT, type E2EChunk } from "./sync-e2e";

export type E2EPanelDeps = {
  /** the account's key chain as the server answers it (its status, and its entries when 200) */
  chain(): Promise<{ status: number; entries?: unknown }>;
  /** the E2E chunk (sagebrush-e2e.js) */
  chunk(): Promise<Pick<E2EChunk, "DeviceKeys" | "openAll" | "removeBrowser" | "resetDevice" | "startOverEnrollment" | "sealAgain" | "unfinished">>;
  /** the signed-in account's hash (its sync namespace's first part), or null when unknown */
  hash(): Promise<string | null>;
  /** this browser's sync for the account: whether on, and whether it was used here or for the account before */
  sync(): { on: boolean; used: boolean };
  /** whether sync is offered in this browser (sync-panel.ts): if not, neither its setup nor a way in for a new browser is */
  offer(): boolean;
  /** turn sync on, by the panel's own flow (its lease and first sync); with `expect`, only if that is still the
   * verified account (the request names it, so the server refuses it for another) */
  enable(expect?: string): Promise<void>;
  /** the owner's reason when it started no client for an end-to-end account (sync-e2e.ts), if any */
  reason(): string | undefined;
  /** the owner asked to decide again (after genesis or a reset) */
  reconcile(): void;
  confirm(text: string): boolean;
  prompt(text: string, value: string): string | null;
  /** where the recovery code's dialog is shown (the page's body) */
  modalHost?: HTMLElement;
};

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) (el as unknown as Record<string, unknown>)[k] = v;
  el.append(...kids);
  return el;
}
const btn = (text: string, onclick: () => void, cls = "") => { const b = h("button", { textContent: text, className: cls }); b.onclick = onclick; return b; };

export const TURN_ON_CONFIRM = "Turn on end-to-end encrypted sync for your account?\n\nYour files will be encrypted in this browser before they are synced: the server can't read them. This browser gets its own keys, and you get a recovery code, shown once. If you lose both this browser's keys and the recovery code, your encrypted files can't be recovered by anyone.";
export const RESET_CONFIRM = "Reset this device?\n\nThis browser's encryption keys for your account will be deleted. To sync here again you'll need another of your devices or your recovery code. If you have neither, your encrypted files can't be recovered: not by you, and not by Sagebrush.";
export const USED_LINE = "Sync can't be turned on for this account yet: it has files synced before they were encrypted. They are still there, and nothing changes for them.";
export const UNCONFIRMED_LINE = "This browser's recovery code may never have been saved. Keep this browser until you know you have a saved recovery code. If you lose both, your encrypted files can't be recovered.";
export const ON_LINE = "End-to-end encryption is on for your account, in this browser.";
export const START_OVER_CONFIRM = "Start over?\n\nThis browser's setup is waiting for your other device to finish adding it. If you start over, this browser forgets that setup. If your other device adds it anyway, your account keeps an extra device that nobody can use. To remove it, choose Remove beside its name, in a browser that has your files.";
export const SETUP_INTRO = "Open Sagebrush in a browser that already has your files: it asks there about this one. If it doesn't, open its Storage panel (Storage… in the Files menu), choose Approve a new device…, and enter this setup code:";
export const COMPARE_HERE = "Type these digits in your other device:";
export const COMPARE_THERE = "Type the six digits that the new browser shows:";
export const KEYS_GONE = "The keys of this account's files are gone from the server, so nothing was turned on. Every file here is kept.";
export const NOT_THOSE = "Those aren't the digits. Look again.";
export const ONLY_DIGITS = "Approve only a browser that you are setting up yourself. It chose its name itself: only the digits tell that it's yours.";
export const TURN_ON_SIGN_IN = "To turn on sync, first confirm that it's you by signing in again (this opens a new tab). Then choose Turn on sync… again.";
export const REMOVE_SIGN_IN = "To remove a device, first confirm that it's you by signing in again (this opens a new tab). Then choose Remove again.";
/** A removal that wasn't sent, as some keys couldn't be brought along (device-keys.ts KeysLeft). */
export const removeKeysLeft = (name: string) => `“${name}” wasn't removed, and nothing was changed: the keys of some of your files couldn't be brought along. Try again, or remove it in Browsers and recovery, in your account's menu.`;
export const UNFINISHED_LINE = "Removing a device isn't finished yet: until it is, a new browser can't open My files. It's tried again whenever this opens.";
export const UNFINISHED_SIGN_IN = "Removing a device isn't finished yet. Confirm that it's you by signing in again (this opens a new tab), then finish here.";
export const UNFINISHED_UNREAD = "It couldn't be checked whether removing a device is finished.";
export const UNFINISHED_UNSEEN = "Removing a device isn't finished yet: this browser never opened My files. Open Sagebrush in one that did, and it finishes by itself.";
/** …of a new recovery code. */
export const CODE_UNFINISHED = {
  failed: "Replacing your recovery code isn't finished yet. It's tried again whenever this opens.",
  sign_in: "Replacing your recovery code isn't finished yet. Confirm that it's you by signing in again (this opens a new tab), then finish here.",
  unseen: "Replacing your recovery code isn't finished yet: this browser never opened My files. Open Sagebrush in one that did, and it finishes by itself.",
  done: "Replacing your recovery code is finished.",
};
export const REMOVED_LINE = "This browser was removed from your account's devices, so it can't sync here. Reset this device, then set it up again from another device or with your recovery code.";
/** How often the section asks again while a setup from another device is finishing. */
export const PENDING_POLL_MS = 4000;
/** What a new device waits for when the sign-in here isn't recent, by the name it gave itself. */
export const heldLine = (name: string) => `You approved a new device that calls itself “${name}”. To add it, confirm that it's you by signing in again (this opens a new tab), then finish here within 15 minutes of approving it. If you didn't approve it, choose Don't add it.`;
export const STILL_HELD = "Your sign-in isn't recent enough. Choose Confirm it's you first, then finish adding the device.";
export const MISMATCH_LINE = "Setup stopped. If the codes were different, someone may have interfered: start again, and tell us if it happens again.";
/** A setup stopped by a key chain this version can't read: a newer client's, or (nothing being pinned here yet) a server's. */
export const UPDATE_SETUP = "Setup stopped: this page can't read your account's encryption keys. Your other device may use a newer version of Sagebrush: reload this page, or update Sagebrush, and start again. If it happens again, someone may be interfering: tell us.";
const LABEL_MAX = 64;
// (a setup code: an enrollment session id, 26 lowercase base32 characters, the mailbox's own form)
const SESSION = /^[a-z2-7]{25}[aeimquy4]$/;
/** A setup code as shown: groups of five, so it can be read out and typed. */
export const showSession = (s: string) => s.replace(/(.{5})(?=.)/g, "$1 ");
/** A setup code as typed: spaces, dashes and case ignored; null unless it is one. */
export function parseSession(typed: string): string | null {
  const s = typed.toLowerCase().replace(/[\s-]/g, "");
  return SESSION.test(s) ? s : null;
}
const addedLine = (name: string) => `Added ${name}. It syncs your encrypted files once it finishes setting up.`;
export const LAPSED_LINE = "The device wasn't added: your approval is too old, or your account's devices changed since. Start again.";
/** "Don't add it" chosen for a device that was added after all (an earlier Finish whose answer was lost), and when that
 * can't be told. */
export const TOO_LATE_LINE = "This browser was already added to your account. If you don't want it, choose Remove beside its name in the list.";
export const CLI_TOO_LATE_LINE = "This device was already added. If you don't want it, choose Remove beside its name in the list.";
export const UNTOLD_LINE = "Couldn't check whether the device was already added, so nothing changed. Try again when you're online.";
/** Adding a command-line device: what to do with its code, and what to compare. */
export const CLI_INTRO = "On the other computer, run this command, and paste the code when it asks:";
export const CLI_COMMAND = "sb cloud login";
export const CLI_CARE = "The code works once, for 10 minutes. Paste it only on your own computer, and don't send it to anyone.";
export const cliAsks = (name: string) => `A device that calls itself “${name}” used the code. It chose that name itself, so go by the numbers, not the name. Check that your terminal shows:`;
export const CLI_ONLY_IF = "Add it only if your terminal shows the same numbers. It will be able to read and change your account's encrypted files.";
export const cliHeldLine = (name: string) => `You approved the command-line device “${name}”. To add it, confirm that it's you by signing in again (this opens a new tab), then finish here while its terminal is still waiting: the code ends 10 minutes after you made it. If you didn't approve it, choose Don't add it.`;
export const CLI_NOT_ENDED = "The code couldn't be ended, so it may still work until 10 minutes after you made it. No device is added unless you approve it here.";
export const CLI_SIGN_IN = "To add a command-line device, first confirm that it's you by signing in again (this opens a new tab). Then choose Add a command-line device again.";
const cliAdded = (name: string) => `Added the command-line device “${name}”.`;
export const DEVICE_LIST = "Your account's other devices. Remove one you've lost or don't use any more:";
export const deviceRemoveConfirm = (name: string, added = "") => `Remove the device “${name}”${added && `, added ${added}`}?\n\nAfter that it can't change your account's encrypted files, or open anything new. What it could open before, it may still be able to open, and files already on it stay there. To use it again, set it up again from another device or with your recovery code.`;
export const cliRemoveConfirm = (name: string, added = "") => `Remove the command-line device “${name}”${added && `, added ${added}`}?\n\nAfter that it can't change your account's encrypted files, or open anything new. What it could open before, it may still be able to open, and files already on that computer stay there. To use it again, add it with a new code.`;
/** When each device was added, in words that tell apart those of the same name and kind: to the minute; to the second where
 * two would read the same; and then with the start of its id, or all of it. */
export function addedWords(l: { device: { id: string; name: string; kind: string }; at?: number | null }[]): string[] {
  const at = (x: (typeof l)[number], timeStyle: "short" | "medium") => (x.at ? new Date(x.at).toLocaleString([], { dateStyle: "medium", timeStyle }) : "");
  const id = (x: (typeof l)[number], n?: number) => `${at(x, "medium") || "at an unknown time"} (device ${x.device.id.slice(0, n)})`;
  let words = l.map((x) => at(x, "short"));
  // (as a page shows a name: runs of spaces as one)
  const as = (i: number) => JSON.stringify([l[i].device.name.replace(/\s+/g, " ").trim(), l[i].device.kind === "cli", words[i]]);
  for (const more of [(x: (typeof l)[number]) => at(x, "medium"), (x: (typeof l)[number]) => id(x, 8), (x: (typeof l)[number]) => id(x)]) {
    const all = l.map((_, i) => as(i));
    words = words.map((w, i) => (all.indexOf(all[i]) === all.lastIndexOf(all[i]) ? w : more(l[i])));
  }
  return words;
}
/** The recovery code typed into a new browser, and replaced. */
export const RECOVER_INTRO = "Enter your recovery code. It sets up this browser without another device, and your files come back here. The code goes on working.";
export const RECOVER_WRONG = "That recovery code doesn't open this account. Check it, and that you're signed in to the right account. If you replaced it since, only the newest one works.";
export const recoverReplaced = (at: number | null) => `That recovery code was replaced${at ? ` on ${new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}` : ""}. Enter the newer one.`;
export const RECOVER_SIGN_IN = "To use your recovery code, first confirm that it's you by signing in again (this opens a new tab). Then choose Use your recovery code again.";
export const RECOVER_UNFINISHED = "Removing a device wasn't finished, so your recovery code can't be used yet. Open Sagebrush in a browser that has your files: it finishes by itself. Nothing was changed, and your code still works.";
export const RECOVER_DONE = "This browser is set up. Your recovery code still works: keep it. If you entered it on a computer that isn't yours, replace it when you're back at your own. If you lost a device, remove it from the list here.";
/** …and under either, how this browser gets into the account's computers. */
export const RECOVER_COMPUTERS = "To get back into a computer of yours, run ~/.sagebrush-host/bin/current pair on it, and open the link it shows in this browser.";
export const RECOVER_BEFORE = "This browser is set up: an earlier try had gone through after all. Its new recovery code was never shown, and the one you entered may not work any more. Choose Replace recovery code to get one that does.";
/** The end of a recovery: which of the account's other devices stay. */
export const OTHERS_TITLE = "Your other devices";
export const OTHERS_INTRO = "Which of these do you no longer have? Remove them now. They may still read your files for up to 15 minutes. After that they can't open anything new; what they could open before, they may still be able to open. This browser stays.";
export const OTHERS_NONE = "Tick the ones to remove first.";
export const OTHERS_FINISHER = "One of them may have to finish removing another: without it, your files can only be looked at and copied.";
/** What became of the account's other sign-ins, after a removal. */
export const OUT_DONE = "Your other browsers are signed out: sign in there again to go on.";
export const OUT_LEFT = "Your other browsers are still signed in to your account, and so may be the one you removed.";
export const OUT_CANT = "This site can't end sign-ins from here: whoever has that device may still be signed in to your account.";
export const REMOVE_OUT = "All your other browsers are signed out: sign in there again to go on.";
export const OTHERS_OUT = "If you remove one, all of them are signed out: sign in there again to go on.";
export const OTHERS_UNREAD = "Your other devices couldn't be looked at. Any of them can still open your files.";
export const OTHERS_FAILED = "That didn't work. These devices aren't removed yet: they can still open your files.";
export const OTHERS_SIGN_IN = "To remove a device, first confirm that it's you by signing in again (this opens a new tab). Then try again.";
export const REPLACE_CONFIRM = "Replace your recovery code?\n\nYou get a new code, shown once. The one you have works until you've saved the new one, and then stops working.";
/** After a device was removed that came in with the recovery code in use. */
export const removedKnows = (name: string) => `“${name}” came in with your recovery code, which still works. If that wasn't you, make a new code now: whoever used it can come in again.`;
/** …that made it, */
export const removedMade = (name: string) => `“${name}” made the recovery code that is in use, so it may still be there. If somebody else may have it, make a new code now: with it they can come in again.`;
/** …and after any other: only the person knows. */
export const removedMay = (name: string) => `Was your recovery code saved on “${name}”, or typed there? If so, or if you don't know, make a new one: the one you have still works.`;
/** a removal that isn't finished comes first: the code there is opens what it left behind, a new one wouldn't */
export const REPLACE_WAITS = "Removing a device isn't finished yet, so there is no new recovery code for now: the one you have still works. Click \"Finish now\" first.";
export const REPLACE_WAITS_SIGN_IN = "Removing a device isn't finished yet, so there is no new recovery code for now: the one you have still works. First confirm that it's you by signing in again, then click \"Finish now\".";
export const REPLACE_LEFT = "Your recovery code wasn't replaced: the one you have still works.";
export const REPLACE_HALF = "Your new recovery code isn't in use yet, so the old one still works. To finish, enter the new one.";
export const REPLACE_SIGN_IN = "Your new recovery code isn't in use yet: first confirm that it's you by signing in again (this opens a new tab). Then choose Finish replacing recovery code and enter the new code.";
export const REPLACE_UNSURE = "Your new recovery code couldn't be put in use, or it isn't known whether it was. Keep both codes, check your connection, and finish replacing it here.";
/** Given up or finished in another tab meanwhile, and the code at hand isn't the one in use. */
export const REPLACE_NOT_USED = "That new recovery code isn't in use, and won't be. The one from before is, or one made since, in another tab or on another device.";
export const REPLACE_ENDED = "Your recovery code isn't being replaced here any more: another tab finished that, or kept the old one.";
export const REPLACE_BEGUN = "The old recovery code can't be kept any more: the new one may already be in use. Keep both codes, and finish replacing it here.";
export const REPLACE_NOT_NEW = "That isn't the new recovery code.";
export const REPLACE_DONE = "Your new recovery code is in use. The old one doesn't work any more.";
const UNCERTAIN_LINE = "The new device's add couldn't be confirmed yet. Keep this page open, or reload it later, to finish.";
/** A six-digit code as shown: two groups of three. */
const showCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;
/** Words for an enrollment step that failed, by its code: the person's words, never an internal message. */
function enrollWords(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code === "expired") return "The setup took too long and expired. Start again.";
  if (code === "mismatch") return MISMATCH_LINE;
  if (code === "stale") return "Your account's devices changed during setup. Start again.";
  if (code === "busy") return "This setup is already open in another tab.";
  if (code === "limit") return "Too many device setups at once for this account. Try again in a few minutes.";
  if (code === "exists") return "This browser is already set up for your account.";
  if (code === "enroll_pending") return SETUP_PENDING;
  if (code === "no_chain") return "End-to-end encryption isn't on for this account yet.";
  if (code === "wrong_account") return WRONG_ACCOUNT;
  if (code === "forked" || code === "chain_fork" || code === "chain_reset" || code === "chain_unanchored") return FORKED;
  if (code === "unsupported_op") return UPDATE_SETUP;
  if (code === "no_crypto") return `This browser can't keep end-to-end keys safely${failedTests(e)}, so it can't be set up here. Update it or use the desktop app.`;
  return "The setup couldn't finish. Check your connection and start again.";
}

/** Words for a recovery that failed, by its code: nothing was changed, unless they say that isn't known. */
function recoverWords(e: unknown): string {
  const x = e as { code?: string; why?: string } | null, code = x?.code ?? x?.why ?? "", message = (e as Error)?.message ?? "";
  if (code === "recovery_failed") return RECOVER_WRONG;
  if (code === "older_epoch_unseen" || code === "no_row_for_epoch") return RECOVER_UNFINISHED;
  if (code === "unconfirmed" || /reload/.test(message)) return "It isn't known whether this browser was set up. Reload the page to see, and keep the code you entered until then.";
  if (code === "stale") return "Your account's devices changed meanwhile. Try again.";
  if (code === "busy") return "Another tab is setting up this browser. Go on there, or close it and try again.";
  if (["exists", "no_chain", "wrong_account", "forked", "chain_fork", "chain_reset", "chain_unanchored", "no_crypto"].includes(code)) return enrollWords(e);
  if (code === "unsupported_op") return UPDATE_NEEDED;
  return "This browser couldn't be set up, and nothing was changed. Check your connection and try again.";
}

/** One step's dialog for an enrollment: a title, lines, and buttons, redrawn as the steps go. Escape doesn't close it;
 * if the browser closes it anyway (a repeated Escape), `gone` is called, as the person's Cancel. */
function stepDialog(host: HTMLElement, title: string, gone: () => void) {
  const body = h("div"), top = h("h4", { textContent: title });
  const box = h("dialog", { className: "e2e-enroll-dialog" }, top, body);
  box.oncancel = (e) => e.preventDefault();
  box.onclose = () => gone();
  host.append(box);
  box.showModal();
  return {
    name(text: string) { top.textContent = text; },
    show(...kids: (Node | string)[]) { body.replaceChildren(...kids); },
    close() { if (box.open) box.close(); box.remove(); },
  };
}

// (DeviceKeys.load's refusals that answer definitely: no device here, another account's, or a chain this device refuses)
const DEFINITE: ReadonlySet<string> = new Set(["no_device", "wrong_account", "forked", "chain_fork", "chain_reset", "chain_unanchored"]);

type Device = Parameters<E2EChunk["sealAgain"]>[0];
/** …with all that this browser can do as one of the account's. */
type Keys = NonNullable<Awaited<ReturnType<E2EChunk["DeviceKeys"]["load"]>>>;
/** The server wants the person's sign-in confirmed first. */
const wantsSignIn = (e: unknown) => ["sign_in", "fresh_auth_required"].includes((e as { code?: string })?.code ?? "");

/** Words for a turn-on that failed, by DeviceKeys' code: the person's words, never an internal message. */
function failWords(e: unknown): string {
  const code = (e as { code?: string })?.code, message = (e as Error)?.message ?? "";
  if (code === "exists") return "End-to-end encryption is already on for this account.";
  if (code === "plaintext_log") return USED_LINE;
  if (code === "wrong_account") return WRONG_ACCOUNT;
  if (code === "keys_gone") return KEYS_GONE;
  if (code === "no_crypto") return `This browser can't keep end-to-end keys safely${failedTests(e)}, so encryption can't be turned on here. Update it or use the desktop app.`;
  // (the server's answer lost: whether it was turned on isn't known until the page reads the account again)
  if (code === "server" && /reload/.test(message)) return "It isn't known whether end-to-end encryption was turned on. Reload the page to see.";
  if (code === "server") return "End-to-end encryption couldn't be turned on. Try again.";
  return "End-to-end encryption couldn't be turned on here. Reload the page and try again.";
}

/**
 * The recovery code's dialog: the code, Copy and Download, and a Close that stays disabled until the person ticks
 * that they saved it. Resolves once closed, the code's text gone from the DOM and its reference dropped: true when
 * closed by Close after the tick, false when the dialog closed any other way (a browser lets a repeated Escape close
 * a modal dialog however its cancel is handled), which leaves the device unconfirmed.
 */
export function showRecoveryCode(host: HTMLElement, recoveryCode: string): Promise<boolean> {
  let code: string | null = recoveryCode;
  return new Promise((done) => {
    let saved = false, ended = false;
    // (every way the dialog ends: the code's text cleared, the reference dropped, the dialog gone, told once)
    const end = () => {
      if (ended) return;
      ended = true;
      pre.textContent = "";
      code = null;
      if (box.open) box.close();
      box.remove();
      done(saved);
    };
    const pre = h("pre", { className: "e2e-code", textContent: code });
    const copied = h("span", { className: "note" });
    const copy = btn("Copy", () => {
      if (code === null) return;
      void navigator.clipboard?.writeText(code).then(() => { copied.textContent = " Copied"; }, () => { copied.textContent = " Couldn't copy: select the code instead"; });
    });
    const download = btn("Download as a text file", () => {
      if (code === null) return;
      const url = URL.createObjectURL(new Blob([`Sagebrush recovery code\n\n${code}\n\nSite: ${location.host}\nMade on: ${new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}\n`], { type: "text/plain" }));
      // (no account id in the name; the URL revoked right after the click)
      const a = h("a", { href: url, download: "sagebrush-recovery-code.txt" });
      a.click();
      // (on the next task: revoked at once, some browsers cancel the download it just began)
      setTimeout(() => URL.revokeObjectURL(url), 0);
    });
    const tick = h("input", { type: "checkbox" }) as HTMLInputElement;
    const close = btn("Close", () => {
      if (!tick.checked) return;
      saved = true;
      end();
    });
    close.disabled = true;
    tick.onchange = () => { close.disabled = !tick.checked; };
    // (a modal dialog, as the page's others: Escape doesn't close it, only Close once ticked)
    const box = h("dialog", { className: "e2e-code-dialog" },
      h("h4", { textContent: "Your recovery code" }),
      h("p", { textContent: "Save this code somewhere safe, away from this browser. It's shown only now. With it you can set up another device, or get your files back if you lose this browser." }),
      pre, h("p", {}, copy, " ", download, copied),
      h("label", {}, tick, " I've saved my recovery code somewhere safe"), h("p", {}, close));
    box.oncancel = (e) => e.preventDefault();
    // (closed by the browser itself, not by Close: the same ending, the code gone, not saved)
    box.onclose = () => end();
    host.append(box);
    box.showModal();
  });
}

// (a turn-on whose section went (the panel closed, or the signed-in account changed) before its recovery code could
// be shown: kept in this page's memory only, for that account, and shown when its section next opens there; until
// then the device stays unconfirmed. Never retried or cancelled: its genesis was admitted. One slot: a second
// account's kept code replaces the first's, whose device then stays unconfirmed and says so)
let pendingCode: { hash: string; device: string; code: string; confirm: () => Promise<void> } | null = null;

/** The section, drawn into `into`. refresh() draws it again from what the server and the owner say now; update(key)
 * does when `key` (what it depends on: the verified account, sync's state, the owner's reason) changed; clear() empties
 * it (sync unavailable, or its status unknown); dispose() ends it (the panel's close): nothing more is drawn or shown
 * from it. */
export function e2eSection(into: HTMLElement, deps: E2EPanelDeps): { refresh(): Promise<void>; update(key: string): void; clear(): void; dispose(): void; busy(): boolean } {
  let working = false, gen = 0, disposed = false, lastKey: string | null = null;
  // (the account a setup was seen finishing for: sync is started when it lands only for that same account)
  let wasPending: string | null = null, pendingTimer: ReturnType<typeof setTimeout> | undefined;
  // (held adds the person settled here without its being known what became of them, by account: asked about until it is)
  let unsettled: { hash: string; x: HeldAdd }[] = [];
  // (one timer; a tick that finds the section busy waits for the next one rather than ending the polling)
  const armPending = () => {
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { if (disposed) return; if (working) armPending(); else void refresh(); }, PENDING_POLL_MS);
  };
  // (a device's name, which it chose itself, may be one long word: broken anywhere rather than running out of a narrow page)
  const line = (text: string, cls = "note") => { const p = h("p", { className: cls, textContent: text }); p.style.overflowWrap = "anywhere"; return p; };
  const fail = (text: string) => { into.append(line(text, "note error")); };

  async function turnOn() {
    if (working) return;
    if (!deps.confirm(TURN_ON_CONFIRM)) return;
    const typed = deps.prompt("A name for this browser, so you can tell your devices apart. Sagebrush's server can see this name, so don't use anything private:", "This browser");
    if (typed === null) return;
    const label = (typed.trim() || "This browser").slice(0, LABEL_MAX);
    working = true;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const m = await deps.chunk();
      const made = await m.DeviceKeys.create(label, e2eAccountOf(hash));
      // (the section gone, or another account signed in, while genesis ran: its code kept for this account's next open)
      if (disposed || (await deps.hash()) !== hash) {
        pendingCode = { hash, device: made.keys.device.id, code: made.recoveryCode, confirm: made.confirm };
        working = false;
        return;
      }
      await finish(hash, made.recoveryCode, made.confirm);
    } catch (e) {
      working = false;
      await refresh();
      if (wantsSignIn(e)) into.append(line(TURN_ON_SIGN_IN, "note warn"), h("p", {}, reauth()));
      else fail(failWords(e));
    }
  }

  /** The recovery code shown, the device confirmed only if the person said they saved it (a dialog closed any other way
   * leaves it unconfirmed, and the section says so), then sync turned on, unless the section went meanwhile. */
  async function finish(hash: string, code: string, confirm: () => Promise<void>): Promise<void> {
    working = true;
    try {
      if (await showRecoveryCode(deps.modalHost ?? document.body, code)) await confirm();
      // (sync turned on as asked, even if the panel closed while the dialog was open, else its next open would say
      // encryption is on with sync off; but only for the account it was turned on for, never one signed in meanwhile)
      if ((await deps.hash()) === hash) await deps.enable(hash);
      deps.reconcile();
    } finally {
      working = false;
    }
    await refresh();
  }

  const modal = () => deps.modalHost ?? document.body;
  /** the questions open now, each ended when the section goes */
  const asks = new Set<() => void>();
  const big = (text: string) => h("pre", { className: "e2e-code", textContent: text });
  // (the person's own answer to a comparison: yes only by a click on its first button; the dialog gone is a Cancel)
  const differ = () => Object.assign(new Error("the person said the codes differ"), { code: "mismatch" });
  const ask = (d: ReturnType<typeof stepDialog>, stop: AbortController, kids: Node[], yes: string, onYes: () => void) => new Promise<void>((done, no) => {
    const cancelled = () => no(Object.assign(new Error("setup was cancelled"), { code: "cancelled" }));
    if (stop.signal.aborted) return cancelled();
    stop.signal.addEventListener("abort", cancelled, { once: true });
    const settle = (f: () => void) => { stop.signal.removeEventListener("abort", cancelled); f(); };
    d.show(...kids, h("p", {}, btn(yes, () => settle(() => { try { onYes(); done(); } catch (e) { no(e); } })), " ", btn("They're different", () => settle(() => no(differ())))));
  });

  /** The digits the other browser shows, typed here: three tries, then they differ. This one shows none. */
  async function typed6(d: ReturnType<typeof stepDialog>, stop: AbortController, code: string, name: string): Promise<void> {
    for (let tries = 0; ; tries++) {
      const input = h("input", { type: "text", inputMode: "numeric", autocomplete: "off", maxLength: 9 });
      input.setAttribute("aria-label", "Six digits");
      let said = "";
      await new Promise<void>((done, no) => {
        const cancelled = () => no(Object.assign(new Error("setup was cancelled"), { code: "cancelled" }));
        if (stop.signal.aborted) return cancelled();
        stop.signal.addEventListener("abort", cancelled, { once: true });
        const go = () => { stop.signal.removeEventListener("abort", cancelled); said = input.value.replace(/\D/g, ""); done(); };
        input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
        d.show(line(COMPARE_THERE), h("p", {}, input), ...(tries ? [line(NOT_THOSE, "note error")] : []), line(`The new browser is named: ${name}`), line(ONLY_DIGITS), h("p", {}, btn("Approve", go), " ", btn("Cancel", () => stop.abort())));
        input.focus();
      });
      if (said === code) return;
      if (tries >= 2) throw differ();
    }
  }

  /** "Set up this browser from another device…": the new browser's side (N). The keys stay with the setup until it
   * ends; Cancel is offered until the last step, after which only Start over (below) undoes it. */
  async function setUp() {
    if (working) return;
    const typed = deps.prompt("A name for this browser, so you can tell your devices apart. Sagebrush's server and your other devices can see this name, so don't use anything private:", "This browser");
    if (typed === null) return;
    // (cut by characters, never inside one: a name ending in an emoji at the limit stays whole)
    const label = [...(typed.trim() || "This browser")].slice(0, LABEL_MAX).join("");
    working = true;
    const stop = new AbortController();
    let d: ReturnType<typeof stepDialog> | null = null;
    let en: Awaited<ReturnType<E2EChunk["DeviceKeys"]["enroll"]>> | null = null;
    let last = false, outcome: string | null = null;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      en = await (await deps.chunk()).DeviceKeys.enroll(label, e2eAccountOf(hash));
      // (the section closed while the setup started: no dialog over the page; the setup is cancelled below)
      if (disposed) throw Object.assign(new Error("the panel closed"), { code: "cancelled" });
      const setup = en;
      d = stepDialog(modal(), "Set up this browser", () => stop.abort());
      const cancel = () => h("p", {}, btn("Cancel", () => stop.abort()));
      const copied = h("span", { className: "note" });
      const copy = btn("Copy", () => void navigator.clipboard?.writeText(setup.session).then(() => { copied.textContent = " Copied"; }, () => { copied.textContent = " Couldn't copy"; }));
      d.show(line(SETUP_INTRO), big(showSession(setup.session)), h("p", {}, copy, copied), line("Waiting for your other device…"), cancel());
      const code = await setup.code({ signal: stop.signal });
      // (the comparison is confirmed to the setup only here, in the person's own click: never by the page itself)
      await ask(d, stop, [line(COMPARE_HERE), big(showCode(code)), line("Go on only once it says that they match.")], "They match", () => setup.confirmCode(code));
      d.show(line("Waiting for your other device to approve…"), cancel());
      // (the commit boundary: called synchronously with the last Cancel check, so no Cancel can be clicked after it; from
      //  here the dialog shows no Cancel, H2)
      const dd = d;
      await setup.approved({ signal: stop.signal, onCommit: () => { last = true; dd.show(line("Finishing setup…")); } });
      last = true;
      d.show(line("Finishing setup…"));
      await setup.finish();
      d.close();
      d = null;
      if ((await deps.hash()) === hash) await deps.enable(hash);
      deps.reconcile();
    } catch (e) {
      // (the person's Cancel says nothing more; a setup still finishing says so in the section)
      const code = (e as { code?: string })?.code;
      if (!((stop.signal.aborted || disposed) && code === "cancelled") && code !== "enroll_pending") outcome = enrollWords(e);
    } finally {
      if (en && !last) await en.cancel().catch(() => {});
      d?.close();
      working = false;
    }
    await refresh();
    if (outcome) fail(outcome);
  }

  /** A recovery code asked for in the dialog `d`: what was typed, or null for Cancel or a dialog the browser closed.
   * `said`: what was wrong with the last one. The field is emptied as soon as it's read. */
  function typedCode(d: ReturnType<typeof stepDialog>, stop: AbortController, o: { intro: string; label: string; yes: string; said: string; more?: { label: string; run: () => void } }): Promise<string | null> {
    return new Promise((done) => {
      const field = h("textarea", { rows: 3, spellcheck: false, autocomplete: "off", className: "e2e-code-field" });
      field.setAttribute("aria-label", o.label);
      field.setAttribute("autocapitalize", "off");
      Object.assign(field.style, { width: "100%", boxSizing: "border-box" });
      const end = (v: string | null) => { stop.signal.removeEventListener("abort", gone); field.value = ""; done(v); }, gone = () => end(null);
      if (stop.signal.aborted || disposed) return end(null);
      stop.signal.addEventListener("abort", gone, { once: true });
      const go = btn(o.yes, () => end(field.value)), more = o.more;
      go.disabled = true;
      field.oninput = () => { go.disabled = !field.value.trim(); };
      d.show(line(o.intro), h("p", {}, field), ...(o.said ? [line(o.said, "note error")] : []),
        h("p", {}, go, " ", ...(more ? [btn(more.label, () => { end(null); more.run(); }), " "] : []), btn("Cancel", () => end(null))));
      field.focus();
    });
  }

  /** `f` with a dialog that asks (relay-left.ts), which opens with its first question. */
  async function asking<T>(f: (b: Asker) => Promise<T>): Promise<T> {
    let d: ReturnType<typeof stepDialog> | null = null, title = "", gone: (e: Error) => void = () => {};
    const over = () => gone(Object.assign(new Error("closed"), { code: "cancelled" }));
    const b: Asker = {
      name(t) { title = t; d?.name(t); },
      say(kids) { d?.show(...kids); },
      ask: (kids, buttons) => new Promise((done, no) => {
        if (disposed) return no(Object.assign(new Error("closed"), { code: "cancelled" }));
        gone = no;
        d ??= stepDialog(modal(), title, over);
        d.show(...kids, h("p", {}, ...buttons.flatMap((x) => [btn(x.label, () => done(x.label), x.primary ? "primary" : ""), " "])));
      }),
    };
    asks.add(over);
    try { return await f(b); } finally { asks.delete(over); d?.close(); }
  }
  /** Which of the account's other devices stay, asked until the ones to go are removed or the person keeps all; those removed. */
  async function otherDevices(b: Asker, id: string, k: Keys): Promise<{ id: string; name: string }[]> {
    const m = await deps.chunk(), can = await canEnd(), go = new Set<string>(), removed: { id: string; name: string }[] = [], named = new Set<string>();
    // (none is ticked for the person, and no button is highlighted: they may all be theirs, or somebody else's)
    const waits = await m.unfinished(k).then((v) => v.length > 0, () => true);
    for (let why: Node[] = []; ; ) {
      b.name(OTHERS_TITLE);
      b.say([line("Looking…")]);
      const all = await k.devices().catch(() => null);
      if (!all) {
        if ((await b.ask([line(OTHERS_UNREAD, "note error")], [{ label: "Keep all" }, { label: "Try again", primary: true }])) === "Keep all") return removed;
        continue;
      }
      const others = all.filter((x) => !x.current).map((x) => x.device);
      if (!others.length) return removed;
      const who = letIn(await k.devices({ removed: true, asLoaded: true }).catch(() => []));
      const ticks = others.map((x) => ({ x, box: h("input", { type: "checkbox", checked: go.has(x.id) }) }));
      const did = await b.ask([line(OTHERS_INTRO), ...(can ? [line(OTHERS_OUT)] : []), ...ticks.map((t) => h("p", {}, h("label", {}, t.box, " ", [t.x.name, who.by(t.x.id)].filter(Boolean).join(" · ")))), ...(waits ? [line(OTHERS_FINISHER, "note warn")] : []), ...why], [{ label: KEEP_ALL }, { label: "Remove the ticked ones" }]);
      if (did === KEEP_ALL) return removed;
      for (const t of ticks) if (t.box.checked) go.add(t.x.id); else go.delete(t.x.id);
      if (!ticks.some((t) => t.box.checked)) { why = [line(OTHERS_NONE, "note error")]; continue; }
      const going = new Set<string>(ticks.filter((t) => t.box.checked).map((t) => t.x.id)), more = ticks.filter((t) => !t.box.checked && !named.has(t.x.id) && who.under(t.x.id, going)).map((t) => t.x);
      if (more.length) { for (const x of more) named.add(x.id); why = [line(alsoIn(more.map((x) => x.name)), "note error")]; continue; }
      b.say([line("Removing…")]);
      try {
        for (const { x } of ticks.filter((t) => t.box.checked)) {
          await goes(k, id, x, can);
          removed.push({ id: x.id, name: x.name });
        }
        return removed;
      } catch (e) {
        console.warn("sync: removing a device", e);
        why = wantsSignIn(e) ? [line(OTHERS_SIGN_IN, "note warn"), h("p", {}, reauth())] : [line(OTHERS_FAILED, "note error")];
      }
    }
  }
  /** `x` removed, with the account's other sign-ins after it (end-sign-ins.ts; `can`: this site can end them): written down first,
   *  so that a page that closes in between, or a sign-out that fails, is told at the top of Files. */
  async function goes(k: Keys, id: string, x: { id: string; name: string }, can: boolean) {
    if (can) owe(id, x);
    try { await (await deps.chunk()).removeBrowser(k, x.id); } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code !== "device_unknown") {
        if (code !== "unconfirmed" && !owed(id)?.gone) notOwed(id, [x.id]);
        throw e;
      }
    }
    if (can) owe(id, x, true);
  }
  /** …and those sign-ins ended: what became of it. */
  async function signsOut(id: string, can: boolean): Promise<Node[]> {
    if (!can) return [line(OUT_CANT, "note warn")];
    const done = () => { settled(id); return [line(OUT_DONE)]; };
    try { await endOthers(id); return done(); } catch (e) {
      if ((e as { code?: string })?.code === "site") { settled(id); return [line(OUT_CANT, "note warn")]; }
      if (!wantsSignIn(e)) console.warn("sync: signing out the others", e);
      const at = h("div"), again = btn("Sign them out", () => { again.disabled = true; void endOthers(id).then(() => at.replaceChildren(...done()), () => { again.disabled = false; }); });
      at.append(line(OUT_LEFT, "note warn"), h("p", {}, ...(wantsSignIn(e) ? [reauth(), " "] : []), again));
      return [at];
    }
  }
  /** What a removal of these leaves to say about the recovery code, which they may have. */
  const codeWords = (k: Device & { recoveryUnconfirmed: boolean; codeMadeBy(ids: string[]): unknown; codeKnownTo(ids: string[]): unknown[] }, gone: { id: string; name: string }[]) => {
    const ids = gone.map((x) => x.id), names = gone.map((x) => x.name).join("”, “");
    return !gone.length || k.recoveryUnconfirmed ? "" : k.codeMadeBy(ids) ? removedMade(names) : k.codeKnownTo(ids).length ? removedKnows(names) : removedMay(names);
  };

  /** "Use your recovery code…": this browser set up with the code alone. A wrong one is said in the dialog, and can be
   * corrected there. */
  async function recover() {
    if (working) return;
    const typed = deps.prompt("A name for this browser, so you can tell your devices apart. Sagebrush's server and your other devices can see this name, so don't use anything private:", "This browser");
    if (typed === null) return;
    const label = [...(typed.trim() || "This browser")].slice(0, LABEL_MAX).join("");
    working = true;
    const stop = new AbortController();
    let d: ReturnType<typeof stepDialog> | null = null, signIn = false, done = false, before = false, outcome: string | null = null;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const m = await deps.chunk();
      if (disposed) return;
      d = stepDialog(modal(), "Use your recovery code", () => stop.abort());
      for (let said = ""; !done; ) {
        const code = await typedCode(d, stop, { intro: `${RECOVER_INTRO} ${CODE_OPENS}`, label: "Recovery code", yes: "Set up this browser", said });
        if (code === null || disposed) break;
        // (from here on it isn't undone by closing the dialog, so no Cancel is shown)
        d.show(line("Setting up this browser…"));
        if ((await deps.hash()) !== hash) throw Object.assign(new Error("another account is signed in"), { code: "wrong_account" });
        let keys: Awaited<ReturnType<typeof m.DeviceKeys.recover>>;
        // (the account's encrypted folders are opened with the code first, so that what the new device can't open is said
        //  before anything changes)
        try { keys = await m.DeviceKeys.recover(code, label, e2eAccountOf(hash), (r) => m.openAll(r)); } catch (e) {
          if ((e as { code?: string })?.code !== "recovery_failed") throw e;
          const at = (e as { replaced?: number | null }).replaced;
          said = at === undefined ? RECOVER_WRONG : recoverReplaced(at);
          continue;
        }
        d.close();
        if (disposed || (await deps.hash()) !== hash) break;
        done = true;
        // (an earlier try's, of a page that made a new code each time: nobody was shown it)
        before = !keys.recoverySaved;
        await deps.enable(hash);
        deps.reconcile();
        working = false;
        await refresh();
      }
    } catch (e) {
      if (wantsSignIn(e)) signIn = true; else if (!done) outcome = recoverWords(e); else outcome = failWords(e);
    } finally {
      d?.close();
      working = false;
    }
    if (!done || outcome) await refresh();
    if (signIn) into.append(line(RECOVER_SIGN_IN, "note warn"), h("p", {}, reauth()));
    else if (outcome) fail(outcome);
    else if (done) {
      into.append(before ? line(RECOVER_BEFORE, "note warn") : line(RECOVER_DONE), line(RECOVER_COMPUTERS));
      await afterRecovery();
    }
  }

  /** …and then which other devices stay, and what else reaches the account's computers. */
  async function afterRecovery() {
    if (working) return;
    working = true;
    let removed: { id: string; name: string }[] = [], code = "", out: Node[] = [];
    try {
      const hash = await deps.hash(), k = hash ? await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash)) : null;
      if (!hash || !k) return;
      await asking(async (b) => {
        removed = await otherDevices(b, e2eAccountOf(hash), k);
        if (removed.length) { b.say([line("Signing out your other browsers…")]); out = await signsOut(e2eAccountOf(hash), await canEnd()); }
        code = codeWords(k, removed);
        // (this page has no connection to them)
        await askComputers(b, namesOnly(hostRecords()), { gone: removed.map((x) => x.id), always: removed.length > 0 });
        await askRelayLeft(b, e2eAccountOf(hash), { hears: () => removed.length > 0 });
        await askStay(b, k);
      });
    } catch (e) {
      if ((e as { code?: string })?.code !== "cancelled") console.warn("sync: after the recovery", e);
    } finally { working = false; }
    if (disposed || !removed.length) return;
    await refresh();
    into.append(line(`Removed “${removed.map((x) => x.name).join("”, “")}”. ${STILL_READS}`), ...out, ...(code ? codeKids(code) : []));
  }
  const codeKids = (code: string) => [line(code, "note warn"), h("p", {}, btn("Make a new code…", () => void replaceCode()))];

  /** "Replace recovery code…", and what is left of one begun before: the old code works until the new one is saved and in
   * use (recovery-code.ts). */
  async function replaceCode() {
    if (working) return;
    working = true;
    const stop = new AbortController();
    let d: ReturnType<typeof stepDialog> | null = null, signIn = false, begun = false, replacing: { status(): Promise<unknown>; finish(code: string): Promise<string[]> } | null = null, outcome: { text: string; cls: string } | null = null;
    // (the code shown or typed, until it's known what became of it)
    let atHand = "";
    // (what came of keeping the old one: it can be too late for that)
    const keptOld = async (rc: { drop(): Promise<"dropped" | "used" | "begun" | "none"> }) => {
      const was = await rc.drop();
      outcome = was === "dropped" ? { text: REPLACE_LEFT, cls: "note" } : was === "used" ? { text: REPLACE_DONE, cls: "note warn" } : was === "begun" ? { text: REPLACE_BEGUN, cls: "note warn" } : { text: REPLACE_ENDED, cls: "note" };
    };
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const m = await deps.chunk(), k = await m.DeviceKeys.load(e2eAccountOf(hash));
      if (!k) throw Object.assign(new Error("no device here"), { code: "no_device" });
      const rc = (replacing = k.recoveryCode()), half = await rc.status();
      if (disposed) return;
      // (one that waits for another browser doesn't hold it up)
      const rest = half ? null : await m.sealAgain(k), waits = !!rest?.left && rest.why !== "unseen" && !k.ofCode;
      // (the panel closed while that was read: nothing more is asked)
      if (disposed) return;
      const same = async () => !disposed && (await deps.hash()) === hash;
      if (half) {
        begun = true;
        d = stepDialog(modal(), "Finish replacing your recovery code", () => stop.abort());
        let keep = false;
        for (let said = ""; ; ) {
          const code = await typedCode(d, stop, { intro: REPLACE_HALF, label: "New recovery code", yes: "Finish", said, ...(half.has.length ? {} : { more: { label: "Keep the old one", run: () => { keep = true; } } }) });
          if (code === null) {
            if (keep) await keptOld(rc);
            break;
          }
          d.show(line("Putting it in use…"));
          if (!(await same())) break;
          atHand = code;
          try { await rc.finish(code); } catch (e) {
            if (!["other_code", "recovery_failed"].includes((e as { code?: string })?.code ?? "")) throw e;
            said = REPLACE_NOT_NEW;
            continue;
          }
          outcome = { text: REPLACE_DONE, cls: "note" };
          break;
        }
      } else if (waits) outcome = { text: rest?.why === "sign_in" ? REPLACE_WAITS_SIGN_IN : REPLACE_WAITS, cls: "note warn" };
      else if (deps.confirm(REPLACE_CONFIRM)) {
        const code = await rc.begin();
        if ((await same()) && (await showRecoveryCode(modal(), code)) && (await same())) {
          begun = true;
          atHand = code;
          await rc.finish(code);
          outcome = { text: REPLACE_DONE, cls: "note" };
        } else {
          // (never saved: it isn't put in use, and the old one goes on)
          await keptOld(rc);
        }
      }
    } catch (e) {
      // (its answer may only have been lost: the account's keys, read again, say whether the new one is in use. With nothing
      //  being replaced any more, this code is asked about by itself: another tab may have kept the old one)
      const now = async () => {
        if (!begun || !atHand || (await replacing!.status()) !== null) return "unsure";
        return replacing!.finish(atHand).then(() => "used", (x) => { if ((x as { code?: string })?.code === "none") return "not"; throw x; });
      };
      const is = wantsSignIn(e) ? "unsure" : await now().catch(() => "unsure");
      if (wantsSignIn(e)) signIn = true;
      else if (is === "used") outcome = { text: REPLACE_DONE, cls: "note" };
      else if (is === "not") outcome = { text: REPLACE_NOT_USED, cls: "note warn" };
      else outcome = { text: begun ? REPLACE_UNSURE : REPLACE_LEFT + " Check your connection and try again.", cls: "note error" };
    } finally {
      atHand = "";
      d?.close();
      working = false;
    }
    await refresh();
    if (signIn) into.append(line(REPLACE_SIGN_IN, "note warn"), h("p", {}, reauth()));
    else if (outcome) into.append(line(outcome.text, outcome.cls));
  }

  /** "Approve a new device…": this device's side (E), for a setup code the new browser shows. */
  async function approveNew() {
    if (working) return;
    const typed = deps.prompt("Enter the setup code that the new browser shows:", "");
    if (typed === null) return;
    const session = parseSession(typed);
    if (!session) { fail("That isn't a setup code. Check it on the new browser: it has 26 letters and digits."); return; }
    working = true;
    const stop = new AbortController();
    let d: ReturnType<typeof stepDialog> | null = null;
    let ap: Awaited<ReturnType<NonNullable<Awaited<ReturnType<E2EChunk["DeviceKeys"]["load"]>>>["approveEnrollment"]>> | null = null;
    let sent = false, outcome: { text: string; cls: string } | null = null;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const keys = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
      if (!keys) throw Object.assign(new Error("no device here"), { code: "no_device" });
      if (disposed) throw Object.assign(new Error("the panel closed"), { code: "cancelled" });
      d = stepDialog(modal(), "Approve a new device", () => stop.abort());
      const cancel = () => h("p", {}, btn("Cancel", () => stop.abort()));
      d.show(line("Waiting for the new browser…"), cancel());
      ap = await keys.approveEnrollment(session, { signal: stop.signal });
      const a = ap;
      const code = await a.code({ signal: stop.signal });
      await typed6(d, stop, code, a.device.name);
      d.show(line("Sending your approval…"));
      await a.approve();
      d.show(line("The digits match. Now click \"They match\" in the new browser."), cancel());
      const dd = d;
      await a.complete({ signal: stop.signal, onCommit: () => dd.show(line("Adding the new browser…")) });
      sent = true;
      outcome = { text: addedLine(a.device.name), cls: "note" };
    } catch (e) {
      const code = (e as { code?: string })?.code, message = (e as Error)?.message ?? "";
      if ((stop.signal.aborted || disposed) && code === "cancelled") outcome = null;
      // (the server wants the sign-in confirmed: the add is kept, and the section asks (held, below))
      else if (code === "sign_in") sent = true;
      // (the add stored, its answer not yet certain: finished on this page's next load, never signed again)
      else if (code === "server" && /retried/.test(message)) { sent = true; outcome = { text: UNCERTAIN_LINE, cls: "note" }; }
      else outcome = { text: enrollWords(e), cls: "note error" };
    } finally {
      if (ap && !sent) await ap.cancel().catch(() => {});
      d?.close();
      working = false;
    }
    await refresh();
    if (outcome) into.append(line(outcome.text, outcome.cls));
  }

  const reauth = () => h("a", { className: "btn", href: "/auth/login?reauth=1&return=" + encodeURIComponent(location.pathname), target: "_blank", rel: "noopener", textContent: "Confirm it's you" });

  /** "Add a command-line device…": a one-time code for it, then the comparison, as for a new browser. The code is only
   * in the open dialog: closed or cancelled, it is ended at the server too. */
  async function addCli() {
    if (working) return;
    working = true;
    const stop = new AbortController();
    let d: ReturnType<typeof stepDialog> | null = null;
    type Keys = NonNullable<Awaited<ReturnType<E2EChunk["DeviceKeys"]["load"]>>>;
    let invite: Awaited<ReturnType<Keys["inviteCli"]>> | null = null, ap: Awaited<ReturnType<Keys["approveEnrollment"]>> | null = null;
    let starting: Promise<{ cancel(): Promise<void> }> | null = null, unended = false;
    // (a cancel is answered at once, whatever request is under way)
    const orStop = <T>(p: Promise<T>) => new Promise<T>((ok, no) => {
      const end = () => no(Object.assign(new Error("setup was cancelled"), { code: "cancelled" }));
      if (stop.signal.aborted) end(); else stop.signal.addEventListener("abort", end, { once: true });
      p.then(ok, no);
    });
    let sent = false, signIn = false, outcome: { text: string; cls: string } | null = null;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const keys = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
      if (!keys) throw Object.assign(new Error("no device here"), { code: "no_device" });
      invite = await keys.inviteCli();
      if (disposed) throw Object.assign(new Error("the panel closed"), { code: "cancelled" });
      const text = invite.code;
      d = stepDialog(modal(), "Add a command-line device", () => stop.abort());
      const cancel = () => h("p", {}, btn("Cancel", () => stop.abort()));
      const copied = h("span", { className: "note" });
      const copy = btn("Copy the code", () => void navigator.clipboard?.writeText(text).then(() => { copied.textContent = " Copied"; }, () => { copied.textContent = " Couldn't copy: select the code instead"; }));
      const shown = big(text);
      // (one long word: broken anywhere rather than running out of a narrow dialog; copied, it is still one line)
      shown.style.whiteSpace = "pre-wrap";
      shown.style.overflowWrap = "anywhere";
      d.show(line(CLI_INTRO), big(CLI_COMMAND), shown, h("p", {}, copy, copied), line(CLI_CARE), line("Waiting for the other computer…"), cancel());
      const approval = (starting = invite.approval({ signal: stop.signal }));
      ap = await orStop(approval as ReturnType<typeof invite.approval>);
      const a = ap;
      // (used now, and worth nothing more: gone from the page)
      d.show(line("Checking the other computer…"), cancel());
      const code = await orStop(a.code({ signal: stop.signal }));
      await ask(d, stop, [line(cliAsks(a.device.name)), big(showCode(code)), line(CLI_ONLY_IF)], "They match: add this device", () => {});
      d.show(line("Sending your approval…"));
      await orStop(a.approve());
      d.show(line("Waiting for the other computer to finish…"), cancel());
      const dd = d;
      // (from the commit on no Cancel is shown: it wouldn't undo the add, which only Remove, in the list, does)
      await a.complete({ signal: stop.signal, onCommit: () => { sent = true; dd.show(line("Adding the device…")); } });
      outcome = { text: cliAdded(a.device.name), cls: "note" };
    } catch (e) {
      const code = (e as { code?: string })?.code, message = (e as Error)?.message ?? "";
      if ((stop.signal.aborted || disposed) && code === "cancelled") outcome = null;
      // (before a code was made: confirm the sign-in first. After the approval: kept, and the section asks)
      else if (code === "sign_in") signIn = !invite;
      else if (code === "server" && /retried/.test(message)) outcome = { text: UNCERTAIN_LINE, cls: "note" };
      // (not added, whatever was sent: the code is ended below)
      else { sent = false; outcome = { text: enrollWords(e), cls: "note error" }; }
    } finally {
      d?.close();
      if (!sent) {
        // (one that was still starting is let go of when it has)
        if (ap) await ap.cancel().catch(() => {}); else starting?.then((x) => x.cancel()).catch(() => {});
        if (invite) unended = !(await invite.cancel().catch(() => false));
      }
      working = false;
    }
    await refresh();
    if (signIn) into.append(line(CLI_SIGN_IN, "note warn"), h("p", {}, reauth()));
    if (outcome) into.append(line(outcome.text, outcome.cls));
    if (unended) into.append(line(CLI_NOT_ENDED, "note warn"));
  }

  /** What a removal or a new recovery code has left to do (volume-keys.ts sealAgain): tried now, and `at` says what still isn't done. */
  async function finishRemoval(k: Device, at: HTMLElement, again = false): Promise<void> {
    const m = await deps.chunk();
    const todo = await m.unfinished(k).then((v) => v.length, () => null);
    if (!again && todo === 0 && !k.codeUnfinished) return; // (a new code asks for an epoch where nothing is sealed, too)
    if (disposed) return;
    if (todo === null) {
      const check = btn("Check again", () => { check.disabled = true; void finishRemoval(k, at, true).catch(() => { check.disabled = false; }); });
      at.replaceChildren(line(UNFINISHED_UNREAD, "note warn"), h("p", {}, check));
      return;
    }
    const { left, why, copies } = await m.sealAgain(k), ofCode = k.ofCode, waits = await copyWaitWords(copies), more = waits ? [line(waits, "note warn")] : [];
    if (disposed) return;
    if (!left) { at.replaceChildren(...(again && !waits ? [line(ofCode ? CODE_UNFINISHED.done : "Removing the device is finished.")] : []), ...more); return; }
    const now = btn("Finish now", () => { now.disabled = true; void finishRemoval(k, at, true).catch(() => { now.disabled = false; }); });
    at.replaceChildren(line(ofCode ? CODE_UNFINISHED[why ?? "failed"] : why === "sign_in" ? UNFINISHED_SIGN_IN : why === "unseen" ? UNFINISHED_UNSEEN : UNFINISHED_LINE, "note warn"),
      ...(why === "unseen" ? [] : [h("p", {}, ...(why === "sign_in" ? [reauth(), " "] : []), now)]), ...more);
  }

  /** whether this site can end the account's other sign-ins, asked as the list of devices is shown: the question comes at the click */
  let ends = true;
  /** Remove another device from the account: its access ends, and what is written after is sealed without it. */
  async function removeOther(id: string, name: string, words: string) {
    if (working || !deps.confirm(ends ? `${words}\n\n${REMOVE_OUT}` : words)) return;
    working = true;
    let failed = false, signIn = false, keys = false, code = "", more: string[] = [], out: Node[] = [];
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const k = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
      if (!k) throw Object.assign(new Error("no device here"), { code: "no_device" });
      const can = await canEnd();
      await goes(k, e2eAccountOf(hash), { id, name }, can);
      out = await signsOut(e2eAccountOf(hash), can);
      code = codeWords(k, [{ id, name }]);
      const all = await k.devices({ removed: true, asLoaded: true }).catch(() => []), now = new Set((await k.devices({ asLoaded: true }).catch(() => [])).filter((x) => !x.current).map((x) => x.device.id)), who = letIn(all);
      more = all.filter((x) => now.has(x.device.id) && who.under(x.device.id, new Set([id]))).map((x) => x.device.name);
      await asking(async (b) => { await askComputers(b, namesOnly(hostRecords()), { gone: [id], name, always: true }); await askRelayLeft(b, e2eAccountOf(hash), { name, hears: () => true }); }).catch((e) => console.warn("relay: tokens", e));
    } catch (e) {
      // (gone already, by another of the person's devices: what was asked for)
      signIn = wantsSignIn(e);
      keys = (e as { code?: string })?.code === "keys_left";
      failed = !signIn && (e as { code?: string })?.code !== "device_unknown";
    } finally {
      working = false;
    }
    await refresh();
    // (what is left to do of it, the section's own load does and says)
    if (signIn) into.append(line(REMOVE_SIGN_IN, "note warn"), h("p", {}, reauth()));
    else if (keys) fail(removeKeysLeft(name));
    else if (failed) fail(`“${name}” couldn't be removed. Check your connection and try again.`);
    else into.append(line(`Removed “${name}”. ${STILL_READS}`), ...out, ...(more.length ? [line(alsoIn(more, true), "note warn")] : []), ...(code ? codeKids(code) : []));
  }

  /** Finish, or drop, an add that waited for a recent sign-in: only at the person's click, never by itself. */
  async function settleHeld(x: HeldAdd, add: boolean) {
    if (working) return;
    working = true;
    let outcome: { text: string; cls: string } | null = null, known = false;
    const hash = await deps.hash().catch(() => null);
    try {
      if (!hash) throw new Error("the signed-in account isn't known yet");
      const k = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
      if (!k) throw Object.assign(new Error("no device here"), { code: "no_device" });
      if (!add) {
        const r = await k.dropEnrollment(x);
        known = r !== "pending";
        // (its terminal, still waiting, is told)
        if (r === "dropped" && x.cli && !(await k.endCode(x.session))) outcome = { text: CLI_NOT_ENDED, cls: "note warn" };
        if (r !== "dropped") outcome = { text: r === "done" ? (x.cli ? CLI_TOO_LATE_LINE : TOO_LATE_LINE) : UNTOLD_LINE, cls: "note warn" };
      } else {
        const r = await k.finishEnrollment(x);
        known = r !== "pending";
        // (it won't be added: its terminal, still waiting, is told)
        if (x.cli && (r === "stale" || r === "refused")) await k.endCode(x.session);
        outcome = r === "done" ? { text: addedLine(x.name), cls: "note" }
          : r === "sign_in" ? { text: STILL_HELD, cls: "note warn" }
          : r === "pending" ? { text: UNCERTAIN_LINE, cls: "note" }
          : { text: r === "stale" ? LAPSED_LINE : enrollWords({ code: "server" }), cls: "note error" };
      }
    } catch (e) {
      outcome = { text: enrollWords(e), cls: "note error" };
    } finally {
      working = false;
    }
    // (not known what became of it: still asked about, also when its record is gone)
    unsettled = unsettled.filter((u) => u.x.session !== x.session);
    if (hash && !known) unsettled.push({ hash, x });
    await refresh();
    if (outcome) into.append(line(outcome.text, outcome.cls));
  }

  async function startOver() {
    if (working || !deps.confirm(START_OVER_CONFIRM)) return;
    working = true;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      await (await deps.chunk()).startOverEnrollment(e2eAccountOf(hash));
      deps.reconcile();
      working = false;
      await refresh();
    } catch {
      working = false;
      await refresh();
      fail("This browser's setup couldn't be cleared. Reload the page and try again.");
    }
  }

  async function reset() {
    if (working || !deps.confirm(RESET_CONFIRM)) return;
    working = true;
    try {
      const hash = await deps.hash();
      if (!hash) throw new Error("the signed-in account isn't known yet");
      await (await deps.chunk()).resetDevice(e2eAccountOf(hash));
      deps.reconcile();
      working = false;
      await refresh();
    } catch (e) {
      working = false;
      await refresh();
      void e;
      fail("This device couldn't be reset. Reload the page and try again.");
    }
  }

  async function refresh(): Promise<void> {
    if (disposed) return;
    const mine = ++gen;
    let chain: { status: number; entries?: unknown };
    try {
      chain = await deps.chain();
    } catch {
      chain = { status: 0 };
    }
    if (mine !== gen) return;
    // (the routes off: nothing of end-to-end encryption here)
    if (chain.status === 404) { into.replaceChildren(); return; }
    const out: Node[] = [h("h4", { textContent: "End-to-end encryption" }), h("p", { className: "note" }, "What it hides, and what the server can still see: ", learnMore("encryption"))];
    const reason = deps.reason();
    const resetBtn = () => btn("Reset this device…", () => void reset(), "danger");
    if (chain.status !== 200 || !Array.isArray(chain.entries)) out.push(line("Can't check end-to-end encryption right now."));
    else if (reason === FORKED || reason === WRONG_ACCOUNT) out.push(line(reason), resetBtn());
    else if (chain.entries.length > 0) {
      // ("on in this browser" only from this browser's own device, loaded and verified as sync does; none, or one this
      // browser refuses, says what it is instead)
      let k: (Device & { recoveryUnconfirmed: boolean }) | null = null, code: string | null = null, stuck = false;
      // (the account this answer is about: read once, before the load, and every decision below is about it)
      let loadedFor: string | null = null;
      try {
        const hash = await deps.hash();
        loadedFor = hash;
        if (!hash) code = "unknown";
        else k = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
      } catch (e) {
        code = (e as { code?: string })?.code ?? "unknown";
        stuck = (e as { pending?: boolean })?.pending === true;
      }
      if (mine !== gen) return;
      if (k) {
        // (this device's approvals whose append answer was lost: finished here too, sync on or off, SEC H2)
        const mineKeys = k as { resumeEnrollments?: () => Promise<{ session: string; outcome: string }[]>; heldEnrollments?: () => Promise<HeldAdd[]> };
        const heldNow = async () => (await mineKeys.heldEnrollments?.().catch(() => [])) ?? [];
        // (listed also where none can be added now: a device that is there can always be removed)
        const forCli = k as { cliAccount?: () => Promise<string | null>; devices?: (o: { asLoaded: boolean }) => Promise<{ device: { id: string; name: string; kind: string }; current: boolean; at?: number | null }[]>; recoveryCode?: () => { status(): Promise<{ has: string[]; left: string[] } | null> } };
        const [stored, others, half] = await Promise.all([heldNow(),
          (forCli.devices?.({ asLoaded: true }).catch(() => []) ?? Promise.resolve([])).then((l) => l.filter((x) => !x.current)),
          forCli.recoveryCode?.().status().catch(() => null)]);
        const waiting = [...stored, ...unsettled.filter((u) => u.hash === loadedFor && !stored.some((x) => x.session === u.x.session)).map((u) => u.x)];
        // (what is asked about below may change by it: one the server now wants a recent sign-in for, or one that turns
        //  out to be on the chain, or another page's work. Then the section is drawn again)
        const which = (l: { session: string }[]) => l.map((x) => x.session).sort().join();
        void mineKeys.resumeEnrollments?.().then(async (settled) => {
          // (one that was added just now changes the list of devices too)
          if ((which(await heldNow()) === which(stored) && !settled.some((o) => o.outcome === "done")) || mine !== gen || working || disposed) return;
          await refresh();
          // (one asked about here that was settled by this load: said, not just gone)
          for (const x of stored) {
            const r = settled.find((o) => o.session === x.session)?.outcome;
            if (r === "done") into.append(line(addedLine(x.name)));
            if (r === "stale") into.append(line(LAPSED_LINE, "note error"));
          }
        }).catch(() => {});
        if (mine !== gen) return;
        // (a setup that was finishing here has landed: sync starts for it, as when the dialog finishes)
        // (only when this device is the one for the account the setup was finishing for, and that account is still
        //  the one signed in when sync is turned on)
        if (wasPending !== null) {
          const was = wasPending;
          wasPending = null;
          if (loadedFor === was && !disposed && (await deps.hash()) === was) { await deps.enable(was).catch(() => {}); deps.reconcile(); }
        }
        if (mine !== gen) return;
        out.push(line(ON_LINE));
        if (k.recoveryUnconfirmed) out.push(line(UNCONFIRMED_LINE, "note warn"));
        // (the panel says that itself, with the way there)
        if (reason && reason !== MY_FILES_REASON) out.push(line(reason));
        for (const x of waiting)
          out.push(line((x.cli ? cliHeldLine : heldLine)(x.name), "note warn"), h("p", {},
            reauth(), " ",
            btn("Finish adding it", () => void settleHeld(x, true)), " ", btn("Don't add it", () => void settleHeld(x, false))));
        const adds = h("p", {}, btn("Approve a new device…", () => void approveNew()));
        if (half) out.push(line(REPLACE_HALF, "note warn"));
        out.push(adds, h("p", {}, btn(half ? "Finish replacing recovery code…" : "Replace recovery code…", () => void replaceCode())));
        // (the site is asked whether it offers this while the rest is shown)
        void forCli.cliAccount?.().then((id) => { if (id && mine === gen && !disposed) adds.append(" ", btn("Add a command-line device…", () => void addCli())); }, () => {});
        const added = addedWords(others);
        if (others.length) void canEnd().then((v) => { ends = v; });
        if (others.length) out.push(line(DEVICE_LIST), h("ul", {}, ...others.map(({ device: c }, i) => {
          // (when each was added, in the list and the confirm: two can have the same name)
          const cli = c.kind === "cli", when = added[i], words = (cli ? cliRemoveConfirm : deviceRemoveConfirm)(c.name, when);
          const li = h("li", {}, `${c.name}${cli ? " (command line)" : ""}${when ? `, added ${when}` : ""} `, btn("Remove…", () => void removeOther(c.id, c.name, words)));
          li.style.overflowWrap = "anywhere";
          return li;
        })));
        const rest = h("div");
        out.push(rest);
        void finishRemoval(k, rest).catch(() => {});
      } else if (code === null && !deps.offer()) out.length = 0;
      else if (code === null) out.push(line(NO_DEVICE), h("p", {}, btn("Set up this browser from another device…", () => void setUp()), " ", btn("Use your recovery code…", () => void recover())));
      // (a device record here that the chain no longer lists: removed from another device. Setting up again needs a reset)
      else if (code === "no_device") out.push(line(REMOVED_LINE), resetBtn());
      else if (code === "enroll_pending") {
        out.push(line(SETUP_PENDING), h("p", {}, btn("Start over…", () => void startOver())));
        // (asked again every few seconds while the other device finishes: the panel follows the add when it lands)
        wasPending = loadedFor;
      }
      else if (code === "key_lost") out.push(line(KEY_LOST));
      else if (code === "wrong_account") out.push(line(WRONG_ACCOUNT), resetBtn());
      else if (code === "forked" || code === "chain_fork" || code === "chain_reset" || code === "chain_unanchored") out.push(line(FORKED), resetBtn());
      // (no reset offered: this device's keys are fine. A setup waiting here can still be started over; asking again before
      //  a reload answers the same, so the polling ends)
      else if (code === "unsupported_op") {
        out.push(line(UPDATE_NEEDED));
        if (stuck) out.push(h("p", {}, btn("Start over…", () => void startOver())));
        wasPending = null;
        clearTimeout(pendingTimer);
      }
      else out.push(line("Can't check end-to-end encryption right now."));
    } else if (!deps.offer()) out.length = 0;
    else {
      const s = deps.sync();
      if (s.on || s.used) out.push(line(USED_LINE));
      else out.push(line("Encrypt your files in this browser before they are synced, so the server can't read them."), btn("Turn on encrypted sync…", () => void turnOn()));
    }
    if (mine !== gen) return;
    // (a setup still finishing here is asked about again whatever this answer was (a 503, an unreadable chain): only the
    //  device loading, or the section closing, ends the polling)
    if (wasPending !== null && !disposed) armPending();
    into.replaceChildren(...out);
    // (a code this page kept for this account, from a turn-on whose section went before it could be shown: shown now)
    if (pendingCode && !working && !disposed) {
      const hash = await deps.hash();
      if (disposed || mine !== gen || !pendingCode || pendingCode.hash !== hash) return;
      const p = pendingCode;
      // (shown only for the very device it was made for, loaded now and still unconfirmed. Dropped only on a definite
      // answer: no device here (reset in this tab or another, or a chain reset elsewhere), another device, that one
      // already confirmed, or a refusal (DEFINITE); so no code is ever saved for a device that's gone. A load that fails
      // any other way (the network, the server, an unreadable answer, the chunk) keeps it, unshown, and the next refresh
      // asks again, never a loop: it is the only copy)
      let verdict: "show" | "drop" | "keep" = "keep";
      try {
        const k = await (await deps.chunk()).DeviceKeys.load(e2eAccountOf(hash));
        verdict = k && k.device.id === p.device && k.recoveryUnconfirmed ? "show" : "drop";
      } catch (e) {
        // (a refusal is a definite answer too: this device is gone, or isn't one this browser can use)
        verdict = DEFINITE.has((e as { code?: string })?.code ?? "") ? "drop" : "keep";
      }
      if (disposed || mine !== gen || pendingCode !== p || verdict === "keep") return;
      pendingCode = null;
      if (verdict === "show") void finish(hash, p.code, p.confirm).catch(async (e) => { await refresh(); fail(failWords(e)); });
    }
  }

  return {
    refresh,
    update: (key) => {
      if (disposed || working || key === lastKey) return;
      lastKey = key;
      void refresh();
    },
    clear: () => {
      lastKey = null;
      gen++;
      into.replaceChildren();
    },
    dispose: () => {
      disposed = true;
      for (const over of [...asks]) over();
      clearTimeout(pendingTimer);
      gen++;
    },
    busy: () => working,
  };
}
