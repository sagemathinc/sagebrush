// The title of a dialog opened for one chat (its ⋯ menu, its header): whose it is, "claude-2 on studio", and over that, small,
// what the dialog is for. A long title is cut, never the computer's name; the whole is in the tooltip.
import { nameBeside } from "../workspace/agent-name";

export type About = { title: string; /** "on studio", "in this browser" */ place: string; /** its name for messages, if it has one */ name?: string };
const span = (className: string, textContent: string) => Object.assign(document.createElement("span"), { className, textContent });

/** Its words, for a tooltip, a question of the browser's, a screen reader. */
export const whoWords = (a: About) => `${a.title}${a.name && nameBeside(a.title, a.name) ? ` (@${a.name})` : ""} ${a.place}`;
/** Put it in a dialog's heading, and the dialog's own name with it. */
export function headFor<T extends HTMLElement>(h: T, what: string, a: About): T {
  const who = span("dh-who", ""), as = a.name && nameBeside(a.title, a.name) ? [" ", span("dh-as", `@${a.name}`)] : [];
  who.append(span("dh-title", a.title), ...as, " ", span("dh-place", a.place));
  h.classList.add("dh");
  h.replaceChildren(span("dh-what", what), " ", who);
  h.title = whoWords(a);
  h.closest("dialog, [role=dialog]")?.setAttribute("aria-label", `${what}: ${whoWords(a)}`);
  return h;
}
