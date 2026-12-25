// The Agents page (web/agents/page.ts): whether this document is over: it went into the browser's back/forward cache,
// everything it had to save saved then. From there it writes none of the chats, drafts, Home's tabs or the address,
// and shown again it loads afresh (page.ts comeBack). A module of its own, loaded before the chats are read: a page may
// go into the cache while it still waits for them (page/session.ts), before page.ts has run.
import { loadAfresh } from "./afresh";

export let over = false;
export function setOver() { over = true; }

// (until page.ts runs: nothing typed yet, nothing to save; shown again, it loads afresh at once)
const early = (e: PageTransitionEvent) => { if (e.persisted) over = true; };
const earlyBack = (e: PageTransitionEvent) => { if (e.persisted) loadAfresh(); };
addEventListener("pagehide", early);
addEventListener("pageshow", earlyBack);
/** Whether page.ts runs yet. Till then a module's listeners may be called while another module, with the chats say, isn't
 *  there: what needs one waits (page/linux-may.ts), or has nothing to do yet. */
export let ran = false;
/** page.ts runs: its own listeners from here on. */
export function started() {
  ran = true;
  removeEventListener("pagehide", early);
  removeEventListener("pageshow", earlyBack);
}
