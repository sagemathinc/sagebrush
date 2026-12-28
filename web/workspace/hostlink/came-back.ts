// A host chat's box, and the messages that came back to it (host-chats.ts, page/host-agents.ts): they stand there in the
// order they were sent, before what was typed since; also those that came back on another page of this browser, or before
// this one was loaded.
import { sentBack } from "./sent-record";

/** `at`: the page's own number for it, as it was sent; without one it came back elsewhere. `sent`: when, if that's known. */
export type Came = { at?: number; sent?: number; text: string };
export const joined = (l: Came[]) => l.map((x) => x.text).join("\n\n");
/** (as they were; else it's words of the person's own now) */
export const atStart = (have: string, start: string) => have.trim() === start.trim() || have.startsWith(`${start}\n\n`);
/** Where the i-th of them is in the box that starts with them. */
export const placeOf = (have: string, l: Came[], i: number) => { const over = l[0].text; return (have.startsWith(over) ? 0 : Math.max(0, have.indexOf(over.trim()) - over.indexOf(over.trim()))) + l.slice(0, i).reduce((n, x) => n + x.text.length + 2, 0); };
// (one that came back from another page's record has a number of when it came, not of when it was sent)
const before = (a: Came, b: Came) => (a.sent !== undefined && b.sent !== undefined && a.sent !== b.sent ? a.sent - b.sent : a.at !== undefined && b.at !== undefined ? a.at - b.at : (a.sent ?? Infinity) - (b.sent ?? Infinity) || 0);
type There = { from: number; len: number };
/** Where a message is in the box, as paragraphs of its own that are no part of one of `longer`; -1: it isn't. */
function find(have: string, len: number, is: (t: string) => boolean, longer: There[]): number {
  for (let at = 0; at + len <= have.length; ) {
    if ((at + len === have.length || have.startsWith("\n\n", at + len)) && is(have.slice(at, at + len)) && !longer.some((x) => x.len > len && at < x.from + x.len && x.from < at + len)) return at;
    const next = have.indexOf("\n\n", at);
    if (next < 0) break;
    at = next + 2;
  }
  return -1;
}

/** One comes back to the box, which has `have`; those of `l` came to it before on this page. It goes behind the last there
 *  that was sent before it, else before those sent after it, else before all that's there. What came to the box on this
 *  page then, and which words go in, and where. (null: it's there.) */
export function cameBack(chat: string, have: string, l: Came[], m: Came & { at: number }): { l: Came[]; at: number; words: string } | null {
  if (l.some((x) => x.at === m.at)) return null;
  // (the longest first: a short one's words may be a paragraph of a longer one's)
  const here: (There & { x: Came; own: boolean })[] = [];
  for (const { x, own, len, is } of [...l.flatMap((x) => [...new Set([x.text, x.text.trim()])].filter(Boolean).map((t) => ({ x, own: true, len: t.length, is: (y: string) => y === t }))),
    ...sentBack(chat).map((y) => ({ x: { sent: y.sent, text: "" } as Came, own: false, len: y.len, is: y.is }))].sort((a, b) => b.len - a.len)) {
    if (here.some((y) => (own ? y.x === x : y.own && y.x.sent === x.sent))) continue;
    const from = find(have, len, is, here);
    if (from >= 0) here.push({ x, own, len, from });
  }
  const mine = here.filter((y) => y.own), known = here.filter((y) => !y.own && !mine.some((z) => z.x.sent === y.x.sent));
  // (the same words sent twice, and there once: where the later one of them was)
  const others = known.filter((o) => !known.some((x) => x.from === o.from && x.x.sent! > o.x.sent!));
  // (sent again on another page since, and back from there: that's when it was sent)
  for (const y of mine) for (const o of others) if (o.from === y.from && o.x.sent! > (y.x.sent ?? 0)) y.x = { ...y.x, sent: o.x.sent };
  const now = [...mine.map((y) => y.x), m].sort(before), there = [...mine, ...others.filter((o) => !mine.some((y) => y.from === o.from))];
  // (its words were kept in the box, and the page went before it knew)
  if (have.trim() === m.text.trim() || (m.sent !== undefined && others.some((y) => y.x.sent === m.sent && have.startsWith(m.text, y.from)))) return { l: now, at: 0, words: "" };
  const sooner = there.filter((y) => before(y.x, m) <= 0).map((y) => y.from + y.len), later = there.filter((y) => before(y.x, m) > 0).map((y) => y.from);
  if (sooner.length) return { l: now, at: Math.max(...sooner), words: `\n\n${m.text}` };
  return { l: now, at: later.length ? Math.min(...later) : 0, words: have ? `${m.text}\n\n` : m.text };
}
