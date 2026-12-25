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
import { askLinuxMay, linuxGiven } from "../../workspace/linux-may";
import { HOSTS_FORGOTTEN, ownerNow } from "../../workspace/hostlink/sign-out";
import { goneHere, ranHere } from "./connection";
import { newChatWords } from "./host-agents";
import { over } from "./left";
import { offerLinuxClaude } from "./linux";
import { renderHeader } from "./header";
import { renderAll, renderComposer } from "./render";
import { current, session, state } from "./session";
import { LINUX_PROTO, demoStill, hostAgents, linuxClaude, pageAgent, setLinuxClaude, setLinuxProto, workspace } from "./state";
import { uiNext } from "./ui-flag";

/** An empty chat's words where a real agent answers: none of the demo's tries. */
export const onlyAsk = () => { document.querySelector("#empty .tries")?.remove(); const sub = document.querySelector("#empty > div"); if (sub) sub.textContent = "Ask anything."; };

let asking: Promise<void> | null = null, asked = 0;
/** The answer is on its way. */
export const linuxAsked = () => !!asking;
/** Whose Linux this tab's is, or was (undefined: none has begun). */
let mine: string | null | undefined;
export const linuxBegun = () => { mine ??= ownerNow(); };
let ended = false;
/** It was another account's: none here till the page is loaded again. */
export const linuxOver = () => ended;
const drawn = () => { if (goneHere(current())) { renderComposer(); renderHeader(); } };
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
  asked = Date.now();
  none(text);
  newChatWords();
  renderAll();
}
export function followLinuxMay(anew = false): Promise<void> {
  if (ended) return Promise.resolve();
  if (asking) return asking;
  asking = (async () => {
    let may = LINUX_PROTO;
    try { may = await askLinuxMay(anew); } finally { asking = null; asked = Date.now(); }
    if (over || ended) return;
    const who = ownerNow();
    if (mine && !linuxGiven() && who && who !== mine) return linuxOff("other", "Another account is signed in here now. Reload the page.");
    if (may === LINUX_PROTO) return drawn();
    if (may) {
      for (const t of state.threads) if (session.isRunning(t) && !hostAgents?.remote(t) && !pageAgent?.has(t.id) && !session.marked(t) && !ranHere(t)) demoStill.add(t.id);
      setLinuxProto(true);
      onlyAsk();
      if (workspace) await offerLinuxClaude();
      for (const t of state.threads) if (t.queue?.length && !demoStill.has(t.id) && ranHere(t)) {
        session.agentChanged(t);
        // (one from a page that is gone: a moment later, for another tab of this browser may have it, and send it now)
        setTimeout(() => session.strays(t), 3000);
      }
    } else none();
    newChatWords();
    renderAll();
  })();
  drawn();
  return asking;
}
/** …asked again by itself, twice a minute at most. */
function again() { if (!document.hidden && Date.now() - asked > 30_000 && goneHere(current())) void followLinuxMay(true); }
if (typeof window !== "undefined" && uiNext()) {
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
  // (somebody signed out, or in, in another tab: a Linux that runs is the last one's, and ends at once. Who it is now, the
  //  site says; "other" says only that it is somebody, maybe the same)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    if (linuxGiven() || !LINUX_PROTO) return;
    if (mine && (e as CustomEvent).detail !== "other") linuxOff("out", "Somebody signed out or in, in another tab, so Linux in this tab was closed.");
    void followLinuxMay(true);
  });
}
