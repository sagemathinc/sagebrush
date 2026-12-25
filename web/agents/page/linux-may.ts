// Whether this account may use Claude and Codex in the browser, followed by the page (workspace/linux-may.ts asks the site):
// asked at each load, and again while the chat shown waits for one of them: when the page is looked at again, when the
// network is back, or as the person asks (Try again, beside Send). A chat whose agent can't be used meanwhile sends nothing
// (connection.ts goneHere); what waits in it goes on once the answer is yes, for the same account.
//
// Nothing goes to one of them that wasn't written for it: where the scripted demo is at work as a yes comes, it answers
// what waits there too (state.ts demoStill).
//
// Linux in this tab is the account's that was signed in as it began, and so is what waits for it. Somebody signed in or out
// since, as this page hears of it (hostlink/sign-out.ts) or as the frame does: it ends, and for another account there is
// none here until the page is loaded again.
//
// From a click on Sign out on, in any tab, nothing begins there and nothing is sent, till that sign-out is over (made or
// failed) and the site has said yes after it: while it's under way the site still says who was signed in. The same once
// they were taken back: only a yes of the site's own brings them again, never one kept from before, nor an error
// (state.ts linuxOpen, the one place that says whether anything may go).
import { askLinuxMay, linuxGiven, linuxMayNow, linuxNoMore } from "../../workspace/linux-may";
import { HOSTS_FORGOTTEN, LEAVING_KEY, LEAVING_MS, ownerNow, signingOut } from "../../workspace/hostlink/sign-out";
import { goneHere, ranHere } from "./connection";
import { hooks } from "./hooks";
import { newChatWords } from "./host-agents";
import { over, ran } from "./left";
import { offerLinuxClaude } from "./linux";
import { renderHeader } from "./header";
import { renderAll, renderComposer } from "./render";
import { current, session, state } from "./session";
import { LINUX_PROTO, demoStill, hostAgents, linuxClaude, linuxHeld, pageAgent, setLinuxClaude, setLinuxHeld, setLinuxProto, workspace } from "./state";
import { uiNext } from "./ui-flag";

/** An empty chat's words where a real agent answers: none of the demo's tries. */
export const onlyAsk = () => { document.querySelector("#empty .tries")?.remove(); const sub = document.querySelector("#empty > div"); if (sub) sub.textContent = "Ask anything."; };

let asking: Promise<void> | null = null, asked = 0, anewNext = false;
/** The answer is on its way. */
export const linuxAsked = () => !!asking;
/** Whether the site is still to say, for the first time since the page was loaded, if Claude and Codex are for this
 *  account, no yes of its being kept: the header doesn't name the demo till then (three seconds at most, or till the
 *  person sends something, which the demo answers). */
let unsaid = true;
export const linuxUnsaid = () => unsaid && uiNext() && !LINUX_PROTO;
function said() {
  if (!unsaid) return;
  unsaid = false;
  if (!LINUX_PROTO) { renderComposer(); renderHeader(); }
}
/** Whose Linux this tab's is, or was (undefined: none has begun). */
let mine: string | null | undefined;
export const linuxBegun = () => { mine ??= ownerNow(); };
let ended = false;
/** It was another account's: none here till the page is loaded again. */
export const linuxOver = () => ended;
const drawn = () => { if (goneHere(current())) { renderComposer(); renderHeader(); } };
/** Nothing begins there now (`on`), or it may again. */
function hold(on: boolean) {
  if (linuxHeld === on) return;
  setLinuxHeld(on);
  linuxClaude?.release?.();
}
/** They go from the page (`why`: what a turn that ends with that says). */
function none(why?: string) {
  setLinuxProto(false);
  linuxClaude?.close?.(why);
  setLinuxClaude(null);
}
/** The site said it to the frame (agent-frame-host.ts off): nothing is asked at once, for its answer to this page may be
 *  another (the relay has a list of its own), and each message waiting would go and fail. */
