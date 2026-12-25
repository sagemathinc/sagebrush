// Whether this account may use Claude and Codex in the browser, followed by the page (workspace/linux-may.ts asks the site):
// asked at each load, and again while the chat shown waits for one of them: when the page is looked at again, when the
// network is back, or as the person asks (Try again, beside Send). A chat whose agent can't be used meanwhile sends nothing
// (connection.ts goneHere); what waits in it goes on once the answer is yes.
import { askLinuxMay } from "../../workspace/linux-may";
import { goneHere } from "./connection";
import { over } from "./left";
import { offerLinuxClaude } from "./linux";
import { renderHeader } from "./header";
import { renderAll, renderComposer } from "./render";
import { current, session, state } from "./session";
import { LINUX_PROTO, linuxClaude, setLinuxClaude, setLinuxProto, workspace } from "./state";
import { uiNext } from "./ui-flag";

/** An empty chat's words where a real agent answers: none of the demo's tries. */
export const onlyAsk = () => { document.querySelector("#empty .tries")?.remove(); const sub = document.querySelector("#empty > div"); if (sub) sub.textContent = "Ask anything."; };

let asking: Promise<void> | null = null, asked = 0;
/** The answer is on its way. */
export const linuxAsked = () => !!asking;
const drawn = () => { if (goneHere(current())) { renderComposer(); renderHeader(); } };
export function followLinuxMay(): Promise<void> {
  if (asking) return asking;
  asking = (async () => {
    let may = LINUX_PROTO;
    try { may = await askLinuxMay(); } finally { asking = null; asked = Date.now(); }
    if (over) return;
    if (may === LINUX_PROTO) return drawn();
    setLinuxProto(may);
    if (may) {
      onlyAsk();
      if (workspace) await offerLinuxClaude();
      for (const t of state.threads) if (t.queue?.length) session.agentChanged(t);
    } else { linuxClaude?.close?.(); setLinuxClaude(null); }
    renderAll();
  })();
  drawn();
  return asking;
}
/** …asked again by itself, twice a minute at most. */
function again() { if (!document.hidden && Date.now() - asked > 30_000 && goneHere(current())) void followLinuxMay(); }
if (typeof window !== "undefined" && uiNext()) {
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
}
