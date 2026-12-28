// Which of the person's hosts work together (docs/global.md, Hosts linked through the relay): what the signed words on each
// host's key come to (records.ts, kind "host"). Whose words those are is the caller's to say, as of now and as of before.
import { isSigned, type Kept, type Rec, type Signed, tips, WORDS_MAX } from "./records.ts";

export type HostData = { id: string; name: string; linked: boolean };
/** Whose words count: the keys that are the person's now (`keys`: trustedKeys), those and the ones of browsers that only left
 *  (`left`), and all that ever were theirs (`ever`: everTheirs). */
export type Whose = { keys: Set<string>; left: Set<string>; ever: Set<string> };
/** (of a host: that it works with the others; of an agent outside: that it's let in) */
const yes = (r: Rec) => (r.kind === "host" ? r.data.linked === true : r.data.on === true);
const linked = (k: Kept) => k.rec.data.linked === true;
const by = (k: { rec: Rec }) => (k.rec.by as Signed).key;

/** What the words on one host's key say, or undefined where there are none: that it works with the others, where every one
 *  that no other of them comes after says so. So a no holds until a yes that was said having seen it. */
export function sayOf(l: Kept[]): HostData | undefined {
  const t = tips(l), k = t.find((x) => !linked(x)) ?? t.at(-1);
  return k && (k.rec.data as HostData);
}

/** Every key that ever was the person's, by those that ever were at this copy itself: a word taken back changes nothing. */
export function everTheirs(roots: Iterable<string>, all: Iterable<Kept>): Set<string> {
  const keys = new Set(roots), said = [...all].filter((k) => k.rec.kind === "browser" && isSigned(k.rec.by) && k.rec.data.mine === true);
  for (let n = -1; n !== keys.size; ) { n = keys.size; for (const k of said) if (keys.has(by(k))) keys.add(k.rec.of); }
  return keys;
}

/** Whether one of the person's words on a host, or on an agent outside, counts now.
 *  - A no counts from any key that ever was the person's (`ever`: everTheirs): a host that was away hears it, though the
 *    browser that said it is gone by then. The worst an old browser can do is part them.
 *  - A yes counts from a browser that is the person's now (`keys`: trustedKeys). One that came while its browser was stays
 *    when that only left (`left`: trustedKeys with those), as at a sign-out, and goes when the person removes it. */
export const counted = (k: Kept, w: Whose): boolean => isSigned(k.rec.by) && (yes(k.rec) ? w.keys.has(by(k)) || (k.person && w.left.has(by(k))) : w.ever.has(by(k)));
/** Those that count, by what each is of. */
export function wordsOf(kind: "host" | "outside", all: Iterable<Kept>, w: Whose): Map<string, Kept[]> {
  const about = new Map<string, Kept[]>();
  for (const k of all) if (k.rec.kind === kind && counted(k, w)) about.set(k.rec.of, [...(about.get(k.rec.of) ?? []), k]);
  return about;
}
/** The hosts that work together, by the key of each one's channel (peers/peers.ts). */
export function linkedHosts(all: Iterable<Kept>, w: Whose): Map<string, HostData> {
  return new Map([...wordsOf("host", all, w)].map(([key, l]) => [key, sayOf(l)!] as const).filter(([, d]) => d.linked));
}

/** how many of a browser's that was the person's always have room */
const NOS = 100;
/** Of whom the person's word always has room. */
export const isWord = (r: Rec) => r.kind === "browser" || r.kind === "host" || r.kind === "outside";
/** How many more records than others a copy takes for this one, whatever fills it: the person's words on their browsers, hosts
 *  and agents outside, and, up to half as many, a no to one of the last two by a browser that was theirs. None for all else. */
export function wordRoom(r: Rec, person: boolean, ever: Set<string>, all: Iterable<Kept>): number {
  if (person) return isWord(r) ? WORDS_MAX : 0;
  if (!isWord(r) || r.kind === "browser" || yes(r) || !isSigned(r.by) || !ever.has(r.by.key)) return 0;
  let n = 0;
  for (const k of all) if (isWord(k.rec) && k.rec.kind !== "browser" && !k.person && by(k) === (r.by as Signed).key) n++;
  return n < NOS ? WORDS_MAX / 2 : 0;
}