export function linuxOff(why: "other" | "off" | "out", text: string) {
  if (why === "other") ended = true;
  linuxNoMore();
  asked = Date.now();
  none(text);
  newChatWords();
  renderAll();
}
/** Sign out (or Sign in) was chosen here: from the click on. */
let leavingHere = false;
export function leaveLinux() {
  if (linuxGiven()) return;
  leavingHere = true;
  hold(true);
  renderComposer(); renderHeader();
}
/** …and the page isn't left: the person stopped it, or the sign-out failed. The site says who is here now. */
export function stayedLinux() {
  if (!leavingHere) return;
  leavingHere = false;
  if (LINUX_PROTO) void followLinuxMay(true); else hold(false);
}
/** What waits for them goes on, but what the demo has. */
function goOn() {
  for (const t of state.threads) if (t.queue?.length && !demoStill.has(t.id) && ranHere(t)) {
    session.agentChanged(t);
    // (one from a page that is gone: a moment later, for another tab of this browser may have it, and send it now)
    setTimeout(() => session.strays(t), 3000);
  }
}
/** (`again`: the person asks. One stopped on its way out is here still) */
export function followLinuxMay(anew = false, again = false): Promise<void> {
  if (ended) return Promise.resolve();
  if (again) leavingHere = false;
  // (what is asked already may have been answered before what this is asked for)
  if (asking) { anewNext ||= anew; return asking; }
  asking = (async () => {
    let may: boolean | null = null;
    try {
      do { anewNext = false; may = await askLinuxMay(anew); anew = true; } while (anewNext && !over && !ended);
    } finally { asking = null; asked = Date.now(); }
    if (over || ended) return;
    const who = ownerNow();
    if (mine && !linuxGiven() && who && who !== mine) return linuxOff("other", "Another account is signed in here now. Reload the page.");
    if (signingOut() || leavingHere) { later(); return drawn(); }
    // (no answer: what is offered stays, if it is this account's; nothing taken back or held comes of it)
    if (may === null && (!LINUX_PROTO || linuxHeld || linuxMayNow())) return drawn();
    if (may ? LINUX_PROTO && !linuxHeld : !LINUX_PROTO) return drawn();
    if (may && LINUX_PROTO) { hold(false); goOn(); }
    else if (may) {
      hold(false);
      for (const t of state.threads) if (session.isRunning(t) && !hostAgents?.remote(t) && !pageAgent?.has(t.id) && !session.marked(t) && !ranHere(t)) demoStill.add(t.id);
      setLinuxProto(true);
      onlyAsk();
      if (workspace) await offerLinuxClaude();
      goOn();
    } else none();
    newChatWords();
    renderAll();
  })();
  void asking.then(said, said);
  drawn();
  return asking;
}
/** A sign-out under way whose tab doesn't say how it ended: asked once it counts for none any more. */
let timer: ReturnType<typeof setTimeout> | undefined;
function later() { clearTimeout(timer); timer = setTimeout(() => void followLinuxMay(true), LEAVING_MS + 1000); }
/** What came while the page's modules still loaded, when there was no chat to look at yet: for startLinuxMay. A sign-out
 *  counts for more than the rest, and one with nobody signed in since for most. */
let missed: "" | "ask" | "other" | "out" = "";
function early(what: "ask" | "other" | "out") {
  if (ran) return false;
  const all = ["", "ask", "other", "out"];
  if (all.indexOf(what) > all.indexOf(missed)) missed = what;
  return true;
}
/** Somebody signed out, or in, in this browser: a Linux that runs is the last one's, and ends at once. Who it is now, the
 *  site says, once a sign-out is over; "other" says only that it is somebody, maybe the same. */
function signedOut(why: "other" | "out") {
  if (why === "out") linuxOff("out", "Somebody signed out or in here, so Linux in this tab was closed.");
  if (signingOut()) later(); else void followLinuxMay(true);
}
/** The page is there: asked, anew if something came before that was to be asked for. */
export function startLinuxMay() {
  const m = missed;
  missed = "";
  setTimeout(said, 3000);
  hooks.sent.push(said);
  if ((m === "out" || m === "other") && LINUX_PROTO) signedOut(m); else void followLinuxMay(!!m);
}
/** …asked again by itself, twice a minute at most. */
function again() { if (!document.hidden && !early("ask") && Date.now() - asked > 30_000 && goneHere(current())) void followLinuxMay(true); }
if (typeof window !== "undefined" && uiNext()) {
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
  // (nothing goes there from now on, also while the page still loads)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    if (linuxGiven() || !LINUX_PROTO) return;
    const why = (e as CustomEvent).detail === "other" ? "other" : "out";
    hold(true);
    if (early(why)) { if (why === "out") linuxNoMore(); } else signedOut(why);
  });
  // (another tab's sign-out is over: it failed, or that tab has forgotten everything)
  window.addEventListener("storage", (e) => { if (e.key === LEAVING_KEY && e.newValue === null && !linuxGiven() && !early("ask") && (linuxHeld || goneHere(current()))) void followLinuxMay(true); });
}
