// The Agents page (web/agents/page.ts): nobody is signed in here any more, and this browser's computers are an account's.
// Their chats are hidden then (hostlink/sign-out.ts hostsHidden: no list, title, preview, text or search of them, in any
// tab, and none is connected), and nothing is deleted: the same account signed in again has them all back, another one's
// sign-in deletes them, but for the drafts, typed answers and sent messages that say whose they are: they wait for that
// account; they go after 30 days, at the next write. No answer from the site hides nothing.
// - Noticed as a computer's connection is refused for want of a sign-in, as the page is looked at again or the network is
//   back, while the person uses it (asked every two minutes at most: never by itself, for a question is the account's
//   activity), and at once when another tab of this browser has noticed.
// - A question with no answer, or only one older than what is known here, is asked again by and by, till an answer counts.
// - The site has named another account, and is asked once more whether that's so (account.ts askedTwice): the same, in every
//   tab, till it answers again. The same account after all: all of it back. No answer: asked again by and by.
// - The page then lets go of the computers' connections at once, so nothing typed goes to one, and loads again: a page
//   loaded signed out never reads their chats. Where something here would be lost by that (the page would ask first), it
//   stays, without the chats (host-agents.ts putAway).
// - What was typed and not sent stays to be seen and copied, in the notice at the top. The notice has a way to sign in, and
//   one to take the computers' chats out of this browser for good.
import { ACCOUNT_READ, askSite, loadAgain, lookUp, STAYS } from "../../workspace/account";
import { signInUrl } from "../../share-client/upload";
import { DOUBT_EVENT, DOUBT_KEY, setSignedInHere, signedInHere, SIGNED_IN_EVENT, SIGNED_IN_KEY } from "../../workspace/signed-in";
import { accountHash } from "../../sync-protocol/protocol";
import { linksHere } from "../../share-client/link-keys";
import { askOwner, copyHidden, copyKept, forgetHosts, hostsHidden, HOSTS_FORGOTTEN, inDoubt, isHostChat, isNewHostChat, linkEpoch, onlyHere, ownerNow, signingOut } from "../../workspace/hostlink/sign-out";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { asks } from "./afresh";
import { CLOSE_MENUS, hushToasts } from "./dom";
import { copyText } from "./render";
import { draftsUnkept, flushDrafts } from "./drafts";
import { hasGlobal, reopenGlobal, shutGlobal } from "./global";
import { flush } from "./kept-files";
import { keepAnswers } from "./questions";
import { pageOnly } from "./page-only";
import { unsentSaid, wordsFor } from "./unsent";
import { hasHostLinks, letGoOfHosts, onNotAdmitted, ourHosts } from "./host-live";
import { draftOf, editor } from "./state";
import { session, state } from "./session";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** Which chat and answers this tab had words in as the page noticed, and whose they are: for the notice, which reads the
 *  words themselves where they're kept (unsent.ts). Another account's aren't shown. */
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
/** The account's place in the side: whom it names (account.ts), whether there's a name in it all the same where that is null
 *  (an old one, maybe), and how to have it read again. */
let side: { shows(): string | null | undefined; named(): boolean; read(): void } = { shows: () => undefined, named: () => false, read() {} };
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
  schedule();
  if (uiNext()) sideNow();
}
/** Ask the site who is signed in, unless it was asked `ms` ago or less; what is new is read as the page's start reads it. */
async function ask(ms: number, behind = false) {
  if (asking || Date.now() - asked < ms || navigator.onLine === false || (!behind && document.visibilityState === "hidden")) return;
  asking = true;
  try {
    const was = hidden();
    asked = Date.now();
    const { a: first, asked: at, epoch, counts } = await lookUp(), id = first.state === "in" ? first.id : null;
    asked = at;
    // (no answer, or a sign-out is under way)
    if (!counts || id === "") return;
    const who = id ? await accountHash(id) : "";
    // (nothing new: noted all the same, so that an older answer that comes after it, in any tab, counts for nothing)
    if (signedInHere() === who) { await setSignedInHere(id, at); return sideNow(true); }
    // (this very answer counts, though the next question may get none)
    // (somebody else: what this browser has of the last one's computers goes before anything of the new one is here)
    if (id && ownerNow() !== null && ownerNow() !== id && linkEpoch() === epoch) {
      closeAll();
      let n = 0;
      await askOwner(async () => (n++ ? askSite() : first));
    }
    await setSignedInHere(id, at);
    // (hidden by it, or shown again: that's follow's)
    if (hidden() === hid && (was || shut) && !hid) { shut = false; reopenGlobal(); }
  } finally { asking = false; }
}
/** What is open over the page, or said at its foot, may name a computer or a file of one: as the chats go all of it is
 *  closed, whatever it is, and what their going has said is not. `link`: but for the question whether to pair with a link
 *  just opened, which is for whoever is here, signed in or not. The dialog that says the account was deleted stays till the
 *  person closes it (account.ts STAYS). */
