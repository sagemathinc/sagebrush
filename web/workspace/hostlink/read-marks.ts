// The marks of one chat: what is read, starred, pinned and archived in it, their form, its limits, and how two versions become one (two
// tabs that wrote at the same moment). The page marks files with it (agents/page/art-marks.ts); the other lists are empty there.
//   - `w`: all of the chat up to this event number of its host is read. No clock is in it.
//   - Each list: [id, n, v], one line an id. `n`: one above the highest number that the browser had seen in this chat, so what
//     is done later, knowing the other, wins. The same number, from two browsers at once: what loses the least wins (unread
//     over read, a star or a pin over none, not archived over archived).
//   - Joined in any order, and any number of times, it comes to the same. Each list has a room of its own: over it, what has the lowest
//     numbers goes, the same in any order too.
//   - No title, path or text is in it: a file goes by a hash (artKey).
import { sha256Hex } from "../../../src/runtime/sha256";

/** id, number, value */
export type Mark = [string, number, number];
export type ReadMarks = {
  /** the event number up to which all is read; 0: nothing */
  w: number;
  /** of an entry: read up to this event number, or -1: marked unread */
  read: Mark[];
  /** of an entry: 1, or 0: no longer */
  stars: Mark[];
  /** of a file (artKey): 1, or 0: no longer */
  pins: Mark[];
  /** of a file: archived as the chat was at this event number, or -1: brought back */
  put: Mark[];
};
export const LISTS = ["read", "stars", "pins", "put"] as const;
/** the room of each list (roomOf; its last line may go over it), and all of it, as JSON (48 KB is a whole record's room): 310 files archived, 100 pinned, and
 *  about 200 entries each that are read by themselves and starred */
export const ROOM: Record<(typeof LISTS)[number], number> = { read: 9_600, stars: 8_000, pins: 5_300, put: 16_500 }, BYTES = 40_000;
/** an entry's id as the page has it (reader-model.ts entryKey), or a file's */
const ENTRY = /^[tu]:[\w.:-]{1,80}$/, FILE = /^f[0-9a-f]{24}$/, DIGITS = 11, NUM = 10 ** DIGITS - 1, SEQ = NUM;
const LOW = { read: -1, stars: 0, pins: 0, put: -1 }, HIGH = { read: SEQ, stars: 1, pins: 1, put: SEQ };
/** Of two at once: unread, a star, a pin, not archived; else the later event. */
const over = (list: (typeof LISTS)[number], a: number, b: number) => (list === "read" || list === "put" ? (a === -1 || b === -1 ? -1 : Math.max(a, b)) : Math.max(a, b));

export const none = (): ReadMarks => ({ w: 0, read: [], stars: [], pins: [], put: [] });
/** A file of the chat in its marks: the same on every browser, and nothing of its name. `id`: its own in the chat. */
export const artKey = (id: string) => `f${sha256Hex(new TextEncoder().encode(id)).slice(0, 24)}`;

const whole = (x: unknown, from: number, to: number): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= from && x <= to;
/** Whether it has exactly this form, each list within its size and in order. */
export function marksOk(x: unknown): x is ReadMarks {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).sort().join() !== "pins,put,read,stars,w" || !whole(o.w, 0, SEQ)) return false;
  return LISTS.every((k) => {
    const l = o[k], id = k === "read" || k === "stars" ? ENTRY : FILE;
    return Array.isArray(l) && l.every((m, i) => Array.isArray(m) && m.length === 3 && typeof m[0] === "string" && id.test(m[0]) && whole(m[1], 1, NUM) && whole(m[2], LOW[k], HIGH[k]) && (!i || (l[i - 1] as Mark)[0] < m[0])) && !keptFrom([...(l as Mark[])].sort(older), k);
  }) && JSON.stringify(x).length <= BYTES;
}
/** The highest number in it: the next mark has one above. */
export const top = (m: ReadMarks) => LISTS.reduce((n, k) => m[k].reduce((x, y) => Math.max(x, y[1]), n), 0);

/** Two versions as one. */
export function join(a: ReadMarks, b: ReadMarks): ReadMarks {
  const w = Math.max(a.w, b.w), out: ReadMarks = { ...none(), w };
  for (const k of LISTS) {
    const l = new Map<string, Mark>();
    for (const m of [...a[k], ...b[k]]) {
      const was = l.get(m[0]);
      l.set(m[0], !was || m[1] > was[1] ? m : m[1] < was[1] ? was : [m[0], m[1], over(k, m[2], was[2])]);
    }
    out[k] = [...l.values()];
  }
  return fit(out);
}
/** One mark set, over all there is. */
export const mark = (m: ReadMarks, k: (typeof LISTS)[number], id: string, v: number): ReadMarks => join(m, { ...none(), [k]: [[id, Math.min(top(m) + 1, NUM), v]] });

/** What goes first where there's too much: the lowest number, then by id, so that everybody leaves out the same. */
const older = (a: Mark, b: Mark) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1);
/** The room a line takes, by its id alone: as if its two numbers were the longest there are. So a line's room never changes with
 *  what it says, and those above it only ever get more: one that's left out here is left out of every joining it is in, in
 *  whatever order. (By the bytes it really has, that isn't so.) */
const roomOf = (id: string) => id.length + 6 + 2 * DIGITS;
/** From which line on a list, the oldest first, is kept: each that has less than the list's room above it. (So the one that goes over
 *  the room stays. Left out, it could let in a shorter one below it, in one order of joining and not in another.) */
function keptFrom(l: Mark[], k: (typeof LISTS)[number]): number {
  let from = l.length, room = ROOM[k];
  while (from && room > 0) room -= roomOf(l[--from][0]);
  return from;
}
function fit(m: ReadMarks): ReadMarks {
  const out = { ...m };
  for (const k of LISTS) {
    const l = [...m[k]].sort(older);
    out[k] = l.slice(keptFrom(l, k)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  return out;
}
