// The Agents page's new UI: a chat nobody answers yet (no host's, no open model, nothing connected). Its message box keeps
// the words and sends nothing; the empty chat says in one line how to start; the header's popover has every way.
// (The scripted stand-in that answers such a chat on the old page is here for the tests alone: DEMO.)
import type { Thread } from "../../workspace/agent-chat/events";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { linuxInvitation, linuxWords } from "./by-invitation";
import { goneHere, inert, otherTabLive } from "./connection";
import { hooks } from "./hooks";
import { hostsOffered, openHostsDialog } from "./hosts";
import { labelOf } from "../om/label";
import { chooseOpenModel, lastModel } from "./open-models";
import { session } from "./session";
import { LINUX_PROTO, connectedHere, pageAgent } from "./state";
import { DEMO, uiNext } from "./ui-flag";

// (not one Claude or Codex in this browser was in, which waits for that one: connection.ts goneHere)
export const noAgent = (t: Thread): boolean =>
  uiNext() && !DEMO && !LINUX_PROTO && !goneHere(t) && inert(t) && !pageAgent?.has(t.id) && !session.marked(t) && !connectedHere && !otherTabLive;

/** The ways to an agent for this chat: the header's popover, opened (never closed) here. */
export function showWays() {
  if ((document.getElementById("who-info") as HTMLElement).hidden) document.getElementById("who")!.click();
}

function link(text: string, run: () => void) {
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: text });
  b.onclick = run;
  return b;
}
hooks.headerRender.push((t) => {
  const on = noAgent(t as Thread), at = document.getElementById("empty-start");
  document.body.classList.toggle("no-agent", on);
  if (!at) return;
  // (out of sight: who is signed in isn't named there meanwhile)
  if (!on) { if (at.dataset.key) { at.dataset.key = ""; at.querySelector(".linux-invitation")?.remove(); } return; }
  const host = !hostsOffered() ? "" : hostRecords().length ? "choose a host" : "add a host";
  // (somebody signed in whom Claude and Codex in the browser aren't open to: why they aren't among the ways)
  const words = linuxInvitation(), last = lastModel(t as Thread), key = `${host}\n${words}\n${last ? labelOf(last) : ""}`;
  if (at.dataset.key === key) return;
  at.dataset.key = key;
  // (＋ New chat asks which, once there are hosts)
  const ways: Node[] = host ? [link(host, () => (hostRecords().length ? document.getElementById("new")!.click() : openHostsDialog())), document.createTextNode(last ? ", " : " or ")] : [];
  at.replaceChildren("To start, ", ...ways, ...(last ? [link(`use ${labelOf(last)}`, () => void chooseOpenModel(undefined, last)), " again or ", link("choose another open model", () => void chooseOpenModel())] : [link("use an open model in this browser", () => void chooseOpenModel())]), ".", ...(words ? [" ", linuxWords("span")] : []));
});
