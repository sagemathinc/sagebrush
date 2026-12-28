// The Agents page (web/agents/page.ts): nobody is signed in here any more, and this browser's computers are an account's.
// Their chats are hidden then (hostlink/sign-out.ts hostsHidden: no list, title, preview, text or search of them, in any
// tab, and none is connected), and nothing is deleted: the same account signed in again has them all back, another one's
// sign-in deletes them, as ever. No answer from the site hides nothing.
// - Noticed as a computer's connection is refused for want of a sign-in, as the page is looked at again or the network is
//   back, while the person uses it (asked every two minutes at most: never by itself, for a question is the account's
//   activity), and at once when another tab of this browser has noticed.
// - The site has named another account, and is asked once more whether that's so (account.ts askedTwice): the same, in every
//   tab, till it answers again. The same account after all: all of it back. No answer: asked again by and by.
// - The page then lets go of the computers' connections at once, so nothing typed goes to one, and loads again: a page
//   loaded signed out never reads their chats. Where something here would be lost by that (the page would ask first), it
//   stays, without the chats (host-agents.ts putAway).
// - What was typed and not sent stays to be seen and copied, in the notice at the top. The notice has a way to sign in, and
//   one to take the computers' chats out of this browser for good.
import { ACCOUNT_RETRY, askedTwice, readAccount } from "../../workspace/account";
import { signInUrl } from "../../share-client/upload";
import { DOUBT_EVENT, DOUBT_KEY, olderThanKnown, outdated, setSignedInHere, signedInHere, SIGNED_IN_EVENT, SIGNED_IN_KEY } from "../../workspace/signed-in";
import { accountHash } from "../../sync-protocol/protocol";
import { askOwner, copyHidden, copyKept, forgetHosts, hostsHidden, HOSTS_FORGOTTEN, inDoubt, isHostChat, isNewHostChat, linkEpoch, onlyHere, ownerNow, signingOut } from "../../workspace/hostlink/sign-out";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { asks } from "./afresh";
import { CLOSE_MENUS, hushToasts } from "./dom";
import { copyText } from "./render";
import { flushDrafts } from "./drafts";
import { hasGlobal, reopenGlobal, shutGlobal } from "./global";
import { flush } from "./kept-files";
import { keepAnswers } from "./questions";
import { unsentSaid, wordsFor } from "./unsent";
import { hasHostLinks, letGoOfHosts, onNotAdmitted, ourHosts } from "./host-live";
import { draftOf, editor } from "./state";
import { session, state } from "./session";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** Which chat and answers this tab had words in as the page noticed, and whose they are: for the notice, which reads the
 *  words themselves where they're kept (unsent.ts). Another account's are neither shown nor kept. */
const TEXT_KEY = "sb-signed-out-text";
const EVERY_MS = 120_000, SOON_MS = 5000, HUSH_MS = 2000;
const text = {
  get: (): string[] => {
    let v: { of?: unknown; keys?: unknown } | null = null;
    try { v = JSON.parse(sessionStorage.getItem(TEXT_KEY) ?? "null"); } catch {}
    if (v && v.of === ownerNow() && Array.isArray(v.keys)) return v.keys.filter((k) => typeof k === "string").map(wordsFor).filter(Boolean);
    text.set([]);
    return [];
  },
  set: (keys: string[]) => { try { if (keys.length) sessionStorage.setItem(TEXT_KEY, JSON.stringify({ of: ownerNow(), keys })); else sessionStorage.removeItem(TEXT_KEY); } catch {} },
};

let asked = 0, asking = false;
/** The account's place in the side: whom it names (account.ts), and how to have it read again. */
let side: { shows(): string | null | undefined; read(): void } = { shows: () => undefined, read() {} };
let sideAt = -Infinity, sideT: ReturnType<typeof setTimeout> | undefined;
/** It names who is signed in here as far as this browser knows, whichever tab has found that out: read again where it names
 *  somebody else, every five seconds at most, the last change too. `news`: something has changed, so also where the site had
 *  said nothing (else the retry below asks again). */
