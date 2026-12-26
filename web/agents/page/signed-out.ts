// The Agents page (web/agents/page.ts): nobody is signed in here any more, and this browser's computers are an account's.
// Their chats are hidden then (hostlink/sign-out.ts hostsHidden: no list, title, preview, text or search of them, in any
// tab, and none is connected), and nothing is deleted: the same account signed in again has them all back, another one's
// sign-in deletes them, as ever. No answer from the site hides nothing.
// - Noticed as a computer's connection is refused for want of a sign-in, as the page is looked at again or the network is
//   back, while the person uses it (asked every two minutes at most: never by itself, for a question is the account's
//   activity), and at once when another tab of this browser has noticed.
// - The page then lets go of the computers' connections at once, so nothing typed goes to one, and loads again: a page
//   loaded signed out never reads their chats. Where something here would be lost by that (the page would ask first), it
//   stays, without the chats (host-agents.ts putAway).
// - What was typed and not sent stays to be seen and copied, in the notice at the top. The notice has a way to sign in, and
//   one to take the computers' chats out of this browser for good.
import { readAccount } from "../../workspace/account";
import { signInUrl } from "../../share-client/upload";
import { signedInHere, SIGNED_IN_EVENT, SIGNED_IN_KEY } from "../../workspace/signed-in";
import { forgetHosts, hostsHidden, HOSTS_FORGOTTEN, isHostChat, isNewHostChat, ownerNow, signingOut } from "../../workspace/hostlink/sign-out";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { asks } from "./afresh";
import { copyText } from "./render";
import { flushDrafts } from "./drafts";
import { flush } from "./kept-files";
import { keepAnswers } from "./questions";
import { unsentSaid, wordsFor } from "./unsent";
import { letGoOfHosts, onNotAdmitted, ourHosts } from "./host-live";
import { draftOf, editor } from "./state";
import { session, state } from "./session";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** Which chat and answers this tab had words in as the page noticed, and whose they are: for the notice, which reads the
 *  words themselves where they're kept (unsent.ts). Another account's are neither shown nor kept. */
const TEXT_KEY = "sb-signed-out-text";
const EVERY_MS = 120_000, SOON_MS = 5000;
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

let asked = 0, asking = false, reread = () => {};
/** Ask the site who is signed in, unless it was asked `ms` ago or less; what is new is read as the page's start reads it. */
async function ask(ms: number, behind = false) {
  if (asking || Date.now() - asked < ms || navigator.onLine === false || (!behind && document.visibilityState === "hidden")) return;
  asking = true; asked = Date.now();
  try {
    const was = signedInHere(), a = await readAccount(AbortSignal.timeout(10_000));
    // (another tab has said so meanwhile, or a sign-out is under way)
    if (signedInHere() !== was || signingOut()) return;
    if (a.state === "out" ? was !== "" : a.state === "in" && was === "") reread();
  } finally { asking = false; }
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
  if (!confirm(`Remove the copies of your computers' chats from this browser? The chats themselves stay on your computers. This browser is then no longer paired with them: to use them here again, sign in and pair it again.${unsent()}`)) return;
  b.disabled = true; b.textContent = "Removing…";
  await forgetHosts();
  text.set([]);
  draw();
}

/** The notice at the page's top, while the chats are hidden. */
function draw() {
  const main = document.querySelector("main");
  if (!main) return;
  const was = document.getElementById("signed-out"), on = hostsHidden() && hostRecords().length > 0;
  if (!on) { was?.remove(); return; }
  if (was) return;
  const words = text.get(), typed = words.join("\n\n"), kids: Node[] = words.length ? [el("p", { textContent: "What you typed wasn't sent:" })] : [];
  for (const w of words) {
    const box = el("textarea", { readOnly: true, value: w, rows: Math.min(6, w.split("\n").length + 1) });
    box.setAttribute("aria-label", "What you typed and haven't sent");
    kids.push(box);
  }
  const gone = el("button", { type: "button", className: "so-remove", textContent: "Remove these chats from this browser" });
  gone.onclick = () => void remove(gone);
  const n = el("div", { id: "signed-out" },
    el("p", {}, el("b", { textContent: "You are signed out." }), " Your computers' chats are hidden here until you sign in again."), ...kids,
    el("div", { className: "row" },
      el("button", { type: "button", className: "primary", textContent: "Sign in", onclick: () => location.assign(signInUrl(location.pathname + location.search + location.hash)) }),
      ...(typed ? [el("button", { type: "button", textContent: "Copy what you typed", onclick: () => void copyText(() => typed, "Copied what you typed") })] : []), gone));
  n.setAttribute("role", "status");
  main.prepend(n);
}

let hid = false;
/** Who is signed in here has changed, in this tab or another. */
function follow() {
  // (a sign-out chosen here forgets the computers itself, and loads the page: a moment later it's known to be one)
  setTimeout(() => {
    const now = hostsHidden();
    if (now === hid || signingOut()) return;
    hid = now;
    if (!now) { text.set([]); draw(); ourHosts(); return; }
    keepTyped();
    const any = letGoOfHosts();
    draw();
    if (any && !state.threads.some((t) => session.isRunning(t)) && !asks()) location.reload();
  }, 50);
}

/** Watched from here on; `again`: the account read as the page's start reads it. */
export function watchSignedOut(again: () => void) {
  if (!uiNext()) return;
  reread = again;
  hid = hostsHidden();
  if (!hid) text.set([]);
  draw();
  addEventListener(SIGNED_IN_EVENT, follow);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === null) follow(); });
  addEventListener(HOSTS_FORGOTTEN, () => { hid = hostsHidden(); text.set([]); draw(); });
  // (also in a tab in the background)
  onNotAdmitted.add(() => void ask(SOON_MS, true));
  addEventListener("focus", () => void ask(SOON_MS));
  addEventListener("online", () => void ask(SOON_MS));
  document.addEventListener("visibilitychange", () => void ask(SOON_MS));
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, () => void ask(EVERY_MS), { capture: true, passive: true });
  asked = Date.now();
}
