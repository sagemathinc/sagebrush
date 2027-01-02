// A host chat's box, and the messages that came back to it (host-chats.ts, page/host-agents.ts): they stand there in the
// order they were sent, before what was typed since; also those that came back on another page of this browser, or before
// this one was loaded.
import { sentBack } from "./sent-record";

/** `at`: the page's own number for it, as it was sent; without one it came back elsewhere. `sent`: when, if that's known. `id`:
 *  the message's own. */
export type Came = { at?: number; sent?: number; id?: string; text: string };
export const joined = (l: Came[]) => l.map((x) => x.text).join("\n\n");
/** (as they were; else it's words of the person's own now) */
export const atStart = (have: string, start: string) => have.trim() === start.trim() || have.startsWith(`${start}\n\n`);
/** Where the i-th of them is in the box that starts with them. */
export const placeOf = (have: string, l: Came[], i: number) => { const over = l[0].text; return (have.startsWith(over) ? 0 : Math.max(0, have.indexOf(over.trim()) - over.indexOf(over.trim()))) + l.slice(0, i).reduce((n, x) => n + x.text.length + 2, 0); };
// (one that came back from another page's record has a number of when it came, not of when it was sent)
const before = (a: Came, b: Came) => (a.sent !== undefined && b.sent !== undefined && a.sent !== b.sent ? a.sent - b.sent : a.at !== undefined && b.at !== undefined ? a.at - b.at : (a.sent ?? Infinity) - (b.sent ?? Infinity) || 0);
/** Where a message is in the box, as paragraphs of its own that aren't `taken`: the last place; -1: it isn't. */
function find(have: string, len: number, is: (t: string) => boolean, taken: (from: number) => boolean): number {
  let last = -1;
  for (let at = 0; at + len <= have.length; ) {
    if ((at + len === have.length || have.startsWith("\n\n", at + len)) && !taken(at) && is(have.slice(at, at + len))) last = at;
    const next = have.indexOf("\n\n", at);
    if (next < 0) break;
    at = next + 2;
  }
  return last;
}

/** One comes back to the box, which has `have`; those of `l` came to it before on this page. It goes behind the last there
 *  that was sent before it, else before those sent after it, else before all that's there. What came to the box on this
 *  page then, and which words go in, and where. (null: it's there.) Words like its own that are another message's, or part
 *  of one, aren't it: each has its place. */
export function cameBack(chat: string, have: string, l: Came[], m: Came & { at: number }): { l: Came[]; at: number; words: string } | null {
  if (l.some((x) => x.at === m.at)) return null;
  const kept = sentBack(chat), ofId = new Map(kept.map((y) => [y.id, y]));
  type Known = { x: Came; own: boolean; len: number; is: (t: string) => boolean };
  // (sent again on another page since, and back from there: that's when it was sent)
  const mine = l.flatMap((x): Known[] => { const sent = Math.max(x.sent ?? 0, (x.id !== undefined && ofId.get(x.id)?.sent) || 0); const now = sent ? { ...x, sent } : x; return [...new Set([x.text, x.text.trim()])].map((t) => ({ x: now, own: true, len: t.length, is: (y) => y === t })); });
  const others = kept.filter((y) => y.id !== m.id && !l.some((x) => (x.id === undefined ? x.sent === y.sent : x.id === y.id))).map((y): Known => ({ x: { sent: y.sent, text: "" }, own: false, len: y.len, is: y.is }));
  // (the longest first: a short one's words may be a part of a longer one's. Of the same words, those that are here for
  //  certain, then the latest: where there are fewer of them than were sent, the person took one out)
  const there: (Known & { from: number })[] = [];
  for (const y of [...mine, ...others].filter((y) => y.len).sort((a, b) => b.len - a.len || +b.own - +a.own || (b.x.sent ?? 0) - (a.x.sent ?? 0))) {
    if (y.own && there.some((z) => z.x === y.x)) continue;
    const from = find(have, y.len, y.is, (at) => there.some((z) => at < z.from + z.len && z.from < at + y.len));
    if (from >= 0) there.push({ ...y, from });
  }
  const now = [...there.filter((y) => y.own).map((y) => y.x), m].sort(before);
  const sooner = there.filter((y) => before(y.x, m) <= 0).map((y) => y.from + y.len), later = there.filter((y) => before(y.x, m) > 0).map((y) => y.from);
  if (sooner.length) return { l: now, at: Math.max(...sooner), words: `\n\n${m.text}` };
  return { l: now, at: later.length ? Math.min(...later) : 0, words: have ? `${m.text}\n\n` : m.text };
}

/** The words of a message in the box, as they're known there (`x`: their length and sum, sent-record.ts); null: not there. */
export function wordsIn(chat: string, have: string, id: string): string | null {
  const x = sentBack(chat).find((y) => y.id === id), at = x ? find(have, x.len, x.is, () => false) : -1;
  return at < 0 ? null : have.slice(at, at + x!.len);
}