function closeAll(link = false) {
  for (const d of document.querySelectorAll("dialog")) { if (d.classList.contains(STAYS) || (link && d.querySelector("#sb-pair-t"))) continue; if (d.open) d.close(); if (!d.id) d.remove(); }
  for (const m of document.querySelectorAll(".tmenu, .ft-menu, .ft-trash, .ht-menu, .new-menu")) m.remove();
  dispatchEvent(new Event(CLOSE_MENUS));
  hushToasts(HUSH_MS);
}

/** Said there where this browser has keys of private links, or can't tell: they go with the rest (hostlink/sign-out.ts). */
const LINK_KEYS_GO = "The keys of private links made in this browser are deleted too: from here those links can't be copied or updated any more.";
const its = (id: string) => isHostChat(id) || isNewHostChat(id);
/** What the person wrote for the computers and hasn't sent or saved, in words for a question; "" none. */
const unsent = (): string => { const l = unsentSaid(); return l && `\n\nThis goes too, not sent or saved yet: ${l}.`; };
/** What was typed a moment ago is kept now, as the rest of it is; and which of it was on this tab's screen. */
function keepTyped() {
  flushDrafts(); flush();
  const answers = keepAnswers();
  text.set([...(draftOf && its(draftOf) && editor.value.trim() ? [draftOf] : []), ...answers]);
}
// (the same before a sign-out, asked by the account control)
Object.assign(((globalThis as { __sbAccountHooks?: object }).__sbAccountHooks ??= {}), { words: () => { keepTyped(); return { messages: draftsUnkept() ? 1 : 0, answers: pageOnly.answers(), posts: pageOnly.posts(), notes: pageOnly.notes() }; } });
async function remove(b: HTMLButtonElement) {
  b.disabled = true;
  const here = await onlyHere(), l = await linksHere(), keys = l && !l.length ? "" : `\n\n${LINK_KEYS_GO}`, notes = here === false ? "" : here ? "\n\nSome bookmarks, notes or board posts are only in this browser: none of your computers has them yet. They are deleted too." : "\n\nThis browser can't tell now whether your computers have all your bookmarks, notes and board posts. Any that are only here are deleted too.";
  b.disabled = false;
  if (!b.isConnected || !hidden()) return;
  const alone = !paired(), what = here === false ? "Each of them is on a computer of yours too, and stays there." : here ? "Some of them are only in this browser: none of your computers has them. They are deleted for good." : "This browser can't tell now whether your computers have all of them. Any that are only here are deleted for good.";
  if (!confirm(alone ? `Remove your bookmarks, notes and board posts from this browser? ${what}${keys}${unsent()}` : `Remove the copies of your computers' chats from this browser? The chats themselves stay on your computers. This browser is then no longer paired with them: to use them here again, sign in and pair it again.${notes}${keys}${unsent()}`)) return;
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
    const n = el("div", { id: "signed-out" }, el("p", {}, el("b", { textContent: "Checking who is signed in here." }), ` Your ${chats ? "computers' chats" : "bookmarks, notes and board posts"} are hidden until the site answers.`));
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
    el("p", {}, el("b", { textContent: "You are signed out." }), chats ? " Your computers' chats are hidden here until you sign in again." : " Your bookmarks, notes and board posts are still in this browser, hidden until you sign in again."), ...kids,
    el("div", { className: "row" },
      el("button", { type: "button", className: "primary", textContent: "Sign in", onclick: () => location.assign(signInUrl(location.pathname + location.search)) }),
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
/** The last question this page asked had no answer that counts (another tab's says nothing of this page's). */
let missing = false;
/** While that is so, or the account's place names nobody for want of an answer, or it isn't certain who is signed in, the site
 *  is asked again: after five seconds, then ever later, also in a tab in the background. One question at a time, and none once
 *  that's settled. */
function schedule() {
  if (!missing && side.shows() !== null && hidden() !== "asked") {
    clearTimeout(againT); againT = undefined; wait = SOON_MS;
    return;
  }
  if (againT !== undefined) return;
  againT = setTimeout(retry, wait);
  wait = Math.min(2 * wait, EVERY_MS);
}
/** (The account's place, while nothing is in it, reads it as at the start, so My files start too. Else it stays as it is, with
 *  its menu, till an answer counts.) */
function retry() {
  clearTimeout(againT); againT = undefined;
  schedule();
  if (asking || againT === undefined) return;
  if (side.shows() === null && !side.named()) { asked = Date.now(); side.read(); }
  else if (side.shows() !== undefined) void ask(0, true);
}
/** Something of an account's is out of sight here: the computers and their chats, or the notes and the board for all its
 *  agents, which this browser has with no computer paired too. (Never on the old page.) */
const hidden = (): Hid => (!uiNext() || !copyHidden() ? "" : inDoubt() ? "asked" : "out");
/** Who is signed in here has changed, in this tab or another. */
function follow() {
  // (a sign-out chosen here forgets the computers itself, and loads the page: a moment later it's known to be one)
  setTimeout(() => {
    const now = hidden(), opened = hasGlobal();
    schedule();
    // The account may have come and gone within those 50 ms, and its hosts opened meanwhile.
    if (signingOut() || (now === hid && !(now && (hasHostLinks() || opened)))) return sideNow(true);
    const was = hid;
    hid = now;
    if (!now) { shut = had = false; text.set([]); draw(); ourHosts(); reopenGlobal(); return sideNow(true); }
    // (what was typed first: it goes with the chats. Also with nothing else here: a window may have words in it)
    if (!was) keepTyped();
    closeAll(!opened && !hostsHidden());
    shutGlobal(); shut = true;
    had = letGoOfHosts() || opened || (!!was && had);
    draw();
    if (now === "out" && had && !state.threads.some((t) => session.isRunning(t)) && !asks() && loadAgain()) return;
    sideNow(true);
  }, 50);
}

/** Watched from here on; `place`: the account's in the side, read as the page's start reads it. */
export function watchSignedOut(place: typeof side) {
  side = place;
  addEventListener("online", () => { if (againT !== undefined) retry(); else if (uiNext()) void ask(SOON_MS); });
  // (the old page only has its account's place read again, while that has no answer)
  if (!uiNext()) return;
  hid = hidden();
  if (!hid) text.set([]);
  draw(); schedule();
  addEventListener(SIGNED_IN_EVENT, follow); addEventListener(DOUBT_EVENT, follow);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === DOUBT_KEY || e.key === null) follow(); });
  addEventListener(HOSTS_FORGOTTEN, () => { const was = hid; hid = hidden(); schedule(); text.set([]); draw(); if (was && !hid && signedInHere()) sideNow(true); });
  // (also in a tab in the background)
  onNotAdmitted.add(() => void ask(SOON_MS, true));
  addEventListener("focus", () => void ask(SOON_MS));
  addEventListener(ACCOUNT_READ, (e) => { missing = !(e as CustomEvent<boolean>).detail; schedule(); });
  document.addEventListener("visibilitychange", () => void ask(SOON_MS));
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, () => void ask(EVERY_MS), { capture: true, passive: true });
  asked = Date.now();
}