function sideNow(news = false) {
  clearTimeout(sideT);
  const shows = side.shows(), known = signedInHere();
  if (shows === undefined || known === null || (shows === null ? !news : shows === known)) return;
  const wait = signingOut() ? SOON_MS : SOON_MS - (performance.now() - sideAt);
  if (wait > 0) { sideT = setTimeout(sideNow, wait, news); return; }
  sideAt = performance.now();
  side.read();
}
/** It has been read. */
export function sideRead() {
  missing = side.shows() === null;
  schedule();
  sideNow();
}
/** Ask the site who is signed in, unless it was asked `ms` ago or less; what is new is read as the page's start reads it. */
async function ask(ms: number, behind = false) {
  if (asking || Date.now() - asked < ms || navigator.onLine === false || (!behind && document.visibilityState === "hidden")) return;
  asking = true;
  try {
    const was = hidden();
    let at = 0, epoch = 0, id: string | null = null, first!: Awaited<ReturnType<typeof readAccount>>;
    // (an answer that is out of date and says something else than what is known here: asked once more)
    for (let i = 0; i < 2; i++) {
      asked = Date.now(); epoch = linkEpoch(); ({ a: first, asked: at } = await askedTwice(await readAccount(AbortSignal.timeout(10_000)), asked));
      id = first.state === "in" ? first.id : null;
      // (no answer, or a sign-out is under way)
      if (signingOut()) return;
      if (!(id || first.state === "out")) { if (i) again(); return; }
      if (!(await outdated(id, at))) break;
    }
    if (olderThanKnown(at)) return again();
    const who = id ? await accountHash(id) : "";
    // (nothing new: noted all the same, so that an older answer that comes after it, in any tab, counts for nothing)
    if (signedInHere() === who) { await setSignedInHere(id, at); return sideNow(); }
    // (this very answer counts, though the next question may get none)
    // (somebody else: what this browser has of the last one's computers goes before anything of the new one is here)
    if (id && ownerNow() !== null && ownerNow() !== id && linkEpoch() === epoch) {
      closeAll();
      let n = 0;
      await askOwner(async () => (n++ ? (await askedTwice(await readAccount(AbortSignal.timeout(10_000)), Date.now())).a : first));
    }
    await setSignedInHere(id, at);
    // (hidden by it, or shown again: that's follow's)
    if (hidden() === hid && (was || shut) && !hid) { shut = false; reopenGlobal(); }
  } finally { asking = false; }
}
/** What is open over the page, or said at its foot, may name a computer or a file of one: as the chats go all of it is
 *  closed, whatever it is, and what their going has said is not. `link`: but for the question whether to pair with a link
 *  just opened, which is for whoever is here, signed in or not. */
function closeAll(link = false) {
  for (const d of document.querySelectorAll("dialog")) { if (link && d.querySelector("#sb-pair-t")) continue; if (d.open) d.close(); if (!d.id) d.remove(); }
  for (const m of document.querySelectorAll(".tmenu, .ft-menu, .ft-trash, .ht-menu, .new-menu")) m.remove();
  dispatchEvent(new Event(CLOSE_MENUS));
  hushToasts(HUSH_MS);
}

const its = (id: string) => isHostChat(id) || isNewHostChat(id);
/** What the person wrote for the computers and hasn't sent or saved, in words for a question; "" none. */
const unsent = (): string => { const l = unsentSaid(); return l && `\n\nThis goes too, not sent or saved yet: ${l}.`; };
/** What was typed a moment ago is kept now, as the rest of it is; and which of it was on this tab's screen. */
function keepTyped() {
  flushDrafts(); flush();
  const answers = keepAnswers();
  text.set([...(draftOf && its(draftOf) && editor.value.trim() ? [draftOf] : []), ...answers]);
}
async function remove(b: HTMLButtonElement) {
  b.disabled = true;
  const here = await onlyHere(), notes = here === false ? "" : here ? "\n\nSome notes or board posts are only in this browser: none of your computers has them yet. They are deleted too." : "\n\nThis browser can't tell now whether your computers have all your notes and board posts. Any that are only here are deleted too.";
  b.disabled = false;
  if (!b.isConnected || !hidden()) return;
  const alone = !paired(), what = here === false ? "Each of them is on a computer of yours too, and stays there." : here ? "Some of them are only in this browser: none of your computers has them. They are deleted for good." : "This browser can't tell now whether your computers have all of them. Any that are only here are deleted for good.";
  if (!confirm(alone ? `Remove your notes and board posts from this browser? ${what}${unsent()}` : `Remove the copies of your computers' chats from this browser? The chats themselves stay on your computers. This browser is then no longer paired with them: to use them here again, sign in and pair it again.${notes}${unsent()}`)) return;
  b.disabled = true; b.textContent = "Removing…";
  await forgetHosts();
  text.set([]);
  draw();
}

