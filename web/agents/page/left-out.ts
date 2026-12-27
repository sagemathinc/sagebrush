// A tool's row whose input or output isn't here (a host's chat.events leave them out: nine tenths of a long chat, in rows
// that hardly anyone opens): asked of the host as the row is opened, and kept with the chat from then on. It says so while
// it's on its way, and why if it doesn't come; then it's asked again every few seconds while the row is open (a
// host that can't be reached isn't sent anything).
import { $ } from "./dom";
import { hooks } from "./hooks";
import { drawnThread, drawTurnAnew } from "./render";
import { state } from "./session";
import { hostAgents } from "./state";

/** those on their way, and when one last failed */
const asked = new Map<string, number | "going">();
let again: ReturnType<typeof setTimeout> | undefined;
/** The words left out of what's open in the log now. */
function look() {
  const chat = state.current;
  for (const p of $("#log").querySelectorAll<HTMLElement>("details[open] > .left-out")) {
    // (in a line of steps that's closed: not seen)
    if (p.parentElement!.parentElement?.closest("details:not([open])")) continue;
    const turn = drawnThread().entries.find((e) => e.kind === "turn" && Object.hasOwn(e.tools, p.dataset.call!) && !!e.tools[p.dataset.call!].left);
    for (const seq of (p.dataset.seqs ?? "").split(",").map(Number)) {
      const k = `${chat}/${seq}`, was = asked.get(k);
      if (!seq || was === "going" || (was !== undefined && Date.now() - was < 3000)) continue;
      asked.set(k, "going");
      void hostAgents!.fill(chat, seq).then((no) => {
        if (no === null) asked.delete(k); else { asked.set(k, Date.now()); clearTimeout(again); again = setTimeout(look, 3100); }
        if (state.current !== chat || turn?.kind !== "turn") return;
        if (no === null) drawTurnAnew(turn.turn_id);
        else for (const x of $("#log").querySelectorAll<HTMLElement>(".left-out")) if (x.dataset.seqs === p.dataset.seqs) x.textContent = `This isn't in this browser, and couldn't be loaded: ${no}`;
      });
    }
  }
}
export function mountLeftOut() {
  $("#log").addEventListener("toggle", look, true);
  hooks.threadRender.push(() => queueMicrotask(look));
}
