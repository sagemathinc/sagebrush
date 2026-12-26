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
import { DRAFTS_KEY, forgetHosts, hostsHidden, HOSTS_FORGOTTEN, HOST_ANSWERS, isHostChat, isNewHostChat, signingOut } from "../../workspace/hostlink/sign-out";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { asks } from "./afresh";
import { copyText } from "./render";
import { leftSaid } from "./kept-files";
import { letGoOfHosts, onNotAdmitted, ourHosts } from "./host-live";
import { draftOf, editor } from "./state";
import { session, state } from "./session";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** What was typed in a computer's chat and not sent, as the page noticed: this tab's own, for the notice. */
const TEXT_KEY = "sb-signed-out-text";
const EVERY_MS = 120_000, SOON_MS = 5000;
const text = {
  get: () => { try { return sessionStorage.getItem(TEXT_KEY) ?? ""; } catch { return ""; } },
  set: (t: string) => { try { if (t) sessionStorage.setItem(TEXT_KEY, t); else sessionStorage.removeItem(TEXT_KEY); } catch {} },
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
const readJson = (k: string): Record<string, unknown> => { try { const v = JSON.parse(localStorage.getItem(k) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
/** What the person wrote for the computers and hasn't sent, in words for a question; "" none. */
function unsent(): string {
  const said = (o: Record<string, unknown>, of: (k: string) => boolean) => Object.entries(o).filter(([k, v]) => of(k) && typeof v === "string" && v.trim()).length;
  const n = said(readJson(DRAFTS_KEY), its) + said(readJson(HOST_ANSWERS), () => true), files = hostRecords().map((h) => leftSaid(h.id)).join("");
  return `${n ? `\n\n${n === 1 ? "A message you haven't sent goes" : `${n} messages you haven't sent go`} too.` : text.get() ? "\n\nWhat you typed and haven't sent goes too." : ""}${files ? `\n\n${files.trim()}` : ""}`;
}
async function remove(b: HTMLButtonElement) {
  if (!confirm(`Remove the copies of your computers' chats from this browser? The chats themselves stay on your computers. This browser is then no longer paired with them: to use them here again, sign in and pair it again.${unsent()}`)) return;
  b.disabled = true; b.textContent = "Removing…";
  await forgetHosts();
  text.set("");
  draw();
}

/** The notice at the page's top, while the chats are hidden. */
function draw() {
  const main = document.querySelector("main");
  if (!main) return;
  const was = document.getElementById("signed-out"), on = hostsHidden() && hostRecords().length > 0;
  if (!on) { was?.remove(); return; }
  if (was) return;
  const typed = text.get(), kids: Node[] = [];
  if (typed) {
    const box = el("textarea", { readOnly: true, value: typed, rows: Math.min(6, typed.split("\n").length + 1) });
    box.setAttribute("aria-label", "What you typed and haven't sent");
    kids.push(el("p", { textContent: "What you typed wasn't sent:" }), box);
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
    if (!now) { text.set(""); draw(); ourHosts(); return; }
    if (draftOf && its(draftOf) && editor.value.trim()) text.set(editor.value);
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
  if (!hid) text.set("");
  draw();
  addEventListener(SIGNED_IN_EVENT, follow);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === null) follow(); });
  addEventListener(HOSTS_FORGOTTEN, () => { hid = hostsHidden(); text.set(""); draw(); });
  // (also in a tab in the background)
  onNotAdmitted.add(() => void ask(SOON_MS, true));
  addEventListener("focus", () => void ask(SOON_MS));
  addEventListener("online", () => void ask(SOON_MS));
  document.addEventListener("visibilitychange", () => void ask(SOON_MS));
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, () => void ask(EVERY_MS), { capture: true, passive: true });
  asked = Date.now();
}