/** Whether computers are paired here, whose chats are hidden. */
const paired = () => hostsHidden() && hostRecords().length > 0;
/** with none: whether this browser has notes or posts of the account's all the same (looked for once each time) */
let kept = false, looked = false;
function look() {
  if (looked) return;
  looked = true;
  void copyKept().then((x) => { kept = !!x; if (kept) draw(); });
}
/** The notice at the page's top, while the chats, or with no computer paired the notes and the board, are hidden. */
function draw() {
  const main = document.querySelector("main");
  if (!main) return;
  const was = document.getElementById("signed-out"), chats = paired();
  if (!copyHidden()) kept = looked = false;
  if (!chats && !(copyHidden() && kept)) { was?.remove(); if (copyHidden()) look(); return; }
  const why = hidden();
  if (was && was.dataset.why === why) return;
  was?.remove();
  if (why === "asked") {
    const n = el("div", { id: "signed-out" }, el("p", {}, el("b", { textContent: "Checking who is signed in here." }), ` Your ${chats ? "computers' chats" : "notes and board posts"} are hidden until the site answers.`));
    n.dataset.why = why; n.setAttribute("role", "status");
    main.prepend(n);
    return;
  }
  const words = text.get(), typed = words.join("\n\n"), kids: Node[] = words.length ? [el("p", { textContent: "What you typed wasn't sent:" })] : [];
  for (const w of words) {
    const box = el("textarea", { readOnly: true, value: w, rows: Math.min(6, w.split("\n").length + 1) });
    box.setAttribute("aria-label", "What you typed and haven't sent");
    kids.push(box);
  }
  const gone = el("button", { type: "button", className: "so-remove", textContent: chats ? "Remove these chats from this browser" : "Remove them from this browser" });
  gone.onclick = () => void remove(gone);
  const n = el("div", { id: "signed-out" },
    el("p", {}, el("b", { textContent: "You are signed out." }), chats ? " Your computers' chats are hidden here until you sign in again." : " Your notes and board posts are still in this browser, hidden until you sign in again."), ...kids,
    el("div", { className: "row" },
      el("button", { type: "button", className: "primary", textContent: "Sign in", onclick: () => location.assign(signInUrl(location.pathname + location.search + location.hash)) }),
      ...(typed ? [el("button", { type: "button", textContent: "Copy what you typed", onclick: () => void copyText(() => typed, "Copied what you typed") })] : []), gone));
  n.dataset.why = why; n.setAttribute("role", "status");
  main.prepend(n);
}

/** How it is hidden here: "asked" till it's certain who is signed in, "out" nobody is; "" it isn't. */
type Hid = "" | "asked" | "out";
let hid: Hid = "";
/** What the last of it that went took with it, till it's back: whether the notes' and the board's places here are shut, and
 *  whether this page had something of it (it's loaded again once nobody is signed in). */
let shut = false, had = false;
let againT: ReturnType<typeof setTimeout> | undefined, wait = SOON_MS;
// A doubt can be settled by another tab. A missing or stale reply needs a fresh lookup here.
let missing = false;
/** One outstanding retry per page, also in a background tab. The sidebar reads the account as at startup,
 *  so My files can start too. A read in progress ends in sideRead, which decides whether to ask again. */
function retry() {
  clearTimeout(againT); againT = undefined;
  if (side.shows() !== undefined) { asked = Date.now(); side.read(); }
}
function again() { missing = true; schedule(); }
function schedule() {
  if (!missing && hidden() !== "asked") {
    clearTimeout(againT); againT = undefined; wait = SOON_MS;
    return;
  }
  if (againT !== undefined) return;
  againT = setTimeout(retry, wait);
  wait = Math.min(2 * wait, EVERY_MS);
}
/** Something of an account's is out of sight here: the computers and their chats, or the notes and the board for all its
 *  agents, which this browser has with no computer paired too. */
const hidden = (): Hid => (!copyHidden() ? "" : inDoubt() ? "asked" : "out");
/** Who is signed in here has changed, in this tab or another. */
function follow() {
  // (a sign-out chosen here forgets the computers itself, and loads the page: a moment later it's known to be one)
  setTimeout(() => {
    const now = hidden(), opened = hasGlobal();
    // The account may have come and gone within those 50 ms, and its hosts opened meanwhile.
    if (signingOut() || (now === hid && !(now && (hasHostLinks() || opened)))) return sideNow(true);
    const was = hid;
    hid = now; schedule();
    if (!now) { shut = had = false; text.set([]); draw(); ourHosts(); reopenGlobal(); return sideNow(true); }
    // (what was typed first: it goes with the chats. Also with nothing else here: a window may have words in it)
    if (!was) keepTyped();
    closeAll(!opened && !hostsHidden());
    shutGlobal(); shut = true;
    had = letGoOfHosts() || opened || (!!was && had);
    draw();
    if (now === "out" && had && !state.threads.some((t) => session.isRunning(t)) && !asks()) { location.reload(); return; }
    sideNow(true);
  }, 50);
}

/** Watched from here on; `place`: the account's in the side, read as the page's start reads it. */
export function watchSignedOut(place: typeof side) {
  if (!uiNext()) return;
  side = place;
  hid = hidden();
  if (!hid) text.set([]);
  draw(); schedule();
  addEventListener(SIGNED_IN_EVENT, follow); addEventListener(DOUBT_EVENT, follow);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === DOUBT_KEY || e.key === null) follow(); });
  addEventListener(HOSTS_FORGOTTEN, () => { const was = hid; hid = hidden(); schedule(); text.set([]); draw(); if (was && !hid && signedInHere()) sideNow(true); });
  // (also in a tab in the background)
  onNotAdmitted.add(() => void ask(SOON_MS, true));
  addEventListener("focus", () => void ask(SOON_MS));
  addEventListener(ACCOUNT_RETRY, again);
  addEventListener("online", () => againT !== undefined ? retry() : void ask(SOON_MS));
  document.addEventListener("visibilitychange", () => void ask(SOON_MS));
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, () => void ask(EVERY_MS), { capture: true, passive: true });
  asked = Date.now();
}
