// A host chat's box, and the messages that came back to it (host-chats.ts, page/host-agents.ts): they stand at its start in
// the order they were sent, before what was typed there since; also those that came back on another page of this browser,
// or before this one was loaded, as far as the box still starts with them.
import { sentBack } from "./sent-record";

/** `at`: the page's own number for it, as it was sent; without one it came back elsewhere. `sent`: when, if that's known. */
export type Came = { at?: number; sent?: number; text: string };
export const joined = (l: Came[]) => l.map((x) => x.text).join("\n\n");
/** (as they were; else it's words of the person's own now) */
export const atStart = (have: string, start: string) => have.trim() === start.trim() || have.startsWith(`${start}\n\n`);
/** Where the i-th of them is in the box that starts with them. */
export const placeOf = (have: string, l: Came[], i: number) => { const over = l[0].text; return (have.startsWith(over) ? 0 : Math.max(0, have.indexOf(over.trim()) - over.indexOf(over.trim()))) + l.slice(0, i).reduce((n, x) => n + x.text.length + 2, 0); };
const before = (a: Came, b: Came) => (a.at !== undefined && b.at !== undefined ? a.at - b.at : (a.sent ?? Infinity) - (b.sent ?? Infinity) || 0);

/** One comes back to the box, which has `have`, and those of `l` came to it before on this page: what it starts with then,
 *  and which words go in, and where. (null: it's there.) */
export function cameBack(chat: string, have: string, l: Came[], m: Came & { at: number }): { l: Came[]; at: number; words: string } | null {
  if (l.some((x) => x.at === m.at)) return null;
  const mine = l.length > 0 && atStart(have, joined(l)), was: Came[] = mine ? l : sentBack(chat, have);
  // (its words were kept in the box, and the page went before it knew)
  const k = mine ? -1 : was.findIndex((x) => x.sent === m.sent && x.text === m.text);
  if (k >= 0) return { l: was.map((x, i) => (i === k ? m : x)), at: 0, words: "" };
  if (!was.length && have.trim() === m.text.trim()) return { l: [m], at: 0, words: "" };
  // (behind the last that was sent before it)
  let i = was.length;
  while (i && before(was[i - 1], m) > 0) i--;
  const now = [...was.slice(0, i), m, ...was.slice(i)];
  return i ? { l: now, at: placeOf(have, now, i) - 2, words: `\n\n${m.text}` } : { l: now, at: 0, words: have ? `${m.text}\n\n` : m.text };
}
